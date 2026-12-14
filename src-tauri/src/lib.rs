//! Backend de skakespeare.
//!
//! Capas (las dependencias solo apuntan hacia dentro):
//! - `domain`: modelos y reglas puras, sin E/S.
//! - `application`: casos de uso y puertos (traits) que la infraestructura implementa.
//! - `infrastructure`: disco (escritura atómica, repositorio de proyecto) y SQLite.
//! - `commands`: frontera IPC con el frontend (Tauri).

mod application;
mod commands;
mod domain;
mod infrastructure;

use commands::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::project::create_project,
            commands::project::open_project,
            commands::project::rebuild_project_index,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar skakespeare");
}
