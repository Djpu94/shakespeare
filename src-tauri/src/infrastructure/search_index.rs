//! Índice SQLite en `.cache/index.sqlite`: caché derivada para FTS5 y consultas
//! rápidas. Nunca es fuente de verdad: si está corrupto o es de otra versión
//! del esquema, se borra y se reconstruye desde disco.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::Path;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, Transaction};

use crate::application::error::{AppError, AppResult};
use crate::application::ports::{IndexStats, ProjectContents, ProjectIndex};
use crate::domain::binder::{BinderDocument, BinderNodeKind};
use crate::domain::escaleta::EscaletaState;
use crate::domain::plot::PlotGridState;
use crate::domain::snapshot::SnapshotMeta;

/// Se incrementa con cada cambio de esquema: fuerza la recreación del índice.
const SCHEMA_VERSION: i32 = 1;

const FINGERPRINT_KEY: &str = "source_fingerprint";

const DROP_SQL: &str = "
DROP TABLE IF EXISTS index_meta;
DROP TABLE IF EXISTS nodes_fts;
DROP TABLE IF EXISTS beat_nodes;
DROP TABLE IF EXISTS escaleta_beats;
DROP TABLE IF EXISTS escaleta_sequences;
DROP TABLE IF EXISTS escaleta_acts;
DROP TABLE IF EXISTS plot_cells;
DROP TABLE IF EXISTS plot_lines;
DROP TABLE IF EXISTS snapshots;
DROP TABLE IF EXISTS nodes;
";

const SCHEMA_SQL: &str = "
CREATE TABLE index_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE nodes (
    id                 TEXT PRIMARY KEY,
    parent_id          TEXT,
    kind               TEXT NOT NULL,
    title              TEXT NOT NULL,
    position           INTEGER NOT NULL,
    synopsis           TEXT NOT NULL DEFAULT '',
    status             TEXT,
    label              TEXT,
    include_in_compile INTEGER NOT NULL,
    word_count         INTEGER NOT NULL DEFAULT 0,
    updated_at         TEXT NOT NULL
);
CREATE INDEX idx_nodes_parent ON nodes(parent_id, position);

CREATE TABLE plot_lines (
    id       TEXT PRIMARY KEY,
    title    TEXT NOT NULL,
    color    TEXT,
    position INTEGER NOT NULL
);

CREATE TABLE plot_cells (
    line_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    text    TEXT NOT NULL,
    PRIMARY KEY (line_id, node_id)
) WITHOUT ROWID;
CREATE INDEX idx_plot_cells_node ON plot_cells(node_id);

CREATE TABLE escaleta_acts (
    id       TEXT PRIMARY KEY,
    title    TEXT NOT NULL,
    position INTEGER NOT NULL
);

CREATE TABLE escaleta_sequences (
    id       TEXT PRIMARY KEY,
    act_id   TEXT NOT NULL,
    title    TEXT NOT NULL,
    position INTEGER NOT NULL
);
CREATE INDEX idx_sequences_act ON escaleta_sequences(act_id, position);

CREATE TABLE escaleta_beats (
    id          TEXT PRIMARY KEY,
    act_id      TEXT NOT NULL,
    sequence_id TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL,
    position    INTEGER NOT NULL
);
CREATE INDEX idx_beats_sequence ON escaleta_beats(sequence_id, position);

CREATE TABLE beat_nodes (
    beat_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    PRIMARY KEY (beat_id, node_id)
) WITHOUT ROWID;
CREATE INDEX idx_beat_nodes_node ON beat_nodes(node_id);

CREATE TABLE snapshots (
    id         TEXT PRIMARY KEY,
    node_id    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    label      TEXT,
    word_count INTEGER NOT NULL
);
CREATE INDEX idx_snapshots_node ON snapshots(node_id, created_at);

-- remove_diacritics 2: «cancion» encuentra «canción».
CREATE VIRTUAL TABLE nodes_fts USING fts5(
    node_id UNINDEXED,
    title,
    synopsis,
    body,
    tokenize = 'unicode61 remove_diacritics 2'
);
";

// El índice es infraestructura: el error de SQLite se reduce a texto para que
// `application` no dependa de `rusqlite`.
impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        AppError::Index(err.to_string())
    }
}

pub struct SearchIndex {
    conn: Connection,
}

impl SearchIndex {
    /// Abre (o crea) el índice. Si el archivo está corrupto se elimina y se
    /// crea uno vacío; quien llama debe reconstruirlo (`refresh_index_if_stale`).
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| AppError::io(dir, e))?;
        }
        match Self::open_existing(path) {
            Ok(index) => Ok(index),
            Err(_) => {
                remove_index_files(path)?;
                Self::open_existing(path)
            }
        }
    }

    fn open_existing(path: &Path) -> AppResult<Self> {
        let conn = Connection::open(path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        // Leer el modo de journal ya valida la cabecera: falla con un archivo no SQLite.
        conn.pragma_update_and_check(None, "journal_mode", "WAL", |row| row.get::<_, String>(0))?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;

        let version: i32 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
        let mut index = Self { conn };
        if version != SCHEMA_VERSION {
            index.reset_schema()?;
        }
        Ok(index)
    }

    fn reset_schema(&mut self) -> AppResult<()> {
        let tx = self.conn.transaction()?;
        recreate_schema(&tx)?;
        tx.commit()?;
        Ok(())
    }

    #[cfg(test)]
    pub(crate) fn connection(&self) -> &Connection {
        &self.conn
    }
}

impl ProjectIndex for SearchIndex {
    fn stored_fingerprint(&self) -> AppResult<Option<String>> {
        let value = self
            .conn
            .query_row(
                "SELECT value FROM index_meta WHERE key = ?1",
                params![FINGERPRINT_KEY],
                |row| row.get(0),
            )
            .optional()?;
        Ok(value)
    }

    /// Todo en una transacción: si falla a mitad, el índice anterior sigue intacto.
    fn rebuild(&mut self, contents: &ProjectContents, fingerprint: &str) -> AppResult<IndexStats> {
        let tx = self.conn.transaction()?;
        recreate_schema(&tx)?;

        let mut stats = IndexStats::default();
        (stats.nodes, stats.documents) = insert_nodes(&tx, contents)?;
        (stats.plot_lines, stats.plot_cells) = insert_plot_grid(&tx, &contents.plot_grid)?;
        (stats.acts, stats.sequences, stats.beats) = insert_escaleta(&tx, &contents.escaleta)?;
        stats.snapshots = insert_snapshots(&tx, &contents.snapshots)?;

        tx.execute(
            "INSERT INTO index_meta (key, value) VALUES (?1, ?2), ('rebuilt_at', ?3)",
            params![FINGERPRINT_KEY, fingerprint, Utc::now().to_rfc3339()],
        )?;
        tx.commit()?;
        Ok(stats)
    }
}

fn recreate_schema(tx: &Transaction<'_>) -> rusqlite::Result<()> {
    tx.execute_batch(DROP_SQL)?;
    tx.execute_batch(SCHEMA_SQL)?;
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)
}

fn insert_nodes(tx: &Transaction<'_>, contents: &ProjectContents) -> AppResult<(usize, usize)> {
    let documents: HashMap<&str, &BinderDocument> =
        contents.documents.iter().map(|d| (d.node_id.as_str(), d)).collect();

    let mut insert_node = tx.prepare(
        "INSERT INTO nodes (id, parent_id, kind, title, position, synopsis, status, label,
                            include_in_compile, word_count, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
    )?;
    let mut insert_fts =
        tx.prepare("INSERT INTO nodes_fts (node_id, title, synopsis, body) VALUES (?1, ?2, ?3, ?4)")?;

    let (mut nodes, mut docs) = (0, 0);
    for node in &contents.tree.nodes {
        let document = documents.get(node.id.as_str());
        let body = document.map_or("", |d| d.body.as_str());
        let word_count = document.map_or(0, |d| d.word_count());

        insert_node.execute(params![
            node.id,
            node.parent_id,
            node.kind.as_str(),
            node.title,
            node.order,
            node.synopsis,
            node.status,
            node.label,
            node.include_in_compile,
            word_count,
            node.updated_at.to_rfc3339(),
        ])?;
        insert_fts.execute(params![node.id, node.title, node.synopsis, body])?;

        nodes += 1;
        if node.kind == BinderNodeKind::Document {
            docs += 1;
        }
    }
    Ok((nodes, docs))
}

/// `INSERT OR REPLACE` en las tablas derivadas de JSON editable a mano: un id
/// duplicado no debe impedir abrir el proyecto (gana la última aparición).
fn insert_plot_grid(tx: &Transaction<'_>, grid: &PlotGridState) -> AppResult<(usize, usize)> {
    let mut insert_line = tx.prepare(
        "INSERT OR REPLACE INTO plot_lines (id, title, color, position) VALUES (?1, ?2, ?3, ?4)",
    )?;
    for line in &grid.lines {
        insert_line.execute(params![line.id, line.title, line.color, line.order])?;
    }

    let mut insert_cell = tx.prepare(
        "INSERT OR REPLACE INTO plot_cells (line_id, node_id, text) VALUES (?1, ?2, ?3)",
    )?;
    for cell in &grid.cells {
        insert_cell.execute(params![cell.line_id, cell.node_id, cell.text])?;
    }
    Ok((grid.lines.len(), grid.cells.len()))
}

fn insert_escaleta(
    tx: &Transaction<'_>,
    escaleta: &EscaletaState,
) -> AppResult<(usize, usize, usize)> {
    let mut insert_act = tx
        .prepare("INSERT OR REPLACE INTO escaleta_acts (id, title, position) VALUES (?1, ?2, ?3)")?;
    let mut insert_sequence = tx.prepare(
        "INSERT OR REPLACE INTO escaleta_sequences (id, act_id, title, position) VALUES (?1, ?2, ?3, ?4)",
    )?;
    let mut insert_beat = tx.prepare(
        "INSERT OR REPLACE INTO escaleta_beats (id, act_id, sequence_id, title, description, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;
    let mut link_beat =
        tx.prepare("INSERT OR IGNORE INTO beat_nodes (beat_id, node_id) VALUES (?1, ?2)")?;

    let (mut sequences, mut beats) = (0, 0);
    for act in &escaleta.acts {
        insert_act.execute(params![act.id, act.title, act.order])?;
        for sequence in &act.sequences {
            insert_sequence.execute(params![sequence.id, act.id, sequence.title, sequence.order])?;
            sequences += 1;
            for beat in &sequence.beats {
                insert_beat.execute(params![
                    beat.id,
                    act.id,
                    sequence.id,
                    beat.title,
                    beat.description,
                    beat.order,
                ])?;
                for node_id in &beat.linked_node_ids {
                    link_beat.execute(params![beat.id, node_id])?;
                }
                beats += 1;
            }
        }
    }
    Ok((escaleta.acts.len(), sequences, beats))
}

fn insert_snapshots(tx: &Transaction<'_>, snapshots: &[SnapshotMeta]) -> AppResult<usize> {
    let mut insert = tx.prepare(
        "INSERT OR REPLACE INTO snapshots (id, node_id, created_at, label, word_count)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for snapshot in snapshots {
        insert.execute(params![
            snapshot.id,
            snapshot.node_id,
            snapshot.created_at.to_rfc3339(),
            snapshot.label,
            snapshot.word_count,
        ])?;
    }
    Ok(snapshots.len())
}

fn remove_index_files(path: &Path) -> AppResult<()> {
    for suffix in ["", "-wal", "-shm"] {
        let mut file = path.as_os_str().to_owned();
        file.push(suffix);
        match fs::remove_file(&file) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::NotFound => {}
            Err(err) => return Err(AppError::io(Path::new(&file), err)),
        }
    }
    Ok(())
}
