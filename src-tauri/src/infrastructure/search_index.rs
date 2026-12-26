//! Índice SQLite en `.cache/index.sqlite`: caché derivada para FTS5 y consultas
//! rápidas. Nunca es fuente de verdad: si está corrupto o es de otra versión
//! del esquema, se borra y se reconstruye desde disco.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::Path;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, Transaction};

use crate::application::error::{AppError, AppResult};
use crate::application::ports::{
    IndexStats, ProjectContents, ProjectIndex, SearchHit, SNIPPET_END, SNIPPET_START,
};
use crate::domain::binder::{BinderDocument, BinderNodeMeta, BinderRole, BinderTreeState};
use crate::domain::escaleta::EscaletaState;
use crate::domain::mentions::strip_mentions;
use crate::domain::plot::PlotGridState;
use crate::domain::snapshot::{SnapshotKind, SnapshotMeta};

/// Se incrementa con cada cambio de esquema: fuerza la recreación del índice.
const SCHEMA_VERSION: i32 = 5;

const FINGERPRINT_KEY: &str = "source_fingerprint";

const DROP_SQL: &str = "
DROP TABLE IF EXISTS index_meta;
DROP TABLE IF EXISTS nodes_fts;
DROP TABLE IF EXISTS documents;
DROP TABLE IF EXISTS node_keywords;
DROP TABLE IF EXISTS beat_nodes;
DROP TABLE IF EXISTS escaleta_beats;
DROP TABLE IF EXISTS escaleta_sequences;
DROP TABLE IF EXISTS escaleta_acts;
DROP TABLE IF EXISTS plot_cells;
DROP TABLE IF EXISTS plot_lines;
DROP TABLE IF EXISTS snapshots;
DROP TABLE IF EXISTS nodes_index;
DROP TABLE IF EXISTS nodes;
";

const SCHEMA_SQL: &str = "
CREATE TABLE index_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE nodes_index (
    id                 TEXT PRIMARY KEY,
    parent_id          TEXT,
    kind               TEXT NOT NULL,
    role               TEXT,
    title              TEXT NOT NULL,
    position           INTEGER NOT NULL,
    synopsis           TEXT NOT NULL DEFAULT '',
    label_id           TEXT,
    status_id          TEXT,
    include_in_compile INTEGER NOT NULL,
    in_trash           INTEGER NOT NULL DEFAULT 0,
    word_count         INTEGER NOT NULL DEFAULT 0,
    updated_at         TEXT NOT NULL
);
CREATE INDEX idx_nodes_parent ON nodes_index(parent_id, position);
CREATE INDEX idx_nodes_label ON nodes_index(label_id);
CREATE INDEX idx_nodes_status ON nodes_index(status_id);

CREATE TABLE node_keywords (
    node_id    TEXT NOT NULL,
    keyword_id TEXT NOT NULL,
    PRIMARY KEY (node_id, keyword_id)
) WITHOUT ROWID;
CREATE INDEX idx_node_keywords_keyword ON node_keywords(keyword_id);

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
    id                   TEXT PRIMARY KEY,
    title                TEXT NOT NULL,
    description          TEXT NOT NULL,
    target_share_percent INTEGER,
    position             INTEGER NOT NULL
);

CREATE TABLE escaleta_sequences (
    id          TEXT PRIMARY KEY,
    act_id      TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL,
    position    INTEGER NOT NULL
);
CREATE INDEX idx_sequences_act ON escaleta_sequences(act_id, position);

CREATE TABLE escaleta_beats (
    id          TEXT PRIMARY KEY,
    act_id      TEXT NOT NULL,
    sequence_id TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT NOT NULL,
    tag         TEXT NOT NULL,
    goal        TEXT NOT NULL,
    conflict    TEXT NOT NULL,
    outcome     TEXT NOT NULL,
    pov_character_id TEXT,
    location_id TEXT,
    story_time  TEXT NOT NULL,
    estimated_words INTEGER,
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
    id           TEXT PRIMARY KEY,
    node_id      TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    label        TEXT,
    word_count   INTEGER NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'manual',
    content_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_snapshots_node ON snapshots(node_id, created_at);

-- El Markdown tal cual, con los enlaces de las menciones (nodes_fts no los lleva).
CREATE TABLE documents (
    node_id TEXT PRIMARY KEY,
    body    TEXT NOT NULL
) WITHOUT ROWID;

-- remove_diacritics 2: «cancion» encuentra «canción».
CREATE VIRTUAL TABLE nodes_fts USING fts5(
    node_id UNINDEXED,
    title,
    synopsis,
    body,
    tokenize = 'unicode61 remove_diacritics 2'
);
";

const UPSERT_NODE_SQL: &str = "
INSERT INTO nodes_index (id, parent_id, kind, role, title, position, synopsis, label_id,
                         status_id, include_in_compile, in_trash, updated_at)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
ON CONFLICT(id) DO UPDATE SET
    parent_id = excluded.parent_id,
    kind = excluded.kind,
    role = excluded.role,
    title = excluded.title,
    position = excluded.position,
    synopsis = excluded.synopsis,
    label_id = excluded.label_id,
    status_id = excluded.status_id,
    include_in_compile = excluded.include_in_compile,
    in_trash = excluded.in_trash,
    updated_at = excluded.updated_at";

const SET_BODY_SQL: &str = "INSERT OR REPLACE INTO documents (node_id, body) VALUES (?1, ?2)";
const INSERT_FTS_SQL: &str =
    "INSERT INTO nodes_fts (node_id, title, synopsis, body) VALUES (?1, ?2, ?3, ?4)";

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
        (stats.nodes, stats.documents) = insert_nodes(&tx, &contents.tree, &contents.documents)?;
        (stats.plot_lines, stats.plot_cells) = insert_plot_grid(&tx, &contents.plot_grid)?;
        (stats.acts, stats.sequences, stats.beats) = insert_escaleta(&tx, &contents.escaleta)?;
        stats.snapshots = insert_snapshots(&tx, &contents.snapshots)?;

        tx.execute(
            "INSERT INTO index_meta (key, value) VALUES ('rebuilt_at', ?1)",
            params![Utc::now().to_rfc3339()],
        )?;
        store_fingerprint(&tx, fingerprint)?;
        tx.commit()?;
        Ok(stats)
    }

    fn sync_binder(
        &mut self,
        tree: &BinderTreeState,
        documents: &[BinderDocument],
        fingerprint: &str,
    ) -> AppResult<()> {
        let existing: HashMap<String, (String, String)> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id, title, synopsis FROM nodes_index")?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    (row.get::<_, String>(1)?, row.get::<_, String>(2)?),
                ))
            })?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        let bodies: HashMap<&str, &BinderDocument> =
            documents.iter().map(|d| (d.node_id.as_str(), d)).collect();

        let tx = self.conn.transaction()?;
        upsert_node_rows(&tx, tree)?;
        {
            let mut insert_fts = tx.prepare(INSERT_FTS_SQL)?;
            let mut delete_fts = tx.prepare("DELETE FROM nodes_fts WHERE node_id = ?1")?;
            let mut update_fts =
                tx.prepare("UPDATE nodes_fts SET title = ?2, synopsis = ?3 WHERE node_id = ?1")?;
            let mut set_words =
                tx.prepare("UPDATE nodes_index SET word_count = ?2 WHERE id = ?1")?;
            let mut set_body = tx.prepare(SET_BODY_SQL)?;

            for node in &tree.nodes {
                let doc = bodies.get(node.id.as_str());
                match (existing.get(&node.id), doc) {
                    (Some(_), Some(_)) | (None, _) => {
                        if existing.contains_key(&node.id) {
                            delete_fts.execute(params![node.id])?;
                        }
                        let body = doc.map_or("", |d| d.body.as_str());
                        insert_fts.execute(params![
                            node.id,
                            node.title,
                            node.synopsis,
                            strip_mentions(body)
                        ])?;
                        if doc.is_some() {
                            set_body.execute(params![node.id, body])?;
                        }
                        set_words.execute(params![node.id, doc.map_or(0, |d| d.word_count())])?;
                    }
                    (Some((title, synopsis)), None) => {
                        if *title != node.title || *synopsis != node.synopsis {
                            update_fts.execute(params![node.id, node.title, node.synopsis])?;
                        }
                    }
                }
            }

            let current: HashSet<&str> = tree.nodes.iter().map(|n| n.id.as_str()).collect();
            let mut delete_node = tx.prepare("DELETE FROM nodes_index WHERE id = ?1")?;
            let mut delete_body = tx.prepare("DELETE FROM documents WHERE node_id = ?1")?;
            for removed in existing.keys().filter(|id| !current.contains(id.as_str())) {
                delete_node.execute(params![removed])?;
                delete_body.execute(params![removed])?;
                delete_fts.execute(params![removed])?;
            }
        }
        rewrite_keywords(&tx, tree)?;
        store_fingerprint(&tx, fingerprint)?;
        tx.commit()?;
        Ok(())
    }

    fn update_document(
        &mut self,
        node: &BinderNodeMeta,
        document: &BinderDocument,
        fingerprint: &str,
    ) -> AppResult<()> {
        let tx = self.conn.transaction()?;
        let updated = tx.execute(
            "UPDATE nodes_index SET word_count = ?2 WHERE id = ?1",
            params![node.id, document.word_count()],
        )?;
        if updated == 0 {
            // Índice desfasado (p. ej. nodo creado fuera de la app): se deja
            // intacto y la próxima apertura lo reconstruye al no cuadrar la huella.
            return Ok(());
        }
        tx.execute("DELETE FROM nodes_fts WHERE node_id = ?1", params![node.id])?;
        tx.execute(
            INSERT_FTS_SQL,
            params![
                node.id,
                node.title,
                node.synopsis,
                strip_mentions(&document.body)
            ],
        )?;
        tx.execute(SET_BODY_SQL, params![node.id, document.body])?;
        store_fingerprint(&tx, fingerprint)?;
        tx.commit()?;
        Ok(())
    }

    fn touch_fingerprint(&mut self, fingerprint: &str) -> AppResult<()> {
        let tx = self.conn.transaction()?;
        store_fingerprint(&tx, fingerprint)?;
        tx.commit()?;
        Ok(())
    }

    fn sync_story(
        &mut self,
        plot_grid: &PlotGridState,
        escaleta: &EscaletaState,
        fingerprint: &str,
    ) -> AppResult<()> {
        let tx = self.conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM beat_nodes;
             DELETE FROM escaleta_beats;
             DELETE FROM escaleta_sequences;
             DELETE FROM escaleta_acts;
             DELETE FROM plot_cells;
             DELETE FROM plot_lines;",
        )?;
        insert_plot_grid(&tx, plot_grid)?;
        insert_escaleta(&tx, escaleta)?;
        store_fingerprint(&tx, fingerprint)?;
        tx.commit()?;
        Ok(())
    }

    fn insert_snapshot(&mut self, meta: &SnapshotMeta, fingerprint: &str) -> AppResult<()> {
        let tx = self.conn.transaction()?;
        insert_snapshot_row(&tx, meta)?;
        store_fingerprint(&tx, fingerprint)?;
        tx.commit()?;
        Ok(())
    }

    fn list_snapshots(&self, node_id: &str) -> AppResult<Vec<SnapshotMeta>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, node_id, created_at, label, word_count, kind, content_hash
             FROM snapshots WHERE node_id = ?1
             ORDER BY created_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([node_id], |row| {
            let created_at: String = row.get(2)?;
            let kind: String = row.get(5)?;
            Ok((
                SnapshotMeta {
                    id: row.get(0)?,
                    node_id: row.get(1)?,
                    created_at: Default::default(),
                    label: row.get(3)?,
                    word_count: row.get(4)?,
                    kind: SnapshotKind::parse(&kind),
                    content_hash: row.get(6)?,
                },
                created_at,
            ))
        })?;
        let mut snapshots = Vec::new();
        for row in rows {
            let (mut meta, created_at) = row?;
            meta.created_at = chrono::DateTime::parse_from_rfc3339(&created_at)
                .map_err(|e| AppError::Index(format!("fecha de instantánea no válida: {e}")))?
                .with_timezone(&Utc);
            snapshots.push(meta);
        }
        Ok(snapshots)
    }

    fn documents(&self) -> AppResult<Vec<BinderDocument>> {
        let mut stmt = self.conn.prepare("SELECT node_id, body FROM documents")?;
        let rows = stmt.query_map([], |row| {
            Ok(BinderDocument {
                node_id: row.get(0)?,
                body: row.get(1)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn word_counts(&self) -> AppResult<HashMap<String, u32>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, word_count FROM nodes_index")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, u32>(1)?))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn search(&self, query: &str, limit: usize) -> AppResult<Vec<SearchHit>> {
        let Some(fts_query) = to_fts_query(query) else {
            return Ok(Vec::new());
        };
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        let sql = format!(
            "SELECT nodes_fts.node_id, n.title,
                    snippet(nodes_fts, -1, '{SNIPPET_START}', '{SNIPPET_END}', '…', 12),
                    n.in_trash, nodes_fts.rank
             FROM nodes_fts JOIN nodes_index n ON n.id = nodes_fts.node_id
             WHERE nodes_fts MATCH ?1
             ORDER BY nodes_fts.rank
             LIMIT ?2"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt.query_map(params![fts_query, limit], |row| {
            Ok(SearchHit {
                node_id: row.get(0)?,
                title: row.get(1)?,
                snippet: row.get(2)?,
                in_trash: row.get(3)?,
                rank: row.get(4)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn matching_ids(&self, query: &str) -> AppResult<HashSet<String>> {
        let Some(fts_query) = to_fts_query(query) else {
            return Ok(HashSet::new());
        };
        let mut stmt = self
            .conn
            .prepare("SELECT node_id FROM nodes_fts WHERE nodes_fts MATCH ?1")?;
        let rows = stmt.query_map(params![fts_query], |row| row.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}

/// Convierte texto libre del usuario en una consulta FTS5 segura: cada término
/// va entre comillas (sin operadores ni sintaxis inyectable) y con prefijo `*`,
/// combinados con AND. `None` si no queda ningún término.
pub fn to_fts_query(input: &str) -> Option<String> {
    let terms: Vec<String> = input
        .split_whitespace()
        .map(|t| t.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
        .collect();
    (!terms.is_empty()).then(|| terms.join(" "))
}

fn recreate_schema(tx: &Transaction<'_>) -> rusqlite::Result<()> {
    tx.execute_batch(DROP_SQL)?;
    tx.execute_batch(SCHEMA_SQL)?;
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)
}

fn store_fingerprint(tx: &Transaction<'_>, fingerprint: &str) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT OR REPLACE INTO index_meta (key, value) VALUES (?1, ?2)",
        params![FINGERPRINT_KEY, fingerprint],
    )?;
    Ok(())
}

fn trash_members(tree: &BinderTreeState) -> HashSet<String> {
    match tree.root_with_role(BinderRole::Trash) {
        Some(trash) => tree.subtree_ids(&trash.id).into_iter().skip(1).collect(),
        None => HashSet::new(),
    }
}

/// Inserta o actualiza los metadatos de todos los nodos (sin tocar `word_count`).
fn upsert_node_rows(tx: &Transaction<'_>, tree: &BinderTreeState) -> rusqlite::Result<()> {
    let in_trash = trash_members(tree);
    let mut upsert = tx.prepare(UPSERT_NODE_SQL)?;
    for node in &tree.nodes {
        upsert.execute(params![
            node.id,
            node.parent_id,
            node.kind.as_str(),
            node.role.map(|r| r.as_str()),
            node.title,
            node.order,
            node.synopsis,
            node.label_id,
            node.status_id,
            node.include_in_compile,
            in_trash.contains(&node.id),
            node.updated_at.to_rfc3339(),
        ])?;
    }
    Ok(())
}

fn rewrite_keywords(tx: &Transaction<'_>, tree: &BinderTreeState) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM node_keywords", [])?;
    let mut insert =
        tx.prepare("INSERT OR IGNORE INTO node_keywords (node_id, keyword_id) VALUES (?1, ?2)")?;
    for node in &tree.nodes {
        for keyword in &node.keyword_ids {
            insert.execute(params![node.id, keyword])?;
        }
    }
    Ok(())
}

fn insert_nodes(
    tx: &Transaction<'_>,
    tree: &BinderTreeState,
    documents: &[BinderDocument],
) -> AppResult<(usize, usize)> {
    upsert_node_rows(tx, tree)?;
    rewrite_keywords(tx, tree)?;

    let bodies: HashMap<&str, &BinderDocument> =
        documents.iter().map(|d| (d.node_id.as_str(), d)).collect();
    let mut insert_fts = tx.prepare(INSERT_FTS_SQL)?;
    let mut set_words = tx.prepare("UPDATE nodes_index SET word_count = ?2 WHERE id = ?1")?;

    let mut set_body = tx.prepare(SET_BODY_SQL)?;

    let mut docs = 0;
    for node in &tree.nodes {
        let doc = bodies.get(node.id.as_str());
        let body = doc.map_or("", |d| d.body.as_str());
        insert_fts.execute(params![
            node.id,
            node.title,
            node.synopsis,
            strip_mentions(body)
        ])?;
        if let Some(doc) = doc {
            set_body.execute(params![node.id, doc.body])?;
            set_words.execute(params![node.id, doc.word_count()])?;
        }
        if node.kind.has_text() {
            docs += 1;
        }
    }
    Ok((tree.nodes.len(), docs))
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
        insert_cell.execute(params![cell.line_id, cell.node_id, cell.summary])?;
    }
    Ok((grid.lines.len(), grid.cells.len()))
}

fn insert_escaleta(
    tx: &Transaction<'_>,
    escaleta: &EscaletaState,
) -> AppResult<(usize, usize, usize)> {
    let mut insert_act = tx.prepare(
        "INSERT OR REPLACE INTO escaleta_acts (id, title, description, target_share_percent, position)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    let mut insert_sequence = tx.prepare(
        "INSERT OR REPLACE INTO escaleta_sequences (id, act_id, title, description, position)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    let mut insert_beat = tx.prepare(
        "INSERT OR REPLACE INTO escaleta_beats (id, act_id, sequence_id, title, description, tag, goal,
             conflict, outcome, pov_character_id, location_id, story_time, estimated_words, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
    )?;
    let mut link_beat =
        tx.prepare("INSERT OR IGNORE INTO beat_nodes (beat_id, node_id) VALUES (?1, ?2)")?;

    let (mut sequences, mut beats) = (0, 0);
    for act in &escaleta.acts {
        insert_act.execute(params![
            act.id,
            act.title,
            act.description,
            act.target_share_percent,
            act.order
        ])?;
        for sequence in &act.sequences {
            insert_sequence.execute(params![
                sequence.id,
                act.id,
                sequence.title,
                sequence.description,
                sequence.order
            ])?;
            sequences += 1;
            for beat in &sequence.beats {
                insert_beat.execute(params![
                    beat.id,
                    act.id,
                    sequence.id,
                    beat.title,
                    beat.description,
                    beat.tag,
                    beat.goal,
                    beat.conflict,
                    beat.outcome,
                    beat.pov_character_id,
                    beat.location_id,
                    beat.story_time,
                    beat.estimated_words,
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
    for snapshot in snapshots {
        insert_snapshot_row(tx, snapshot)?;
    }
    Ok(snapshots.len())
}

fn insert_snapshot_row(conn: &Connection, snapshot: &SnapshotMeta) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR REPLACE INTO snapshots (id, node_id, created_at, label, word_count, kind, content_hash)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            snapshot.id,
            snapshot.node_id,
            snapshot.created_at.to_rfc3339(),
            snapshot.label,
            snapshot.word_count,
            snapshot.kind.as_str(),
            snapshot.content_hash,
        ],
    )?;
    Ok(())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fts_query_quotes_terms_and_neutralizes_operators() {
        assert_eq!(
            to_fts_query("  canción  faro "),
            Some("\"canción\"* \"faro\"*".into())
        );
        assert_eq!(
            to_fts_query("NOT \"x OR y*"),
            Some("\"NOT\"* \"x\"* \"OR\"* \"y\"*".into())
        );
        assert_eq!(to_fts_query("l'eau"), Some("\"l'eau\"*".into()));
        assert_eq!(to_fts_query(" ** \" "), None);
    }
}
