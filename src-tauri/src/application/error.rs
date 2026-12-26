use std::io;
use std::path::{Path, PathBuf};

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};
use thiserror::Error;

use crate::domain::error::DomainError;
use crate::exporter::error::CompileError;

pub type AppResult<T> = Result<T, AppError>;

/// Error único que cruza la frontera IPC. Se serializa como
/// `{ "kind": "<variante>", "message": "<texto para el usuario>" }`
/// (ver `AppErrorPayload` en `src/types/backend.ts`).
#[derive(Debug, Error)]
pub enum AppError {
    #[error(transparent)]
    Domain(#[from] DomainError),

    #[error("error de E/S en {}: {source}", .path.display())]
    Io {
        path: PathBuf,
        #[source]
        source: io::Error,
    },

    #[error("JSON no válido en {}: {source}", .path.display())]
    Json {
        path: PathBuf,
        #[source]
        source: serde_json::Error,
    },

    /// Fallo del índice SQLite. Se guarda como texto para que esta capa
    /// no dependa de `rusqlite`.
    #[error("error del índice de búsqueda: {0}")]
    Index(String),

    #[error("ya existe un proyecto en {}", .0.display())]
    ProjectAlreadyExists(PathBuf),

    #[error("{} no es un proyecto de skakespeare válido", .0.display())]
    NotAProject(PathBuf),

    #[error("la carpeta {} no existe o no es un directorio", .0.display())]
    DirectoryNotFound(PathBuf),

    #[error("no hay ningún proyecto abierto")]
    NoProjectOpen,

    /// El blob no coincide con el hash de sus metadatos (o falta): se modificó
    /// o se dañó fuera de la app y no se usa para no restaurar texto erróneo.
    #[error("la instantánea {0} está dañada o se modificó fuera de skakespeare")]
    SnapshotCorrupted(String),

    #[error(transparent)]
    Compile(#[from] CompileError),

    /// Ruta del archivo de salida rechazada (extensión, carpeta, dentro del proyecto...).
    #[error("ruta de salida no válida: {0}")]
    InvalidOutputPath(String),

    #[error("no se puede usar la imagen: {0}")]
    InvalidImage(String),

    /// Libro del que no se pueden copiar fichas.
    #[error("no se pueden copiar fichas de ese libro: {0}")]
    InvalidSource(String),

    #[error("error interno: {0}")]
    Internal(String),
}

impl AppError {
    pub fn io(path: &Path, source: io::Error) -> Self {
        Self::Io {
            path: path.to_path_buf(),
            source,
        }
    }

    pub fn json(path: &Path, source: serde_json::Error) -> Self {
        Self::Json {
            path: path.to_path_buf(),
            source,
        }
    }

    /// Discriminante estable para que el frontend decida qué mostrar.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Domain(DomainError::InvalidProjectName(_)) => "invalidProjectName",
            Self::Domain(DomainError::UnsupportedFormatVersion { .. }) => {
                "unsupportedFormatVersion"
            }
            Self::Domain(DomainError::InvalidBinderTree(_)) => "invalidBinderTree",
            Self::Domain(DomainError::NodeNotFound(_)) => "nodeNotFound",
            Self::Domain(DomainError::InvalidMove(_)) => "invalidMove",
            Self::Domain(DomainError::ProtectedNode(_)) => "protectedNode",
            Self::Domain(DomainError::NotInTrash(_)) => "notInTrash",
            Self::Domain(DomainError::ItemNotFound(_)) => "itemNotFound",
            Self::Domain(DomainError::InvalidName(_)) => "invalidName",
            Self::Domain(DomainError::NotADocument(_)) => "notADocument",
            Self::Domain(DomainError::InvalidReference(_)) => "invalidReference",
            Self::Io { .. } => "io",
            Self::Json { .. } => "json",
            Self::Index(_) => "index",
            Self::ProjectAlreadyExists(_) => "projectAlreadyExists",
            Self::NotAProject(_) => "notAProject",
            Self::DirectoryNotFound(_) => "directoryNotFound",
            Self::NoProjectOpen => "noProjectOpen",
            Self::SnapshotCorrupted(_) => "snapshotCorrupted",
            Self::Compile(CompileError::InvalidConfig(_)) => "invalidCompileConfig",
            Self::Compile(CompileError::Render(_)) => "compileFailed",
            Self::InvalidOutputPath(_) => "invalidOutputPath",
            Self::InvalidImage(_) => "invalidImage",
            Self::InvalidSource(_) => "invalidSource",
            Self::Internal(_) => "internal",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut payload = serializer.serialize_struct("AppError", 2)?;
        payload.serialize_field("kind", self.kind())?;
        payload.serialize_field("message", &self.to_string())?;
        payload.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_kind_and_message() {
        let json = serde_json::to_value(AppError::NoProjectOpen).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "kind": "noProjectOpen", "message": "no hay ningún proyecto abierto" })
        );
    }

    #[test]
    fn domain_errors_keep_their_own_kind() {
        let err: AppError = DomainError::InvalidProjectName("x".into()).into();
        assert_eq!(err.kind(), "invalidProjectName");
    }
}
