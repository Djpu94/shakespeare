//! Aplicación de los *Section Layouts*: convierte el plan y el texto de cada
//! documento en un `CompiledDocument` neutro (encabezados ya numerados,
//! separadores y saltos de página decididos) que luego pinta cada exportador.

use std::collections::HashMap;

use super::config::{Alignment, CompileConfig, DocumentSettings, SectionType, Separator, TextCase};
use super::numbering::format_number;
use super::resolve::PlanEntry;
use crate::domain::annotations::strip_comments;

/// Qué va antes de una sección.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Break {
    None,
    BlankLine,
    /// Separador de texto centrado, p. ej. `* * *`.
    Separator(String),
    Page,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompiledHeading {
    pub text: String,
    pub level: u8,
    pub align: Alignment,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompiledSection {
    pub node_id: String,
    pub layout_id: String,
    pub break_before: Break,
    pub heading: Option<CompiledHeading>,
    pub synopsis: Option<String>,
    /// Markdown del documento (sin frontmatter), recortado.
    pub body: String,
    /// Nivel del encabezado de la sección: los `#` del texto se desplazan por debajo.
    pub heading_base: u8,
}

/// Manuscrito listo para pintar, independiente del formato.
#[derive(Debug, Clone, PartialEq)]
pub struct CompiledDocument {
    pub settings: DocumentSettings,
    pub sections: Vec<CompiledSection>,
}

/// `bodies`: texto de los documentos incluidos con texto (los que faltan se
/// tratan como vacíos).
pub fn apply_layouts(
    config: &CompileConfig,
    plan: &[PlanEntry],
    bodies: &HashMap<String, String>,
) -> CompiledDocument {
    let mut sections: Vec<CompiledSection> = Vec::new();
    let mut counters: HashMap<(&str, Option<&str>), u32> = HashMap::new();
    let mut previous_layout: Option<&str> = None;
    let mut pending_page = false;

    for entry in plan.iter().filter(|e| e.included) {
        let layout = config.layout(SectionType::of(entry.kind));

        // La numeración cuenta todas las secciones del layout, se vean o no.
        let scope = layout
            .restart_numbering
            .then_some(entry.parent_id.as_deref())
            .flatten();
        let counter = counters.entry((layout.id.as_str(), scope)).or_insert(0);
        *counter += 1;
        let number = *counter;

        let heading = layout.show_title.then(|| CompiledHeading {
            text: render_title(
                &layout.title_template,
                &format_number(number, layout.numbering),
                &entry.title,
                layout.title_case,
            ),
            level: layout.heading_level,
            align: layout.title_align,
        });
        // Una sola línea: los saltos de la sinopsis romperían el énfasis en
        // Markdown y en DOCX saldrían como espacios dobles.
        let synopsis = (layout.include_synopsis && entry.with_text)
            .then(|| {
                entry
                    .synopsis
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .filter(|s| !s.is_empty());
        let body = if layout.include_text && entry.with_text {
            bodies
                .get(&entry.node_id)
                .map(|b| strip_comments(b).trim().to_string())
                .unwrap_or_default()
        } else {
            String::new()
        };

        pending_page |= layout.page_break_before;
        let visible = heading.is_some() || synopsis.is_some() || !body.is_empty();
        if !visible {
            // Transparente: no rompe la cadena de separadores (p. ej. capítulos
            // sin título entre escenas), pero sí puede dejar pendiente un salto.
            continue;
        }

        let break_before = if sections.is_empty() {
            Break::None
        } else if pending_page {
            Break::Page
        } else if previous_layout == Some(layout.id.as_str()) {
            match &layout.separator {
                Separator::None => Break::None,
                Separator::BlankLine => Break::BlankLine,
                Separator::Text { text } => Break::Separator(text.clone()),
                Separator::PageBreak => Break::Page,
            }
        } else {
            Break::None
        };
        pending_page = false;
        previous_layout = Some(layout.id.as_str());

        sections.push(CompiledSection {
            node_id: entry.node_id.clone(),
            layout_id: layout.id.clone(),
            break_before,
            heading,
            synopsis,
            body,
            // Sin título visible, los `#` del texto cuelgan del nivel superior
            // (en una escena sin título, `#` pasa a H2 bajo el capítulo H1).
            heading_base: if layout.show_title {
                layout.heading_level
            } else {
                layout.heading_level - 1
            },
        });
    }

    CompiledDocument {
        settings: config.document.clone(),
        sections,
    }
}

/// Sustituye `{n}` y `{title}` y limpia lo que deja un número vacío
/// (`"Capítulo : Título"` → `"Capítulo: Título"`).
fn render_title(template: &str, number: &str, title: &str, case: TextCase) -> String {
    let filled = template.replace("{n}", number).replace("{title}", title);
    let mut text = filled.split_whitespace().collect::<Vec<_>>().join(" ");
    for punct in [" :", " .", " ,"] {
        text = text.replace(punct, &punct[1..]);
    }
    let text = text
        .trim_matches(|c: char| c.is_whitespace() || c == ':' || c == '-' || c == '—')
        .to_string();
    let text = if text.is_empty() {
        title.to_string()
    } else {
        text
    };
    match case {
        TextCase::AsIs => text,
        TextCase::Upper => text.to_uppercase(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exporter::config::{CompileFilter, NumberStyle};
    use crate::exporter::resolve::tests::sample_tree;
    use crate::exporter::resolve::{resolve_plan, ResolvedScope};

    fn bodies() -> HashMap<String, String> {
        [
            ("cap1", ""),
            ("a", "Texto A."),
            ("b", "\nTexto B.\n"),
            ("cap2", "Intro del capítulo 2."),
            ("c", "Texto C."),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
    }

    fn compile(config: &CompileConfig) -> CompiledDocument {
        let plan = resolve_plan(
            &sample_tree(),
            &ResolvedScope::Manuscript,
            &CompileFilter::default(),
        )
        .unwrap();
        apply_layouts(config, &plan, &bodies())
    }

    #[test]
    fn default_layouts_number_chapters_and_separate_scenes() {
        let mut config = CompileConfig::defaults("Novela");
        config.assignments.chapter = "numbered".into();
        let doc = compile(&config.normalized().unwrap());
        let summary: Vec<_> = doc
            .sections
            .iter()
            .map(|s| {
                (
                    s.node_id.as_str(),
                    s.heading.as_ref().map(|h| h.text.as_str()),
                    s.break_before.clone(),
                )
            })
            .collect();
        assert_eq!(
            summary,
            [
                ("cap1", Some("Capítulo 1: CAP1"), Break::None),
                ("a", None, Break::None),
                ("b", None, Break::Separator("* * *".into())),
                ("cap2", Some("Capítulo 2: CAP2"), Break::Page),
                ("c", None, Break::None),
            ]
        );
        assert_eq!(doc.sections[2].body, "Texto B.");
    }

    #[test]
    fn invisible_chapters_keep_the_scene_separator_chain() {
        let mut config = CompileConfig::defaults("Novela");
        let chapter = config
            .layouts
            .iter_mut()
            .find(|l| l.id == "chapter")
            .unwrap();
        chapter.show_title = false;
        chapter.include_text = false;
        chapter.page_break_before = false;
        let doc = compile(&config.normalized().unwrap());
        let ids: Vec<_> = doc.sections.iter().map(|s| s.node_id.as_str()).collect();
        assert_eq!(ids, ["a", "b", "c"]);
        assert_eq!(
            doc.sections[2].break_before,
            Break::Separator("* * *".into())
        );
    }

    #[test]
    fn numbering_restarts_per_parent_and_supports_words() {
        let mut config = CompileConfig::defaults("Novela");
        let scene = config.layouts.iter_mut().find(|l| l.id == "scene").unwrap();
        scene.show_title = true;
        scene.title_template = "Escena {n}".into();
        scene.numbering = NumberStyle::WordsCapitalized;
        scene.restart_numbering = true;
        scene.title_case = TextCase::Upper;
        let doc = compile(&config.normalized().unwrap());
        let titles: Vec<_> = doc
            .sections
            .iter()
            .filter(|s| s.layout_id == "scene")
            .map(|s| s.heading.as_ref().unwrap().text.as_str())
            .collect();
        assert_eq!(titles, ["ESCENA UNO", "ESCENA DOS", "ESCENA UNO"]);
    }

    #[test]
    fn synopsis_is_one_line_and_hidden_titles_lift_body_headings() {
        let mut config = CompileConfig::defaults("Novela");
        for layout in &mut config.layouts {
            layout.include_synopsis = true;
        }
        let config = config.normalized().unwrap();
        let mut tree = sample_tree();
        tree.require_mut("a").unwrap().synopsis = "Dos\n\nlíneas  aquí".into();
        let plan =
            resolve_plan(&tree, &ResolvedScope::Manuscript, &CompileFilter::default()).unwrap();
        let doc = apply_layouts(&config, &plan, &bodies());
        let scene = doc.sections.iter().find(|s| s.node_id == "a").unwrap();
        assert_eq!(scene.synopsis.as_deref(), Some("Dos líneas aquí"));
        // Escena sin título (nivel 2): su `#` cuelga del capítulo (H1) → H2.
        assert_eq!(scene.heading_base, 1);
        let chapter = doc.sections.iter().find(|s| s.node_id == "cap1").unwrap();
        assert_eq!(chapter.heading_base, 1);
    }

    #[test]
    fn default_chapter_layout_does_not_repeat_the_number() {
        let doc = compile(&CompileConfig::defaults("Novela").normalized().unwrap());
        assert_eq!(doc.sections[0].heading.as_ref().unwrap().text, "CAP1");
    }

    #[test]
    fn empty_numbers_leave_clean_titles() {
        assert_eq!(
            render_title("Capítulo {n}: {title}", "", "El viaje", TextCase::AsIs),
            "Capítulo: El viaje"
        );
        assert_eq!(render_title("{n}", "", "Solo", TextCase::AsIs), "Solo");
    }
}
