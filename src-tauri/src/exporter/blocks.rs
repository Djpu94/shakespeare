//! Markdown del editor → bloques sencillos (párrafo, título, cita, lista,
//! código, línea) con tramos de estilo. Es el modelo que pintan DOCX y PDF;
//! HTML y Markdown no lo necesitan. El HTML crudo del texto se trata como texto,
//! salvo las etiquetas que escribe el editor (`<u>`, `<sup>` y `<sub>`).

use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};

use crate::domain::annotations::expand_footnotes;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RunStyle {
    pub bold: bool,
    pub italic: bool,
    pub strike: bool,
    pub code: bool,
    pub underline: bool,
    pub script: Script,
}

/// Altura del texto respecto a la línea.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Script {
    #[default]
    Normal,
    Super,
    Sub,
}

/// Etiquetas HTML en línea que escribe el editor; Markdown no tiene equivalente.
pub fn is_editor_tag(html: &str) -> bool {
    matches!(
        html,
        "<u>" | "</u>" | "<sup>" | "</sup>" | "<sub>" | "</sub>"
    )
}

/// Tramo de texto con un estilo. Un `"\n"` es un salto de línea forzado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    pub text: String,
    pub style: RunStyle,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BlockKind {
    Paragraph,
    /// Nivel absoluto (ya desplazado bajo el título de la sección), 1–6.
    Heading(u8),
    Quote,
    /// `marker` vacío = continuación de un elemento.
    ListItem {
        marker: String,
        level: u8,
    },
    Code,
    Rule,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub kind: BlockKind,
    pub runs: Vec<Run>,
}

impl Block {
    pub fn plain_text(&self) -> String {
        self.runs.iter().map(|r| r.text.as_str()).collect()
    }
}

pub fn markdown_options() -> Options {
    Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS
}

pub fn heading_number(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

/// `heading_base`: nivel del título de la sección; un `#` del texto pasa a `base + 1`.
pub fn parse_blocks(markdown: &str, heading_base: u8) -> Vec<Block> {
    let mut builder = Builder::default();
    let markdown = expand_footnotes(markdown);
    for event in Parser::new_ext(&markdown, markdown_options()) {
        builder.event(event, heading_base);
    }
    builder.flush();
    builder.blocks
}

#[derive(Default)]
struct Builder {
    blocks: Vec<Block>,
    current: Option<Block>,
    style: RunStyle,
    bold: u32,
    italic: u32,
    strike: u32,
    underline: u32,
    script: Script,
    quote_depth: u32,
    /// Por cada lista abierta, el próximo número (`None` = viñetas).
    lists: Vec<Option<u64>>,
    in_code: bool,
}

impl Builder {
    fn event(&mut self, event: Event<'_>, heading_base: u8) {
        match event {
            Event::Start(tag) => self.start(tag, heading_base),
            Event::End(tag) => self.end(tag),
            Event::Text(text) => {
                if self.in_code {
                    for line in text.split_inclusive('\n') {
                        self.open(BlockKind::Code);
                        self.push(line.trim_end_matches(['\r', '\n']), RunStyle::default());
                        if line.ends_with('\n') {
                            self.flush();
                        }
                    }
                } else {
                    self.push(&text, self.style);
                }
            }
            Event::Code(text) => {
                let style = RunStyle {
                    code: true,
                    ..self.style
                };
                self.push(&text, style);
            }
            Event::InlineHtml(tag) if is_editor_tag(&tag) => {
                match &*tag {
                    "<u>" => self.underline += 1,
                    "</u>" => self.underline = self.underline.saturating_sub(1),
                    "<sup>" => self.script = Script::Super,
                    "<sub>" => self.script = Script::Sub,
                    _ => self.script = Script::Normal,
                }
                self.restyle();
            }
            Event::TaskListMarker(done) => {
                self.push(if done { "[x] " } else { "[ ] " }, self.style);
            }
            Event::Html(text) | Event::InlineHtml(text) => self.push(&text, self.style),
            Event::SoftBreak => self.push(" ", self.style),
            Event::HardBreak => self.push("\n", self.style),
            Event::Rule => {
                self.flush();
                self.blocks.push(Block {
                    kind: BlockKind::Rule,
                    runs: Vec::new(),
                });
            }
            _ => {}
        }
    }

    fn start(&mut self, tag: Tag<'_>, heading_base: u8) {
        match tag {
            Tag::Paragraph => {
                // En un elemento de lista recién abierto, el párrafo es el propio elemento.
                let reuse = matches!(
                    &self.current,
                    Some(Block { kind: BlockKind::ListItem { .. }, runs }) if runs.is_empty()
                );
                if !reuse {
                    self.flush();
                }
            }
            Tag::Heading { level, .. } => {
                self.flush();
                let level = (heading_base + heading_number(level)).min(6);
                self.current = Some(Block {
                    kind: BlockKind::Heading(level),
                    runs: Vec::new(),
                });
            }
            Tag::BlockQuote(_) => {
                self.flush();
                self.quote_depth += 1;
            }
            Tag::CodeBlock(_) => {
                self.flush();
                self.in_code = true;
            }
            Tag::List(start) => {
                self.flush();
                self.lists.push(start);
            }
            Tag::Item => {
                self.flush();
                let level = u8::try_from(self.lists.len()).unwrap_or(u8::MAX);
                let marker = match self.lists.last_mut() {
                    Some(Some(n)) => {
                        let marker = format!("{n}.");
                        *n += 1;
                        marker
                    }
                    _ => "•".to_string(),
                };
                self.current = Some(Block {
                    kind: BlockKind::ListItem { marker, level },
                    runs: Vec::new(),
                });
            }
            Tag::Emphasis => {
                self.italic += 1;
                self.restyle();
            }
            Tag::Strong => {
                self.bold += 1;
                self.restyle();
            }
            Tag::Strikethrough => {
                self.strike += 1;
                self.restyle();
            }
            _ => {}
        }
    }

    fn end(&mut self, tag: TagEnd) {
        match tag {
            TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item => self.flush(),
            TagEnd::BlockQuote(_) => {
                self.flush();
                self.quote_depth = self.quote_depth.saturating_sub(1);
            }
            TagEnd::CodeBlock => {
                self.flush();
                self.in_code = false;
            }
            TagEnd::List(_) => {
                self.flush();
                self.lists.pop();
            }
            TagEnd::Emphasis => {
                self.italic = self.italic.saturating_sub(1);
                self.restyle();
            }
            TagEnd::Strong => {
                self.bold = self.bold.saturating_sub(1);
                self.restyle();
            }
            TagEnd::Strikethrough => {
                self.strike = self.strike.saturating_sub(1);
                self.restyle();
            }
            _ => {}
        }
    }

    fn restyle(&mut self) {
        self.style = RunStyle {
            bold: self.bold > 0,
            italic: self.italic > 0,
            strike: self.strike > 0,
            code: false,
            underline: self.underline > 0,
            script: self.script,
        };
    }

    /// Abre un bloque si no hay ninguno: texto suelto tras una sublista, etc.
    fn open(&mut self, kind: BlockKind) {
        if self.current.is_none() {
            self.current = Some(Block {
                kind,
                runs: Vec::new(),
            });
        }
    }

    fn push(&mut self, text: &str, style: RunStyle) {
        if self.current.is_none() {
            let kind = if !self.lists.is_empty() {
                BlockKind::ListItem {
                    marker: String::new(),
                    level: u8::try_from(self.lists.len()).unwrap_or(u8::MAX),
                }
            } else if self.quote_depth > 0 {
                BlockKind::Quote
            } else {
                BlockKind::Paragraph
            };
            self.open(kind);
        }
        let Some(block) = self.current.as_mut() else {
            return;
        };
        match block.runs.last_mut() {
            Some(last) if last.style == style && text != "\n" && last.text != "\n" => {
                last.text.push_str(text)
            }
            _ => block.runs.push(Run {
                text: text.to_string(),
                style,
            }),
        }
    }

    fn flush(&mut self) {
        if let Some(mut block) = self.current.take() {
            if block.kind == BlockKind::Paragraph && self.quote_depth > 0 {
                block.kind = BlockKind::Quote;
            }
            let has_text = block.runs.iter().any(|r| !r.text.trim().is_empty());
            if has_text || block.kind == BlockKind::Code {
                self.blocks.push(block);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(blocks: &[Block]) -> Vec<(BlockKind, String)> {
        blocks
            .iter()
            .map(|b| (b.kind.clone(), b.plain_text()))
            .collect()
    }

    #[test]
    fn paragraphs_styles_and_breaks() {
        let blocks = parse_blocks("Hola *mundo* y **más**  \nfin.\n\nOtro\npárrafo.", 1);
        assert_eq!(blocks.len(), 2);
        let runs = &blocks[0].runs;
        assert_eq!(runs[0].text, "Hola ");
        assert!(runs[1].style.italic && runs[1].text == "mundo");
        assert!(runs[3].style.bold);
        assert_eq!(runs[4].text, "\n");
        assert_eq!(blocks[1].plain_text(), "Otro párrafo.");
    }

    #[test]
    fn headings_shift_below_the_section_and_lists_get_markers() {
        let md = "# Interior\n\n> cita\n\n1. uno\n2. dos\n   - sub\n\n---\n\n```\na\nb\n```";
        assert_eq!(
            kinds(&parse_blocks(md, 2)),
            [
                (BlockKind::Heading(3), "Interior".into()),
                (BlockKind::Quote, "cita".into()),
                (
                    BlockKind::ListItem {
                        marker: "1.".into(),
                        level: 1
                    },
                    "uno".into()
                ),
                (
                    BlockKind::ListItem {
                        marker: "2.".into(),
                        level: 1
                    },
                    "dos".into()
                ),
                (
                    BlockKind::ListItem {
                        marker: "•".into(),
                        level: 2
                    },
                    "sub".into()
                ),
                (BlockKind::Rule, String::new()),
                (BlockKind::Code, "a".into()),
                (BlockKind::Code, "b".into()),
            ]
        );
    }

    #[test]
    fn editor_tags_tasks_and_footnotes() {
        let blocks = parse_blocks(
            "<u>Sub</u> x<sup>2</sup>^[Nota.]\n\n- [x] hecha\n- [ ] por hacer",
            1,
        );
        assert!(blocks[0].runs[0].style.underline);
        assert_eq!(blocks[0].runs[1].text, " x");
        assert_eq!(blocks[0].runs[2].style.script, Script::Super);
        assert_eq!(blocks[1].plain_text(), "[x] hecha");
        assert_eq!(blocks[2].plain_text(), "[ ] por hacer");
        assert_eq!(blocks[3].plain_text(), "1 Nota.");
        assert_eq!(blocks[3].kind, BlockKind::Paragraph);
    }

    #[test]
    fn raw_html_is_kept_as_text() {
        let blocks = parse_blocks("Antes <b>no</b> después", 1);
        assert_eq!(blocks[0].plain_text(), "Antes <b>no</b> después");
    }
}
