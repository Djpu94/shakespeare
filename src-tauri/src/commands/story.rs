//! Comandos IPC de la biblia (personajes y mundo), las tramas y el asistente
//! Snowflake.

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::error::AppResult;
use crate::application::story_service::{
    self as service, PlotRowsReordered, SnowflakeOutlineGenerated, SnowflakeScenesGenerated,
    StoryBible,
};
use crate::domain::bible::{CharacterSheet, WorldEntry};
use crate::domain::escaleta::EscaletaState;
use crate::domain::plot::{PlotCellEdit, PlotLineInput};
use crate::domain::snowflake::SnowflakeState;
use crate::infrastructure::fs_repo::FsProjectRepo;

const STORE: FsProjectRepo = FsProjectRepo;

#[tauri::command]
pub async fn get_story_bible(state: State<'_, AppState>) -> AppResult<StoryBible> {
    with_project(state, |p| service::load_story(&STORE, &p.root)).await
}

/// Crea o sustituye la ficha de un personaje (nodo del binder).
#[tauri::command]
pub async fn save_character_sheet(
    state: State<'_, AppState>,
    sheet: CharacterSheet,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::save_character(&STORE, &mut p.index, &p.root, sheet)
    })
    .await
}

/// Crea o sustituye la ficha de un elemento del mundo (nodo del binder).
#[tauri::command]
pub async fn save_world_entry(
    state: State<'_, AppState>,
    entry: WorldEntry,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::save_world_entry(&STORE, &mut p.index, &p.root, entry)
    })
    .await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotLineSaved {
    pub story: StoryBible,
    pub line_id: String,
}

#[tauri::command]
pub async fn upsert_plot_line(
    state: State<'_, AppState>,
    input: PlotLineInput,
) -> AppResult<PlotLineSaved> {
    with_project(state, move |p| {
        let (story, line_id) = service::upsert_plot_line(&STORE, &mut p.index, &p.root, input)?;
        Ok(PlotLineSaved { story, line_id })
    })
    .await
}

#[tauri::command]
pub async fn delete_plot_line(
    state: State<'_, AppState>,
    line_id: String,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::delete_plot_line(&STORE, &mut p.index, &p.root, &line_id)
    })
    .await
}

#[tauri::command]
pub async fn reorder_plot_lines(
    state: State<'_, AppState>,
    line_ids: Vec<String>,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::reorder_plot_lines(&STORE, &mut p.index, &p.root, &line_ids)
    })
    .await
}

#[tauri::command]
pub async fn save_snowflake(
    state: State<'_, AppState>,
    snowflake: SnowflakeState,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::save_snowflake(&STORE, &mut p.index, &p.root, snowflake)
    })
    .await
}

/// Vuelca la lista de escenas del Snowflake al binder (sin duplicar las ya creadas).
#[tauri::command]
pub async fn generate_snowflake_scenes(
    state: State<'_, AppState>,
    parent_id: Option<String>,
) -> AppResult<SnowflakeScenesGenerated> {
    with_project(state, move |p| {
        service::generate_snowflake_scenes(&STORE, &mut p.index, &p.root, parent_id.as_deref())
    })
    .await
}

/// Vuelca el párrafo del Snowflake a la escaleta y crea (o completa) la trama principal.
#[tauri::command]
pub async fn generate_snowflake_outline(
    state: State<'_, AppState>,
) -> AppResult<SnowflakeOutlineGenerated> {
    with_project(state, |p| {
        service::generate_snowflake_outline(&STORE, &mut p.index, &p.root)
    })
    .await
}

/// Sustituye la escaleta (actos, secuencias y beats).
#[tauri::command]
pub async fn save_escaleta(
    state: State<'_, AppState>,
    escaleta: EscaletaState,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::save_escaleta(&STORE, &mut p.index, &p.root, escaleta)
    })
    .await
}

/// Crea, cambia o vacía una celda del Plot Grid.
#[tauri::command]
pub async fn upsert_plot_cell(
    state: State<'_, AppState>,
    cell: PlotCellEdit,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::upsert_plot_cell(&STORE, &mut p.index, &p.root, cell)
    })
    .await
}

/// Nuevo orden narrativo de las filas del Plot Grid (se aplica al binder).
#[tauri::command]
pub async fn reorder_plot_rows(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
) -> AppResult<PlotRowsReordered> {
    with_project(state, move |p| {
        service::reorder_plot_rows(&STORE, &mut p.index, &p.root, &node_ids)
    })
    .await
}
