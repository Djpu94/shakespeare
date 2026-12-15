//! Configuración de una compilación: qué se compila (alcance y filtros), cómo
//! se formatea cada tipo de sección (*Section Layouts*) y el aspecto del
//! documento final. Viaja tal cual desde el frontend (`CompileConfig` en
//! `src/types/backend.ts`) y se valida y normaliza antes de usarse.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::error::CompileError;
use crate::domain::binder::BinderNodeKind;

const MAX_LAYOUTS: usize = 32;
const MAX_LAYOUT_NAME_CHARS: usize = 60;
const MAX_TEMPLATE_CHARS: usize = 200;
const MAX_SEPARATOR_CHARS: usize = 100;
const MAX_META_CHARS: usize = 300;

/// Formato de salida.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportFormat {
    Markdown,
    Html,
    Docx,
    Pdf,
}

impl ExportFormat {
    /// Extensión canónica (sin punto).
    pub fn extension(self) -> &'static str {
        match self {
            Self::Markdown => "md",
            Self::Html => "html",
            Self::Docx => "docx",
            Self::Pdf => "pdf",
        }
    }

    /// Extensiones aceptadas para el archivo de salida (en minúsculas).
    pub fn accepted_extensions(self) -> &'static [&'static str] {
        match self {
            Self::Markdown => &["md", "markdown"],
            Self::Html => &["html", "htm"],
            Self::Docx => &["docx"],
            Self::Pdf => &["pdf"],
        }
    }

    /// `false` si este binario se compiló sin la *feature* de Cargo del formato.
    pub fn is_available(self) -> bool {
        match self {
            Self::Markdown | Self::Html => true,
            Self::Docx => cfg!(feature = "export-docx"),
            Self::Pdf => cfg!(feature = "export-pdf"),
        }
    }
}

/// Qué parte del binder se compila.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CompileScope {
    /// Todo lo que cuelga de la carpeta Manuscrito (la carpeta en sí no se emite).
    Manuscript,
    /// Una carpeta o documento y todo lo que contiene (el nodo sí se emite).
    Folder { node_id: String },
    /// Los documentos de una colección, en su orden y sin sus descendientes.
    Collection { collection_id: String },
}

/// Filtros por metadatos. Un nodo excluido por `includeInCompile` arrastra a
/// todo su subárbol; uno que no pasa el filtro de estado solo pierde su texto
/// y su título si ninguno de sus descendientes se compila.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileFilter {
    #[serde(default = "default_true")]
    pub respect_include_in_compile: bool,
    /// Estados admitidos (ids de la taxonomía). Vacío = cualquier estado.
    #[serde(default)]
    pub status_ids: Vec<String>,
    /// Con `status_ids` no vacío, si también entran los nodos sin estado.
    #[serde(default)]
    pub include_without_status: bool,
}

impl Default for CompileFilter {
    fn default() -> Self {
        Self {
            respect_include_in_compile: true,
            status_ids: Vec::new(),
            include_without_status: false,
        }
    }
}

/// Tipo de sección: decide qué *Section Layout* se aplica a cada nodo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SectionType {
    Folder,
    Chapter,
    Scene,
    /// Notas, personajes y lugares (cuando el alcance los incluye).
    Text,
}

impl SectionType {
    pub fn of(kind: BinderNodeKind) -> Self {
        match kind {
            BinderNodeKind::Folder => Self::Folder,
            BinderNodeKind::Chapter => Self::Chapter,
            BinderNodeKind::Scene => Self::Scene,
            BinderNodeKind::Character | BinderNodeKind::Location | BinderNodeKind::Note => {
                Self::Text
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NumberStyle {
    /// Sin número: `{n}` queda vacío.
    None,
    /// 1, 2, 3…
    Arabic,
    /// I, II, III…
    RomanUpper,
    /// i, ii, iii…
    RomanLower,
    /// uno, dos, tres…
    WordsLower,
    /// Uno, Dos, Tres…
    WordsCapitalized,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TextCase {
    AsIs,
    Upper,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Alignment {
    Left,
    Center,
}

/// Qué se inserta entre dos secciones consecutivas con el mismo layout
/// (p. ej. entre escenas). Entre secciones de layouts distintos manda el
/// encabezado o el salto de página de la siguiente.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Separator {
    None,
    BlankLine,
    Text { text: String },
    PageBreak,
}

/// Cómo se formatea un tipo de sección.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionLayout {
    pub id: String,
    pub name: String,
    pub show_title: bool,
    /// Plantilla del encabezado: `{n}` = número de sección, `{title}` = título
    /// del nodo. Ej.: `"Capítulo {n}: {title}"`.
    pub title_template: String,
    pub numbering: NumberStyle,
    /// Reinicia la numeración en cada carpeta contenedora (p. ej. escenas por capítulo).
    #[serde(default)]
    pub restart_numbering: bool,
    pub title_case: TextCase,
    pub title_align: Alignment,
    /// Nivel de encabezado (1–6). Los títulos dentro del texto se desplazan por debajo.
    pub heading_level: u8,
    #[serde(default)]
    pub include_synopsis: bool,
    pub include_text: bool,
    pub page_break_before: bool,
    pub separator: Separator,
}

/// Layout de cada tipo de sección (ids de `CompileConfig::layouts`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutAssignments {
    pub folder: String,
    pub chapter: String,
    pub scene: String,
    pub text: String,
}

impl LayoutAssignments {
    pub fn get(&self, section: SectionType) -> &str {
        match section {
            SectionType::Folder => &self.folder,
            SectionType::Chapter => &self.chapter,
            SectionType::Scene => &self.scene,
            SectionType::Text => &self.text,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PageSize {
    A4,
    A5,
    Letter,
}

impl PageSize {
    /// Ancho y alto en puntos tipográficos (1/72").
    #[cfg_attr(
        not(any(feature = "export-docx", feature = "export-pdf")),
        allow(dead_code)
    )]
    pub fn points(self) -> (f32, f32) {
        match self {
            Self::A4 => (595.28, 841.89),
            Self::A5 => (419.53, 595.28),
            Self::Letter => (612.0, 792.0),
        }
    }
}

/// Portada y aspecto del documento (HTML, DOCX y PDF; Markdown solo usa título y autor).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSettings {
    pub title: String,
    #[serde(default)]
    pub author: String,
    pub title_page: bool,
    pub page_size: PageSize,
    /// Cuerpo de letra en puntos (8–24).
    pub font_size_pt: f32,
    /// Interlineado como múltiplo del cuerpo (1–3).
    pub line_spacing: f32,
    /// Márgenes de página en milímetros (10–50).
    pub margin_mm: f32,
    /// Sangría de primera línea (estilo novela) salvo tras un título o separador.
    pub indent_paragraphs: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileConfig {
    pub format: ExportFormat,
    pub scope: CompileScope,
    #[serde(default)]
    pub filter: CompileFilter,
    pub layouts: Vec<SectionLayout>,
    pub assignments: LayoutAssignments,
    pub document: DocumentSettings,
}

fn default_true() -> bool {
    true
}

fn invalid(message: impl Into<String>) -> CompileError {
    CompileError::InvalidConfig(message.into())
}

fn single_line(text: &str) -> String {
    text.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .trim()
        .to_string()
}

fn check_len(text: &str, max: usize, what: &str) -> Result<(), CompileError> {
    if text.chars().count() > max {
        return Err(invalid(format!("{what} supera los {max} caracteres")));
    }
    Ok(())
}

impl CompileConfig {
    /// Configuración inicial: capítulos con salto de página y número, escenas
    /// sin título separadas por `* * *`.
    pub fn defaults(title: &str) -> Self {
        let layout = |id: &str, name: &str| SectionLayout {
            id: id.into(),
            name: name.into(),
            show_title: true,
            title_template: "{title}".into(),
            numbering: NumberStyle::None,
            restart_numbering: false,
            title_case: TextCase::AsIs,
            title_align: Alignment::Center,
            heading_level: 1,
            include_synopsis: false,
            include_text: true,
            page_break_before: false,
            separator: Separator::None,
        };
        let chapter = SectionLayout {
            title_template: "Capítulo {n}: {title}".into(),
            numbering: NumberStyle::Arabic,
            page_break_before: true,
            ..layout("chapter", "Capítulo numerado")
        };
        let part = SectionLayout {
            title_template: "Parte {n}: {title}".into(),
            numbering: NumberStyle::RomanUpper,
            page_break_before: true,
            ..layout("part", "Parte")
        };
        let scene = SectionLayout {
            show_title: false,
            heading_level: 2,
            separator: Separator::Text {
                text: "* * *".into(),
            },
            ..layout("scene", "Escena con separador")
        };
        let titled = SectionLayout {
            heading_level: 2,
            title_align: Alignment::Left,
            separator: Separator::BlankLine,
            ..layout("titled", "Sección con título")
        };
        let plain = SectionLayout {
            show_title: false,
            heading_level: 2,
            separator: Separator::BlankLine,
            ..layout("plain", "Solo texto")
        };
        Self {
            format: ExportFormat::Docx,
            scope: CompileScope::Manuscript,
            filter: CompileFilter::default(),
            layouts: vec![chapter, part, scene, titled, plain],
            assignments: LayoutAssignments {
                folder: "chapter".into(),
                chapter: "chapter".into(),
                scene: "scene".into(),
                text: "titled".into(),
            },
            document: DocumentSettings {
                title: title.to_string(),
                author: String::new(),
                title_page: true,
                page_size: PageSize::A4,
                font_size_pt: 12.0,
                line_spacing: 1.5,
                margin_mm: 25.0,
                indent_paragraphs: true,
            },
        }
    }

    /// Comprueba la configuración y la deja en rangos razonables (recorta
    /// textos, acota tamaños). Lo que no tiene arreglo es un error.
    pub fn normalized(mut self) -> Result<Self, CompileError> {
        if self.layouts.is_empty() {
            return Err(invalid("hace falta al menos un layout de sección"));
        }
        if self.layouts.len() > MAX_LAYOUTS {
            return Err(invalid(format!(
                "como mucho {MAX_LAYOUTS} layouts de sección"
            )));
        }
        let mut ids = HashSet::new();
        for layout in &mut self.layouts {
            layout.id = layout.id.trim().to_string();
            if layout.id.is_empty() || !ids.insert(layout.id.clone()) {
                return Err(invalid(format!(
                    "id de layout vacío o repetido: «{}»",
                    layout.id
                )));
            }
            layout.name = single_line(&layout.name);
            check_len(&layout.name, MAX_LAYOUT_NAME_CHARS, "el nombre del layout")?;
            layout.title_template = single_line(&layout.title_template);
            check_len(
                &layout.title_template,
                MAX_TEMPLATE_CHARS,
                "la plantilla del título",
            )?;
            if layout.title_template.is_empty() {
                layout.title_template = "{title}".into();
            }
            layout.heading_level = layout.heading_level.clamp(1, 6);
            if let Separator::Text { text } = &mut layout.separator {
                *text = single_line(text);
                check_len(text, MAX_SEPARATOR_CHARS, "el separador")?;
                if text.is_empty() {
                    layout.separator = Separator::BlankLine;
                }
            }
        }
        for section in [
            SectionType::Folder,
            SectionType::Chapter,
            SectionType::Scene,
            SectionType::Text,
        ] {
            let id = self.assignments.get(section);
            if !ids.contains(id) {
                return Err(invalid(format!("el layout «{id}» asignado no existe")));
            }
        }

        let doc = &mut self.document;
        doc.title = single_line(&doc.title);
        doc.author = single_line(&doc.author);
        check_len(&doc.title, MAX_META_CHARS, "el título")?;
        check_len(&doc.author, MAX_META_CHARS, "el autor")?;
        doc.font_size_pt = finite_or(doc.font_size_pt, 12.0).clamp(8.0, 24.0);
        doc.line_spacing = finite_or(doc.line_spacing, 1.5).clamp(1.0, 3.0);
        doc.margin_mm = finite_or(doc.margin_mm, 25.0).clamp(10.0, 50.0);

        let mut seen = HashSet::new();
        self.filter.status_ids.retain(|id| seen.insert(id.clone()));
        Ok(self)
    }

    pub fn layout(&self, section: SectionType) -> &SectionLayout {
        let id = self.assignments.get(section);
        // `normalized` garantiza que existe; el primero es un respaldo seguro.
        self.layouts
            .iter()
            .find(|l| l.id == id)
            .unwrap_or(&self.layouts[0])
    }
}

fn finite_or(value: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value
    } else {
        fallback
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_valid_and_round_trip_as_camel_case_json() {
        let config = CompileConfig::defaults("Novela").normalized().unwrap();
        let json = serde_json::to_value(&config).unwrap();
        assert_eq!(json["scope"], serde_json::json!({ "type": "manuscript" }));
        assert_eq!(json["layouts"][2]["separator"]["type"], "text");
        assert_eq!(json["document"]["fontSizePt"], 12.0);
        let back: CompileConfig = serde_json::from_value(json).unwrap();
        assert_eq!(back, config);
    }

    #[test]
    fn rejects_unknown_assignments_and_duplicate_ids() {
        let mut config = CompileConfig::defaults("x");
        config.assignments.scene = "nope".into();
        assert!(config.normalized().is_err());

        let mut config = CompileConfig::defaults("x");
        config.layouts[1].id = "chapter".into();
        assert!(config.normalized().is_err());
    }

    #[test]
    fn clamps_sizes_and_cleans_texts() {
        let mut config = CompileConfig::defaults(" Mi\nnovela ");
        config.document.font_size_pt = 200.0;
        config.document.line_spacing = f32::NAN;
        config.layouts[0].heading_level = 9;
        config.layouts[2].separator = Separator::Text { text: "  ".into() };
        let config = config.normalized().unwrap();
        assert_eq!(config.document.title, "Mi novela");
        assert_eq!(config.document.font_size_pt, 24.0);
        assert_eq!(config.document.line_spacing, 1.5);
        assert_eq!(config.layouts[0].heading_level, 6);
        assert_eq!(config.layouts[2].separator, Separator::BlankLine);
    }

    #[test]
    fn scope_and_separator_json_shapes() {
        let scope: CompileScope =
            serde_json::from_str(r#"{ "type": "folder", "nodeId": "abc" }"#).unwrap();
        assert_eq!(
            scope,
            CompileScope::Folder {
                node_id: "abc".into()
            }
        );
        let sep: Separator = serde_json::from_str(r#"{ "type": "pageBreak" }"#).unwrap();
        assert_eq!(sep, Separator::PageBreak);
    }
}
