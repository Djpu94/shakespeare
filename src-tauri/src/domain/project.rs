use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::error::DomainError;
use super::writing::{ProjectTargets, WritingDay};

/// Extensión de la carpeta de proyecto (`mi-novela.skakespeare/`).
pub const PROJECT_EXTENSION: &str = "skakespeare";

/// Versión del formato en disco. Se incrementa solo con cambios incompatibles.
///
/// 2: fichas con campos por plantilla (`fields`); notas y frase pasan al nodo.
pub const FORMAT_VERSION: u32 = 2;

const MAX_FOLDER_NAME_CHARS: usize = 80;
const FORBIDDEN_PATH_CHARS: [char; 9] = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
const RESERVED_WINDOWS_NAMES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Contenido de `project.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMeta {
    pub format_version: u32,
    pub id: String,
    pub title: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Objetivos de palabras del proyecto.
    #[serde(default)]
    pub targets: ProjectTargets,
    /// Registro de escritura, un elemento por día con actividad (orden por fecha).
    #[serde(default)]
    pub writing_log: Vec<WritingDay>,
}

impl ProjectMeta {
    pub fn new(title: &str, now: DateTime<Utc>) -> Self {
        Self {
            format_version: FORMAT_VERSION,
            id: Uuid::new_v4().to_string(),
            title: title.trim().to_string(),
            created_at: now,
            updated_at: now,
            targets: ProjectTargets::default(),
            writing_log: Vec::new(),
        }
    }
}

/// Valor por defecto de `formatVersion` en archivos JSON secundarios.
pub fn current_format_version() -> u32 {
    FORMAT_VERSION
}

/// Rechaza archivos escritos por una versión futura (o corrupta) del formato.
pub fn ensure_format_version(found: u32) -> Result<(), DomainError> {
    if (1..=FORMAT_VERSION).contains(&found) {
        Ok(())
    } else {
        Err(DomainError::UnsupportedFormatVersion {
            found,
            supported: FORMAT_VERSION,
        })
    }
}

/// Convierte el título en un nombre de carpeta válido en Windows, macOS y Linux,
/// p. ej. `"Mi novela: borrador"` -> `"Mi novela- borrador.skakespeare"`.
pub fn project_folder_name(title: &str) -> Result<String, DomainError> {
    let cleaned: String = title
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || FORBIDDEN_PATH_CHARS.contains(&c) {
                '-'
            } else {
                c
            }
        })
        .take(MAX_FOLDER_NAME_CHARS)
        .collect();
    // Windows no admite nombres terminados en punto o espacio.
    let stem = cleaned
        .trim_end_matches(|c: char| c == '.' || c.is_whitespace())
        .trim_start();

    if stem.is_empty() || stem.chars().all(|c| c == '-' || c == '.') {
        return Err(DomainError::InvalidProjectName(
            "el título debe contener al menos una letra o número".into(),
        ));
    }
    let base = stem.split('.').next().unwrap_or(stem).trim();
    if RESERVED_WINDOWS_NAMES
        .iter()
        .any(|r| r.eq_ignore_ascii_case(base))
    {
        return Err(DomainError::InvalidProjectName(format!(
            "«{stem}» es un nombre reservado del sistema"
        )));
    }
    Ok(format!("{stem}.{PROJECT_EXTENSION}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_name_keeps_accents_and_replaces_forbidden_chars() {
        assert_eq!(
            project_folder_name("  Canción de otoño: borrador?  ").unwrap(),
            "Canción de otoño- borrador-.skakespeare"
        );
    }

    #[test]
    fn folder_name_strips_trailing_dots() {
        assert_eq!(project_folder_name("Fin...").unwrap(), "Fin.skakespeare");
    }

    #[test]
    fn folder_name_rejects_empty_and_reserved() {
        assert!(project_folder_name("   ").is_err());
        assert!(project_folder_name("///").is_err());
        assert!(project_folder_name("con").is_err());
        assert!(project_folder_name("LPT1.txt").is_err());
    }

    #[test]
    fn format_version_bounds() {
        assert!(ensure_format_version(1).is_ok());
        assert!(ensure_format_version(0).is_err());
        assert!(ensure_format_version(FORMAT_VERSION + 1).is_err());
    }
}
