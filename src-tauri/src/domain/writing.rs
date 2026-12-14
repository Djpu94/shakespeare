//! Objetivos de escritura y registro de sesiones. Se guardan en `project.json`
//! (no en el índice SQLite, que es una caché reconstruible).

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

/// Pausa máxima entre dos guardados de la misma sesión de escritura.
pub const SESSION_GAP_SECONDS: i64 = 30 * 60;
/// Pausas más largas que esto no cuentan como tiempo escribiendo.
pub const ACTIVE_GAP_SECONDS: i64 = 5 * 60;

/// Objetivos globales del proyecto. `None` = sin objetivo.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectTargets {
    /// Palabras del manuscrito completo.
    pub manuscript_words: Option<u32>,
    /// Palabras nuevas por día.
    pub daily_words: Option<u32>,
    /// Palabras nuevas por sesión (desde que se abre el proyecto).
    pub session_words: Option<u32>,
}

impl ProjectTargets {
    /// Un objetivo de 0 equivale a no tener objetivo.
    pub fn normalized(self) -> Self {
        let keep = |v: Option<u32>| v.filter(|n| *n > 0);
        Self {
            manuscript_words: keep(self.manuscript_words),
            daily_words: keep(self.daily_words),
            session_words: keep(self.session_words),
        }
    }
}

/// Actividad de un día (fecha local del usuario).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WritingDay {
    pub date: NaiveDate,
    pub words_added: u32,
    pub words_deleted: u32,
    /// Sesiones distintas (separadas por pausas de más de 30 min).
    pub sessions: u32,
    /// Segundos entre guardados consecutivos con pausas cortas.
    pub active_seconds: u32,
    pub first_at: DateTime<Utc>,
    pub last_at: DateTime<Utc>,
}

#[cfg(test)]
impl WritingDay {
    pub fn net_words(&self) -> i64 {
        i64::from(self.words_added) - i64::from(self.words_deleted)
    }
}

/// Suma `delta` (palabras tras guardar menos palabras antes) al día `date`.
/// Los días se mantienen ordenados por fecha; devuelve el día actualizado.
pub fn record_writing(
    log: &mut Vec<WritingDay>,
    date: NaiveDate,
    delta: i64,
    now: DateTime<Utc>,
) -> WritingDay {
    let added = u32::try_from(delta.max(0)).unwrap_or(u32::MAX);
    let deleted = u32::try_from((-delta).max(0)).unwrap_or(u32::MAX);

    let at = match log.binary_search_by(|d| d.date.cmp(&date)) {
        Ok(at) => at,
        Err(at) => {
            log.insert(
                at,
                WritingDay {
                    date,
                    words_added: 0,
                    words_deleted: 0,
                    sessions: 0,
                    active_seconds: 0,
                    first_at: now,
                    last_at: now,
                },
            );
            at
        }
    };
    let day = &mut log[at];
    let gap = (now - day.last_at).num_seconds();
    if day.sessions == 0 || gap > SESSION_GAP_SECONDS {
        day.sessions += 1;
    } else if (0..=ACTIVE_GAP_SECONDS).contains(&gap) {
        day.active_seconds = day.active_seconds.saturating_add(gap as u32);
    }
    day.words_added = day.words_added.saturating_add(added);
    day.words_deleted = day.words_deleted.saturating_add(deleted);
    day.last_at = now;
    day.clone()
}

#[cfg(test)]
mod tests {
    use chrono::Duration;

    use super::*;

    fn date(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    #[test]
    fn accumulates_by_day_and_keeps_order() {
        let t0 = Utc::now();
        let mut log = Vec::new();
        record_writing(&mut log, date(14), 120, t0);
        record_writing(&mut log, date(14), -20, t0 + Duration::seconds(60));
        record_writing(&mut log, date(12), 50, t0);
        assert_eq!(
            log.iter().map(|d| d.date).collect::<Vec<_>>(),
            [date(12), date(14)]
        );
        let today = &log[1];
        assert_eq!((today.words_added, today.words_deleted), (120, 20));
        assert_eq!(today.net_words(), 100);
        assert_eq!(today.active_seconds, 60);
        assert_eq!(today.sessions, 1);
    }

    #[test]
    fn long_pauses_start_a_new_session_and_do_not_count_as_active() {
        let t0 = Utc::now();
        let mut log = Vec::new();
        record_writing(&mut log, date(14), 10, t0);
        record_writing(&mut log, date(14), 10, t0 + Duration::minutes(10));
        assert_eq!((log[0].sessions, log[0].active_seconds), (1, 0));
        let day = record_writing(&mut log, date(14), 10, t0 + Duration::minutes(50));
        assert_eq!((day.sessions, day.active_seconds), (2, 0));
    }

    #[test]
    fn zero_targets_mean_no_target() {
        let t = ProjectTargets {
            manuscript_words: Some(0),
            daily_words: Some(500),
            session_words: None,
        }
        .normalized();
        assert_eq!(t.manuscript_words, None);
        assert_eq!(t.daily_words, Some(500));
    }
}
