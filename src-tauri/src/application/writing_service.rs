//! Objetivos y estadísticas de escritura (en `project.json`).

use std::path::Path;

use chrono::NaiveDate;
use serde::Serialize;

use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore};
use chrono::Utc;

use crate::domain::writing::{record_time, ProjectTargets, WritingDay};

/// Respuesta de `get_writing_stats` / `update_project_targets`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WritingStats {
    pub targets: ProjectTargets,
    /// Días con actividad, de más antiguo a más reciente.
    pub days: Vec<WritingDay>,
    /// Fecha local de hoy según el sistema (para rachas y «hoy»).
    pub today: NaiveDate,
}

pub fn load_stats(
    store: &impl ProjectStore,
    root: &Path,
    today: NaiveDate,
) -> AppResult<WritingStats> {
    let meta = store.load_meta(root)?;
    Ok(WritingStats {
        targets: meta.targets,
        days: meta.writing_log,
        today,
    })
}

pub fn update_targets(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    targets: ProjectTargets,
    today: NaiveDate,
) -> AppResult<WritingStats> {
    let mut meta = store.load_meta(root)?;
    meta.targets = targets.normalized();
    store.save_meta(root, &meta)?;
    // `project.json` no está en el índice: basta con apuntar la huella nueva.
    // Si falla, la próxima apertura reindexa; los objetivos ya están en disco.
    let _ = store
        .fingerprint(root)
        .and_then(|fingerprint| index.touch_fingerprint(&fingerprint));
    Ok(WritingStats {
        targets: meta.targets,
        days: meta.writing_log,
        today,
    })
}

/// Tiempo activo medido por el frontend (y si empezó una sesión nueva).
pub fn record_activity(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    today: NaiveDate,
    active_seconds: u32,
    new_session: bool,
) -> AppResult<WritingDay> {
    let mut meta = store.load_meta(root)?;
    let day = record_time(
        &mut meta.writing_log,
        today,
        active_seconds,
        new_session,
        Utc::now(),
    );
    store.save_meta(root, &meta)?;
    let _ = store
        .fingerprint(root)
        .and_then(|fingerprint| index.touch_fingerprint(&fingerprint));
    Ok(day)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    #[test]
    fn targets_persist_in_project_json_without_forcing_a_reindex() {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&FsProjectRepo, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&FsProjectRepo, &mut index, &root).unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();

        let targets = ProjectTargets {
            manuscript_words: Some(80_000),
            daily_words: Some(0),
            daily_minutes: Some(20),
            session_words: Some(500),
            rest_days_per_week: 1,
        };
        let stats = update_targets(&FsProjectRepo, &mut index, &root, targets, today).unwrap();
        assert_eq!(stats.targets.daily_words, None);

        let reloaded = load_stats(&FsProjectRepo, &root, today).unwrap();
        assert_eq!(reloaded.targets.manuscript_words, Some(80_000));
        assert_eq!(reloaded.targets.daily_minutes, Some(20));

        let day = record_activity(&FsProjectRepo, &mut index, &root, today, 90, true).unwrap();
        assert_eq!((day.active_seconds, day.sessions), (90, 1));
        assert!(refresh_index_if_stale(&FsProjectRepo, &mut index, &root)
            .unwrap()
            .is_none());
    }
}
