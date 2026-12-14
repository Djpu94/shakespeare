use thiserror::Error;

/// Violaciones de reglas del dominio. No contienen detalles de E/S ni de SQLite.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum DomainError {
    #[error("el nombre del proyecto no es válido: {0}")]
    InvalidProjectName(String),

    #[error("versión de formato {found} no soportada (esta versión de la app admite hasta la {supported})")]
    UnsupportedFormatVersion { found: u32, supported: u32 },

    #[error("el árbol del binder es inconsistente: {0}")]
    InvalidBinderTree(String),
}
