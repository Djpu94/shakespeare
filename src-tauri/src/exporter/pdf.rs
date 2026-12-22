//! Exportador a PDF. Sin dependencias del sistema: la tipografía (Crimson
//! Text, licencia SIL OFL 1.1, en `assets/fonts/`) va incrustada en el binario
//! y en cada PDF, así el resultado es idéntico en Windows, macOS y Linux.
//!
//! - `ttf-parser` lee las métricas (anchos de glifo, ascendente...) para
//!   maquetar: ajuste de línea voraz, justificación, sangrías, títulos que no
//!   quedan huérfanos al pie, saltos de página y numeración de páginas.
//! - `pdf-writer` escribe el PDF: fuentes TrueType como CIDFont (`Identity-H`,
//!   texto por id de glifo) con `ToUnicode`, para que el texto se pueda
//!   seleccionar, copiar y buscar.
//!
//! Limitaciones conocidas: sin partición silábica, sin kerning ni ligaduras,
//! y la fuente se incrusta completa (≈110 KB por estilo usado).

use std::collections::{BTreeMap, BTreeSet};

use pdf_writer::types::{CidFontType, FontFlags, SystemInfo, UnicodeCmap};
use pdf_writer::{Content, Finish, Name, Pdf, Rect, Ref, Str, TextStr};
use ttf_parser::{Face, GlyphId};

use super::blocks::{parse_blocks, BlockKind, Run, RunStyle, Script};
use super::config::Alignment;
use super::error::CompileError;
use super::layout::{Break, CompiledDocument, CompiledSection};

struct FontFile {
    data: &'static [u8],
    base_name: &'static str,
    italic: bool,
    bold: bool,
}

const FONT_FILES: [FontFile; 4] = [
    FontFile {
        data: include_bytes!("../../assets/fonts/CrimsonText-Regular.ttf"),
        base_name: "CrimsonText-Regular",
        italic: false,
        bold: false,
    },
    FontFile {
        data: include_bytes!("../../assets/fonts/CrimsonText-Italic.ttf"),
        base_name: "CrimsonText-Italic",
        italic: true,
        bold: false,
    },
    FontFile {
        data: include_bytes!("../../assets/fonts/CrimsonText-Bold.ttf"),
        base_name: "CrimsonText-Bold",
        italic: false,
        bold: true,
    },
    FontFile {
        data: include_bytes!("../../assets/fonts/CrimsonText-BoldItalic.ttf"),
        base_name: "CrimsonText-BoldItalic",
        italic: true,
        bold: true,
    },
];

const REGULAR: usize = 0;
const ITALIC: usize = 1;
const BOLD: usize = 2;

fn font_index(style: RunStyle) -> usize {
    match (style.bold, style.italic) {
        (false, false) => REGULAR,
        (false, true) => ITALIC,
        (true, false) => BOLD,
        (true, true) => 3,
    }
}

// ------------------------------------------------------------- Fuentes

struct Fonts {
    faces: Vec<Face<'static>>,
    /// Glifos usados por fuente (id → carácter), para anchos y `ToUnicode`.
    used: Vec<BTreeMap<u16, char>>,
    /// Caracteres sin glifo en la fuente (se pintan como «?»).
    missing: BTreeSet<char>,
}

impl Fonts {
    fn load() -> Result<Self, CompileError> {
        let faces = FONT_FILES
            .iter()
            .map(|f| {
                Face::parse(f.data, 0).map_err(|e| {
                    CompileError::Render(format!("fuente {} no válida: {e}", f.base_name))
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Self {
            used: vec![BTreeMap::new(); faces.len()],
            missing: BTreeSet::new(),
            faces,
        })
    }

    /// Glifo del carácter, si la fuente lo tiene (el espacio duro se pinta como espacio).
    fn lookup(&self, font: usize, c: char) -> Option<u16> {
        let c = if c == '\u{a0}' { ' ' } else { c };
        self.faces[font].glyph_index(c).map(|g| g.0)
    }

    /// Glifo para maquetar: el del carácter o, si falta, el de «?».
    fn glyph(&self, font: usize, c: char) -> u16 {
        self.lookup(font, c)
            .or_else(|| self.lookup(font, '?'))
            .unwrap_or(0)
    }

    /// Ancho del glifo en unidades de texto (1/1000 del cuerpo).
    fn advance(&self, font: usize, gid: u16) -> f32 {
        let face = &self.faces[font];
        let adv = face.glyph_hor_advance(GlyphId(gid)).unwrap_or(0);
        f32::from(adv) * 1000.0 / f32::from(face.units_per_em())
    }

    fn width(&self, font: usize, text: &str, size: f32) -> f32 {
        text.chars()
            .map(|c| self.advance(font, self.glyph(font, c)))
            .sum::<f32>()
            * size
            / 1000.0
    }

    /// Codifica el texto como ids de glifo (2 bytes, `Identity-H`) y los anota.
    fn encode(&mut self, font: usize, text: &str) -> Vec<u8> {
        let mut out = Vec::with_capacity(text.len() * 2);
        for c in text.chars() {
            // `ToUnicode` debe decir lo que se ve: un glifo de sustitución es «?».
            let (gid, shown) = match self.lookup(font, c) {
                Some(gid) => (gid, if c == '\u{a0}' { ' ' } else { c }),
                None => {
                    if !c.is_control() {
                        self.missing.insert(c);
                    }
                    (self.glyph(font, '?'), '?')
                }
            };
            self.used[font].entry(gid).or_insert(shown);
            out.extend_from_slice(&gid.to_be_bytes());
        }
        out
    }
}

// ----------------------------------------------------------- Maquetación

/// Lo que no cambia la fuente: rayas y altura del texto.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Deco {
    strike: bool,
    underline: bool,
    script: Script,
}

impl Deco {
    fn of(style: RunStyle) -> Self {
        Self {
            strike: style.strike,
            underline: style.underline,
            script: style.script,
        }
    }

    /// Cuerpo de letra: super y subíndices van más pequeños.
    fn size(self, base: f32) -> f32 {
        if self.script == Script::Normal {
            base
        } else {
            base * 0.65
        }
    }

    /// Desplazamiento de la línea base.
    fn rise(self, base: f32) -> f32 {
        match self.script {
            Script::Normal => 0.0,
            Script::Super => base * 0.33,
            Script::Sub => base * -0.12,
        }
    }
}

/// Texto colocado en una página (coordenadas PDF: origen abajo a la izquierda).
struct Placed {
    font: usize,
    size: f32,
    x: f32,
    y: f32,
    text: String,
    deco: Deco,
}

#[derive(Default)]
struct Page {
    items: Vec<Placed>,
}

/// Tramo de entrada: fuente, decoración y texto (`"\n"` = salto forzado).
#[derive(Clone, Copy)]
struct Span<'a> {
    font: usize,
    deco: Deco,
    text: &'a str,
}

fn span(font: usize, text: &str) -> Span<'_> {
    Span {
        font,
        deco: Deco::default(),
        text,
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Align {
    Left,
    Center,
    Justify,
}

struct ParaStyle {
    size: f32,
    line_height: f32,
    align: Align,
    first_indent: f32,
    left: f32,
    right: f32,
}

/// Trozo de palabra con un solo estilo.
struct Piece {
    font: usize,
    deco: Deco,
    text: String,
}

enum Token {
    Word(Vec<Piece>),
    Space,
    Newline,
}

struct Line {
    words: Vec<Vec<Piece>>,
    /// Termina en salto forzado o es la última del párrafo: no se justifica.
    last: bool,
}

struct Layout<'f> {
    fonts: &'f Fonts,
    width: f32,
    height: f32,
    margin: f32,
    body_size: f32,
    line_height: f32,
    pages: Vec<Page>,
    /// Línea superior del espacio libre en la página actual.
    y: f32,
}

impl<'f> Layout<'f> {
    fn top(&self) -> f32 {
        self.height - self.margin
    }

    fn content_width(&self) -> f32 {
        self.width - 2.0 * self.margin
    }

    fn page_is_empty(&self) -> bool {
        self.pages.last().map_or(true, |p| p.items.is_empty())
    }

    fn new_page(&mut self) {
        self.pages.push(Page::default());
        self.y = self.top();
    }

    /// Salto de página salvo que la actual esté vacía.
    fn page_break(&mut self) {
        if !self.page_is_empty() {
            self.new_page();
        }
    }

    fn ensure(&mut self, height: f32) {
        if self.y - height < self.margin && !self.page_is_empty() {
            self.new_page();
        }
    }

    /// Espacio vertical; al principio de una página no se acumula.
    fn space(&mut self, height: f32) {
        if self.page_is_empty() {
            return;
        }
        self.y -= height;
        if self.y < self.margin {
            self.new_page();
        }
    }

    fn tokenize(runs: &[Span<'_>]) -> Vec<Token> {
        let mut tokens = Vec::new();
        let mut word: Vec<Piece> = Vec::new();
        let flush = |word: &mut Vec<Piece>, tokens: &mut Vec<Token>| {
            if !word.is_empty() {
                tokens.push(Token::Word(std::mem::take(word)));
            }
        };
        for &Span { font, deco, text } in runs {
            if text == "\n" {
                flush(&mut word, &mut tokens);
                tokens.push(Token::Newline);
                continue;
            }
            for c in text.chars() {
                if c.is_whitespace() && c != '\u{a0}' {
                    flush(&mut word, &mut tokens);
                    if !matches!(tokens.last(), Some(Token::Space) | None) {
                        tokens.push(Token::Space);
                    }
                    continue;
                }
                match word.last_mut() {
                    Some(piece) if piece.font == font && piece.deco == deco => piece.text.push(c),
                    _ => word.push(Piece {
                        font,
                        deco,
                        text: c.to_string(),
                    }),
                }
            }
        }
        flush(&mut word, &mut tokens);
        tokens
    }

    fn word_width(&self, word: &[Piece], size: f32) -> f32 {
        word.iter()
            .map(|p| self.fonts.width(p.font, &p.text, p.deco.size(size)))
            .sum()
    }

    /// Parte una palabra que no cabe ni sola en una línea.
    fn split_word(&self, word: Vec<Piece>, size: f32, max: f32) -> Vec<Vec<Piece>> {
        let mut out = Vec::new();
        let mut current: Vec<Piece> = Vec::new();
        let mut width = 0.0;
        for piece in word {
            for c in piece.text.chars() {
                let w = self
                    .fonts
                    .width(piece.font, &c.to_string(), piece.deco.size(size));
                if width + w > max && !current.is_empty() {
                    out.push(std::mem::take(&mut current));
                    width = 0.0;
                }
                match current.last_mut() {
                    Some(p) if p.font == piece.font && p.deco == piece.deco => p.text.push(c),
                    _ => current.push(Piece {
                        font: piece.font,
                        deco: piece.deco,
                        text: c.to_string(),
                    }),
                }
                width += w;
            }
        }
        if !current.is_empty() {
            out.push(current);
        }
        out
    }

    fn break_lines(&self, runs: &[Span<'_>], style: &ParaStyle) -> Vec<Line> {
        let available = self.content_width() - style.left - style.right;
        let space = self.fonts.width(REGULAR, " ", style.size);
        let mut lines = Vec::new();
        let mut words: Vec<Vec<Piece>> = Vec::new();
        let mut width = 0.0;

        // Ancho útil de la línea en curso: la primera lleva la sangría.
        let line_max = |lines: &Vec<Line>| {
            available
                - if lines.is_empty() {
                    style.first_indent
                } else {
                    0.0
                }
        };
        for token in Self::tokenize(runs) {
            match token {
                Token::Space => {}
                Token::Newline => {
                    lines.push(Line {
                        words: std::mem::take(&mut words),
                        last: true,
                    });
                    width = 0.0;
                }
                Token::Word(word) => {
                    let w = self.word_width(&word, style.size);
                    if !words.is_empty() {
                        if width + space + w <= line_max(&lines) {
                            width += space + w;
                            words.push(word);
                            continue;
                        }
                        lines.push(Line {
                            words: std::mem::take(&mut words),
                            last: false,
                        });
                    }
                    // Línea vacía: la palabra entra entera o se parte en trozos
                    // que caben en cualquier línea (también en la primera).
                    let max = line_max(&lines);
                    if w <= max {
                        width = w;
                        words.push(word);
                    } else {
                        let mut chunks = self.split_word(word, style.size, max.min(available));
                        let tail = chunks.pop();
                        for chunk in chunks {
                            lines.push(Line {
                                words: vec![chunk],
                                last: false,
                            });
                        }
                        if let Some(tail) = tail {
                            width = self.word_width(&tail, style.size);
                            words.push(tail);
                        }
                    }
                }
            }
        }
        if !words.is_empty() || lines.is_empty() {
            lines.push(Line { words, last: true });
        } else if let Some(line) = lines.last_mut() {
            line.last = true;
        }
        lines
    }

    fn paragraph(&mut self, runs: &[Span<'_>], style: &ParaStyle) {
        let lines = self.break_lines(runs, style);
        let available = self.content_width() - style.left - style.right;
        let space = self.fonts.width(REGULAR, " ", style.size);

        for (i, line) in lines.into_iter().enumerate() {
            self.ensure(style.line_height);
            if self.pages.is_empty() {
                self.new_page();
            }
            let indent = if i == 0 { style.first_indent } else { 0.0 };
            let line_max = available - indent;
            let widths: Vec<f32> = line
                .words
                .iter()
                .map(|w| self.word_width(w, style.size))
                .collect();
            let natural =
                widths.iter().sum::<f32>() + space * line.words.len().saturating_sub(1) as f32;
            let mut x = self.margin + style.left + indent;
            let mut gap = space;
            match style.align {
                Align::Center => x += ((line_max - natural) / 2.0).max(0.0),
                Align::Justify if !line.last && line.words.len() > 1 => {
                    gap += (line_max - natural).max(0.0) / (line.words.len() - 1) as f32;
                }
                _ => {}
            }
            // Línea base centrada en la caja de la línea.
            let baseline = self.y - (style.line_height + style.size * 0.62) / 2.0;
            let page = self.pages.last_mut().expect("hay página");
            for (word, width) in line.words.into_iter().zip(widths) {
                let mut px = x;
                for piece in word {
                    let size = piece.deco.size(style.size);
                    let w = self.fonts.width(piece.font, &piece.text, size);
                    page.items.push(Placed {
                        font: piece.font,
                        size,
                        x: px,
                        y: baseline + piece.deco.rise(style.size),
                        text: piece.text,
                        deco: piece.deco,
                    });
                    px += w;
                }
                x += width + gap;
            }
            self.y -= style.line_height;
        }
    }

    fn text_height(&self, runs: &[Span<'_>], style: &ParaStyle) -> f32 {
        self.break_lines(runs, style).len() as f32 * style.line_height
    }

    fn body_style(&self, align: Align, first_indent: f32) -> ParaStyle {
        ParaStyle {
            size: self.body_size,
            line_height: self.line_height,
            align,
            first_indent,
            left: 0.0,
            right: 0.0,
        }
    }

    fn heading_style(&self, level: u8, align: Alignment) -> ParaStyle {
        let factor = match level {
            1 => 1.7,
            2 => 1.35,
            _ => 1.1,
        };
        let size = self.body_size * factor;
        ParaStyle {
            size,
            line_height: size * 1.3,
            align: match align {
                Alignment::Left => Align::Left,
                Alignment::Center => Align::Center,
            },
            first_indent: 0.0,
            left: 0.0,
            right: 0.0,
        }
    }

    /// Título que nunca queda solo al pie: reserva sitio para dos líneas más.
    fn heading(&mut self, text: &str, level: u8, align: Alignment) {
        let style = self.heading_style(level, align);
        let runs = [span(BOLD, text)];
        let before = if level == 1 {
            self.line_height * 3.0
        } else {
            self.line_height
        };
        let needed = self.text_height(&runs, &style) + 2.0 * self.line_height;
        if self.y - before - needed < self.margin {
            self.page_break();
        }
        if level == 1 && self.page_is_empty() {
            // Caída de capítulo: el título empieza más abajo en página nueva.
            if self.pages.is_empty() {
                self.new_page();
            }
            self.y -= self.line_height * 3.0;
        } else {
            self.space(before);
        }
        if self.pages.is_empty() {
            self.new_page();
        }
        self.paragraph(&runs, &style);
        self.space(self.line_height);
    }

    fn centered_line(&mut self, text: &str) {
        self.space(self.line_height * 0.5);
        let style = self.body_style(Align::Center, 0.0);
        self.paragraph(&[span(REGULAR, text)], &style);
        self.space(self.line_height * 0.5);
    }
}

fn styled_runs(runs: &[Run]) -> Vec<Span<'_>> {
    runs.iter()
        .map(|r| Span {
            font: font_index(r.style),
            deco: Deco::of(r.style),
            text: r.text.as_str(),
        })
        .collect()
}

/// En código, la sangría inicial se conserva con espacios duros (el
/// tokenizador no corta en ellos) y los tabuladores valen cuatro espacios.
fn code_line(text: &str) -> String {
    let rest = text.trim_start_matches([' ', '\t']);
    let lead = &text[..text.len() - rest.len()];
    let width: usize = lead.chars().map(|c| if c == '\t' { 4 } else { 1 }).sum();
    let mut out = "\u{a0}".repeat(width);
    out.push_str(&rest.replace('\t', "    "));
    out
}

fn layout_document(doc: &CompiledDocument, fonts: &Fonts) -> Vec<Page> {
    let s = &doc.settings;
    let (width, height) = s.page_size.points();
    let mut layout = Layout {
        fonts,
        width,
        height,
        margin: s.margin_mm * 72.0 / 25.4,
        body_size: s.font_size_pt,
        line_height: s.font_size_pt * s.line_spacing * 1.15,
        pages: Vec::new(),
        y: 0.0,
    };
    layout.new_page();
    let indent = if s.indent_paragraphs {
        s.font_size_pt * 1.5
    } else {
        0.0
    };
    let paragraph_gap = if s.indent_paragraphs {
        0.0
    } else {
        layout.line_height * 0.5
    };

    let title_page = s.title_page && (!s.title.is_empty() || !s.author.is_empty());
    if title_page {
        layout.y = height * 0.62;
        if !s.title.is_empty() {
            let size = s.font_size_pt * 2.2;
            let style = ParaStyle {
                size,
                line_height: size * 1.25,
                align: Align::Center,
                first_indent: 0.0,
                left: 0.0,
                right: 0.0,
            };
            layout.paragraph(&[span(BOLD, s.title.as_str())], &style);
            layout.y -= layout.line_height;
        }
        if !s.author.is_empty() {
            let size = s.font_size_pt * 1.3;
            let style = ParaStyle {
                size,
                line_height: size * 1.4,
                align: Align::Center,
                first_indent: 0.0,
                left: 0.0,
                right: 0.0,
            };
            layout.paragraph(&[span(ITALIC, s.author.as_str())], &style);
        }
        layout.new_page();
    }

    for (i, section) in doc.sections.iter().enumerate() {
        layout_section(&mut layout, section, i > 0, indent, paragraph_gap);
    }

    // Sin página final en blanco (p. ej. portada sin secciones detrás).
    while layout.pages.len() > 1 && layout.page_is_empty() {
        layout.pages.pop();
    }

    // Números de página centrados al pie. Como en el DOCX, la portada cuenta
    // como página 1 pero no muestra el número.
    let number_size = s.font_size_pt * 0.8;
    let first_numbered = usize::from(title_page);
    let y = layout.margin * 0.5;
    for (i, page) in layout.pages.iter_mut().enumerate().skip(first_numbered) {
        let text = (i + 1).to_string();
        let w = fonts.width(REGULAR, &text, number_size);
        page.items.push(Placed {
            font: REGULAR,
            size: number_size,
            x: (width - w) / 2.0,
            y,
            text,
            deco: Deco::default(),
        });
    }
    layout.pages
}

fn layout_section(
    layout: &mut Layout<'_>,
    section: &CompiledSection,
    has_previous: bool,
    indent: f32,
    paragraph_gap: f32,
) {
    if has_previous {
        match &section.break_before {
            Break::None => {}
            Break::BlankLine => layout.space(layout.line_height),
            Break::Separator(text) => layout.centered_line(text),
            Break::Page => layout.page_break(),
        }
    }
    let mut after_break = true;
    if let Some(heading) = &section.heading {
        layout.heading(&heading.text, heading.level, heading.align);
    }
    if let Some(synopsis) = &section.synopsis {
        let style = layout.body_style(Align::Left, 0.0);
        layout.paragraph(&[span(ITALIC, synopsis.as_str())], &style);
        layout.space(layout.line_height * 0.5);
    }

    let small = layout.line_height * 0.5;
    for block in parse_blocks(&section.body, section.heading_base) {
        let runs = styled_runs(&block.runs);
        match &block.kind {
            BlockKind::Paragraph => {
                let first = if after_break { 0.0 } else { indent };
                let style = layout.body_style(Align::Justify, first);
                layout.paragraph(&runs, &style);
                layout.space(paragraph_gap);
                after_break = false;
            }
            BlockKind::Heading(level) => {
                layout.heading(&block.plain_text(), *level, Alignment::Left);
                after_break = true;
            }
            BlockKind::Quote => {
                layout.space(small);
                let italic: Vec<Span<'_>> = block
                    .runs
                    .iter()
                    .map(|r| Span {
                        font: font_index(RunStyle {
                            italic: !r.style.italic,
                            ..r.style
                        }),
                        deco: Deco::of(r.style),
                        text: r.text.as_str(),
                    })
                    .collect();
                let mut style = layout.body_style(Align::Justify, 0.0);
                style.left = layout.body_size * 2.0;
                style.right = layout.body_size * 2.0;
                layout.paragraph(&italic, &style);
                layout.space(small);
                after_break = true;
            }
            BlockKind::ListItem { marker, level } => {
                let hanging = layout.body_size * 1.5;
                let mut style = layout.body_style(Align::Left, 0.0);
                style.left = hanging * f32::from(*level);
                let top = layout.y;
                let pages_before = layout.pages.len();
                layout.ensure(layout.line_height);
                let (marker_y, marker_page) = if layout.pages.len() == pages_before {
                    (top, layout.pages.len() - 1)
                } else {
                    (layout.y, layout.pages.len() - 1)
                };
                layout.paragraph(&runs, &style);
                if !marker.is_empty() {
                    let size = layout.body_size;
                    let baseline = marker_y - (layout.line_height + size * 0.62) / 2.0;
                    let x = layout.margin + style.left - hanging + size * 0.3;
                    layout.pages[marker_page].items.push(Placed {
                        font: REGULAR,
                        size,
                        x,
                        y: baseline,
                        text: marker.clone(),
                        deco: Deco::default(),
                    });
                }
                after_break = true;
            }
            BlockKind::Code => {
                let size = layout.body_size * 0.85;
                let style = ParaStyle {
                    size,
                    line_height: size * 1.3,
                    align: Align::Left,
                    first_indent: 0.0,
                    left: layout.body_size,
                    right: 0.0,
                };
                let text = code_line(&block.plain_text());
                layout.paragraph(&[span(REGULAR, &text)], &style);
                after_break = true;
            }
            BlockKind::Rule => {
                layout.centered_line("* * *");
                after_break = true;
            }
        }
    }
}

// --------------------------------------------------------------- Escritura

/// PDF y caracteres que la fuente incrustada no tiene (salen como «?»).
pub fn render_pdf(doc: &CompiledDocument) -> Result<(Vec<u8>, Vec<char>), CompileError> {
    let mut fonts = Fonts::load()?;
    let pages = layout_document(doc, &fonts);
    let (width, height) = doc.settings.page_size.points();

    let mut next_id = 1;
    let mut alloc = || {
        let id = Ref::new(next_id);
        next_id += 1;
        id
    };
    let catalog_id = alloc();
    let tree_id = alloc();
    let info_id = alloc();
    let font_names: Vec<String> = (0..FONT_FILES.len()).map(|i| format!("F{i}")).collect();

    // Contenidos primero: así se sabe qué glifos usa cada fuente.
    let mut pdf = Pdf::new();
    let mut page_ids = Vec::with_capacity(pages.len());
    let mut page_fonts: Vec<Vec<usize>> = Vec::with_capacity(pages.len());
    let mut contents: Vec<(Ref, Vec<u8>)> = Vec::with_capacity(pages.len());
    for page in &pages {
        let mut content = Content::new();
        content.set_fill_gray(0.1);
        content.begin_text();
        let mut current: Option<(usize, f32)> = None;
        let mut used = Vec::new();
        for item in &page.items {
            if current != Some((item.font, item.size)) {
                content.set_font(Name(font_names[item.font].as_bytes()), item.size);
                current = Some((item.font, item.size));
                if !used.contains(&item.font) {
                    used.push(item.font);
                }
            }
            content.set_text_matrix([1.0, 0.0, 0.0, 1.0, item.x, item.y]);
            let bytes = fonts.encode(item.font, &item.text);
            content.show(Str(&bytes));
        }
        content.end_text();
        // Tachados: una raya fina a media altura de la x.
        // Subrayados: la misma raya, bajo la línea base.
        for item in &page.items {
            let w = fonts.width(item.font, &item.text, item.size);
            for (on, rise) in [(item.deco.strike, 0.25), (item.deco.underline, -0.14)] {
                if on {
                    content
                        .rect(item.x, item.y + item.size * rise, w, item.size * 0.05)
                        .fill_nonzero();
                }
            }
        }
        page_ids.push(alloc());
        page_fonts.push(used);
        contents.push((alloc(), content.finish().to_vec()));
    }

    let font_ids: Vec<Option<Ref>> = fonts
        .used
        .iter()
        .map(|used| (!used.is_empty()).then(&mut alloc))
        .collect();

    pdf.catalog(catalog_id).pages(tree_id);
    pdf.pages(tree_id)
        .kids(page_ids.iter().copied())
        .count(i32::try_from(page_ids.len()).unwrap_or(i32::MAX));

    for ((page_id, used), (content_id, data)) in page_ids.iter().zip(&page_fonts).zip(&contents) {
        let mut page = pdf.page(*page_id);
        page.media_box(Rect::new(0.0, 0.0, width, height));
        page.parent(tree_id);
        page.contents(*content_id);
        {
            let mut resources = page.resources();
            let mut dict = resources.fonts();
            for &font in used {
                if let Some(id) = font_ids[font] {
                    dict.pair(Name(font_names[font].as_bytes()), id);
                }
            }
        }
        page.finish();
        pdf.stream(*content_id, data);
    }

    for (font, id) in font_ids.iter().enumerate() {
        let Some(type0_id) = *id else { continue };
        write_font(&mut pdf, &mut alloc, &fonts, font, type0_id);
    }

    let s = &doc.settings;
    let mut info = pdf.document_info(info_id);
    if !s.title.is_empty() {
        info.title(TextStr(&s.title));
    }
    if !s.author.is_empty() {
        info.author(TextStr(&s.author));
    }
    info.creator(TextStr("skakespeare"));
    info.finish();

    Ok((pdf.finish(), fonts.missing.into_iter().collect()))
}

fn write_font(
    pdf: &mut Pdf,
    alloc: &mut impl FnMut() -> Ref,
    fonts: &Fonts,
    font: usize,
    type0_id: Ref,
) {
    let file = &FONT_FILES[font];
    let face = &fonts.faces[font];
    let cid_id = alloc();
    let descriptor_id = alloc();
    let file_id = alloc();
    let cmap_id = alloc();
    let base = Name(file.base_name.as_bytes());
    let system_info = SystemInfo {
        registry: Str(b"Adobe"),
        ordering: Str(b"Identity"),
        supplement: 0,
    };

    pdf.type0_font(type0_id)
        .base_font(base)
        .encoding_predefined(Name(b"Identity-H"))
        .descendant_font(cid_id)
        .to_unicode(cmap_id);

    let mut cid = pdf.cid_font(cid_id);
    cid.subtype(CidFontType::Type2)
        .base_font(base)
        .system_info(system_info)
        .font_descriptor(descriptor_id)
        .default_width(0.0)
        .cid_to_gid_map_predefined(Name(b"Identity"));
    {
        let mut widths = cid.widths();
        for &gid in fonts.used[font].keys() {
            widths.consecutive(gid, [fonts.advance(font, gid)]);
        }
    }
    cid.finish();

    let scale = |v: i16| f32::from(v) * 1000.0 / f32::from(face.units_per_em());
    let bbox = face.global_bounding_box();
    let mut flags = FontFlags::SERIF | FontFlags::NON_SYMBOLIC;
    if file.italic {
        flags |= FontFlags::ITALIC;
    }
    pdf.font_descriptor(descriptor_id)
        .name(base)
        .flags(flags)
        .bbox(Rect::new(
            scale(bbox.x_min),
            scale(bbox.y_min),
            scale(bbox.x_max),
            scale(bbox.y_max),
        ))
        .italic_angle(face.italic_angle())
        .ascent(scale(face.ascender()))
        .descent(scale(face.descender()))
        .cap_height(scale(face.capital_height().unwrap_or(face.ascender())))
        .stem_v(if file.bold { 140.0 } else { 80.0 })
        .font_file2(file_id);

    pdf.stream(file_id, file.data).pair(
        Name(b"Length1"),
        i32::try_from(file.data.len()).unwrap_or(i32::MAX),
    );

    let mut cmap = UnicodeCmap::new(Name(b"Custom"), system_info);
    for (&gid, &c) in &fonts.used[font] {
        cmap.pair(gid, c);
    }
    pdf.stream(cmap_id, &cmap.finish());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exporter::markdown::tests::sample_doc;

    #[test]
    fn writes_a_pdf_with_title_page_and_page_breaks() {
        let (bytes, missing) = render_pdf(&sample_doc()).unwrap();
        assert!(missing.is_empty());
        let text = String::from_utf8_lossy(&bytes);
        assert!(bytes.starts_with(b"%PDF-"));
        assert!(text.trim_end().ends_with("%%EOF"));
        // Portada + capítulo 1 + capítulo 2 (salto de página).
        assert!(
            text.contains("/Count 3"),
            "{}",
            &text[..200.min(text.len())]
        );
        assert!(text.contains("/BaseFont /CrimsonText-Regular"));
        assert!(text.contains("/BaseFont /CrimsonText-Bold"));
        assert!(text.contains("/Identity-H"));
        assert!(text.contains("/ToUnicode"));
    }

    #[test]
    fn long_text_flows_onto_more_pages_and_wraps_long_words() {
        let mut doc = sample_doc();
        doc.settings.title_page = false;
        let paragraph = "Palabra ".repeat(120);
        let long = format!(
            "{}\n\n{}",
            "x".repeat(400),
            vec![paragraph; 20].join("\n\n")
        );
        doc.sections.truncate(1);
        doc.sections[0].body = long;
        let fonts = Fonts::load().unwrap();
        let pages = layout_document(&doc, &fonts);
        assert!(pages.len() > 3, "{} páginas", pages.len());
        let right_edge = 595.28 - 25.0 * 72.0 / 25.4 + 0.5;
        for page in &pages {
            for item in &page.items {
                let end = item.x + fonts.width(item.font, &item.text, item.size);
                assert!(
                    end <= right_edge,
                    "«{}» se sale del margen ({end})",
                    item.text
                );
                assert!(item.y > 0.0);
            }
        }
    }

    #[test]
    fn missing_glyphs_are_reported_and_copy_as_question_marks() {
        let mut doc = sample_doc();
        doc.sections[1].body =
            "Máscaras 🎭 y ~~tachado~~ <u>raya</u> m<sup>2</sup>.\n\n```\n\tsangría\n```".into();
        let (bytes, missing) = render_pdf(&doc).unwrap();
        assert_eq!(missing, ['🎭']);
        // El glifo de sustitución se copia como «?» (U+003F), no como el emoji.
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains("<D83C"), "ToUnicode no debe mapear al emoji");

        let fonts = Fonts::load().unwrap();
        let pages = layout_document(&doc, &fonts);
        let items: Vec<&Placed> = pages.iter().flat_map(|p| &p.items).collect();
        assert!(items.iter().any(|i| i.deco.strike && i.text == "tachado"));
        assert!(items.iter().any(|i| i.deco.underline && i.text == "raya"));
        let base = items.iter().find(|i| i.text == "m").unwrap();
        let sup = items
            .iter()
            .find(|i| i.text == "2" && i.deco.script == Script::Super);
        assert!(sup.is_some_and(|s| s.y > base.y && s.size < base.size));
        let code = items.iter().find(|i| i.text.ends_with("sangría")).unwrap();
        assert!(
            code.text.starts_with("\u{a0}\u{a0}\u{a0}\u{a0}"),
            "{:?}",
            code.text
        );
    }

    #[test]
    fn indented_first_word_never_crosses_the_margin_and_numbers_match_docx() {
        let mut doc = sample_doc();
        doc.sections[1].body = format!("Primero.\n\n{}", "m".repeat(78));
        let fonts = Fonts::load().unwrap();
        let pages = layout_document(&doc, &fonts);
        let right_edge = 595.28 - 25.0 * 72.0 / 25.4 + 0.01;
        for item in pages.iter().flat_map(|p| &p.items) {
            let end = item.x + fonts.width(item.font, &item.text, item.size);
            assert!(end <= right_edge, "«{}» se sale ({end})", item.text);
        }
        // Portada sin número; la siguiente es la 2, como en Word.
        assert!(!pages[0].items.iter().any(|i| i.text == "1"));
        assert!(pages[1].items.iter().any(|i| i.text == "2"));
    }

    #[test]
    fn title_page_alone_does_not_leave_a_blank_page() {
        let mut doc = sample_doc();
        doc.sections.clear();
        let fonts = Fonts::load().unwrap();
        assert_eq!(layout_document(&doc, &fonts).len(), 1);
    }

    #[test]
    fn spanish_glyphs_exist_in_the_embedded_fonts() {
        let fonts = Fonts::load().unwrap();
        let question = fonts.glyph(REGULAR, '?');
        for c in "áéíóúüñÁÉÍÓÚÜÑ¿¡«»—–“”‘’…".chars() {
            for font in 0..FONT_FILES.len() {
                assert_ne!(
                    fonts.glyph(font, c),
                    question,
                    "falta «{c}» en la fuente {font}"
                );
            }
        }
    }
}
