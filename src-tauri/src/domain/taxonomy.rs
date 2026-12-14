//! Labels, estados y keywords del proyecto (`binder/taxonomy.json`).
//! Los nodos guardan solo los ids; renombrar o recolorear no toca `tree.json`.

use serde::{Deserialize, Serialize};

use super::binder::{new_id, BinderTreeState};
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

const MAX_NAME_CHARS: usize = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxonomyItem {
    pub id: String,
    pub name: String,
    /// Color CSS `#rrggbb`, opcional.
    #[serde(default)]
    pub color: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TaxonomyKind {
    Label,
    Status,
    Keyword,
}

impl TaxonomyKind {
    fn noun(self) -> &'static str {
        match self {
            Self::Label => "la etiqueta",
            Self::Status => "el estado",
            Self::Keyword => "la palabra clave",
        }
    }
}

/// Datos para crear (`id` ausente) o editar (`id` presente) un elemento.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxonomyItemInput {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
}

/// Contenido de `binder/taxonomy.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderTaxonomy {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub labels: Vec<TaxonomyItem>,
    #[serde(default)]
    pub statuses: Vec<TaxonomyItem>,
    #[serde(default)]
    pub keywords: Vec<TaxonomyItem>,
}

impl BinderTaxonomy {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            labels: Vec::new(),
            statuses: Vec::new(),
            keywords: Vec::new(),
        }
    }

    /// Valores iniciales de un proyecto nuevo.
    pub fn default_seed() -> Self {
        let item = |name: &str, color: &str| TaxonomyItem {
            id: new_id(),
            name: name.to_string(),
            color: Some(color.to_string()),
        };
        Self {
            format_version: FORMAT_VERSION,
            labels: vec![
                item("Trama principal", "#6366f1"),
                item("Subtrama", "#f59e0b"),
                item("Idea", "#10b981"),
            ],
            statuses: vec![
                item("Por hacer", "#64748b"),
                item("Borrador", "#eab308"),
                item("En revisión", "#3b82f6"),
                item("Final", "#22c55e"),
            ],
            keywords: Vec::new(),
        }
    }

    pub fn items(&self, kind: TaxonomyKind) -> &[TaxonomyItem] {
        match kind {
            TaxonomyKind::Label => &self.labels,
            TaxonomyKind::Status => &self.statuses,
            TaxonomyKind::Keyword => &self.keywords,
        }
    }

    fn items_mut(&mut self, kind: TaxonomyKind) -> &mut Vec<TaxonomyItem> {
        match kind {
            TaxonomyKind::Label => &mut self.labels,
            TaxonomyKind::Status => &mut self.statuses,
            TaxonomyKind::Keyword => &mut self.keywords,
        }
    }

    fn require(&self, kind: TaxonomyKind, id: &str) -> Result<&TaxonomyItem, DomainError> {
        self.items(kind)
            .iter()
            .find(|i| i.id == id)
            .ok_or_else(|| DomainError::ItemNotFound(format!("{} {id}", kind.noun())))
    }

    pub fn require_label(&self, id: &str) -> Result<(), DomainError> {
        self.require(TaxonomyKind::Label, id).map(|_| ())
    }

    pub fn require_status(&self, id: &str) -> Result<(), DomainError> {
        self.require(TaxonomyKind::Status, id).map(|_| ())
    }

    pub fn require_keyword(&self, id: &str) -> Result<(), DomainError> {
        self.require(TaxonomyKind::Keyword, id).map(|_| ())
    }

    /// Crea o actualiza un elemento. Los nombres son únicos por tipo (sin
    /// distinguir mayúsculas). Devuelve el id.
    pub fn upsert(
        &mut self,
        kind: TaxonomyKind,
        input: TaxonomyItemInput,
    ) -> Result<String, DomainError> {
        let name = input.name.trim().to_string();
        if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
            return Err(DomainError::InvalidName(format!(
                "el nombre debe tener entre 1 y {MAX_NAME_CHARS} caracteres"
            )));
        }
        let color = match input.color {
            Some(c) if !c.trim().is_empty() => Some(normalize_color(&c)?),
            _ => None,
        };
        let duplicate = self.items(kind).iter().any(|i| {
            i.name.to_lowercase() == name.to_lowercase() && Some(&i.id) != input.id.as_ref()
        });
        if duplicate {
            return Err(DomainError::InvalidName(format!("ya existe «{name}»")));
        }

        match input.id {
            Some(id) => {
                let item = self
                    .items_mut(kind)
                    .iter_mut()
                    .find(|i| i.id == id)
                    .ok_or_else(|| DomainError::ItemNotFound(format!("{} {id}", kind.noun())))?;
                item.name = name;
                item.color = color;
                Ok(id)
            }
            None => {
                let id = new_id();
                self.items_mut(kind).push(TaxonomyItem {
                    id: id.clone(),
                    name,
                    color,
                });
                Ok(id)
            }
        }
    }

    /// Elimina el elemento y sus referencias en los nodos. Devuelve cuántos
    /// nodos se modificaron.
    pub fn delete(
        &mut self,
        kind: TaxonomyKind,
        id: &str,
        tree: &mut BinderTreeState,
    ) -> Result<usize, DomainError> {
        self.require(kind, id)?;
        self.items_mut(kind).retain(|i| i.id != id);

        let mut touched = 0;
        for node in &mut tree.nodes {
            let changed = match kind {
                TaxonomyKind::Label if node.label_id.as_deref() == Some(id) => {
                    node.label_id = None;
                    true
                }
                TaxonomyKind::Status if node.status_id.as_deref() == Some(id) => {
                    node.status_id = None;
                    true
                }
                TaxonomyKind::Keyword if node.keyword_ids.iter().any(|k| k == id) => {
                    node.keyword_ids.retain(|k| k != id);
                    true
                }
                _ => false,
            };
            if changed {
                touched += 1;
            }
        }
        Ok(touched)
    }
}

/// Acepta `#rgb` o `#rrggbb` y devuelve `#rrggbb` en minúsculas.
fn normalize_color(input: &str) -> Result<String, DomainError> {
    let hex = input.trim().trim_start_matches('#');
    let valid = hex.chars().all(|c| c.is_ascii_hexdigit());
    match (valid, hex.len()) {
        (true, 6) => Ok(format!("#{}", hex.to_ascii_lowercase())),
        (true, 3) => Ok(format!(
            "#{}",
            hex.chars()
                .flat_map(|c| [c, c])
                .collect::<String>()
                .to_ascii_lowercase()
        )),
        _ => Err(DomainError::InvalidName(format!(
            "color no válido: {input}"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::binder::{BinderNodeKind, BinderNodeMeta};
    use chrono::Utc;

    fn input(name: &str, color: Option<&str>) -> TaxonomyItemInput {
        TaxonomyItemInput {
            id: None,
            name: name.into(),
            color: color.map(Into::into),
        }
    }

    #[test]
    fn upsert_validates_names_and_colors() {
        let mut t = BinderTaxonomy::empty();
        let id = t
            .upsert(TaxonomyKind::Keyword, input(" Noche ", Some("#ABC")))
            .unwrap();
        assert_eq!(t.keywords[0].name, "Noche");
        assert_eq!(t.keywords[0].color.as_deref(), Some("#aabbcc"));
        assert!(t
            .upsert(TaxonomyKind::Keyword, input("noche", None))
            .is_err());
        assert!(t.upsert(TaxonomyKind::Keyword, input("", None)).is_err());
        assert!(t
            .upsert(TaxonomyKind::Keyword, input("Día", Some("rojo")))
            .is_err());

        let renamed = TaxonomyItemInput {
            id: Some(id.clone()),
            name: "NOCHE".into(),
            color: None,
        };
        assert_eq!(t.upsert(TaxonomyKind::Keyword, renamed).unwrap(), id);
        assert_eq!(t.keywords[0].name, "NOCHE");
    }

    #[test]
    fn delete_removes_references_from_nodes() {
        let mut t = BinderTaxonomy::default_seed();
        let label = t.labels[0].id.clone();
        let mut node = BinderNodeMeta::new(BinderNodeKind::Scene, "E", None, 0, Utc::now());
        node.label_id = Some(label.clone());
        let mut tree = BinderTreeState {
            format_version: 1,
            nodes: vec![node],
        };

        assert_eq!(t.delete(TaxonomyKind::Label, &label, &mut tree).unwrap(), 1);
        assert!(tree.nodes[0].label_id.is_none());
        assert!(t.delete(TaxonomyKind::Label, &label, &mut tree).is_err());
    }
}
