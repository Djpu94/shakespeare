//! Listado de carpetas para el explorador «Abrir proyecto».
//!
//! Devuelve solo lo necesario para navegar: carpetas, proyectos
//! (`*.skakespeare`) y archivos visibles. Los ocultos se omiten.

use std::fs;
use std::path::Path;

use chrono::{DateTime, Utc};
use serde::Serialize;

use crate::application::error::{AppError, AppResult};
use crate::domain::project::PROJECT_EXTENSION;

/// Tope de entradas por carpeta: el explorador no es un gestor de archivos.
const MAX_ENTRIES: usize = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EntryKind {
    Project,
    Folder,
    File,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
    pub modified: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderListing {
    pub path: String,
    pub parent: Option<String>,
    pub entries: Vec<FolderEntry>,
    /// `true` si había más de `MAX_ENTRIES` y se recortó.
    pub truncated: bool,
}

pub fn list_folder(path: &Path) -> AppResult<FolderListing> {
    if !path.is_dir() {
        return Err(AppError::DirectoryNotFound(path.to_path_buf()));
    }
    let read = fs::read_dir(path).map_err(|e| AppError::io(path, e))?;
    let mut entries = Vec::new();
    let mut truncated = false;
    for item in read.flatten() {
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(meta) = item.metadata() else { continue };
        if is_hidden(&meta) {
            continue;
        }
        if entries.len() == MAX_ENTRIES {
            truncated = true;
            break;
        }
        let entry_path = item.path();
        let kind = if meta.is_dir() {
            if is_project_dir(&entry_path) {
                EntryKind::Project
            } else {
                EntryKind::Folder
            }
        } else {
            EntryKind::File
        };
        entries.push(FolderEntry {
            name,
            path: entry_path.display().to_string(),
            kind,
            modified: meta.modified().ok().map(DateTime::<Utc>::from),
        });
    }
    entries.sort_by(|a, b| {
        rank(a.kind)
            .cmp(&rank(b.kind))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(FolderListing {
        path: path.display().to_string(),
        parent: path
            .parent()
            .map(|p| p.display().to_string())
            .filter(|p| !p.is_empty()),
        entries,
        truncated,
    })
}

/// Unidades del equipo (Windows) o la raíz del sistema de archivos.
pub fn volumes() -> Vec<String> {
    if cfg!(windows) {
        (b'A'..=b'Z')
            .map(|letter| format!("{}:\\", letter as char))
            .filter(|drive| Path::new(drive).is_dir())
            .collect()
    } else {
        let mut list = vec!["/".to_string()];
        for base in ["/Volumes", "/media", "/mnt"] {
            if let Ok(read) = fs::read_dir(base) {
                list.extend(read.flatten().map(|e| e.path().display().to_string()));
            }
        }
        list
    }
}

fn is_project_dir(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(PROJECT_EXTENSION))
}

fn rank(kind: EntryKind) -> u8 {
    match kind {
        EntryKind::Folder | EntryKind::Project => 0,
        EntryKind::File => 1,
    }
}

#[cfg(windows)]
fn is_hidden(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    meta.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
fn is_hidden(_meta: &fs::Metadata) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_projects_and_folders_before_files() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("zeta")).unwrap();
        fs::create_dir(dir.path().join("Novela.skakespeare")).unwrap();
        fs::write(dir.path().join("apuntes.txt"), "x").unwrap();
        fs::write(dir.path().join(".oculto"), "x").unwrap();

        let listing = list_folder(dir.path()).unwrap();
        let names: Vec<_> = listing
            .entries
            .iter()
            .map(|e| (e.name.as_str(), e.kind))
            .collect();
        assert_eq!(
            names,
            vec![
                ("Novela.skakespeare", EntryKind::Project),
                ("zeta", EntryKind::Folder),
                ("apuntes.txt", EntryKind::File),
            ]
        );
        assert!(listing.parent.is_some());
        assert!(!listing.truncated);
    }

    #[test]
    fn missing_folder_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let err = list_folder(&dir.path().join("no-existe")).unwrap_err();
        assert!(matches!(err, AppError::DirectoryNotFound(_)));
    }
}
