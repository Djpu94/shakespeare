//! Instantáneas (*snapshots*) de documentos: copias inmutables del texto de un
//! nodo en un momento dado. El texto vive en `snapshots/blobs/<id>.md` y los
//! metadatos en `snapshots/<id>.json`; ninguno de los dos se modifica nunca.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::error::DomainError;

pub const MAX_LABEL_CHARS: usize = 120;

/// Por qué se creó la instantánea.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SnapshotKind {
    /// La pidió el autor.
    #[default]
    Manual,
    /// Copia automática del borrador justo antes de restaurar otra.
    Safety,
}

impl SnapshotKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Manual => "manual",
            Self::Safety => "safety",
        }
    }

    pub fn parse(value: &str) -> Self {
        if value == "safety" {
            Self::Safety
        } else {
            Self::Manual
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotMeta {
    pub id: String,
    pub node_id: String,
    pub created_at: DateTime<Utc>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub word_count: u32,
    #[serde(default)]
    pub kind: SnapshotKind,
    /// SHA-256 (hex) del blob. Se verifica en cada lectura: un blob alterado
    /// fuera de la app se detecta en vez de restaurarse en silencio.
    #[serde(default)]
    pub content_hash: String,
}

/// Id ordenable por fecha y seguro como nombre de archivo:
/// `20261214T001530123Z-1a2b3c4d`.
pub fn new_snapshot_id(now: DateTime<Utc>) -> String {
    let suffix = Uuid::new_v4().simple().to_string();
    format!("{}-{}", now.format("%Y%m%dT%H%M%S%3fZ"), &suffix[..8])
}

/// Etiqueta opcional: sin espacios en los extremos ni saltos de línea; vacía = sin etiqueta.
pub fn normalize_label(label: Option<&str>) -> Result<Option<String>, DomainError> {
    let Some(label) = label else { return Ok(None) };
    let label = label.split_whitespace().collect::<Vec<_>>().join(" ");
    if label.is_empty() {
        return Ok(None);
    }
    if label.chars().count() > MAX_LABEL_CHARS {
        return Err(DomainError::InvalidName(format!(
            "la etiqueta de la instantánea admite como mucho {MAX_LABEL_CHARS} caracteres"
        )));
    }
    Ok(Some(label))
}

pub fn content_hash(body: impl AsRef<[u8]>) -> String {
    let digest = Sha256::digest(body.as_ref());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::binder::is_safe_id;

    #[test]
    fn ids_are_safe_and_sort_by_date() {
        let early = new_snapshot_id("2026-01-02T03:04:05.006Z".parse().unwrap());
        let late = new_snapshot_id("2026-11-02T03:04:05.006Z".parse().unwrap());
        assert!(is_safe_id(&early), "{early}");
        assert!(early.starts_with("20260102T030405006Z-"));
        assert!(early < late);
    }

    #[test]
    fn labels_are_trimmed_and_bounded() {
        assert_eq!(normalize_label(None).unwrap(), None);
        assert_eq!(normalize_label(Some("  \n ")).unwrap(), None);
        assert_eq!(
            normalize_label(Some("  Antes de\nla reescritura ")).unwrap(),
            Some("Antes de la reescritura".into())
        );
        assert!(normalize_label(Some(&"x".repeat(MAX_LABEL_CHARS + 1))).is_err());
    }

    #[test]
    fn hash_is_stable_sha256() {
        assert_eq!(
            content_hash("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn legacy_metadata_without_kind_or_hash_still_parses() {
        let meta: SnapshotMeta =
            serde_json::from_str(r#"{"id":"a","nodeId":"n","createdAt":"2026-01-01T00:00:00Z"}"#)
                .unwrap();
        assert_eq!(meta.kind, SnapshotKind::Manual);
        assert_eq!(meta.content_hash, "");
    }
}
