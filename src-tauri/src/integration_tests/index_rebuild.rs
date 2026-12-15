//! El índice SQLite es una caché: lo que deja la sincronización incremental
//! (cada caso de uso) debe ser exactamente lo que daría reconstruirlo desde disco.

use std::fs;

use super::{dump_index, Project, REPO};
use crate::application::binder_service::{delete_nodes, rename_node, search, trash_nodes};
use crate::application::document_service::save_document;
use crate::application::ports::ProjectIndex;
use crate::application::project_service::{rebuild_index, refresh_index_if_stale};
use crate::application::snapshot_service::create_snapshot;
use crate::application::story_service::{
    apply_escaleta_template, create_escaleta_item, link_beat_scene, upsert_plot_cell,
    upsert_plot_line,
};
use crate::domain::binder::{BinderNodeKind, BinderRole};
use crate::domain::escaleta::{EscaletaKind, EscaletaTemplate};
use crate::domain::plot::{PlotCellEdit, PlotLineInput, PlotRole};
use crate::infrastructure::fs_repo::index_path;

/// Proyecto con un poco de todo: capítulos, escenas con texto, papelera,
/// borrado definitivo, tramas, celdas, escaleta enlazada e instantáneas.
fn busy_project() -> Project {
    let mut p = Project::new();
    let manuscript = p.root_id(BinderRole::Manuscript);
    let chapter = p.create(&manuscript, BinderNodeKind::Chapter, "Capítulo uno");
    let faro = p.create(&chapter, BinderNodeKind::Scene, "El faro");
    let puerto = p.create(&chapter, BinderNodeKind::Scene, "El puerto");
    let borrador = p.create(&manuscript, BinderNodeKind::Scene, "Borrador");
    let descartada = p.create(&manuscript, BinderNodeKind::Scene, "Descartada");

    let (root, index) = (p.root.clone(), &mut p.index);
    save_document(
        &REPO,
        index,
        &root,
        &faro,
        "La canción del faro.\n\nSonaba al amanecer.\n",
    )
    .unwrap();
    save_document(&REPO, index, &root, &puerto, "Barcos en el puerto.\n").unwrap();
    save_document(
        &REPO,
        index,
        &root,
        &borrador,
        "Texto que irá a la papelera.\n",
    )
    .unwrap();
    rename_node(&REPO, index, &root, &puerto, "El puerto de noche").unwrap();

    create_snapshot(&REPO, index, &root, &faro, Some("Primera versión")).unwrap();
    save_document(&REPO, index, &root, &faro, "La canción del faro cambió.\n").unwrap();
    create_snapshot(&REPO, index, &root, &descartada, None).unwrap();

    trash_nodes(&REPO, index, &root, &[borrador]).unwrap();
    trash_nodes(&REPO, index, &root, std::slice::from_ref(&descartada)).unwrap();
    delete_nodes(&REPO, index, &root, &[descartada]).unwrap();

    let (_, line) = upsert_plot_line(
        &REPO,
        index,
        &root,
        PlotLineInput {
            title: "Venganza".into(),
            ..PlotLineInput::default()
        },
    )
    .unwrap();
    upsert_plot_cell(
        &REPO,
        index,
        &root,
        PlotCellEdit {
            line_id: line,
            node_id: faro.clone(),
            role: PlotRole::Setup,
            summary: "Ana jura venganza".into(),
            ..PlotCellEdit::default()
        },
    )
    .unwrap();

    let story = apply_escaleta_template(&REPO, index, &root, EscaletaTemplate::ThreeAct).unwrap();
    let sequence = story.escaleta.acts[0].sequences[0].id.clone();
    let beat = create_escaleta_item(
        &REPO,
        index,
        &root,
        EscaletaKind::Beat,
        Some(&sequence),
        None,
        "Llega la carta",
    )
    .unwrap()
    .id;
    link_beat_scene(&REPO, index, &root, &beat, &faro, true).unwrap();
    p
}

#[test]
fn incremental_index_equals_a_full_rebuild_from_disk() {
    let mut p = busy_project();
    // La huella guardada coincide con el disco: abrir no reconstruiría nada.
    p.assert_index_fresh();
    let incremental = dump_index(p.index.connection());

    // Se borra la caché entera (como si el usuario borrara `.cache/`).
    p.close_index();
    for suffix in ["", "-wal", "-shm"] {
        let mut file = index_path(&p.root).into_os_string();
        file.push(suffix);
        let _ = fs::remove_file(file);
    }
    p.reopen_index();
    let stats = refresh_index_if_stale(&REPO, &mut p.index, &p.root)
        .unwrap()
        .expect("un índice vacío debe reconstruirse");
    assert!(stats.warnings.is_empty(), "{:?}", stats.warnings);
    assert_eq!((stats.plot_lines, stats.plot_cells), (1, 1));
    assert_eq!(stats.snapshots, 2, "las instantáneas sobreviven a su nodo");

    let rebuilt = dump_index(p.index.connection());
    for (table, rows) in &incremental {
        assert_eq!(rows, &rebuilt[table], "la tabla «{table}» difiere");
    }
    assert_eq!(incremental, rebuilt);

    // Reconstruir es determinista: otra vez, mismo resultado.
    rebuild_index(&REPO, &mut p.index, &p.root).unwrap();
    assert_eq!(dump_index(p.index.connection()), rebuilt);
}

#[test]
fn rebuilt_index_answers_searches_like_before() {
    let mut p = busy_project();
    let before: Vec<_> = search(&p.index, "faro", None).unwrap();
    assert!(!before.is_empty());

    rebuild_index(&REPO, &mut p.index, &p.root).unwrap();
    let after = search(&p.index, "faro", None).unwrap();
    let ids = |hits: &[crate::application::ports::SearchHit]| {
        hits.iter().map(|h| h.node_id.clone()).collect::<Vec<_>>()
    };
    assert_eq!(ids(&before), ids(&after));

    // Lo que está en la papelera se encuentra, marcado como tal.
    let trashed = search(&p.index, "irá papelera", None).unwrap();
    assert_eq!(trashed.len(), 1);
    assert!(trashed[0].in_trash);
    // Lo borrado definitivamente desaparece del índice.
    assert!(search(&p.index, "Descartada", None).unwrap().is_empty());
}

#[test]
fn an_index_from_an_older_schema_is_discarded_and_rebuilt() {
    let mut p = busy_project();
    let expected = dump_index(p.index.connection());
    p.index
        .connection()
        .pragma_update(None, "user_version", 1)
        .unwrap();

    p.reopen_index();
    assert_eq!(
        p.index.stored_fingerprint().unwrap(),
        None,
        "el esquema antiguo se vacía al abrir"
    );
    assert!(refresh_index_if_stale(&REPO, &mut p.index, &p.root)
        .unwrap()
        .is_some());
    assert_eq!(dump_index(p.index.connection()), expected);
}

#[test]
fn hand_edits_on_disk_are_picked_up_on_next_open() {
    let mut p = busy_project();
    let tree_file = p.root.join("binder").join("tree.json");
    let edited = fs::read_to_string(&tree_file)
        .unwrap()
        .replace("El puerto de noche", "El muelle");
    fs::write(&tree_file, edited).unwrap();

    p.reopen_index();
    assert!(
        refresh_index_if_stale(&REPO, &mut p.index, &p.root)
            .unwrap()
            .is_some(),
        "la huella debe detectar la edición externa"
    );
    assert_eq!(search(&p.index, "muelle", None).unwrap().len(), 1);
    assert!(search(&p.index, "noche", None).unwrap().is_empty());
}
