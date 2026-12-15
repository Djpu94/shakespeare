//! Resolución del manuscrito: del árbol del binder, el alcance y los filtros a
//! una lista ordenada de entradas (el «plan»). Incluye también lo excluido, con
//! el motivo, para que la vista previa lo explique. Función pura: no lee disco.

use serde::Serialize;

use super::config::CompileFilter;
use super::error::CompileError;
use crate::domain::binder::{BinderNodeKind, BinderNodeMeta, BinderRole, BinderTreeState};

/// Alcance ya resuelto contra el binder (las colecciones inteligentes necesitan
/// el índice de búsqueda; eso lo hace la capa de aplicación).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ResolvedScope {
    Manuscript,
    Folder(String),
    /// Ids en el orden de la colección.
    List(Vec<String>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Exclusion {
    /// Desmarcado «Incluir en la compilación».
    ExcludedFromCompile,
    /// Algún antepasado está desmarcado.
    ExcludedByAncestor,
    /// Su estado no está entre los elegidos (ni lo está el de sus descendientes).
    Status,
    /// En la papelera o carpeta del sistema (solo en colecciones).
    NotCompilable,
}

/// Un nodo del alcance, en orden de lectura.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanEntry {
    pub node_id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub synopsis: String,
    pub kind: BinderNodeKind,
    /// Profundidad relativa al alcance (0 = primer nivel).
    pub depth: u16,
    pub included: bool,
    /// `false` si entra solo como estructura (título) porque su estado no pasa
    /// el filtro pero sí lo pasa algún descendiente.
    pub with_text: bool,
    pub exclusion: Option<Exclusion>,
}

impl PlanEntry {
    fn new(node: &BinderNodeMeta, depth: u16) -> Self {
        Self {
            node_id: node.id.clone(),
            parent_id: node.parent_id.clone(),
            title: node.title.clone(),
            synopsis: node.synopsis.clone(),
            kind: node.kind,
            depth,
            included: false,
            with_text: false,
            exclusion: None,
        }
    }
}

impl CompileFilter {
    fn status_ok(&self, node: &BinderNodeMeta) -> bool {
        if self.status_ids.is_empty() {
            return true;
        }
        match &node.status_id {
            Some(status) => self.status_ids.contains(status),
            None => self.include_without_status,
        }
    }
}

pub fn resolve_plan(
    tree: &BinderTreeState,
    scope: &ResolvedScope,
    filter: &CompileFilter,
) -> Result<Vec<PlanEntry>, CompileError> {
    let mut out = Vec::new();
    match scope {
        ResolvedScope::Manuscript => {
            let root = tree.root_with_role(BinderRole::Manuscript).ok_or_else(|| {
                CompileError::InvalidConfig("el proyecto no tiene carpeta Manuscrito".into())
            })?;
            for child in tree.children_ids(Some(&root.id)) {
                visit(tree, &child, 0, filter, &mut out);
            }
        }
        ResolvedScope::Folder(id) => {
            let node = tree.get(id).ok_or_else(|| {
                CompileError::InvalidConfig(format!("no existe el elemento {id} del binder"))
            })?;
            if node.role == Some(BinderRole::Trash) || tree.is_in_trash(id) {
                return Err(CompileError::InvalidConfig(
                    "no se puede compilar la papelera".into(),
                ));
            }
            if node.role.is_some() {
                // Carpeta del sistema: como el Manuscrito, se compila su contenido.
                for child in tree.children_ids(Some(id)) {
                    visit(tree, &child, 0, filter, &mut out);
                }
            } else {
                visit(tree, id, 0, filter, &mut out);
            }
        }
        ResolvedScope::List(ids) => {
            for id in ids {
                let Some(node) = tree.get(id) else { continue };
                let mut entry = PlanEntry::new(node, 0);
                entry.exclusion = if node.role.is_some() || tree.is_in_trash(id) {
                    Some(Exclusion::NotCompilable)
                } else if filter.respect_include_in_compile && !node.include_in_compile {
                    Some(Exclusion::ExcludedFromCompile)
                } else if !filter.status_ok(node) {
                    Some(Exclusion::Status)
                } else {
                    None
                };
                entry.included = entry.exclusion.is_none();
                entry.with_text = entry.included;
                out.push(entry);
            }
        }
    }
    Ok(out)
}

/// Preorden. Devuelve si el nodo entra en la compilación.
fn visit(
    tree: &BinderTreeState,
    id: &str,
    depth: u16,
    filter: &CompileFilter,
    out: &mut Vec<PlanEntry>,
) -> bool {
    let Some(node) = tree.get(id) else {
        return false;
    };
    let index = out.len();
    out.push(PlanEntry::new(node, depth));

    if filter.respect_include_in_compile && !node.include_in_compile {
        out[index].exclusion = Some(Exclusion::ExcludedFromCompile);
        for descendant in tree.subtree_ids(id).into_iter().skip(1) {
            if let Some(d) = tree.get(&descendant) {
                let rel = node_depth(tree, &descendant, id);
                let mut entry = PlanEntry::new(d, depth + rel);
                entry.exclusion = Some(Exclusion::ExcludedByAncestor);
                out.push(entry);
            }
        }
        return false;
    }

    let status_ok = filter.status_ok(node);
    let mut any_child = false;
    for child in tree.children_ids(Some(id)) {
        any_child |= visit(tree, &child, depth + 1, filter, out);
    }
    let entry = &mut out[index];
    entry.included = status_ok || any_child;
    entry.with_text = status_ok;
    entry.exclusion = (!entry.included).then_some(Exclusion::Status);
    entry.included
}

/// Distancia de `id` a su antepasado `ancestor`.
fn node_depth(tree: &BinderTreeState, id: &str, ancestor: &str) -> u16 {
    let mut depth = 0;
    let mut current = tree.get(id);
    while let Some(node) = current {
        if node.id == ancestor {
            break;
        }
        depth += 1;
        current = node.parent_id.as_deref().and_then(|p| tree.get(p));
    }
    depth
}

#[cfg(test)]
pub(crate) mod tests {
    use chrono::Utc;

    use super::*;

    pub(crate) fn node(
        id: &str,
        parent: Option<&str>,
        order: u32,
        kind: BinderNodeKind,
    ) -> BinderNodeMeta {
        let mut n = BinderNodeMeta::new(kind, id, parent.map(Into::into), order, Utc::now());
        n.id = id.into();
        n.title = id.to_uppercase();
        n
    }

    /// Manuscrito → cap1 (escenas a, b) y cap2 (escena c); papelera con `t`.
    pub(crate) fn sample_tree() -> BinderTreeState {
        let mut ms = node("ms", None, 0, BinderNodeKind::Folder);
        ms.role = Some(BinderRole::Manuscript);
        let mut trash = node("trash", None, 1, BinderNodeKind::Folder);
        trash.role = Some(BinderRole::Trash);
        BinderTreeState {
            format_version: 1,
            nodes: vec![
                ms,
                trash,
                node("cap1", Some("ms"), 0, BinderNodeKind::Chapter),
                node("a", Some("cap1"), 0, BinderNodeKind::Scene),
                node("b", Some("cap1"), 1, BinderNodeKind::Scene),
                node("cap2", Some("ms"), 1, BinderNodeKind::Chapter),
                node("c", Some("cap2"), 0, BinderNodeKind::Scene),
                node("t", Some("trash"), 0, BinderNodeKind::Scene),
            ],
        }
    }

    fn ids(plan: &[PlanEntry]) -> Vec<(&str, bool)> {
        plan.iter()
            .map(|e| (e.node_id.as_str(), e.included))
            .collect()
    }

    #[test]
    fn manuscript_scope_is_reading_order_without_root_or_trash() {
        let plan = resolve_plan(
            &sample_tree(),
            &ResolvedScope::Manuscript,
            &CompileFilter::default(),
        )
        .unwrap();
        assert_eq!(
            ids(&plan),
            [
                ("cap1", true),
                ("a", true),
                ("b", true),
                ("cap2", true),
                ("c", true)
            ]
        );
        assert_eq!(plan[1].depth, 1);
    }

    #[test]
    fn unchecked_node_excludes_its_subtree_unless_ignored() {
        let mut tree = sample_tree();
        tree.require_mut("cap1").unwrap().include_in_compile = false;
        let plan =
            resolve_plan(&tree, &ResolvedScope::Manuscript, &CompileFilter::default()).unwrap();
        assert_eq!(
            ids(&plan),
            [
                ("cap1", false),
                ("a", false),
                ("b", false),
                ("cap2", true),
                ("c", true)
            ]
        );
        assert_eq!(plan[1].exclusion, Some(Exclusion::ExcludedByAncestor));
        assert_eq!(plan[1].depth, 1);

        let filter = CompileFilter {
            respect_include_in_compile: false,
            ..CompileFilter::default()
        };
        let plan = resolve_plan(&tree, &ResolvedScope::Manuscript, &filter).unwrap();
        assert!(plan.iter().all(|e| e.included));
    }

    #[test]
    fn status_filter_keeps_containers_as_structure() {
        let mut tree = sample_tree();
        tree.require_mut("a").unwrap().status_id = Some("final".into());
        let filter = CompileFilter {
            status_ids: vec!["final".into()],
            ..CompileFilter::default()
        };
        let plan = resolve_plan(&tree, &ResolvedScope::Manuscript, &filter).unwrap();
        assert_eq!(
            ids(&plan),
            [
                ("cap1", true),
                ("a", true),
                ("b", false),
                ("cap2", false),
                ("c", false)
            ]
        );
        assert!(!plan[0].with_text, "el capítulo entra sin su texto");
        assert!(plan[1].with_text);
        assert_eq!(plan[2].exclusion, Some(Exclusion::Status));

        let filter = CompileFilter {
            include_without_status: true,
            ..filter
        };
        let plan = resolve_plan(&tree, &ResolvedScope::Manuscript, &filter).unwrap();
        assert!(plan.iter().all(|e| e.included && e.with_text));
    }

    #[test]
    fn folder_scope_includes_the_folder_and_rejects_trash() {
        let tree = sample_tree();
        let plan = resolve_plan(
            &tree,
            &ResolvedScope::Folder("cap2".into()),
            &CompileFilter::default(),
        )
        .unwrap();
        assert_eq!(ids(&plan), [("cap2", true), ("c", true)]);
        assert!(resolve_plan(
            &tree,
            &ResolvedScope::Folder("t".into()),
            &CompileFilter::default()
        )
        .is_err());
    }

    #[test]
    fn list_scope_keeps_order_and_marks_trash() {
        let plan = resolve_plan(
            &sample_tree(),
            &ResolvedScope::List(vec!["c".into(), "t".into(), "missing".into(), "a".into()]),
            &CompileFilter::default(),
        )
        .unwrap();
        assert_eq!(ids(&plan), [("c", true), ("t", false), ("a", true)]);
        assert_eq!(plan[1].exclusion, Some(Exclusion::NotCompilable));
    }
}
