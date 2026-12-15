//! Pruebas de integración: casos de uso completos contra el repositorio real
//! en disco (`FsProjectRepo`) y el índice SQLite real (`SearchIndex`).
//!
//! Viven dentro del crate (y no en `tests/`) porque los módulos son privados:
//! así no hay que ampliar la API pública solo para probarla.

mod index_rebuild;
mod snapshot_flow;

use std::collections::BTreeMap;
use std::path::PathBuf;

use rusqlite::types::Value;
use rusqlite::Connection;

use crate::application::binder_service::create_node;
use crate::application::ports::ProjectStore;
use crate::application::project_service::{create_project, refresh_index_if_stale};
use crate::domain::binder::{BinderNodeKind, BinderRole};
use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
use crate::infrastructure::search_index::SearchIndex;

const REPO: FsProjectRepo = FsProjectRepo;

/// Proyecto recién creado en un directorio temporal, con su índice abierto.
struct Project {
    _dir: tempfile::TempDir,
    root: PathBuf,
    index: SearchIndex,
}

impl Project {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&REPO, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
        Self {
            _dir: dir,
            root,
            index,
        }
    }

    fn root_id(&self, role: BinderRole) -> String {
        REPO.load_tree(&self.root)
            .unwrap()
            .root_with_role(role)
            .unwrap()
            .id
            .clone()
    }

    fn create(&mut self, parent: &str, kind: BinderNodeKind, title: &str) -> String {
        let created = create_node(
            &REPO,
            &mut self.index,
            &self.root,
            Some(parent),
            kind,
            title,
            None,
        )
        .unwrap();
        created.affected_ids[0].clone()
    }

    /// Cierra la conexión al índice del proyecto (la sustituye por una a un
    /// archivo aparte): en Windows no se pueden borrar archivos abiertos.
    fn close_index(&mut self) {
        self.index = SearchIndex::open(&self._dir.path().join("cerrado.sqlite")).unwrap();
    }

    /// Reabre el índice del proyecto (como al reiniciar la app).
    fn reopen_index(&mut self) {
        self.close_index();
        self.index = SearchIndex::open(&index_path(&self.root)).unwrap();
    }

    /// El índice está al día: abrir el proyecto no lo reconstruiría.
    fn assert_index_fresh(&mut self) {
        let rebuilt = refresh_index_if_stale(&REPO, &mut self.index, &self.root).unwrap();
        assert!(
            rebuilt.is_none(),
            "el índice quedó desfasado respecto al disco"
        );
    }
}

/// Contenido completo de las tablas derivadas, ordenado: dos índices con el
/// mismo volcado responden igual a cualquier consulta.
///
/// `index_meta` se excluye (lleva la hora de reconstrucción) y también las
/// tablas internas de FTS5 (`nodes_fts_*`): se compara la tabla virtual.
fn dump_index(conn: &Connection) -> BTreeMap<String, Vec<String>> {
    let tables: Vec<String> = conn
        .prepare(
            "SELECT name FROM sqlite_master
             WHERE type = 'table' AND name NOT LIKE 'nodes_fts_%'
               AND name NOT IN ('index_meta', 'sqlite_sequence')
             ORDER BY name",
        )
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    assert!(tables.len() > 5, "esquema inesperado: {tables:?}");

    tables
        .into_iter()
        .map(|table| {
            let mut stmt = conn.prepare(&format!("SELECT * FROM \"{table}\"")).unwrap();
            let columns = stmt.column_count();
            let mut rows: Vec<String> = stmt
                .query_map([], |row| {
                    let values: Vec<Value> = (0..columns)
                        .map(|i| row.get::<_, Value>(i))
                        .collect::<rusqlite::Result<_>>()?;
                    Ok(format!("{values:?}"))
                })
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap();
            rows.sort();
            (table, rows)
        })
        .collect()
}
