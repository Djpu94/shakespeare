//! Tramas (`plots/plot_lines.json`) y su cruce con las escenas
//! (`plots/grid.json`, el Plot Grid). Todo se referencia por id: el título de
//! una trama vive solo en su `PlotLine`.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::bible::clamp_text;
use super::binder::{new_id, BinderNodeKind, BinderTreeState};
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

const MAX_TITLE_CHARS: usize = 80;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlotCategory {
    Main,
    #[default]
    Subplot,
    /// Arco interno de un personaje.
    CharacterArc,
    Theme,
}

/// Una trama (fila del Plot Grid).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotLine {
    pub id: String,
    pub title: String,
    /// Color en formato CSS (`#rrggbb`), opcional.
    #[serde(default)]
    pub color: Option<String>,
    pub order: u32,
    #[serde(default)]
    pub category: PlotCategory,
    #[serde(default)]
    pub description: String,
    /// Cómo debe resolverse la trama.
    #[serde(default)]
    pub target_resolution: String,
    /// Escena en la que debería quedar resuelta.
    #[serde(default)]
    pub resolution_node_id: Option<String>,
    /// Escenas seguidas que puede estar ausente antes de avisar.
    #[serde(default)]
    pub max_gap_scenes: Option<u32>,
}

/// Datos para crear (`id` ausente) o reemplazar una trama.
#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlotLineInput {
    pub id: Option<String>,
    pub title: String,
    pub color: Option<String>,
    pub category: PlotCategory,
    pub description: String,
    pub target_resolution: String,
    pub resolution_node_id: Option<String>,
    pub max_gap_scenes: Option<u32>,
}

/// Contenido de `plots/plot_lines.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotLinesState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub lines: Vec<PlotLine>,
}

impl PlotLinesState {
    pub fn ids(&self) -> HashSet<&str> {
        self.lines.iter().map(|l| l.id.as_str()).collect()
    }

    pub fn require(&self, id: &str) -> Result<&PlotLine, DomainError> {
        self.lines
            .iter()
            .find(|l| l.id == id)
            .ok_or_else(|| DomainError::ItemNotFound(format!("la trama {id}")))
    }

    /// Crea o sustituye una trama. Devuelve su id.
    pub fn upsert(
        &mut self,
        input: PlotLineInput,
        tree: &BinderTreeState,
    ) -> Result<String, DomainError> {
        let title = input.title.trim().to_string();
        if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
            return Err(DomainError::InvalidName(format!(
                "el nombre de la trama debe tener entre 1 y {MAX_TITLE_CHARS} caracteres"
            )));
        }
        let color = match input.color.map(|c| c.trim().to_lowercase()) {
            Some(c) if c.is_empty() => None,
            Some(c) if is_hex_color(&c) => Some(c),
            Some(c) => {
                return Err(DomainError::InvalidName(format!(
                    "«{c}» no es un color #rrggbb"
                )))
            }
            None => None,
        };
        let resolution_node_id = input.resolution_node_id.filter(|id| is_scene(tree, id));
        let id = match &input.id {
            Some(id) => {
                self.require(id)?;
                id.clone()
            }
            None => new_id(),
        };
        let order = self
            .lines
            .iter()
            .find(|l| l.id == id)
            .map_or(u32::try_from(self.lines.len()).unwrap_or(u32::MAX), |l| {
                l.order
            });
        let line = PlotLine {
            id: id.clone(),
            title,
            color,
            order,
            category: input.category,
            description: clamp_text(input.description),
            target_resolution: clamp_text(input.target_resolution),
            resolution_node_id,
            max_gap_scenes: input.max_gap_scenes.filter(|n| *n > 0),
        };
        match self.lines.iter_mut().find(|l| l.id == id) {
            Some(existing) => *existing = line,
            None => self.lines.push(line),
        }
        Ok(id)
    }

    pub fn delete(&mut self, id: &str) -> Result<(), DomainError> {
        self.require(id)?;
        self.lines.retain(|l| l.id != id);
        self.renumber();
        Ok(())
    }

    /// Nuevo orden: los ids dados primero (en ese orden), el resto detrás.
    pub fn reorder(&mut self, ids: &[String]) {
        let position = |id: &str| ids.iter().position(|x| x == id).unwrap_or(usize::MAX);
        self.lines.sort_by_key(|l| (position(&l.id), l.order));
        self.renumber();
    }

    fn renumber(&mut self) {
        for (order, line) in (0u32..).zip(self.lines.iter_mut()) {
            line.order = order;
        }
    }

    /// Quita referencias a escenas que ya no existen.
    pub fn prune(&mut self, tree: &BinderTreeState) -> bool {
        let mut changed = false;
        for line in &mut self.lines {
            if line
                .resolution_node_id
                .as_deref()
                .is_some_and(|id| !is_scene(tree, id))
            {
                line.resolution_node_id = None;
                changed = true;
            }
        }
        changed
    }
}

/// Intersección trama × escena (nodo del binder).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotCell {
    pub line_id: String,
    pub node_id: String,
    #[serde(default)]
    pub text: String,
}

/// Contenido de `plots/grid.json`. Las tramas vivían aquí (`lines`) antes de
/// `plot_lines.json`; se leen como respaldo si ese archivo falta.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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

    /// Marca (o desmarca) que la trama aparece en la escena. `text` solo se
    /// usa al crear la celda: no pisa una nota ya escrita.
    pub fn set_cell(&mut self, line_id: &str, node_id: &str, linked: bool, text: &str) -> bool {
        let existing = self
            .cells
            .iter()
            .position(|c| c.line_id == line_id && c.node_id == node_id);
        match (existing, linked) {
            (None, true) => {
                self.cells.push(PlotCell {
                    line_id: line_id.to_string(),
                    node_id: node_id.to_string(),
                    text: text.to_string(),
                });
                true
            }
            (Some(at), false) => {
                self.cells.remove(at);
                true
            }
            _ => false,
        }
    }

    /// Nota de la trama en la escena: crea la celda si no existía.
    pub fn set_text(&mut self, line_id: &str, node_id: &str, text: &str) -> bool {
        let text = clamp_text(text.to_string());
        match self
            .cells
            .iter_mut()
            .find(|c| c.line_id == line_id && c.node_id == node_id)
        {
            Some(cell) if cell.text == text => false,
            Some(cell) => {
                cell.text = text;
                true
            }
            None => {
                self.cells.push(PlotCell {
                    line_id: line_id.to_string(),
                    node_id: node_id.to_string(),
                    text,
                });
                true
            }
        }
    }

    /// Quita celdas de tramas o escenas que ya no existen.
    pub fn prune(&mut self, lines: &HashSet<&str>, tree: &BinderTreeState) -> bool {
        let before = self.cells.len();
        self.cells
            .retain(|c| lines.contains(c.line_id.as_str()) && tree.get(&c.node_id).is_some());
        self.cells.len() != before
    }
}

pub fn is_scene(tree: &BinderTreeState, id: &str) -> bool {
    tree.get(id)
        .is_some_and(|n| matches!(n.kind, BinderNodeKind::Scene | BinderNodeKind::Chapter))
}

fn is_hex_color(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn empty_tree() -> BinderTreeState {
        BinderTreeState {
            format_version: FORMAT_VERSION,
            nodes: Vec::new(),
        }
    }

    #[test]
    fn upsert_validates_and_keeps_order() {
        let tree = empty_tree();
        let mut state = PlotLinesState {
            format_version: FORMAT_VERSION,
            lines: Vec::new(),
        };
        let a = state
            .upsert(
                PlotLineInput {
                    title: " Venganza ".into(),
                    color: Some("#AA0000".into()),
                    category: PlotCategory::Main,
                    max_gap_scenes: Some(0),
                    resolution_node_id: Some("no-existe".into()),
                    ..PlotLineInput::default()
                },
                &tree,
            )
            .unwrap();
        let b = state
            .upsert(
                PlotLineInput {
                    title: "Amor".into(),
                    max_gap_scenes: Some(4),
                    ..PlotLineInput::default()
                },
                &tree,
            )
            .unwrap();
        let line = state.require(&a).unwrap();
        assert_eq!(line.title, "Venganza");
        assert_eq!(line.color.as_deref(), Some("#aa0000"));
        assert_eq!(line.max_gap_scenes, None);
        assert_eq!(line.resolution_node_id, None);
        assert_eq!(state.require(&b).unwrap().order, 1);

        // Renombrar conserva id y orden.
        state
            .upsert(
                PlotLineInput {
                    id: Some(a.clone()),
                    title: "Venganza fría".into(),
                    ..PlotLineInput::default()
                },
                &tree,
            )
            .unwrap();
        assert_eq!(state.require(&a).unwrap().order, 0);
        assert_eq!(state.lines.len(), 2);

        assert!(state
            .upsert(
                PlotLineInput {
                    title: "x".into(),
                    color: Some("rojo".into()),
                    ..PlotLineInput::default()
                },
                &tree
            )
            .is_err());
        assert!(state
            .upsert(
                PlotLineInput {
                    title: "  ".into(),
                    ..PlotLineInput::default()
                },
                &tree
            )
            .is_err());

        state.reorder(std::slice::from_ref(&b));
        assert_eq!(state.lines[0].id, b);
        state.delete(&b).unwrap();
        assert_eq!(state.lines[0].order, 0);
    }

    #[test]
    fn cells_toggle_without_duplicates() {
        let mut grid = PlotGridState::empty();
        assert!(grid.set_cell("t", "n", true, "aparece"));
        assert!(!grid.set_cell("t", "n", true, "otra"));
        assert_eq!(grid.cells[0].text, "aparece");
        assert!(grid.set_cell("t", "n", false, ""));
        assert!(grid.cells.is_empty());
        assert!(grid.set_text("t", "n", "nota"));
        assert!(!grid.set_text("t", "n", "nota"));
        assert_eq!(grid.cells[0].text, "nota");
    }

    #[test]
    fn old_lines_without_new_fields_load() {
        let grid: PlotGridState =
            serde_json::from_str(r##"{"lines":[{"id":"a","title":"A","order":0}]}"##).unwrap();
        assert_eq!(grid.lines[0].category, PlotCategory::Subplot);
        assert_eq!(grid.lines[0].max_gap_scenes, None);
    }
}
