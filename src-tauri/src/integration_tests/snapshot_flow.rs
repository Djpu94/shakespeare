//! Flujo completo de instantáneas en disco: crear → editar → comparar →
//! restaurar → comparar de nuevo.

use super::{Project, REPO};
use crate::application::document_service::save_document;
use crate::application::ports::ProjectStore;
use crate::application::snapshot_service::{
    create_snapshot, diff_snapshot, list_snapshots, restore_snapshot,
};
use crate::domain::binder::{BinderNodeKind, BinderRole};
use crate::domain::snapshot::SnapshotKind;
use crate::domain::text_diff::DiffLineKind;

fn project_with_scene() -> (Project, String) {
    let mut p = Project::new();
    let manuscript = p.root_id(BinderRole::Manuscript);
    let scene = p.create(&manuscript, BinderNodeKind::Scene, "Escena");
    (p, scene)
}

/// Textos de cada lado del diff, recompuestos desde las líneas tipadas.
fn sides(lines: &[crate::domain::text_diff::DiffLine]) -> (Vec<&str>, Vec<&str>) {
    let pick = |skip| {
        lines
            .iter()
            .filter(|l| l.kind != skip)
            .map(|l| l.text.as_str())
            .collect()
    };
    (pick(DiffLineKind::Added), pick(DiffLineKind::Removed))
}

#[test]
fn diff_restore_and_diff_again() {
    let (mut p, scene) = project_with_scene();
    let (root, index) = (p.root.clone(), &mut p.index);

    let original = "Uno.\n\nDos con «comillas».\n\nTres 🌊.\n";
    save_document(&REPO, index, &root, &scene, original).unwrap();
    let snapshot = create_snapshot(&REPO, index, &root, &scene, Some("v1")).unwrap();

    let draft = "Uno.\n\nDos cambiada.\n\nTres 🌊.\n\nCuatro.\n";
    save_document(&REPO, index, &root, &scene, draft).unwrap();

    // El diff compara la instantánea (antes) con el borrador en disco (después).
    let diff = diff_snapshot(&REPO, &root, &snapshot.id).unwrap();
    let (old, new) = sides(&diff.lines);
    assert_eq!(
        old,
        REPO.read_snapshot_body(&root, &snapshot)
            .unwrap()
            .lines()
            .collect::<Vec<_>>()
    );
    assert_eq!(
        new,
        REPO.read_document(&root, &scene)
            .unwrap()
            .lines()
            .collect::<Vec<_>>()
    );
    assert_eq!((diff.added_lines, diff.removed_lines), (3, 1));
    // El emoji no cuenta como palabra.
    assert_eq!(diff.current_word_count, 5);
    let changed = diff
        .lines
        .iter()
        .find(|l| l.kind == DiffLineKind::Removed)
        .unwrap();
    assert!(changed
        .segments
        .iter()
        .any(|s| s.changed && s.text.contains("«comillas».")));

    // Restaurar guarda antes el borrador en una instantánea de seguridad.
    let restored = restore_snapshot(&REPO, index, &root, &snapshot.id).unwrap();
    let safety = restored
        .safety_snapshot
        .expect("el borrador no estaba guardado");
    assert_eq!(safety.kind, SnapshotKind::Safety);
    assert_eq!(restored.snapshots.len(), 2);

    // Tras restaurar, la instantánea y el documento son idénticos...
    let again = diff_snapshot(&REPO, &root, &snapshot.id).unwrap();
    assert_eq!((again.added_lines, again.removed_lines), (0, 0));
    // ...y la de seguridad muestra exactamente el cambio inverso.
    let reverse = diff_snapshot(&REPO, &root, &safety.id).unwrap();
    assert_eq!((reverse.added_lines, reverse.removed_lines), (1, 3));

    // Todo persiste tras reabrir el índice (la app se reinicia).
    p.reopen_index();
    p.assert_index_fresh();
    let listed = list_snapshots(&p.index, &scene).unwrap();
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[0].id, safety.id, "la más reciente primero");
}

#[test]
fn diff_of_crlf_documents_shows_clean_lines() {
    let (mut p, scene) = project_with_scene();
    let (root, index) = (p.root.clone(), &mut p.index);

    save_document(&REPO, index, &root, &scene, "Línea uno\r\nLínea dos\r\n").unwrap();
    let snapshot = create_snapshot(&REPO, index, &root, &scene, None).unwrap();
    save_document(
        &REPO,
        index,
        &root,
        &scene,
        "Línea uno\r\nLínea dos editada\r\n",
    )
    .unwrap();

    let diff = diff_snapshot(&REPO, &root, &snapshot.id).unwrap();
    assert_eq!((diff.added_lines, diff.removed_lines), (1, 1));
    assert!(diff.lines.iter().all(|l| !l.text.contains(['\r', '\n'])));
}
