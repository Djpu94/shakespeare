//! Comandos IPC de la biblia (personajes y mundo), las tramas y el asistente
//! Snowflake.

use std::path::Path;

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::copy_service::{self, BookSheets, SheetsCopied};
use crate::application::error::AppResult;
use crate::application::mention_service::{self, load_mentions, DocumentMentions};
use crate::application::story_service::{
    self as service, EscaletaItemCreated, EscaletaOrphansCleaned, PlotRowsReordered,
    SceneFromBeatCreated, SnowflakeOutlineGenerated, SnowflakeScenesGenerated, StoryBible,
};
use crate::domain::bible::{CharacterSheet, SheetType, WorldEntry};
use crate::domain::escaleta::{EscaletaKind, EscaletaTemplate, EscaletaUpdate};
use crate::domain::icons::NodeIcon;
use crate::domain::plot::{PlotCellEdit, PlotLineInput};
use crate::domain::relations::Relation;
use crate::domain::snowflake::SnowflakeState;
use crate::domain::templates::{FieldDef, SheetTemplate};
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

/// Crea (sin `id`) o cambia una relación entre dos fichas.
#[tauri::command]
pub async fn save_relation(
    state: State<'_, AppState>,
    relation: Relation,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::save_relation(&STORE, &mut p.index, &p.root, relation)
    })
    .await
}

#[tauri::command]
pub async fn delete_relation(
    state: State<'_, AppState>,
    relation_id: String,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::delete_relation(&STORE, &mut p.index, &p.root, &relation_id)
    })
    .await
}

/// Fichas nombradas en cada documento, enlazadas o solo detectadas.
#[tauri::command]
pub async fn get_mentions(state: State<'_, AppState>) -> AppResult<Vec<DocumentMentions>> {
    with_project(state, |p| load_mentions(&STORE, &p.index, &p.root)).await
}

/// Descarta (o vuelve a proponer) los nombres detectados de una ficha en un documento.
#[tauri::command]
pub async fn ignore_mention(
    state: State<'_, AppState>,
    node_id: String,
    target_id: String,
    ignored: bool,
) -> AppResult<Vec<DocumentMentions>> {
    with_project(state, move |p| {
        mention_service::ignore_mention(
            &STORE,
            &mut p.index,
            &p.root,
            &node_id,
            &target_id,
            ignored,
        )
    })
    .await
}

/// Icono de un rol o categoría; `null` vuelve al de serie.
#[tauri::command]
pub async fn set_type_icon(
    state: State<'_, AppState>,
    sheet_type: SheetType,
    icon: Option<NodeIcon>,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::set_type_icon(&STORE, &mut p.index, &p.root, sheet_type, icon)
    })
    .await
}

/// Fichas de otro libro (`*.skakespeare`), que solo se lee.
#[tauri::command]
pub async fn list_book_sheets(state: State<'_, AppState>, path: String) -> AppResult<BookSheets> {
    with_project(state, move |p| {
        copy_service::list_sheets(&STORE, &p.root, Path::new(&path))
    })
    .await
}

/// Copia fichas de otro libro a este.
#[tauri::command]
pub async fn copy_book_sheets(
    state: State<'_, AppState>,
    path: String,
    node_ids: Vec<String>,
    with_templates: bool,
) -> AppResult<SheetsCopied> {
    with_project(state, move |p| {
        let source = Path::new(&path);
        copy_service::copy_sheets(
            &STORE,
            &mut p.index,
            &p.root,
            source,
            &node_ids,
            with_templates,
        )
    })
    .await
}

/// Campos de un rol o categoría; `template: null` vuelve a los de serie.
#[tauri::command]
pub async fn save_sheet_template(
    state: State<'_, AppState>,
    sheet_type: SheetType,
    template: Option<SheetTemplate>,
    fields: Vec<FieldDef>,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::save_sheet_template(&STORE, &mut p.index, &p.root, sheet_type, template, fields)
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

/// Sustituye la estructura de la escaleta por una plantilla.
#[tauri::command]
pub async fn apply_escaleta_template(
    state: State<'_, AppState>,
    template: EscaletaTemplate,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::apply_escaleta_template(&STORE, &mut p.index, &p.root, template)
    })
    .await
}

/// Crea un acto, una secuencia (en `parentId`, un acto) o un beat (en
/// `parentId`, una secuencia).
#[tauri::command]
pub async fn create_escaleta_item(
    state: State<'_, AppState>,
    kind: EscaletaKind,
    parent_id: Option<String>,
    position: Option<usize>,
    title: String,
) -> AppResult<EscaletaItemCreated> {
    with_project(state, move |p| {
        service::create_escaleta_item(
            &STORE,
            &mut p.index,
            &p.root,
            kind,
            parent_id.as_deref(),
            position,
            &title,
        )
    })
    .await
}

#[tauri::command]
pub async fn update_escaleta_item(
    state: State<'_, AppState>,
    update: EscaletaUpdate,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::update_escaleta_item(&STORE, &mut p.index, &p.root, update)
    })
    .await
}

#[tauri::command]
pub async fn delete_escaleta_item(
    state: State<'_, AppState>,
    kind: EscaletaKind,
    id: String,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::delete_escaleta_item(&STORE, &mut p.index, &p.root, kind, &id)
    })
    .await
}

/// Mueve un elemento a `position` dentro de `parentId` (reordenar).
#[tauri::command]
pub async fn move_escaleta_item(
    state: State<'_, AppState>,
    kind: EscaletaKind,
    id: String,
    parent_id: Option<String>,
    position: usize,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::move_escaleta_item(
            &STORE,
            &mut p.index,
            &p.root,
            kind,
            &id,
            parent_id.as_deref(),
            position,
        )
    })
    .await
}

/// Vincula o desvincula una escena del binder con un beat.
#[tauri::command]
pub async fn link_beat_scene(
    state: State<'_, AppState>,
    beat_id: String,
    node_id: String,
    linked: bool,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::link_beat_scene(&STORE, &mut p.index, &p.root, &beat_id, &node_id, linked)
    })
    .await
}

/// Crea una escena en el binder a partir de un beat y la vincula.
#[tauri::command]
pub async fn create_scene_from_beat(
    state: State<'_, AppState>,
    beat_id: String,
    parent_id: Option<String>,
) -> AppResult<SceneFromBeatCreated> {
    with_project(state, move |p| {
        service::create_scene_from_beat(
            &STORE,
            &mut p.index,
            &p.root,
            &beat_id,
            parent_id.as_deref(),
        )
    })
    .await
}

/// Quita las referencias huérfanas de la escaleta.
#[tauri::command]
pub async fn clean_escaleta_orphans(
    state: State<'_, AppState>,
) -> AppResult<EscaletaOrphansCleaned> {
    with_project(state, |p| {
        service::clean_escaleta_orphans(&STORE, &mut p.index, &p.root)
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
