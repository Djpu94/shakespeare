use thiserror::Error;

/// Fallos propios de la compilación (sin E/S: esa la reporta la capa de aplicación).
#[derive(Debug, Error, PartialEq, Eq)]
pub enum CompileError {
    #[error("configuración de compilación no válida: {0}")]
    InvalidConfig(String),

    #[error("no se pudo generar el documento: {0}")]
    Render(String),
}
