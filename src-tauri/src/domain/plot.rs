use serde::{Deserialize, Serialize};

use super::project::{current_format_version, FORMAT_VERSION};

/// Una trama (fila del Plot Grid).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotLine {
    pub id: String,
    pub title: String,
    /// Color en formato CSS (`#rrggbb`), opcional.
    #[serde(default)]
    pub color: Option<String>,
    pub order: u32,
}

/// Intersección trama × escena (nodo del binder).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotCell {
    pub line_id: String,
    pub node_id: String,
    #[serde(default)]
    pub text: String,
}

/// Contenido de `plots/grid.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotGridState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub lines: Vec<PlotLine>,
    #[serde(default)]
    pub cells: Vec<PlotCell>,
}

impl PlotGridState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            lines: Vec::new(),
            cells: Vec::new(),
        }
    }
}
