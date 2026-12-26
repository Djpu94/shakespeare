//! Modelo del binder: nodos, roles de las carpetas del sistema y consultas
//! sobre el árbol. Las mutaciones viven en `binder_ops.rs`.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::annotations::published_text;
use super::error::DomainError;
use super::icons::NodeIcon;
use super::project::current_format_version;

const MAX_ID_LEN: usize = 64;
pub const MAX_TITLE_CHARS: usize = 200;

/// Tipo de nodo. Todos salvo `Folder` tienen un `.md` asociado.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BinderNodeKind {
    Folder,
    Chapter,
    Scene,
    Character,
    Location,
    Note,
}

impl BinderNodeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Folder => "folder",
            Self::Chapter => "chapter",
            Self::Scene => "scene",
            Self::Character => "character",
            Self::Location => "location",
            Self::Note => "note",
        }
    }

    pub fn has_text(self) -> bool {
        self != Self::Folder
    }
}

/// Carpetas raíz del sistema. Hay como mucho una de cada, siempre en el nivel superior,
/// y no se pueden mover, duplicar ni eliminar (sí renombrar).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BinderRole {
    Manuscript,
    Characters,
    World,
    Research,
    Templates,
    Trash,
}

impl BinderRole {
    pub const ALL: [BinderRole; 6] = [
        Self::Manuscript,
        Self::Characters,
        Self::World,
        Self::Research,
        Self::Templates,
        Self::Trash,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Manuscript => "manuscript",
            Self::Characters => "characters",
            Self::World => "world",
            Self::Research => "research",
            Self::Templates => "templates",
            Self::Trash => "trash",
        }
    }

    pub fn default_title(self) -> &'static str {
        match self {
            Self::Manuscript => "Manuscrito",
            Self::Characters => "Personajes",
            Self::World => "Mundo",
            Self::Research => "Investigación",
            Self::Templates => "Plantillas",
            Self::Trash => "Papelera",
        }
    }
}

/// Metadatos de un nodo del binder. `tree.json` guarda una lista plana
/// (`parentId` + `order`) en lugar de un árbol anidado: diffs más limpios en disco
/// y estado normalizado directo para Zustand.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderNodeMeta {
    pub id: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    pub kind: BinderNodeKind,
    /// Solo en las carpetas raíz del sistema.
    #[serde(default)]
    pub role: Option<BinderRole>,
    pub title: String,
    /// Posición entre hermanos (0 = primero).
    pub order: u32,
    #[serde(default)]
    pub synopsis: String,
    /// Referencia a `BinderTaxonomy.labels`.
    #[serde(default)]
    pub label_id: Option<String>,
    /// Referencia a `BinderTaxonomy.statuses`.
    #[serde(default)]
    pub status_id: Option<String>,
    /// Referencias a `BinderTaxonomy.keywords`.
    #[serde(default)]
    pub keyword_ids: Vec<String>,
    #[serde(default = "default_true")]
    pub include_in_compile: bool,
    /// Objetivo de palabras del nodo (escena, capítulo o carpeta: en
    /// contenedores se compara con el total de sus descendientes).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_words: Option<u32>,
    /// Icono propio; sin él, el de su rol, categoría o tipo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<NodeIcon>,
    /// Padre original cuando el nodo está en la papelera (para restaurarlo).
    #[serde(default)]
    pub trashed_from: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

fn default_true() -> bool {
    true
}

impl BinderNodeMeta {
    pub fn new(
        kind: BinderNodeKind,
        title: &str,
        parent_id: Option<String>,
        order: u32,
        now: DateTime<Utc>,
    ) -> Self {
        Self {
            id: new_id(),
            parent_id,
            kind,
            role: None,
            title: title.to_string(),
            order,
            synopsis: String::new(),
            label_id: None,
            status_id: None,
            keyword_ids: Vec::new(),
            include_in_compile: true,
            target_words: None,
            icon: None,
            trashed_from: None,
            created_at: now,
            updated_at: now,
        }
    }

    pub fn system_root(role: BinderRole, order: u32, now: DateTime<Utc>) -> Self {
        let mut node = Self::new(
            BinderNodeKind::Folder,
            role.default_title(),
            None,
            order,
            now,
        );
        node.role = Some(role);
        node
    }
}

pub fn new_id() -> String {
    Uuid::new_v4().to_string()
}

/// Contenido de `binder/tree.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderTreeState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub nodes: Vec<BinderNodeMeta>,
}

impl BinderTreeState {
    /// Comprueba invariantes antes de escribir o indexar: ids seguros como nombre
    /// de archivo y únicos, padres existentes, sin ciclos y roles bien colocados.
    pub fn validate(&self) -> Result<(), DomainError> {
        let mut ids = HashSet::with_capacity(self.nodes.len());
        let mut roles = HashSet::new();
        for node in &self.nodes {
            if !is_safe_id(&node.id) {
                return Err(DomainError::InvalidBinderTree(format!(
                    "id de nodo no válido: «{}»",
                    node.id
                )));
            }
            if !ids.insert(node.id.as_str()) {
                return Err(DomainError::InvalidBinderTree(format!(
                    "id duplicado: {}",
                    node.id
                )));
            }
            if let Some(role) = node.role {
                if node.parent_id.is_some() {
                    return Err(DomainError::InvalidBinderTree(format!(
                        "la carpeta del sistema «{}» debe estar en el nivel superior",
                        node.title
                    )));
                }
                if !roles.insert(role) {
                    return Err(DomainError::InvalidBinderTree(format!(
                        "hay más de una carpeta con el rol {}",
                        role.as_str()
                    )));
                }
            }
        }

        let parents: HashMap<&str, Option<&str>> = self
            .nodes
            .iter()
            .map(|n| (n.id.as_str(), n.parent_id.as_deref()))
            .collect();

        for node in &self.nodes {
            let mut current = node.parent_id.as_deref();
            let mut steps = 0;
            while let Some(parent) = current {
                if parent == node.id {
                    return Err(DomainError::InvalidBinderTree(format!(
                        "ciclo detectado en el nodo {}",
                        node.id
                    )));
                }
                current = *parents.get(parent).ok_or_else(|| {
                    DomainError::InvalidBinderTree(format!(
                        "el nodo {} apunta a un padre inexistente ({parent})",
                        node.id
                    ))
                })?;
                steps += 1;
                if steps > self.nodes.len() {
                    return Err(DomainError::InvalidBinderTree(format!(
                        "ciclo detectado sobre el nodo {}",
                        node.id
                    )));
                }
            }
        }
        Ok(())
    }

    pub fn get(&self, id: &str) -> Option<&BinderNodeMeta> {
        self.nodes.iter().find(|n| n.id == id)
    }

    pub fn require(&self, id: &str) -> Result<&BinderNodeMeta, DomainError> {
        self.get(id)
            .ok_or_else(|| DomainError::NodeNotFound(id.to_string()))
    }

    pub fn require_mut(&mut self, id: &str) -> Result<&mut BinderNodeMeta, DomainError> {
        self.nodes
            .iter_mut()
            .find(|n| n.id == id)
            .ok_or_else(|| DomainError::NodeNotFound(id.to_string()))
    }

    pub fn root_with_role(&self, role: BinderRole) -> Option<&BinderNodeMeta> {
        self.nodes.iter().find(|n| n.role == Some(role))
    }

    /// Ids de los hijos de `parent` (`None` = nivel superior) en orden de visualización.
    pub fn children_ids(&self, parent: Option<&str>) -> Vec<String> {
        let mut children: Vec<&BinderNodeMeta> = self
            .nodes
            .iter()
            .filter(|n| n.parent_id.as_deref() == parent)
            .collect();
        children.sort_by(|a, b| {
            a.order
                .cmp(&b.order)
                .then_with(|| a.created_at.cmp(&b.created_at))
        });
        children.into_iter().map(|n| n.id.clone()).collect()
    }

    /// Recorrido en profundidad (preorden) de todo el árbol: el orden visual del binder.
    pub fn display_order(&self) -> Vec<String> {
        let mut by_parent: HashMap<Option<&str>, Vec<&BinderNodeMeta>> = HashMap::new();
        for node in &self.nodes {
            by_parent
                .entry(node.parent_id.as_deref())
                .or_default()
                .push(node);
        }
        for children in by_parent.values_mut() {
            children.sort_by(|a, b| {
                a.order
                    .cmp(&b.order)
                    .then_with(|| a.created_at.cmp(&b.created_at))
            });
        }

        let mut out = Vec::with_capacity(self.nodes.len());
        let mut stack: Vec<&BinderNodeMeta> = by_parent
            .get(&None)
            .map(|c| c.iter().rev().copied().collect())
            .unwrap_or_default();
        while let Some(node) = stack.pop() {
            out.push(node.id.clone());
            if let Some(children) = by_parent.get(&Some(node.id.as_str())) {
                stack.extend(children.iter().rev().copied());
            }
        }
        out
    }

    /// `id` y todos sus descendientes, en preorden.
    pub fn subtree_ids(&self, id: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut stack = vec![id.to_string()];
        while let Some(current) = stack.pop() {
            let mut children = self.children_ids(Some(&current));
            children.reverse();
            out.push(current);
            stack.extend(children);
        }
        out
    }

    /// `true` si `ancestor` es `id` o uno de sus antepasados.
    pub fn is_self_or_ancestor(&self, ancestor: &str, id: &str) -> bool {
        let mut current = Some(id);
        let mut steps = 0;
        while let Some(cur) = current {
            if cur == ancestor {
                return true;
            }
            current = self.get(cur).and_then(|n| n.parent_id.as_deref());
            steps += 1;
            if steps > self.nodes.len() {
                return false;
            }
        }
        false
    }

    /// `true` si el nodo está dentro de la papelera (no la propia papelera).
    pub fn is_in_trash(&self, id: &str) -> bool {
        match self.root_with_role(BinderRole::Trash) {
            Some(trash) => trash.id != id && self.is_self_or_ancestor(&trash.id, id),
            None => false,
        }
    }
}

/// Un id se usa como nombre de archivo (`binder/docs/<id>.md`): solo se admiten
/// `[A-Za-z0-9_-]` para impedir rutas como `../../etc`.
pub fn is_safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_LEN
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Normaliza un título: sin espacios en los extremos, sin saltos de línea,
/// no vacío y de longitud razonable.
pub fn normalize_title(title: &str) -> Result<String, DomainError> {
    let single_line: String = title
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let trimmed = single_line.trim();
    if trimmed.is_empty() {
        return Err(DomainError::InvalidName(
            "el título no puede estar vacío".into(),
        ));
    }
    if trimmed.chars().count() > MAX_TITLE_CHARS {
        return Err(DomainError::InvalidName(format!(
            "el título supera los {MAX_TITLE_CHARS} caracteres"
        )));
    }
    Ok(trimmed.to_string())
}

/// Cuerpo Markdown de un documento del binder (sin frontmatter).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BinderDocument {
    pub node_id: String,
    pub body: String,
}

impl BinderDocument {
    pub fn word_count(&self) -> u32 {
        count_words(&self.body)
    }
}

/// Palabras de un texto Markdown: fragmentos separados por espacios que
/// contienen al menos una letra o un número. Así la sintaxis suelta (`#`, `-`,
/// `>`, `*`, `---`, `` ``` ``) no cuenta, pero «¡Hola!» o «3» sí. Tampoco
/// cuentan los comentarios, lo borrado sin aceptar ni la casilla marcada de una tarea (`[x]`).
pub fn count_words(text: &str) -> u32 {
    let words = published_text(text)
        .split_whitespace()
        .filter(|token| *token != "[x]" && token.chars().any(char::is_alphanumeric))
        .count();
    u32::try_from(words).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn node(id: &str, parent: Option<&str>, order: u32) -> BinderNodeMeta {
        let mut n = BinderNodeMeta::new(
            BinderNodeKind::Folder,
            id,
            parent.map(Into::into),
            order,
            Utc::now(),
        );
        n.id = id.into();
        n
    }

    fn tree(nodes: Vec<BinderNodeMeta>) -> BinderTreeState {
        BinderTreeState {
            format_version: 1,
            nodes,
        }
    }

    #[test]
    fn valid_tree_passes() {
        assert!(tree(vec![
            node("a", None, 0),
            node("b", Some("a"), 0),
            node("c", Some("b"), 0)
        ])
        .validate()
        .is_ok());
    }

    #[test]
    fn rejects_duplicates_missing_parents_cycles_and_unsafe_ids() {
        assert!(tree(vec![node("a", None, 0), node("a", None, 1)])
            .validate()
            .is_err());
        assert!(tree(vec![node("a", Some("x"), 0)]).validate().is_err());
        assert!(tree(vec![node("a", Some("b"), 0), node("b", Some("a"), 0)])
            .validate()
            .is_err());
        assert!(tree(vec![node("a", Some("a"), 0)]).validate().is_err());
        assert!(tree(vec![node("../evil", None, 0)]).validate().is_err());
    }

    #[test]
    fn rejects_misplaced_or_duplicated_roles() {
        let mut nested = node("t", Some("a"), 0);
        nested.role = Some(BinderRole::Trash);
        assert!(tree(vec![node("a", None, 0), nested]).validate().is_err());

        let mut r1 = node("r1", None, 0);
        r1.role = Some(BinderRole::Trash);
        let mut r2 = node("r2", None, 1);
        r2.role = Some(BinderRole::Trash);
        assert!(tree(vec![r1, r2]).validate().is_err());
    }

    #[test]
    fn display_order_is_depth_first_by_order() {
        let t = tree(vec![
            node("b", None, 1),
            node("a", None, 0),
            node("a2", Some("a"), 1),
            node("a1", Some("a"), 0),
        ]);
        assert_eq!(t.display_order(), ["a", "a1", "a2", "b"]);
        assert_eq!(t.subtree_ids("a"), ["a", "a1", "a2"]);
    }

    #[test]
    fn normalizes_titles() {
        assert_eq!(normalize_title("  Capítulo\n1 ").unwrap(), "Capítulo 1");
        assert!(normalize_title("   ").is_err());
        assert!(normalize_title(&"x".repeat(MAX_TITLE_CHARS + 1)).is_err());
    }

    #[test]
    fn counts_words() {
        let doc = BinderDocument {
            node_id: "a".into(),
            body: "Érase una\nvez  un\tcuento.".into(),
        };
        assert_eq!(doc.word_count(), 5);
    }

    #[test]
    fn word_count_ignores_markdown_syntax() {
        let markdown = "# Capítulo uno\n\n- Ella *dijo*: ¡Hola!\n> cita 3\n\n---\n\n```\n";
        // Capítulo, uno, Ella, *dijo*:, ¡Hola!, cita, 3
        assert_eq!(count_words(markdown), 7);
        assert_eq!(count_words("  \n\t "), 0);
        assert_eq!(
            count_words("El <del>viejo </del>fa<ins>ro</ins> <ins>¶</ins>"),
            2
        );
        assert_eq!(count_words("- [x] hecha\n- [ ] otra%%[no cuento]%%"), 2);
    }
}
