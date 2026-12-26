//! Conversión de proyectos escritos con un formato anterior.
//!
//! Se hace al abrir el proyecto (nunca al previsualizarlo) y siempre después de
//! copiar los archivos originales. `project.json` se escribe el último: si algo
//! falla a medias, la próxima apertura repite la conversión sin duplicar nada.

use std::path::{Path, PathBuf};

use chrono::Utc;

use super::error::AppResult;
use super::ports::ProjectStore;
use crate::domain::bible::{LEGACY_NOTES, LEGACY_SUMMARY};
use crate::domain::project::{ProjectMeta, FORMAT_VERSION};
use crate::domain::sheet_fields::FieldValue;

const NOTES_HEADING: &str = "## Notas de la ficha";

/// Convierte el proyecto al formato actual si es anterior. Devuelve sus
/// metadatos al día y, si hubo conversión, la carpeta con los originales.
pub fn migrate_project(
    store: &impl ProjectStore,
    root: &Path,
    mut meta: ProjectMeta,
) -> AppResult<(ProjectMeta, Option<PathBuf>)> {
    if meta.format_version >= FORMAT_VERSION {
        return Ok((meta, None));
    }
    let name = format!(
        "formato-{}-{}",
        meta.format_version,
        Utc::now().format("%Y%m%d-%H%M%S%3f")
    );
    let backup = store.backup(root, &name)?;
    split_sheets(store, root)?;
    meta.format_version = FORMAT_VERSION;
    store.save_meta(root, &meta)?;
    Ok((meta, Some(backup)))
}

/// Formato 1 → 2: los textos fijos ya se leen como campos; aquí se lleva la
/// frase a la sinopsis del nodo y las notas a su documento.
fn split_sheets(store: &impl ProjectStore, root: &Path) -> AppResult<()> {
    let mut tree = store.load_tree(root)?;
    let mut characters = store.load_characters(root)?;
    let mut tree_changed = false;
    for sheet in &mut characters.characters {
        // Ficha sin nodo: se deja intacta.
        let Ok(node) = tree.require_mut(&sheet.node_id) else {
            continue;
        };
        if let Some(FieldValue::Text(summary)) = sheet.fields.get(LEGACY_SUMMARY) {
            if node.synopsis.trim().is_empty() {
                node.synopsis.clone_from(summary);
                tree_changed = true;
            }
            // Si ya había otra sinopsis, la frase sigue en la ficha.
            if node.synopsis == *summary {
                sheet.fields.remove(LEGACY_SUMMARY);
            }
        }
        if !node.kind.has_text() {
            continue;
        }
        if let Some(FieldValue::Text(notes)) = sheet.fields.get(LEGACY_NOTES) {
            let body = store.read_document(root, &node.id)?;
            let section = notes_section(notes);
            if !notes.trim().is_empty() && !body.contains(&section) {
                let body = format!("{}\n\n{section}\n", body.trim_end());
                store.write_document(root, node, body.trim_start())?;
            }
            sheet.fields.remove(LEGACY_NOTES);
        }
    }
    if tree_changed {
        store.save_tree(root, &tree)?;
    }
    characters.format_version = FORMAT_VERSION;
    store.save_characters(root, &characters)?;
    let mut world = store.load_world(root)?;
    world.format_version = FORMAT_VERSION;
    store.save_world(root, &world)
}

/// Las notas eran texto plano: cada línea pasa a ser un párrafo.
fn notes_section(notes: &str) -> String {
    let paragraphs: Vec<&str> = notes
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    format!("{NOTES_HEADING}\n\n{}", paragraphs.join("\n\n"))
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;
    use crate::application::binder_service::create_node;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::binder::{BinderNodeKind, BinderRole};
    use crate::domain::sheet_fields::FieldValue;
    use crate::infrastructure::fs_repo::{document_path, index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    const REPO: FsProjectRepo = FsProjectRepo;

    struct Old {
        _dir: tempfile::TempDir,
        root: PathBuf,
        ana: String,
        port: String,
    }

    /// Proyecto de formato 1 con un personaje y un lugar.
    fn old_project(summary: &str) -> Old {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&REPO, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
        let tree = REPO.load_tree(&root).unwrap();
        let mut create = |role, kind, title| {
            let parent = tree.root_with_role(role).unwrap().id.clone();
            create_node(&REPO, &mut index, &root, Some(&parent), kind, title, None)
                .unwrap()
                .affected_ids[0]
                .clone()
        };
        let ana = create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let port = create(BinderRole::World, BinderNodeKind::Location, "Puerto");
        let mut meta = REPO.load_meta(&root).unwrap();
        meta.format_version = 1;
        REPO.save_meta(&root, &meta).unwrap();
        fs::create_dir_all(root.join("bible")).unwrap();
        fs::write(
            root.join("bible/characters.json"),
            serde_json::json!({"formatVersion": 1, "characters": [{
                "nodeId": ana, "role": "antagonist", "motivation": "Miedo", "goal": "Volver",
                "conflict": "", "arc": "Se queda", "summary": summary,
                "notes": "Cojea.\nOdia el mar.", "sceneIds": [], "plotLineIds": []
            }]})
            .to_string(),
        )
        .unwrap();
        fs::write(
            root.join("bible/world.json"),
            serde_json::json!({"formatVersion": 1, "entries": [{
                "nodeId": port, "category": "place", "description": "Huele a brea",
                "rules": "Nadie sale de noche",
                "relations": [{"targetId": ana, "label": "hogar de"}], "sceneIds": []
            }]})
            .to_string(),
        )
        .unwrap();
        Old {
            _dir: dir,
            root,
            ana,
            port,
        }
    }

    fn migrate(old: &Old) -> Option<PathBuf> {
        let meta = REPO.load_meta(&old.root).unwrap();
        let (migrated, backup) = migrate_project(&REPO, &old.root, meta).unwrap();
        assert_eq!(migrated.format_version, FORMAT_VERSION);
        backup
    }

    fn text(value: &str) -> Option<FieldValue> {
        Some(FieldValue::Text(value.into()))
    }

    #[test]
    fn converts_sheets_without_losing_text() {
        let old = old_project("Una farera");
        assert!(migrate(&old).is_some());

        let state = REPO.load_characters(&old.root).unwrap();
        let ana = &state.characters[0];
        assert_eq!(state.format_version, FORMAT_VERSION);
        assert_eq!(ana.fields.get("goal").cloned(), text("Volver"));
        assert_eq!(ana.fields.get("motivation").cloned(), text("Miedo"));
        assert_eq!(ana.fields.get("arc").cloned(), text("Se queda"));
        assert_eq!(ana.fields.len(), 3, "notas y frase se han movido");

        let node = REPO
            .load_tree(&old.root)
            .unwrap()
            .get(&old.ana)
            .unwrap()
            .clone();
        assert_eq!(node.synopsis, "Una farera");
        let body = REPO.read_document(&old.root, &old.ana).unwrap();
        assert!(body.contains("Cojea.\n\nOdia el mar."), "{body}");

        let port = &REPO.load_world(&old.root).unwrap().entries[0];
        assert_eq!(port.node_id, old.port);
        assert_eq!(
            port.fields.get("description").cloned(),
            text("Huele a brea")
        );
        assert_eq!(port.rules, "Nadie sale de noche");
        let relation = &REPO.load_relations(&old.root).unwrap().relations[0];
        assert_eq!((&relation.from, &relation.to), (&old.port, &old.ana));
        assert_eq!(relation.label, "hogar de");
        assert_eq!(
            REPO.load_meta(&old.root).unwrap().format_version,
            FORMAT_VERSION
        );
    }

    #[test]
    fn keeps_an_exact_copy_of_the_originals() {
        let old = old_project("Una farera");
        let before = fs::read(old.root.join("bible/characters.json")).unwrap();
        let backup = migrate(&old).unwrap();
        assert!(backup.starts_with(old.root.join("backups")));
        assert_eq!(
            fs::read(backup.join("bible/characters.json")).unwrap(),
            before
        );
        for file in ["project.json", "bible/world.json", "binder/tree.json"] {
            assert!(backup.join(file).is_file(), "falta {file}");
        }
        let doc = document_path(&backup, &old.ana);
        assert!(doc.is_file());
    }

    #[test]
    fn a_different_synopsis_is_not_overwritten() {
        let old = old_project("Frase de la ficha");
        let mut tree = REPO.load_tree(&old.root).unwrap();
        tree.require_mut(&old.ana).unwrap().synopsis = "Sinopsis mía".into();
        REPO.save_tree(&old.root, &tree).unwrap();
        migrate(&old);
        let tree = REPO.load_tree(&old.root).unwrap();
        assert_eq!(tree.get(&old.ana).unwrap().synopsis, "Sinopsis mía");
        let ana = &REPO.load_characters(&old.root).unwrap().characters[0];
        assert_eq!(
            ana.fields.get("summary").cloned(),
            text("Frase de la ficha")
        );
    }

    #[test]
    fn repeating_after_an_interruption_does_not_duplicate_notes() {
        let old = old_project("Una farera");
        let original = fs::read(old.root.join("bible/characters.json")).unwrap();
        migrate(&old);
        // Como si se hubiera cortado antes de escribir las fichas y project.json.
        fs::write(old.root.join("bible/characters.json"), original).unwrap();
        let mut meta = REPO.load_meta(&old.root).unwrap();
        meta.format_version = 1;
        REPO.save_meta(&old.root, &meta).unwrap();
        migrate(&old);
        let body = REPO.read_document(&old.root, &old.ana).unwrap();
        assert_eq!(body.matches("Cojea.").count(), 1);
    }

    #[test]
    fn a_current_project_is_left_alone() {
        let old = old_project("x");
        migrate(&old);
        assert!(migrate(&old).is_none());
        assert_eq!(fs::read_dir(old.root.join("backups")).unwrap().count(), 1);
    }
}
