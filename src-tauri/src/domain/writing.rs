//! Objetivos de escritura y registro diario. Se guardan en `project.json`
//! (no en el índice SQLite, que es una caché reconstruible).
//!
//! Reglas de las métricas:
//! - Cuenta el texto de todos los documentos (escenas, notas, fichas, mundo),
//!   con un desglose aparte para el manuscrito.
//! - Solo cuenta lo tecleado: pegar o mover texto (cortar y pegar, dividir una
//!   escena) no suma ni resta palabras escritas; restaurar una instantánea
//!   tampoco (no pasa por el guardado con registro).
//! - El tiempo es tiempo activo medido en el frontend (se pausa tras unos
//!   minutos sin interacción), no tiempo con la ventana abierta.
//! - El día es la fecha local del equipo.

use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

/// Máximo de días de descanso por semana que admiten las rachas.
pub const MAX_REST_DAYS_PER_WEEK: u8 = 3;

/// Objetivos del proyecto. `None` = sin objetivo.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectTargets {
    /// Palabras del manuscrito completo.
    pub manuscript_words: Option<u32>,
    /// Palabras escritas al día. Con `daily_minutes`, basta cumplir uno de los dos.
    pub daily_words: Option<u32>,
    /// Minutos de trabajo activo al día (revisión, escaleta, worldbuilding).
    pub daily_minutes: Option<u32>,
    /// Palabras por sesión (bloque de trabajo sin pausas largas).
    pub session_words: Option<u32>,
    /// Días por semana (lunes a domingo) que pueden faltar sin romper la racha.
    pub rest_days_per_week: u8,
}

impl ProjectTargets {
    /// Un objetivo de 0 equivale a no tener objetivo; los descansos se limitan.
    pub fn normalized(self) -> Self {
        let keep = |v: Option<u32>| v.filter(|n| *n > 0);
        Self {
            manuscript_words: keep(self.manuscript_words),
            daily_words: keep(self.daily_words),
            daily_minutes: keep(self.daily_minutes),
            session_words: keep(self.session_words),
            rest_days_per_week: self.rest_days_per_week.min(MAX_REST_DAYS_PER_WEEK),
        }
    }
}

/// Actividad de un día (fecha local).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WritingDay {
    pub date: NaiveDate,
    /// Palabras tecleadas (no pegadas ni movidas).
    pub words_added: u32,
    pub words_deleted: u32,
    /// Palabras que entraron pegadas: se muestran, pero no cuentan como escritas.
    #[serde(default)]
    pub words_imported: u32,
    /// Parte de `words_added` / `words_deleted` hecha en el manuscrito.
    #[serde(default)]
    pub manuscript_added: u32,
    #[serde(default)]
    pub manuscript_deleted: u32,
    /// Bloques de trabajo (separados por pausas largas), según el frontend.
    pub sessions: u32,
    /// Tiempo activo: interacción con pausas cortas, sin el tiempo inactivo.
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

/// Palabras que el editor sabe que no se teclearon en este guardado.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NonTypedWords {
    /// Entraron pegadas.
    pub pasted: u32,
    /// Entraron movidas desde otro documento (dividir una escena).
    pub moved_in: u32,
    /// Salieron cortadas o movidas a otro documento.
    pub removed: u32,
}

/// Cambio de un guardado, separado en lo tecleado y lo pegado.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WordChange {
    pub added: u32,
    pub deleted: u32,
    pub imported: u32,
}

impl WordChange {
    pub fn typed_net(self) -> i64 {
        i64::from(self.added) - i64::from(self.deleted)
    }
}

/// Reparte `delta` (palabras después − antes) entre lo tecleado y lo pegado.
///
/// Solo se conoce el cambio neto del guardado, así que lo no tecleado se
/// descuenta sin pasarse: pegar 2.000 palabras y borrarlas antes de guardar
/// no cuenta como 2.000 borradas, y cortar sin pegar no cuenta como borrado.
pub fn classify_change(delta: i64, non_typed: NonTypedWords) -> WordChange {
    let pasted = i64::from(non_typed.pasted);
    let inserted = pasted + i64::from(non_typed.moved_in);
    let removed = i64::from(non_typed.removed);
    let typed = (delta - inserted + removed).clamp(delta.min(0), delta.max(0) + removed);
    // Lo pegado que sigue en el documento (un cortar y pegar dentro del mismo no suma).
    let imported = pasted.min((delta - typed).max(0));
    let to_u32 = |v: i64| u32::try_from(v.max(0)).unwrap_or(u32::MAX);
    WordChange {
        added: to_u32(typed),
        deleted: to_u32(-typed),
        imported: to_u32(imported),
    }
}

/// Día `date` del registro, creándolo en su sitio (orden por fecha).
fn day_mut(log: &mut Vec<WritingDay>, date: NaiveDate, now: DateTime<Utc>) -> &mut WritingDay {
    let at = match log.binary_search_by(|d| d.date.cmp(&date)) {
        Ok(at) => at,
        Err(at) => {
            log.insert(
                at,
                WritingDay {
                    date,
                    words_added: 0,
                    words_deleted: 0,
                    words_imported: 0,
                    manuscript_added: 0,
                    manuscript_deleted: 0,
                    sessions: 0,
                    active_seconds: 0,
                    first_at: now,
                    last_at: now,
                },
            );
            at
        }
    };
    &mut log[at]
}

/// Suma un cambio de palabras al día `date`; devuelve el día actualizado.
pub fn record_words(
    log: &mut Vec<WritingDay>,
    date: NaiveDate,
    change: WordChange,
    in_manuscript: bool,
    now: DateTime<Utc>,
) -> WritingDay {
    let day = day_mut(log, date, now);
    day.words_added = day.words_added.saturating_add(change.added);
    day.words_deleted = day.words_deleted.saturating_add(change.deleted);
    day.words_imported = day.words_imported.saturating_add(change.imported);
    if in_manuscript {
        day.manuscript_added = day.manuscript_added.saturating_add(change.added);
        day.manuscript_deleted = day.manuscript_deleted.saturating_add(change.deleted);
    }
    day.last_at = now;
    day.clone()
}

/// Suma tiempo activo (y, si empezó, una sesión nueva) al día `date`.
pub fn record_time(
    log: &mut Vec<WritingDay>,
    date: NaiveDate,
    active_seconds: u32,
    new_session: bool,
    now: DateTime<Utc>,
) -> WritingDay {
    let day = day_mut(log, date, now);
    day.active_seconds = day.active_seconds.saturating_add(active_seconds);
    if new_session || day.sessions == 0 {
        day.sessions += 1;
    }
    day.last_at = now;
    day.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn date(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    fn non_typed(pasted: u32, removed: u32) -> NonTypedWords {
        NonTypedWords {
            pasted,
            moved_in: 0,
            removed,
        }
    }

    fn change(added: u32, deleted: u32, imported: u32) -> WordChange {
        WordChange {
            added,
            deleted,
            imported,
        }
    }

    #[test]
    fn typing_counts_as_written() {
        assert_eq!(classify_change(120, non_typed(0, 0)), change(120, 0, 0));
        assert_eq!(classify_change(-30, non_typed(0, 0)), change(0, 30, 0));
    }

    #[test]
    fn pasting_is_not_writing() {
        // Pegar 2.000 y teclear 100.
        assert_eq!(
            classify_change(2_100, non_typed(2_000, 0)),
            change(100, 0, 2_000)
        );
        // Pegar 2.000 y borrarlas antes de guardar: nada.
        assert_eq!(classify_change(0, non_typed(2_000, 0)), change(0, 0, 0));
        // Pegar 2.000 y borrar 500 de ellas: 1.500 pegadas, nada escrito.
        assert_eq!(
            classify_change(1_500, non_typed(2_000, 0)),
            change(0, 0, 1_500)
        );
    }

    #[test]
    fn moving_text_is_neither_writing_nor_deleting() {
        // Cortar 300 (sin pegar todavía) no es borrar.
        assert_eq!(classify_change(-300, non_typed(0, 300)), change(0, 0, 0));
        // Cortar 300 y pegarlas en el mismo documento.
        assert_eq!(classify_change(0, non_typed(300, 300)), change(0, 0, 0));
        // Cortar 300 y teclear 50.
        assert_eq!(classify_change(-250, non_typed(0, 300)), change(50, 0, 0));
        // Cortar 300 y borrar 40 más.
        assert_eq!(classify_change(-340, non_typed(0, 300)), change(0, 40, 0));
        // Dividir una escena: el texto llega movido, no pegado ni escrito.
        let moved = NonTypedWords {
            pasted: 0,
            moved_in: 800,
            removed: 0,
        };
        assert_eq!(classify_change(800, moved), change(0, 0, 0));
    }

    #[test]
    fn words_accumulate_by_day_with_a_manuscript_breakdown() {
        let now = Utc::now();
        let mut log = Vec::new();
        record_words(&mut log, date(14), change(120, 0, 0), true, now);
        record_words(&mut log, date(14), change(0, 20, 500), false, now);
        record_words(&mut log, date(12), change(50, 0, 0), true, now);
        assert_eq!(
            log.iter().map(|d| d.date).collect::<Vec<_>>(),
            [date(12), date(14)]
        );
        let today = &log[1];
        assert_eq!(today.net_words(), 100);
        assert_eq!(today.words_imported, 500);
        assert_eq!((today.manuscript_added, today.manuscript_deleted), (120, 0));
    }

    #[test]
    fn active_time_and_sessions_come_from_the_frontend() {
        let now = Utc::now();
        let mut log = Vec::new();
        record_time(&mut log, date(14), 60, true, now);
        record_time(&mut log, date(14), 90, false, now);
        let day = record_time(&mut log, date(14), 30, true, now);
        assert_eq!((day.active_seconds, day.sessions), (180, 2));
        // Un día que empieza sin aviso de sesión nueva cuenta igualmente una.
        assert_eq!(record_time(&mut log, date(15), 10, false, now).sessions, 1);
    }

    #[test]
    fn old_logs_without_the_new_fields_still_load() {
        let day: WritingDay = serde_json::from_value(serde_json::json!({
            "date": "2026-12-14", "wordsAdded": 5, "wordsDeleted": 0, "sessions": 1,
            "activeSeconds": 0, "firstAt": "2026-12-14T10:00:00Z", "lastAt": "2026-12-14T10:00:00Z"
        }))
        .unwrap();
        assert_eq!(day.words_imported, 0);
    }

    #[test]
    fn targets_are_normalized() {
        let t = ProjectTargets {
            manuscript_words: Some(0),
            daily_words: Some(500),
            daily_minutes: Some(0),
            session_words: None,
            rest_days_per_week: 9,
        }
        .normalized();
        assert_eq!(t.manuscript_words, None);
        assert_eq!(t.daily_words, Some(500));
        assert_eq!(t.daily_minutes, None);
        assert_eq!(t.rest_days_per_week, MAX_REST_DAYS_PER_WEEK);
    }
}
