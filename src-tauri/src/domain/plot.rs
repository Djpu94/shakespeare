//! Tramas (`plots/plot_lines.json`) y su cruce con las escenas
//! (`plots/plot_cells.json`, el Plot Grid). Todo se referencia por id: el título de
//! una trama vive solo en su `PlotLine`.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use super::bible::clamp_text;
use super::binder::{new_id, BinderNodeKind, BinderRole, BinderTreeState};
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

/// Cómo participa una trama en una escena.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlotRole {
    Setup,
    Escalation,
    Midpoint,
    Twist,
    Crisis,
    Payoff,
    /// Aparece sin hacerla avanzar (por defecto, y lo de las celdas antiguas).
    #[default]
    Mention,
    /// No participa: la celda solo guarda una nota.
    None,
}

pub const MIN_INTENSITY: u8 = 1;
pub const MAX_INTENSITY: u8 = 5;
pub const DEFAULT_INTENSITY: u8 = 3;
/// Resumen de una o dos líneas.
pub const MAX_CELL_SUMMARY_CHARS: usize = 280;

fn default_intensity() -> u8 {
    DEFAULT_INTENSITY
}

/// Intersección trama × escena (nodo del binder): una celda del Plot Grid.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotCell {
    pub line_id: String,
    pub node_id: String,
    #[serde(default)]
    pub role: PlotRole,
    /// Qué avanza la trama aquí. `text` en `grid.json` (formato anterior).
    #[serde(default, alias = "text")]
    pub summary: String,
    /// 1 (apenas) – 5 (máxima tensión).
    #[serde(default = "default_intensity")]
    pub intensity: u8,
    /// Personajes implicados (nodos del binder).
    #[serde(default)]
    pub character_ids: Vec<String>,
}

/// Datos de una celda en `plots/plot_cells.json` (la clave da escena y trama).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotCellData {
    #[serde(default)]
    pub role: PlotRole,
    #[serde(default)]
    pub summary: String,
    #[serde(default = "default_intensity")]
    pub intensity: u8,
    #[serde(default)]
    pub character_ids: Vec<String>,
}

/// Contenido de `plots/plot_cells.json`: celdas por clave `${nodeId}::${plotLineId}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotCellsFile {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub cells: BTreeMap<String, PlotCellData>,
}

pub fn cell_key(node_id: &str, line_id: &str) -> String {
    format!("{node_id}::{line_id}")
}

/// Edición de una celda (crear, cambiar o vaciar).
#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlotCellEdit {
    pub line_id: String,
    pub node_id: String,
    pub role: PlotRole,
    pub summary: String,
    pub intensity: u8,
    pub character_ids: Vec<String>,
}

/// Las celdas del Plot Grid en memoria. `lines` solo se rellena al leer el
/// proyecto entero (índice) o desde el `grid.json` antiguo, donde vivían.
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

    /// Desde `plot_cells.json`. Las claves mal formadas se ignoran.
    pub fn from_file(file: PlotCellsFile) -> Self {
        let cells = file
            .cells
            .into_iter()
            .filter_map(|(key, data)| {
                let (node_id, line_id) = key.split_once("::")?;
                if node_id.is_empty() || line_id.is_empty() {
                    return None;
                }
                Some(PlotCell {
                    line_id: line_id.to_string(),
                    node_id: node_id.to_string(),
                    role: data.role,
                    summary: data.summary,
                    intensity: data.intensity.clamp(MIN_INTENSITY, MAX_INTENSITY),
                    character_ids: data.character_ids,
                })
            })
            .collect();
        Self {
            format_version: file.format_version,
            lines: Vec::new(),
            cells,
        }
    }

    pub fn to_file(&self) -> PlotCellsFile {
        PlotCellsFile {
            format_version: self.format_version,
            cells: self
                .cells
                .iter()
                .map(|c| {
                    (
                        cell_key(&c.node_id, &c.line_id),
                        PlotCellData {
                            role: c.role,
                            summary: c.summary.clone(),
                            intensity: c.intensity,
                            character_ids: c.character_ids.clone(),
                        },
                    )
                })
                .collect(),
        }
    }

    pub fn get(&self, line_id: &str, node_id: &str) -> Option<&PlotCell> {
        self.cells
            .iter()
            .find(|c| c.line_id == line_id && c.node_id == node_id)
    }

    /// Crea la celda si no existe (no pisa lo ya escrito). Para el Snowflake.
    pub fn ensure_cell(
        &mut self,
        line_id: &str,
        node_id: &str,
        role: PlotRole,
        summary: &str,
    ) -> bool {
        if self.get(line_id, node_id).is_some() {
            return false;
        }
        self.cells.push(PlotCell {
            line_id: line_id.to_string(),
            node_id: node_id.to_string(),
            role,
            summary: clamp_summary(summary),
            intensity: DEFAULT_INTENSITY,
            character_ids: Vec::new(),
        });
        true
    }

    /// Aplica la edición (trama y escena ya validadas). Sin participación ni
    /// resumen, la celda desaparece. Devuelve si algo cambió.
    pub fn upsert(&mut self, edit: PlotCellEdit, is_character: impl Fn(&str) -> bool) -> bool {
        let summary = clamp_summary(&edit.summary);
        let at = self
            .cells
            .iter()
            .position(|c| c.line_id == edit.line_id && c.node_id == edit.node_id);
        if edit.role == PlotRole::None && summary.is_empty() {
            return at.map(|i| self.cells.remove(i)).is_some();
        }
        let mut character_ids: Vec<String> = Vec::new();
        for id in edit.character_ids {
            if is_character(&id) && !character_ids.contains(&id) {
                character_ids.push(id);
            }
        }
        let cell = PlotCell {
            line_id: edit.line_id,
            node_id: edit.node_id,
            role: edit.role,
            summary,
            intensity: if edit.intensity == 0 {
                DEFAULT_INTENSITY
            } else {
                edit.intensity.clamp(MIN_INTENSITY, MAX_INTENSITY)
            },
            character_ids,
        };
        match at {
            Some(i) if self.cells[i] == cell => false,
            Some(i) => {
                self.cells[i] = cell;
                true
            }
            None => {
                self.cells.push(cell);
                true
            }
        }
    }

    /// Quita celdas de tramas o escenas que ya no existen, y personajes borrados.
    pub fn prune(
        &mut self,
        lines: &HashSet<&str>,
        tree: &BinderTreeState,
        is_character: impl Fn(&str) -> bool,
    ) -> bool {
        let before = self.cells.clone();
        self.cells
            .retain(|c| lines.contains(c.line_id.as_str()) && tree.get(&c.node_id).is_some());
        for cell in &mut self.cells {
            cell.character_ids.retain(|id| is_character(id));
        }
        self.cells != before
    }
}

fn clamp_summary(text: &str) -> String {
    text.trim().chars().take(MAX_CELL_SUMMARY_CHARS).collect()
}

/// Filas del Plot Grid: escenas y capítulos del manuscrito (fuera de la
/// papelera) en orden de lectura, el orden del binder.
pub fn plot_rows(tree: &BinderTreeState) -> Vec<String> {
    let Some(root) = tree.root_with_role(BinderRole::Manuscript) else {
        return Vec::new();
    };
    let root = root.id.clone();
    tree.display_order()
        .into_iter()
        .filter(|id| {
            *id != root
                && is_scene(tree, id)
                && tree.is_self_or_ancestor(&root, id)
                && !tree.is_in_trash(id)
        })
        .collect()
}

/// Reordena las filas: `order` es el nuevo orden de lectura (todas las filas).
/// Cada fila se queda en su capítulo o carpeta; entre hermanos se reparten los
/// huecos de las filas según el nuevo orden. Si ese orden exige cambiar alguna
/// de contenedor, se rechaza. Devuelve los nodos cuya posición cambió.
pub fn reorder_rows(
    tree: &mut BinderTreeState,
    order: &[String],
    now: DateTime<Utc>,
) -> Result<Vec<String>, DomainError> {
    let rows = plot_rows(tree);
    let mut expected = rows.clone();
    expected.sort();
    let mut given = order.to_vec();
    given.sort();
    if expected != given {
        return Err(DomainError::InvalidMove(
            "el nuevo orden debe incluir exactamente las escenas del manuscrito".into(),
        ));
    }
    if rows == order {
        return Ok(Vec::new());
    }
    let rank: HashMap<&str, usize> = order
        .iter()
        .enumerate()
        .map(|(i, id)| (id.as_str(), i))
        .collect();
    let parents: BTreeSet<Option<String>> = rows
        .iter()
        .filter_map(|id| tree.get(id).map(|n| n.parent_id.clone()))
        .collect();
    let mut moved = Vec::new();
    for parent in parents {
        let siblings = tree.children_ids(parent.as_deref());
        let mut ranked: Vec<&String> = siblings
            .iter()
            .filter(|id| rank.contains_key(id.as_str()))
            .collect();
        ranked.sort_by_key(|id| rank[id.as_str()]);
        let mut ranked = ranked.into_iter().cloned();
        let arranged: Vec<String> = siblings
            .iter()
            .map(|id| {
                if rank.contains_key(id.as_str()) {
                    ranked.next().unwrap_or_else(|| id.clone())
                } else {
                    id.clone()
                }
            })
            .collect();
        for (position, id) in (0u32..).zip(arranged) {
            let node = tree.require_mut(&id)?;
            if node.order != position {
                node.order = position;
                node.updated_at = now;
                moved.push(id);
            }
        }
    }
    if plot_rows(tree) != order {
        return Err(DomainError::InvalidMove(
            "ese orden obliga a cambiar escenas de capítulo o carpeta: muévelas desde el binder"
                .into(),
        ));
    }
    Ok(moved)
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

    fn edit(role: PlotRole, summary: &str) -> PlotCellEdit {
        PlotCellEdit {
            line_id: "t".into(),
            node_id: "n".into(),
            role,
            summary: summary.into(),
            intensity: 9,
            character_ids: vec!["ana".into(), "x".into(), "ana".into()],
        }
    }

    #[test]
    fn upsert_normalizes_and_clears_cells() {
        let mut grid = PlotGridState::empty();
        let is_character = |id: &str| id == "ana";
        assert!(grid.upsert(edit(PlotRole::Setup, "  Ana llega  "), is_character));
        let cell = grid.get("t", "n").unwrap();
        assert_eq!(cell.summary, "Ana llega");
        assert_eq!(cell.intensity, MAX_INTENSITY);
        assert_eq!(cell.character_ids, vec!["ana".to_string()]);
        assert!(!grid.upsert(edit(PlotRole::Setup, "Ana llega"), is_character));
        // Sin participación pero con nota: se conserva, inactiva.
        assert!(grid.upsert(edit(PlotRole::None, "nota"), is_character));
        assert_eq!(grid.get("t", "n").unwrap().role, PlotRole::None);
        assert!(grid.upsert(edit(PlotRole::None, " "), is_character));
        assert!(grid.cells.is_empty());
        assert!(grid.ensure_cell("t", "n", PlotRole::Payoff, "fin"));
        assert!(!grid.ensure_cell("t", "n", PlotRole::Setup, "otro"));
    }

    #[test]
    fn cells_file_round_trip_and_legacy_text() {
        let mut grid = PlotGridState::empty();
        grid.upsert(edit(PlotRole::Twist, "giro"), |_| true);
        let file = grid.to_file();
        assert!(file.cells.contains_key("n::t"));
        let json = serde_json::to_string(&file).unwrap();
        let back = PlotGridState::from_file(serde_json::from_str(&json).unwrap());
        assert_eq!(back.cells, grid.cells);

        let legacy: PlotGridState =
            serde_json::from_str(r#"{"cells":[{"lineId":"t","nodeId":"n","text":"antes"}]}"#)
                .unwrap();
        assert_eq!(legacy.cells[0].summary, "antes");
        assert_eq!(legacy.cells[0].role, PlotRole::Mention);
        assert_eq!(legacy.cells[0].intensity, DEFAULT_INTENSITY);
    }

    #[test]
    fn old_lines_without_new_fields_load() {
        let grid: PlotGridState =
            serde_json::from_str(r##"{"lines":[{"id":"a","title":"A","order":0}]}"##).unwrap();
        assert_eq!(grid.lines[0].category, PlotCategory::Subplot);
        assert_eq!(grid.lines[0].max_gap_scenes, None);
    }
}
