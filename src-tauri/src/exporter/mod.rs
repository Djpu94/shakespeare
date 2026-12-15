//! Compilación y exportación del manuscrito.
//!
//! Tubería (todo puro, sin E/S; la lectura del proyecto y la escritura del
//! archivo final las hace `application::compile_service`):
//!
//! 1. `resolve`: árbol + alcance + filtros → plan ordenado (con lo excluido y su motivo).
//! 2. `layout`: plan + textos + *Section Layouts* → `CompiledDocument` neutro.
//! 3. Exportadores: `markdown`, `html`, `docx` y `pdf`. Se compilan siempre:
//!    no son *features* opcionales porque `tauri dev` compila con
//!    `--no-default-features` y desactivaría DOCX y PDF sin avisar.
//!
//! Crates: `pulldown-cmark` (Markdown → HTML/bloques), `zip` (paquete DOCX),
//! `pdf-writer` + `ttf-parser` (PDF con fuentes incrustadas).

pub mod blocks;
pub mod config;
pub mod docx;
pub mod error;
pub mod html;
pub mod layout;
pub mod markdown;
pub mod numbering;
pub mod pdf;
pub mod resolve;

use std::collections::HashMap;

use serde::Serialize;

use crate::domain::binder::{count_words, BinderNodeKind};
use config::{CompileConfig, ExportFormat, SectionType};
use error::CompileError;
use layout::CompiledDocument;
use resolve::{Exclusion, PlanEntry};

/// Archivo generado y avisos para el usuario (el archivo se escribe igual).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rendered {
    pub bytes: Vec<u8>,
    pub warnings: Vec<String>,
}

/// Genera los bytes del archivo final.
pub fn render(doc: &CompiledDocument, format: ExportFormat) -> Result<Rendered, CompileError> {
    let plain = |bytes: Vec<u8>| Rendered {
        bytes,
        warnings: Vec::new(),
    };
    match format {
        ExportFormat::Markdown => Ok(plain(markdown::render_markdown(doc).into_bytes())),
        ExportFormat::Html => Ok(plain(html::render_html(doc).into_bytes())),
        ExportFormat::Docx => docx::render_docx(doc).map(plain),
        ExportFormat::Pdf => {
            let (bytes, missing) = pdf::render_pdf(doc)?;
            let mut warnings = Vec::new();
            if !missing.is_empty() {
                let list: String = missing.iter().take(20).flat_map(|c| [*c, ' ']).collect();
                warnings.push(format!(
                    "la fuente del PDF no tiene estos caracteres y se muestran como «?»: {}",
                    list.trim_end()
                ));
            }
            Ok(Rendered { bytes, warnings })
        }
    }
}

/// Una fila del esquema de la vista previa.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewEntry {
    pub node_id: String,
    pub title: String,
    pub kind: BinderNodeKind,
    pub depth: u16,
    pub included: bool,
    /// `false` si entra solo como estructura (título, sin texto).
    pub text_included: bool,
    pub exclusion: Option<Exclusion>,
    pub layout_name: Option<String>,
    /// Encabezado tal como saldrá (con número), si el layout lo muestra.
    pub heading: Option<String>,
    pub word_count: u32,
}

/// Vista previa antes de exportar: estructura y documento HTML (el mismo que
/// produce el exportador HTML), para mostrarlo en un `<iframe sandbox>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompilePreview {
    pub entries: Vec<PreviewEntry>,
    pub sections: usize,
    pub word_count: u32,
    pub html: String,
}

pub fn build_preview(
    config: &CompileConfig,
    plan: &[PlanEntry],
    bodies: &HashMap<String, String>,
    doc: &CompiledDocument,
) -> CompilePreview {
    let sections: HashMap<&str, &layout::CompiledSection> = doc
        .sections
        .iter()
        .map(|s| (s.node_id.as_str(), s))
        .collect();
    let entries = plan
        .iter()
        .map(|entry| {
            let section = sections.get(entry.node_id.as_str());
            let layout = entry
                .included
                .then(|| config.layout(SectionType::of(entry.kind)).name.clone());
            PreviewEntry {
                node_id: entry.node_id.clone(),
                title: entry.title.clone(),
                kind: entry.kind,
                depth: entry.depth,
                included: entry.included,
                text_included: entry.with_text,
                exclusion: entry.exclusion,
                layout_name: layout,
                heading: section.and_then(|s| s.heading.as_ref().map(|h| h.text.clone())),
                word_count: section.map_or_else(
                    || bodies.get(&entry.node_id).map_or(0, |b| count_words(b)),
                    |s| count_words(&s.body),
                ),
            }
        })
        .collect();
    CompilePreview {
        entries,
        sections: doc.sections.len(),
        word_count: doc.sections.iter().map(|s| count_words(&s.body)).sum(),
        html: html::render_html(doc),
    }
}
