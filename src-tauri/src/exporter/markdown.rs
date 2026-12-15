//! Exportador a Markdown: frontmatter YAML (título y autor, compatible con
//! Pandoc), encabezados `#` y el texto de cada documento tal cual.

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
            out.push_str(&section.body);
            out.push_str("\n\n");
        }
    }
    let trimmed = out.trim_end().len();
    out.truncate(trimmed);
    out.push('\n');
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
