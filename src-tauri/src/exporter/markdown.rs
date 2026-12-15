//! Exportador a Markdown: frontmatter YAML (título y autor, compatible con
//! Pandoc), encabezados `#` y el texto de cada documento tal cual.

use pulldown_cmark::{Event, Parser, Tag};

use super::blocks::{heading_number, markdown_options};
use super::layout::{Break, CompiledDocument};

/// Marcador de salto de página: Markdown no tiene uno; este `div` lo respetan
/// los conversores basados en HTML y es invisible en el resto.
const PAGE_BREAK: &str = "<div style=\"page-break-after: always;\"></div>";

pub fn render_markdown(doc: &CompiledDocument) -> String {
    let settings = &doc.settings;
    let mut out = String::new();
    if !settings.title.is_empty() || !settings.author.is_empty() {
        out.push_str("---\n");
        if !settings.title.is_empty() {
            out.push_str(&format!("title: {}\n", yaml_string(&settings.title)));
        }
        if !settings.author.is_empty() {
            out.push_str(&format!("author: {}\n", yaml_string(&settings.author)));
        }
        out.push_str("---\n\n");
    }

    for (i, section) in doc.sections.iter().enumerate() {
        if i > 0 {
            match &section.break_before {
                Break::None => {}
                Break::BlankLine => out.push_str("&nbsp;\n\n"),
                Break::Separator(text) => {
                    out.push_str(text);
                    out.push_str("\n\n");
                }
                Break::Page => {
                    out.push_str(PAGE_BREAK);
                    out.push_str("\n\n");
                }
            }
        }
        if let Some(heading) = &section.heading {
            out.push_str(&"#".repeat(usize::from(heading.level)));
            out.push(' ');
            out.push_str(&escape_inline(&heading.text));
            out.push_str("\n\n");
        }
        if let Some(synopsis) = &section.synopsis {
            out.push_str(&format!("*{}*\n\n", escape_inline(synopsis)));
        }
        if !section.body.is_empty() {
            out.push_str(&shift_headings(&section.body, section.heading_base));
            out.push_str("\n\n");
        }
    }
    let trimmed = out.trim_end().len();
    out.truncate(trimmed);
    out.push('\n');
    out
}

/// Desplaza los títulos `#` del texto bajo el de la sección (como en HTML,
/// DOCX y PDF) sin reescribir el resto del Markdown. Los subrayados (setext)
/// y los que están dentro de citas se dejan como están.
fn shift_headings(body: &str, base: u8) -> String {
    if base == 0 {
        return body.to_string();
    }
    let mut inserts = Vec::new();
    for (event, range) in Parser::new_ext(body, markdown_options()).into_offset_iter() {
        if let Event::Start(Tag::Heading { level, .. }) = event {
            let slice = &body[range.clone()];
            let lead = slice.len() - slice.trim_start_matches(' ').len();
            if slice[lead..].starts_with('#') {
                let n = heading_number(level);
                inserts.push((range.start + lead, (n + base).min(6) - n));
            }
        }
    }
    let mut out = String::with_capacity(body.len() + inserts.len() * 6);
    let mut last = 0;
    for (pos, extra) in inserts {
        out.push_str(&body[last..pos]);
        out.push_str(&"#".repeat(usize::from(extra)));
        last = pos;
    }
    out.push_str(&body[last..]);
    out
}

/// Un string JSON es un escalar YAML válido (escapa comillas y `:`).
fn yaml_string(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into())
}

/// Escapa lo que cambiaría el sentido de un texto en línea (títulos, sinopsis).
fn escape_inline(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '\\' | '`' | '*' | '_' | '[' | ']' | '#' | '<' | '>') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::exporter::config::{Alignment, CompileConfig};
    use crate::exporter::layout::{CompiledHeading, CompiledSection};

    pub(crate) fn sample_doc() -> CompiledDocument {
        let mut settings = CompileConfig::defaults("La novela: \"uno\"").document;
        settings.author = "Ana".into();
        let section = |id: &str, brk, heading: Option<&str>, body: &str| CompiledSection {
            node_id: id.into(),
            layout_id: "x".into(),
            break_before: brk,
            heading: heading.map(|t| CompiledHeading {
                text: t.into(),
                level: 1,
                align: Alignment::Center,
            }),
            synopsis: None,
            body: body.into(),
            heading_base: 1,
        };
        CompiledDocument {
            settings,
            sections: vec![
                section("c1", Break::None, Some("Capítulo 1: #raro"), ""),
                section("a", Break::None, None, "Érase *una* vez."),
                section("b", Break::Separator("* * *".into()), None, "Otra escena."),
                section("c2", Break::Page, Some("Capítulo 2"), "Fin."),
            ],
        }
    }

    #[test]
    fn body_headings_shift_below_the_section() {
        assert_eq!(
            shift_headings(
                "# Uno\n\nTexto # no\n\n  ## Dos\n\n```\n# código\n```\n\n###### Seis",
                1
            ),
            "## Uno\n\nTexto # no\n\n  ### Dos\n\n```\n# código\n```\n\n###### Seis"
        );
        assert_eq!(shift_headings("# Uno", 0), "# Uno");
    }

    #[test]
    fn renders_frontmatter_headings_separators_and_page_breaks() {
        let md = render_markdown(&sample_doc());
        assert_eq!(
            md,
            "---\ntitle: \"La novela: \\\"uno\\\"\"\nauthor: \"Ana\"\n---\n\n\
             # Capítulo 1: \\#raro\n\n\
             Érase *una* vez.\n\n\
             * * *\n\n\
             Otra escena.\n\n\
             <div style=\"page-break-after: always;\"></div>\n\n\
             # Capítulo 2\n\n\
             Fin.\n"
        );
    }
}
