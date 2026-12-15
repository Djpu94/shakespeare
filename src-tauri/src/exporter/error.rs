use thiserror::Error;

use super::config::ExportFormat;

/// Fallos propios de la compilación (sin E/S: esa la reporta la capa de aplicación).
#[derive(Debug, Error, PartialEq, Eq)]
pub enum CompileError {
    #[error("configuración de compilación no válida: {0}")]
    InvalidConfig(String),

    #[error("el formato {} no está disponible en esta compilación de skakespeare", .0.extension())]
    FormatUnavailable(ExportFormat),

    #[error("no se pudo generar el documento: {0}")]
    #[cfg_attr(
        not(any(feature = "export-docx", feature = "export-pdf")),
        allow(dead_code)
    )]
    Render(String),
}
