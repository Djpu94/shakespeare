//! Vista previa de un proyecto sin abrirlo (explorador «Abrir proyecto»).
//!
//! Solo lee archivos: no toca el índice SQLite ni el proyecto activo.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use chrono::{DateTime, Utc};
use serde::Serialize;

use super::error::AppResult;
use super::ports::ProjectStore;
use super::project_service;
use crate::domain::binder::{BinderNodeKind, BinderNodeMeta, BinderRole};

/// Una entrada de primer nivel del Manuscrito con sus escenas.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutlineEntry {
    pub title: String,
    pub scenes: u32,
}

/// Resumen del proyecto para la columna de vista previa.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPeek {
    pub path: String,
    pub title: String,
    pub premise: String,
    pub updated_at: DateTime<Utc>,
    /// Palabras del Manuscrito (sin la Papelera ni las notas).
    pub words: u32,
    pub target_words: Option<u32>,
    pub scenes: u32,
    pub characters: u32,
    pub plots: u32,
    pub outline: Vec<OutlineEntry>,
    /// Hijos de primer nivel de las demás carpetas raíz (Personajes, Mundo…).
    pub other_roots: Vec<String>,
}

const OUTLINE_LIMIT: usize = 8;

pub fn peek_project(store: &impl ProjectStore, path: &Path) -> AppResult<ProjectPeek> {
    let (root, meta) = project_service::open_project(store, path)?;
    let tree = store.load_tree(&root)?;
    let nodes = &tree.nodes;

    let mut children: HashMap<Option<&str>, Vec<&BinderNodeMeta>> = HashMap::new();
    for node in nodes {
        children
            .entry(node.parent_id.as_deref())
            .or_default()
            .push(node);
    }
    for list in children.values_mut() {
        list.sort_by_key(|n| n.order);
    }

    let manuscript = nodes
        .iter()
        .find(|n| n.role == Some(BinderRole::Manuscript));
    let mut in_manuscript: HashSet<&str> = HashSet::new();
    let mut outline = Vec::new();
    let mut scenes = 0u32;
    if let Some(manuscript) = manuscript {
        let mut stack = vec![manuscript.id.as_str()];
        while let Some(id) = stack.pop() {
            for child in children
                .get(&Some(id))
                .map(Vec::as_slice)
                .unwrap_or_default()
            {
                in_manuscript.insert(child.id.as_str());
                if child.kind == BinderNodeKind::Scene {
                    scenes += 1;
                }
                stack.push(child.id.as_str());
            }
        }
        for top in children
            .get(&Some(manuscript.id.as_str()))
            .map(Vec::as_slice)
            .unwrap_or_default()
        {
            if outline.len() == OUTLINE_LIMIT {
                break;
            }
            outline.push(OutlineEntry {
                title: top.title.clone(),
                scenes: count_scenes(&children, top),
            });
        }
    }

    // Leer solo los documentos del Manuscrito: los demás no cuentan.
    let mut words = 0u32;
    for node in nodes {
        if node.kind.has_text() && in_manuscript.contains(node.id.as_str()) {
            if let Ok(body) = store.read_document(&root, &node.id) {
                words = words.saturating_add(crate::domain::binder::count_words(&body));
            }
        }
    }

    let other_roots = nodes
        .iter()
        .filter(|n| {
            n.parent_id.is_none()
                && !matches!(
                    n.role,
                    Some(BinderRole::Manuscript | BinderRole::Trash | BinderRole::Templates)
                )
        })
        .map(|n| n.title.clone())
        .collect();

    // Los archivos de la biblia son opcionales: un fallo no impide la vista previa.
    let characters = store
        .load_characters(&root)
        .map(|c| c.characters.len())
        .unwrap_or(0);
    let plots = store
        .load_plot_lines(&root)
        .map(|p| p.lines.len())
        .unwrap_or(0);
    let premise = store
        .load_snowflake(&root)
        .map(|s| s.premise)
        .unwrap_or_default();

    Ok(ProjectPeek {
        path: root.display().to_string(),
        title: meta.title,
        premise: premise.trim().to_string(),
        updated_at: meta.updated_at,
        words,
        target_words: meta.targets.manuscript_words,
        scenes,
        characters: u32::try_from(characters).unwrap_or(u32::MAX),
        plots: u32::try_from(plots).unwrap_or(u32::MAX),
        outline,
        other_roots,
    })
}

fn count_scenes(
    children: &HashMap<Option<&str>, Vec<&BinderNodeMeta>>,
    node: &BinderNodeMeta,
) -> u32 {
    let mut total = u32::from(node.kind == BinderNodeKind::Scene);
    for child in children
        .get(&Some(node.id.as_str()))
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        total += count_scenes(children, child);
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infrastructure::fs_repo::FsProjectRepo;

    #[test]
    fn peek_counts_manuscript_scenes_and_words() {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) =
            project_service::create_project(&FsProjectRepo, dir.path(), "Mi novela").unwrap();
        let tree = FsProjectRepo.load_tree(&root).unwrap();
        let scene = tree
            .nodes
            .iter()
            .find(|n| n.kind == BinderNodeKind::Scene)
            .unwrap();
        FsProjectRepo
            .write_document(&root, scene, "Era una noche oscura.")
            .unwrap();

        let peek = peek_project(&FsProjectRepo, &root).unwrap();
        assert_eq!(peek.title, "Mi novela");
        assert_eq!(peek.scenes, 1);
        assert_eq!(peek.words, 4);
        assert_eq!(
            peek.outline,
            vec![OutlineEntry {
                title: "Capítulo 1".into(),
                scenes: 1
            }]
        );
        assert!(peek.other_roots.iter().any(|t| t == "Personajes"));
    }

    #[test]
    fn peek_rejects_plain_folders() {
        let dir = tempfile::tempdir().unwrap();
        assert!(peek_project(&FsProjectRepo, dir.path()).is_err());
    }
}
