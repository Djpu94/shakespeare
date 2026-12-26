//! Backend de skakespeare.
//!
//! Capas (las dependencias solo apuntan hacia dentro):
//! - `domain`: modelos y reglas puras, sin E/S.
//! - `application`: casos de uso y puertos (traits) que la infraestructura implementa.
//! - `infrastructure`: disco (escritura atómica, repositorio de proyecto) y SQLite.
//! - `exporter`: compilación del manuscrito y exportadores (puro, sin E/S).
//! - `commands`: frontera IPC con el frontend (Tauri).

mod application;
mod commands;
mod domain;
mod exporter;
mod infrastructure;

#[cfg(test)]
mod integration_tests;

use commands::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Selector nativo de carpetas y confirmaciones; sin acceso a fs desde JS.
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .register_asynchronous_uri_scheme_protocol(
            commands::media::MEDIA_SCHEME,
            commands::media::serve_image,
        )
        .invoke_handler(tauri::generate_handler![
            commands::project::create_project,
            commands::project::open_project,
            commands::project::rebuild_project_index,
            commands::browse::list_folder,
            commands::browse::list_volumes,
            commands::browse::peek_project,
            commands::binder::get_binder,
            commands::binder::create_binder_node,
            commands::binder::rename_binder_node,
            commands::binder::move_binder_node,
            commands::binder::duplicate_binder_nodes,
            commands::binder::trash_binder_nodes,
            commands::binder::restore_binder_nodes,
            commands::binder::delete_binder_nodes,
            commands::binder::update_binder_metadata,
            commands::binder::upsert_taxonomy_item,
            commands::binder::delete_taxonomy_item,
            commands::binder::upsert_collection,
            commands::binder::delete_collection,
            commands::binder::resolve_collection,
            commands::binder::search_binder,
            commands::document::get_binder_document,
            commands::document::save_binder_document,
            commands::snapshot::create_snapshot,
            commands::snapshot::list_snapshots,
            commands::snapshot::restore_snapshot,
            commands::snapshot::diff_snapshot,
            commands::writing::get_writing_stats,
            commands::writing::update_project_targets,
            commands::writing::record_writing_time,
            commands::story::get_story_bible,
            commands::story::save_character_sheet,
            commands::story::save_world_entry,
            commands::story::save_relation,
            commands::story::delete_relation,
            commands::story::get_mentions,
            commands::story::ignore_mention,
            commands::story::set_type_icon,
            commands::story::save_sheet_template,
            commands::story::list_book_sheets,
            commands::story::copy_book_sheets,
            commands::media::import_images,
            commands::media::update_image_notes,
            commands::media::remove_unused_images,
            commands::story::upsert_plot_line,
            commands::story::delete_plot_line,
            commands::story::reorder_plot_lines,
            commands::story::save_snowflake,
            commands::story::generate_snowflake_scenes,
            commands::story::generate_snowflake_outline,
            commands::story::apply_escaleta_template,
            commands::story::create_escaleta_item,
            commands::story::update_escaleta_item,
            commands::story::delete_escaleta_item,
            commands::story::move_escaleta_item,
            commands::story::link_beat_scene,
            commands::story::create_scene_from_beat,
            commands::story::clean_escaleta_orphans,
            commands::story::upsert_plot_cell,
            commands::story::reorder_plot_rows,
            commands::compile::get_compile_defaults,
            commands::compile::preview_compile,
            commands::compile::run_compile,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar skakespeare");
}
