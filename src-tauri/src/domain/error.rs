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

    #[error("no existe el elemento del binder {0}")]
    NodeNotFound(String),

    #[error("movimiento no permitido: {0}")]
    InvalidMove(String),

    #[error("«{0}» es una carpeta del sistema y no se puede mover, duplicar ni eliminar")]
    ProtectedNode(String),

    #[error("«{0}» no está en la papelera; envíalo primero a la papelera")]
    NotInTrash(String),

    #[error("no existe {0}")]
    ItemNotFound(String),

    #[error("nombre no válido: {0}")]
    InvalidName(String),

    #[error("«{0}» es una carpeta y no tiene texto propio")]
    NotADocument(String),

    #[error("referencia no válida: {0}")]
    InvalidReference(String),
}
