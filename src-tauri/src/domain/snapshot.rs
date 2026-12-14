use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Metadatos de una instantánea: `snapshots/<id>.json` junto a su texto `snapshots/<id>.md`.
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
}
