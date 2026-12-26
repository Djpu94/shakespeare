//! Casos de uso de la biblia (personajes, mundo), las tramas y el asistente
//! Snowflake. Igual que el binder: se lee de disco, se aplica la operación pura
//! del dominio, se escribe y se actualiza la huella (y las tablas del índice
//! que derivan de tramas y escaleta).

use std::collections::BTreeMap;
use std::path::Path;

use chrono::Utc;
use serde::Serialize;

use super::binder_service::{load_binder, BinderSnapshot};
use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore};
use crate::domain::bible::{
    clamp_text, is_character_node, is_world_node, CharacterSheet, SheetType, WorldEntry,
};
use crate::domain::binder::{BinderDocument, BinderNodeKind, BinderRole, BinderTreeState};
use crate::domain::binder_ops;
use crate::domain::error::DomainError;
use crate::domain::escaleta::{
    BeatItem, EscaletaKind, EscaletaState, EscaletaTemplate, EscaletaUpdate, References,
};
use crate::domain::icons::{NodeIcon, TypeIcons};
use crate::domain::media::ImageInfo;
use crate::domain::plot::{
    is_scene, reorder_rows, PlotCategory, PlotCell, PlotCellEdit, PlotLine, PlotLineInput, PlotRole,
};
use crate::domain::relations::Relation;
use crate::domain::snowflake::{SnowflakeState, PARAGRAPH_SENTENCES};
use crate::domain::templates::{FieldDef, SheetTemplate, SheetTemplates};

/// Título y color de la trama que crea el asistente Snowflake.
pub const MAIN_PLOT_TITLE: &str = "Trama principal";
const MAIN_PLOT_COLOR: &str = "#d97706";

/// Todo lo que consumen las vistas de personajes, mundo, tramas y Snowflake.
/// Las referencias rotas (nodos borrados) ya vienen podadas.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryBible {
    pub characters: Vec<CharacterSheet>,
    pub world: Vec<WorldEntry>,
    pub relations: Vec<Relation>,
    /// Iconos por rol y categoría cambiados por el usuario.
    pub type_icons: TypeIcons,
    /// Campos por rol y categoría cambiados por el usuario.
    pub templates: SheetTemplates,
    /// Imágenes del proyecto por nombre de archivo.
    pub media: BTreeMap<String, ImageInfo>,
    /// Ordenadas por `order`.
    pub plot_lines: Vec<PlotLine>,
    pub plot_cells: Vec<PlotCell>,
    pub snowflake: SnowflakeState,
    /// Actos > secuencias > beats, con escenas y punto de vista ya podados.
    pub escaleta: EscaletaState,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnowflakeScenesGenerated {
    pub story: StoryBible,
    pub binder: BinderSnapshot,
    pub created_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnowflakeOutlineGenerated {
    pub story: StoryBible,
    pub beats: usize,
    pub plot_line_id: String,
}

pub fn load_story(store: &impl ProjectStore, root: &Path) -> AppResult<StoryBible> {
    let tree = store.load_tree(root)?;
    let mut lines = store.load_plot_lines(root)?;
    lines.prune(&tree);
    lines.lines.sort_by_key(|l| l.order);
    let line_ids = lines.ids();
    let mut grid = store.load_plot_grid(root)?;
    grid.prune(&line_ids, &tree, |id| is_character_node(&tree, id));
    let mut characters = store.load_characters(root)?;
    characters.prune(&tree, &line_ids);
    let mut world = store.load_world(root)?;
    world.prune(&tree);
    let mut relations = store.load_relations(root)?;
    relations.prune(&tree);
    let mut snowflake = store.load_snowflake(root)?;
    for scene in &mut snowflake.scenes {
        if scene
            .node_id
            .as_deref()
            .is_some_and(|id| tree.get(id).is_none())
        {
            scene.node_id = None;
        }
        if scene
            .plot_line_id
            .as_deref()
            .is_some_and(|id| !line_ids.contains(id))
        {
            scene.plot_line_id = None;
        }
        if scene
            .character_id
            .as_deref()
            .is_some_and(|id| !is_character_node(&tree, id))
        {
            scene.character_id = None;
        }
    }
    let custom = store.load_templates(root)?;
    // Las referencias rotas se conservan: la vista las marca como huérfanas.
    let escaleta = store.load_escaleta(root)?.normalized();
    Ok(StoryBible {
        characters: characters.characters,
        world: world.entries,
        relations: relations.relations,
        media: store.load_media(root)?.images,
        type_icons: custom.icons,
        templates: custom.templates,
        plot_lines: lines.lines,
        plot_cells: grid.cells,
        snowflake,
        escaleta,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EscaletaItemCreated {
    pub story: StoryBible,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneFromBeatCreated {
    pub story: StoryBible,
    pub binder: BinderSnapshot,
    pub node_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EscaletaOrphansCleaned {
    pub story: StoryBible,
    pub removed: usize,
}

/// Escena enlazable desde la escaleta: existe y no está en la papelera.
fn is_live_scene(tree: &BinderTreeState, id: &str) -> bool {
    is_scene(tree, id) && !tree.is_in_trash(id)
}

/// Lee la escaleta, aplica `change` con las referencias del árbol y, si no
/// falla, la guarda y reindexa.
fn change_escaleta<T>(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    change: impl FnOnce(&mut EscaletaState, &References) -> Result<T, DomainError>,
) -> AppResult<T> {
    let tree = store.load_tree(root)?;
    let mut escaleta = store.load_escaleta(root)?.normalized();
    let is_scene_ref = |id: &str| is_live_scene(&tree, id);
    let is_character = |id: &str| is_character_node(&tree, id);
    let is_location = |id: &str| is_world_node(&tree, id);
    let refs = References {
        is_scene: &is_scene_ref,
        is_character: &is_character,
        is_location: &is_location,
    };
    let result = change(&mut escaleta, &refs)?;
    store.save_escaleta(root, &escaleta)?;
    sync_story(store, index, root)?;
    Ok(result)
}

/// Sustituye la estructura por una plantilla (`escaleta/acts.json`). Las
/// palabras estimadas se reparten a partir del objetivo del manuscrito.
pub fn apply_escaleta_template(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    template: EscaletaTemplate,
) -> AppResult<StoryBible> {
    let target = store.load_meta(root)?.targets.manuscript_words;
    change_escaleta(store, index, root, |escaleta, _| {
        escaleta.apply_template(template, target);
        Ok(())
    })?;
    load_story(store, root)
}

pub fn create_escaleta_item(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    kind: EscaletaKind,
    parent_id: Option<&str>,
    position: Option<usize>,
    title: &str,
) -> AppResult<EscaletaItemCreated> {
    let id = change_escaleta(store, index, root, |escaleta, _| {
        escaleta.create(kind, parent_id, position, title)
    })?;
    Ok(EscaletaItemCreated {
        story: load_story(store, root)?,
        id,
    })
}

pub fn update_escaleta_item(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    update: EscaletaUpdate,
) -> AppResult<StoryBible> {
    change_escaleta(store, index, root, |escaleta, refs| {
        escaleta.update(update, refs)
    })?;
    load_story(store, root)
}

pub fn delete_escaleta_item(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    kind: EscaletaKind,
    id: &str,
) -> AppResult<StoryBible> {
    change_escaleta(store, index, root, |escaleta, _| escaleta.delete(kind, id))?;
    load_story(store, root)
}

pub fn move_escaleta_item(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    kind: EscaletaKind,
    id: &str,
    parent_id: Option<&str>,
    position: usize,
) -> AppResult<StoryBible> {
    change_escaleta(store, index, root, |escaleta, _| {
        escaleta.move_item(kind, id, parent_id, position)
    })?;
    load_story(store, root)
}

/// Vincula (o desvincula) una escena del binder con un beat. Solo se vinculan
/// escenas vivas; desvincular vale también para referencias huérfanas.
pub fn link_beat_scene(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    beat_id: &str,
    node_id: &str,
    linked: bool,
) -> AppResult<StoryBible> {
    change_escaleta(store, index, root, |escaleta, refs| {
        if linked && !(refs.is_scene)(node_id) {
            return Err(DomainError::InvalidReference(format!(
                "{node_id} no es una escena del manuscrito"
            )));
        }
        escaleta.link(beat_id, node_id, linked)
    })?;
    load_story(store, root)
}

/// Quita de la escaleta las escenas borradas o en la papelera y los puntos de
/// vista o lugares que ya no existen.
pub fn clean_escaleta_orphans(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<EscaletaOrphansCleaned> {
    let removed = change_escaleta(store, index, root, |escaleta, refs| {
        Ok(escaleta.clean_orphans(refs))
    })?;
    Ok(EscaletaOrphansCleaned {
        story: load_story(store, root)?,
        removed,
    })
}

/// Sinopsis base de la escena creada desde un beat.
fn beat_synopsis(beat: &BeatItem) -> String {
    let mut parts = Vec::new();
    if !beat.description.trim().is_empty() {
        parts.push(beat.description.trim().to_string());
    }
    for (label, text) in [
        ("Objetivo", &beat.goal),
        ("Conflicto", &beat.conflict),
        ("Desenlace", &beat.outcome),
    ] {
        if !text.trim().is_empty() {
            parts.push(format!("{label}: {}", text.trim()));
        }
    }
    clamp_text(parts.join("\n"))
}

/// Dónde va la escena nueva: tras la última escena viva de los beats
/// anteriores, si no delante de la primera de los posteriores y, si no hay
/// ninguna, al final del manuscrito.
fn scene_slot(
    tree: &BinderTreeState,
    escaleta: &EscaletaState,
    beat_id: &str,
) -> (Option<String>, Option<usize>) {
    let beats: Vec<&BeatItem> = escaleta.beats().collect();
    let at = beats.iter().position(|b| b.id == beat_id).unwrap_or(0);
    let live = |b: &&BeatItem| -> Vec<String> {
        b.linked_node_ids
            .iter()
            .filter(|id| is_live_scene(tree, id))
            .cloned()
            .collect()
    };
    let sibling_slot = |id: &str, after: bool| {
        let parent = tree.get(id).and_then(|n| n.parent_id.clone());
        let siblings = tree.children_ids(parent.as_deref());
        let index = siblings
            .iter()
            .position(|s| s == id)
            .unwrap_or(siblings.len());
        (parent, Some(if after { index + 1 } else { index }))
    };
    if let Some(anchor) = beats[..at].iter().rev().find_map(|b| live(b).pop()) {
        return sibling_slot(&anchor, true);
    }
    if let Some(anchor) = beats[at + 1..]
        .iter()
        .find_map(|b| live(b).into_iter().next())
    {
        return sibling_slot(&anchor, false);
    }
    (None, None)
}

/// Crea una escena en el binder a partir de un beat (título, sinopsis con
/// objetivo/conflicto/desenlace, punto de vista y lugar) y la vincula.
pub fn create_scene_from_beat(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    beat_id: &str,
    parent_id: Option<&str>,
) -> AppResult<SceneFromBeatCreated> {
    let now = Utc::now();
    let mut tree = store.load_tree(root)?;
    let mut escaleta = store.load_escaleta(root)?.normalized();
    let beat = escaleta.beat(beat_id)?.clone();

    let (parent, position) = match parent_id {
        Some(id) => {
            if tree.require(id)?.kind == BinderNodeKind::Scene || tree.is_in_trash(id) {
                return Err(DomainError::InvalidMove(
                    "la escena se crea dentro de una carpeta o capítulo del manuscrito".into(),
                )
                .into());
            }
            (id.to_string(), None)
        }
        None => match scene_slot(&tree, &escaleta, beat_id) {
            (Some(parent), position) => (parent, position),
            (None, _) => (
                binder_ops::ensure_root(&mut tree, BinderRole::Manuscript, now),
                None,
            ),
        },
    };
    let title = if beat.title.trim().is_empty() {
        "Escena sin título"
    } else {
        beat.title.as_str()
    };
    let node_id = binder_ops::create_node(
        &mut tree,
        Some(&parent),
        BinderNodeKind::Scene,
        title,
        position,
        now,
    )?;
    tree.require_mut(&node_id)?.synopsis = beat_synopsis(&beat);
    escaleta.link(beat_id, &node_id, true)?;

    let mut characters = store.load_characters(root)?;
    let pov = beat
        .pov_character_id
        .as_deref()
        .filter(|id| is_character_node(&tree, id));
    if let Some(pov) = pov {
        characters.entry(pov).scene_ids.push(node_id.clone());
    }
    let mut world = store.load_world(root)?;
    let location = beat
        .location_id
        .as_deref()
        .filter(|id| is_world_node(&tree, id));
    if let Some(location) = location {
        world.entry(location).scene_ids.push(node_id.clone());
    }

    // Documento antes que el árbol: tree.json nunca apunta a un .md inexistente.
    let documents = vec![BinderDocument {
        node_id: node_id.clone(),
        body: String::new(),
    }];
    store.write_document(root, tree.require(&node_id)?, "")?;
    store.save_tree(root, &tree)?;
    if pov.is_some() {
        store.save_characters(root, &characters)?;
    }
    if location.is_some() {
        store.save_world(root, &world)?;
    }
    store.save_escaleta(root, &escaleta)?;

    let fingerprint = store.fingerprint(root)?;
    index.sync_binder(&tree, &documents, &fingerprint)?;
    sync_story(store, index, root)?;
    Ok(SceneFromBeatCreated {
        story: load_story(store, root)?,
        binder: load_binder(store, &*index, root)?,
        node_id,
    })
}

/// Crea, cambia o vacía una celda del Plot Grid (`plots/plot_cells.json`).
pub fn upsert_plot_cell(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    edit: PlotCellEdit,
) -> AppResult<StoryBible> {
    let tree = store.load_tree(root)?;
    store.load_plot_lines(root)?.require(&edit.line_id)?;
    require_scene(&tree, &edit.node_id)?;
    let mut grid = store.load_plot_grid(root)?;
    if grid.upsert(edit, |id| is_character_node(&tree, id)) {
        store.save_plot_grid(root, &grid)?;
        sync_story(store, index, root)?;
    }
    load_story(store, root)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlotRowsReordered {
    pub story: StoryBible,
    pub binder: BinderSnapshot,
}

/// Nuevo orden narrativo de las filas del Plot Grid. Se aplica al binder (la
/// fuente del orden de lectura) y las escenas de cada beat de la escaleta se
/// reordenan igual.
pub fn reorder_plot_rows(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    order: &[String],
) -> AppResult<PlotRowsReordered> {
    let mut tree = store.load_tree(root)?;
    let moved = reorder_rows(&mut tree, order, Utc::now())?;
    if !moved.is_empty() {
        store.save_tree(root, &tree)?;
        let fingerprint = store.fingerprint(root)?;
        index.sync_binder(&tree, &[], &fingerprint)?;

        let position = |id: &str| order.iter().position(|x| x == id).unwrap_or(usize::MAX);
        let mut escaleta = store.load_escaleta(root)?;
        let mut changed = false;
        for beat in escaleta
            .acts
            .iter_mut()
            .flat_map(|a| a.sequences.iter_mut())
            .flat_map(|s| s.beats.iter_mut())
        {
            let before = beat.linked_node_ids.clone();
            beat.linked_node_ids.sort_by_key(|id| position(id));
            changed |= beat.linked_node_ids != before;
        }
        if changed {
            store.save_escaleta(root, &escaleta)?;
        }
        sync_story(store, index, root)?;
    }
    Ok(PlotRowsReordered {
        story: load_story(store, root)?,
        binder: load_binder(store, &*index, root)?,
    })
}

/// Papel en la trama según la frase del párrafo Snowflake que desarrolla.
fn sentence_role(sentence: Option<u8>) -> PlotRole {
    match sentence {
        Some(0) => PlotRole::Setup,
        Some(1 | 3) => PlotRole::Escalation,
        Some(2) => PlotRole::Midpoint,
        Some(4) => PlotRole::Payoff,
        _ => PlotRole::Mention,
    }
}

fn require_scene(tree: &crate::domain::binder::BinderTreeState, node_id: &str) -> AppResult<()> {
    let node = tree.require(node_id)?;
    if is_scene(tree, node_id) {
        Ok(())
    } else {
        Err(DomainError::InvalidReference(format!(
            "«{}» no es una escena ni un capítulo",
            node.title
        ))
        .into())
    }
}

pub fn save_character(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    sheet: CharacterSheet,
) -> AppResult<StoryBible> {
    let tree = store.load_tree(root)?;
    let lines = store.load_plot_lines(root)?;
    let mut characters = store.load_characters(root)?;
    characters.prune(&tree, &lines.ids());
    characters.upsert(sheet, &tree, &lines.ids())?;
    store.save_characters(root, &characters)?;
    touch(store, index, root)?;
    load_story(store, root)
}

pub fn save_world_entry(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    entry: WorldEntry,
) -> AppResult<StoryBible> {
    let tree = store.load_tree(root)?;
    let mut world = store.load_world(root)?;
    world.prune(&tree);
    world.upsert(entry, &tree)?;
    store.save_world(root, &world)?;
    touch(store, index, root)?;
    load_story(store, root)
}

/// Crea (sin `id`) o cambia una relación entre dos fichas.
pub fn save_relation(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    relation: Relation,
) -> AppResult<StoryBible> {
    let tree = store.load_tree(root)?;
    let mut relations = store.load_relations(root)?;
    relations.prune(&tree);
    relations.upsert(relation, &tree)?;
    store.save_relations(root, &relations)?;
    touch(store, index, root)?;
    load_story(store, root)
}

pub fn delete_relation(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    relation_id: &str,
) -> AppResult<StoryBible> {
    let mut relations = store.load_relations(root)?;
    relations.delete(relation_id)?;
    store.save_relations(root, &relations)?;
    touch(store, index, root)?;
    load_story(store, root)
}

/// Cambia el icono de un rol o una categoría (`None`: el de serie).
pub fn set_type_icon(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    sheet_type: SheetType,
    icon: Option<NodeIcon>,
) -> AppResult<StoryBible> {
    let mut templates = store.load_templates(root)?;
    templates.set_icon(sheet_type, icon)?;
    store.save_templates(root, &templates)?;
    touch(store, index, root)?;
    load_story(store, root)
}

/// Cambia los campos de un rol o una categoría (`None`: los de serie). Las
/// fichas no se tocan: lo escrito en un campo que se quita queda apartado.
pub fn save_sheet_template(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    sheet_type: SheetType,
    template: Option<SheetTemplate>,
    fields: Vec<FieldDef>,
) -> AppResult<StoryBible> {
    let mut state = store.load_templates(root)?;
    state.templates.set(sheet_type, template, fields)?;
    let characters = store.load_characters(root)?.characters;
    let world = store.load_world(root)?.entries;
    state.templates.prune(|id| {
        characters.iter().any(|c| c.fields.contains_key(id))
            || world.iter().any(|w| w.fields.contains_key(id))
    });
    store.save_templates(root, &state)?;
    touch(store, index, root)?;
    load_story(store, root)
}

/// Crea o edita una trama. Devuelve la biblia y el id de la trama.
pub fn upsert_plot_line(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    input: PlotLineInput,
) -> AppResult<(StoryBible, String)> {
    let tree = store.load_tree(root)?;
    let mut lines = store.load_plot_lines(root)?;
    let id = lines.upsert(input, &tree)?;
    store.save_plot_lines(root, &lines)?;
    sync_story(store, index, root)?;
    Ok((load_story(store, root)?, id))
}

/// Borra una trama y todo lo que la referencia (celdas, fichas, Snowflake).
pub fn delete_plot_line(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    line_id: &str,
) -> AppResult<StoryBible> {
    let tree = store.load_tree(root)?;
    let mut lines = store.load_plot_lines(root)?;
    lines.delete(line_id)?;
    store.save_plot_lines(root, &lines)?;

    let mut grid = store.load_plot_grid(root)?;
    if grid.prune(&lines.ids(), &tree, |id| is_character_node(&tree, id)) {
        store.save_plot_grid(root, &grid)?;
    }
    let mut characters = store.load_characters(root)?;
    if characters.prune(&tree, &lines.ids()) {
        store.save_characters(root, &characters)?;
    }
    let mut snowflake = store.load_snowflake(root)?;
    let mut changed = false;
    for scene in &mut snowflake.scenes {
        if scene.plot_line_id.as_deref() == Some(line_id) {
            scene.plot_line_id = None;
            changed = true;
        }
    }
    if snowflake.outline.plot_line_id.as_deref() == Some(line_id) {
        snowflake.outline.plot_line_id = None;
        changed = true;
    }
    if changed {
        store.save_snowflake(root, &snowflake)?;
    }
    sync_story(store, index, root)?;
    load_story(store, root)
}

pub fn reorder_plot_lines(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    ids: &[String],
) -> AppResult<StoryBible> {
    let mut lines = store.load_plot_lines(root)?;
    lines.reorder(ids);
    store.save_plot_lines(root, &lines)?;
    sync_story(store, index, root)?;
    load_story(store, root)
}

pub fn save_snowflake(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    edit: SnowflakeState,
) -> AppResult<StoryBible> {
    let merged = store.load_snowflake(root)?.merge_edit(edit);
    store.save_snowflake(root, &merged)?;
    touch(store, index, root)?;
    load_story(store, root)
}

/// Paso 5 → binder: crea una escena por cada escena de la lista que aún no
/// tenga nodo (bajo `parent_id`, por defecto el manuscrito), con su resumen
/// como sinopsis; la vincula a su trama (Plot Grid) y a su personaje (ficha).
///
/// Las ya generadas no se duplican: si su sinopsis no se tocó en el binder,
/// se actualiza con el resumen refinado. Los títulos del binder no se tocan.
pub fn generate_snowflake_scenes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    parent_id: Option<&str>,
) -> AppResult<SnowflakeScenesGenerated> {
    let now = Utc::now();
    let mut tree = store.load_tree(root)?;
    let parent = match parent_id {
        Some(id) => {
            if tree.require(id)?.kind == BinderNodeKind::Scene {
                return Err(DomainError::InvalidMove(
                    "las escenas se generan dentro de una carpeta o capítulo".into(),
                )
                .into());
            }
            id.to_string()
        }
        None => binder_ops::ensure_root(&mut tree, BinderRole::Manuscript, now),
    };
    let mut snowflake = store.load_snowflake(root)?;
    let lines = store.load_plot_lines(root)?;
    let line_ids = lines.ids();
    let mut grid = store.load_plot_grid(root)?;
    let mut characters = store.load_characters(root)?;

    let mut created = Vec::new();
    let mut documents = Vec::new();
    for (n, scene) in snowflake.scenes.iter_mut().enumerate() {
        let alive = scene
            .node_id
            .as_deref()
            .filter(|id| tree.get(id).is_some() && !tree.is_in_trash(id))
            .map(String::from);
        let node_id = match alive {
            Some(id) => {
                let node = tree.require_mut(&id)?;
                if node.synopsis == scene.synced_summary && node.synopsis != scene.summary {
                    node.synopsis.clone_from(&scene.summary);
                    node.updated_at = now;
                }
                id
            }
            None => {
                let title = if scene.title.trim().is_empty() {
                    format!("Escena {}", n + 1)
                } else {
                    scene.title.clone()
                };
                let id = binder_ops::create_node(
                    &mut tree,
                    Some(&parent),
                    BinderNodeKind::Scene,
                    &title,
                    None,
                    now,
                )?;
                tree.require_mut(&id)?.synopsis.clone_from(&scene.summary);
                documents.push(BinderDocument {
                    node_id: id.clone(),
                    body: String::new(),
                });
                created.push(id.clone());
                id
            }
        };
        if tree.require(&node_id)?.synopsis == scene.summary {
            scene.synced_summary.clone_from(&scene.summary);
        }
        if let Some(line) = scene
            .plot_line_id
            .as_deref()
            .filter(|l| line_ids.contains(l))
        {
            grid.ensure_cell(
                line,
                &node_id,
                sentence_role(scene.sentence),
                &scene.summary,
            );
        }
        if let Some(character) = scene
            .character_id
            .as_deref()
            .filter(|c| is_character_node(&tree, c))
        {
            let sheet = characters.entry(character);
            if !sheet.scene_ids.contains(&node_id) {
                sheet.scene_ids.push(node_id.clone());
            }
        }
        scene.node_id = Some(node_id);
    }

    // Documentos antes que el árbol: tree.json nunca apunta a un .md inexistente.
    for document in &documents {
        store.write_document(root, tree.require(&document.node_id)?, "")?;
    }
    store.save_tree(root, &tree)?;
    store.save_plot_grid(root, &grid)?;
    store.save_characters(root, &characters)?;
    store.save_snowflake(root, &snowflake)?;

    let fingerprint = store.fingerprint(root)?;
    index.sync_binder(&tree, &documents, &fingerprint)?;
    sync_story(store, index, root)?;
    Ok(SnowflakeScenesGenerated {
        story: load_story(store, root)?,
        binder: load_binder(store, &*index, root)?,
        created_ids: created,
    })
}

/// Párrafo → escaleta (una secuencia por acto, un beat por frase, vinculados a
/// las escenas generadas) y trama principal (premisa y desenlace). Regenerar
/// actualiza los beats; de la trama, si ya existe, solo completa lo vacío.
pub fn generate_snowflake_outline(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<SnowflakeOutlineGenerated> {
    let tree = store.load_tree(root)?;
    let mut snowflake = store.load_snowflake(root)?;
    let mut escaleta = store.load_escaleta(root)?;
    let beats = snowflake.apply_to_escaleta(&mut escaleta);

    let ending_sentence = u8::try_from(PARAGRAPH_SENTENCES - 1).ok();
    let ending = [&snowflake.expanded, &snowflake.paragraph]
        .into_iter()
        .filter_map(|texts| texts.last())
        .map(|t| t.trim())
        .find(|t| !t.is_empty())
        .unwrap_or_default()
        .to_string();
    let ending_scene = snowflake
        .scenes
        .iter()
        .rev()
        .filter(|s| s.sentence == ending_sentence)
        .find_map(|s| s.node_id.clone());

    let mut lines = store.load_plot_lines(root)?;
    let existing = snowflake
        .outline
        .plot_line_id
        .as_deref()
        .and_then(|id| lines.require(id).ok())
        .cloned();
    let fill = |current: String, generated: &str| {
        if current.trim().is_empty() {
            generated.to_string()
        } else {
            current
        }
    };
    let input = match existing {
        Some(line) => PlotLineInput {
            id: Some(line.id),
            title: line.title,
            color: line.color,
            category: line.category,
            description: fill(line.description, &snowflake.premise),
            target_resolution: fill(line.target_resolution, &ending),
            resolution_node_id: line.resolution_node_id.or(ending_scene),
            max_gap_scenes: line.max_gap_scenes,
        },
        None => PlotLineInput {
            id: None,
            title: MAIN_PLOT_TITLE.to_string(),
            color: Some(MAIN_PLOT_COLOR.to_string()),
            category: PlotCategory::Main,
            description: snowflake.premise.clone(),
            target_resolution: ending,
            resolution_node_id: ending_scene,
            max_gap_scenes: None,
        },
    };
    let plot_line_id = lines.upsert(input, &tree)?;
    snowflake.outline.plot_line_id = Some(plot_line_id.clone());

    store.save_escaleta(root, &escaleta)?;
    store.save_plot_lines(root, &lines)?;
    store.save_snowflake(root, &snowflake)?;
    sync_story(store, index, root)?;
    Ok(SnowflakeOutlineGenerated {
        story: load_story(store, root)?,
        beats,
        plot_line_id,
    })
}

/// Tras cambiar solo la biblia o el Snowflake (no indexados).
pub(super) fn touch(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<()> {
    let fingerprint = store.fingerprint(root)?;
    index.touch_fingerprint(&fingerprint)
}

/// Tras cambiar tramas, celdas o escaleta: se reindexan esas tablas.
fn sync_story(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<()> {
    let mut grid = store.load_plot_grid(root)?;
    grid.lines = store.load_plot_lines(root)?.lines;
    let escaleta = store.load_escaleta(root)?;
    let fingerprint = store.fingerprint(root)?;
    index.sync_story(&grid, &escaleta, &fingerprint)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domain::bible::CharacterRole;
    use crate::domain::icons::IconTone;
    use crate::domain::plot::plot_rows;
    use crate::domain::sheet_fields::FieldValue;

    fn cell_edit(line: &str, node: &str, role: PlotRole) -> PlotCellEdit {
        PlotCellEdit {
            line_id: line.into(),
            node_id: node.into(),
            role,
            ..PlotCellEdit::default()
        }
    }

    #[test]
    fn reorder_rows_moves_within_containers_and_syncs_escaleta() {
        let mut f = fixture();
        // El proyecto nuevo ya trae escenas de ejemplo: van delante.
        let base = plot_rows(&REPO.load_tree(&f.root).unwrap());
        let with_base = |ids: &[&String]| -> Vec<String> {
            base.iter()
                .cloned()
                .chain(ids.iter().map(|id| (*id).clone()))
                .collect()
        };
        let cap = f.create(BinderRole::Manuscript, BinderNodeKind::Chapter, "Cap");
        let a = f.create_in(&cap, BinderNodeKind::Scene, "A");
        let b = f.create_in(&cap, BinderNodeKind::Scene, "B");
        let c = f.create(BinderRole::Manuscript, BinderNodeKind::Scene, "C");
        assert_eq!(
            plot_rows(&REPO.load_tree(&f.root).unwrap()),
            with_base(&[&cap, &a, &b, &c])
        );

        let act = REPO.load_escaleta(&f.root).unwrap().acts[0].id.clone();
        let sequence = f.escaleta_item(EscaletaKind::Sequence, Some(&act), Some(0));
        let beat = f.escaleta_item(EscaletaKind::Beat, Some(&sequence), None);
        for scene in [&a, &b] {
            link_beat_scene(&REPO, &mut f.index, &f.root, &beat, scene, true).unwrap();
        }

        // B antes que A (mismo capítulo) y C antes que el capítulo (misma raíz).
        let order = with_base(&[&c, &cap, &b, &a]);
        let result = reorder_plot_rows(&REPO, &mut f.index, &f.root, &order).unwrap();
        assert_eq!(plot_rows(&REPO.load_tree(&f.root).unwrap()), order);
        assert_eq!(
            result.story.escaleta.acts[0].sequences[0].beats[0].linked_node_ids,
            vec![b.clone(), a.clone()]
        );
        let tree = &result.binder.tree;
        let order_of = |id: &str| tree.nodes.iter().find(|n| n.id == id).unwrap().order;
        assert!(order_of(&c) < order_of(&cap));
        f.assert_index_fresh();

        // Sacar A del capítulo exigiría moverla de contenedor: se rechaza sin tocar nada.
        let across = with_base(&[&c, &a, &cap, &b]);
        assert!(reorder_plot_rows(&REPO, &mut f.index, &f.root, &across).is_err());
        assert!(reorder_plot_rows(&REPO, &mut f.index, &f.root, std::slice::from_ref(&c)).is_err());
        assert_eq!(plot_rows(&REPO.load_tree(&f.root).unwrap()), order);
    }
    use crate::application::binder_service::{create_node, delete_nodes, rename_node, trash_nodes};
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::bible::WorldCategory;
    use crate::domain::snowflake::SnowflakeScene;
    use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    const REPO: FsProjectRepo = FsProjectRepo;

    struct Fixture {
        _dir: tempfile::TempDir,
        root: PathBuf,
        index: SearchIndex,
    }

    impl Fixture {
        fn root_of(&self, role: BinderRole) -> String {
            REPO.load_tree(&self.root)
                .unwrap()
                .root_with_role(role)
                .unwrap()
                .id
                .clone()
        }

        fn create(&mut self, role: BinderRole, kind: BinderNodeKind, title: &str) -> String {
            let parent = self.root_of(role);
            create_node(
                &REPO,
                &mut self.index,
                &self.root,
                Some(&parent),
                kind,
                title,
                None,
            )
            .unwrap()
            .affected_ids[0]
                .clone()
        }

        /// La próxima apertura no tiene que reindexar: la huella está al día.
        #[track_caller]
        fn assert_index_fresh(&mut self) {
            assert!(refresh_index_if_stale(&REPO, &mut self.index, &self.root)
                .unwrap()
                .is_none());
        }

        fn escaleta_item(
            &mut self,
            kind: EscaletaKind,
            parent: Option<&String>,
            position: Option<usize>,
        ) -> String {
            create_escaleta_item(
                &REPO,
                &mut self.index,
                &self.root,
                kind,
                parent.map(String::as_str),
                position,
                "Nuevo",
            )
            .unwrap()
            .id
        }

        fn create_in(&mut self, parent: &str, kind: BinderNodeKind, title: &str) -> String {
            create_node(
                &REPO,
                &mut self.index,
                &self.root,
                Some(parent),
                kind,
                title,
                None,
            )
            .unwrap()
            .affected_ids[0]
                .clone()
        }

        fn line(&mut self, title: &str) -> String {
            upsert_plot_line(
                &REPO,
                &mut self.index,
                &self.root,
                PlotLineInput {
                    title: title.into(),
                    ..PlotLineInput::default()
                },
            )
            .unwrap()
            .1
        }
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&REPO, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
        Fixture {
            _dir: dir,
            root,
            index,
        }
    }

    #[test]
    fn sheets_are_linked_by_id_and_survive_renames() {
        let mut f = fixture();
        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let port = f.create(BinderRole::World, BinderNodeKind::Location, "Puerto");
        let scene = f.create(BinderRole::Manuscript, BinderNodeKind::Scene, "Llegada");
        let line = f.line("Venganza");

        save_character(
            &REPO,
            &mut f.index,
            &f.root,
            CharacterSheet {
                node_id: ana.clone(),
                fields: [("goal".to_string(), FieldValue::Text("Volver".into()))].into(),
                scene_ids: vec![scene.clone()],
                plot_line_ids: vec![line.clone()],
                ..CharacterSheet::default()
            },
        )
        .unwrap();
        let story = save_world_entry(
            &REPO,
            &mut f.index,
            &f.root,
            WorldEntry {
                node_id: port.clone(),
                category: WorldCategory::Place,
                ..WorldEntry::default()
            },
        )
        .unwrap();
        assert_eq!(story.world[0].category, WorldCategory::Place);
        let relation = Relation {
            from: port.clone(),
            to: ana.clone(),
            label: "hogar de".into(),
            ..Relation::default()
        };
        let story = save_relation(&REPO, &mut f.index, &f.root, relation).unwrap();
        let saved = story.relations[0].id.clone();
        f.assert_index_fresh();
        let story = delete_relation(&REPO, &mut f.index, &f.root, &saved).unwrap();
        assert!(story.relations.is_empty());
        f.assert_index_fresh();

        // Renombrar en el binder o la trama no toca las fichas: solo hay ids.
        rename_node(&REPO, &mut f.index, &f.root, &ana, "Ana María").unwrap();
        upsert_plot_line(
            &REPO,
            &mut f.index,
            &f.root,
            PlotLineInput {
                id: Some(line.clone()),
                title: "Venganza fría".into(),
                ..PlotLineInput::default()
            },
        )
        .unwrap();
        let story = load_story(&REPO, &f.root).unwrap();
        assert_eq!(story.characters[0].plot_line_ids, vec![line.clone()]);
        assert_eq!(story.plot_lines[0].title, "Venganza fría");

        f.assert_index_fresh();

        // Borrar la escena (definitivamente) poda las referencias al leer.
        trash_nodes(&REPO, &mut f.index, &f.root, std::slice::from_ref(&scene)).unwrap();
        delete_nodes(&REPO, &mut f.index, &f.root, std::slice::from_ref(&scene)).unwrap();
        let story = load_story(&REPO, &f.root).unwrap();
        assert!(story.characters[0].scene_ids.is_empty());
    }

    #[test]
    fn relations_stored_in_world_sheets_survive_editing_them() {
        let mut f = fixture();
        let port = f.create(BinderRole::World, BinderNodeKind::Location, "Puerto");
        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let old = format!(
            r#"{{"entries":[{{"nodeId":"{port}","relations":[{{"targetId":"{ana}","label":"hogar de"}}]}}]}}"#
        );
        std::fs::create_dir_all(f.root.join("bible")).unwrap();
        std::fs::write(f.root.join("bible/world.json"), old).unwrap();
        let entry = load_story(&REPO, &f.root).unwrap().world.remove(0);
        let story = save_world_entry(&REPO, &mut f.index, &f.root, entry).unwrap();
        assert_eq!(story.relations.len(), 1);
        assert_eq!(story.relations[0].from, port);
        assert_eq!(story.relations[0].to, ana);
        assert_eq!(story.relations[0].label, "hogar de");
        // Borrada la última, no vuelve a aparecer.
        let id = story.relations[0].id.clone();
        let story = delete_relation(&REPO, &mut f.index, &f.root, &id).unwrap();
        assert!(story.relations.is_empty());
    }

    #[test]
    fn plot_lines_migrate_out_of_the_grid_and_cascade_on_delete() {
        let mut f = fixture();
        // Proyecto antiguo: las tramas dentro de grid.json.
        let scene = f.create(BinderRole::Manuscript, BinderNodeKind::Scene, "Una");
        let legacy = format!(
            r##"{{"formatVersion":1,"lines":[{{"id":"old","title":"Antigua","color":"#112233","order":0}}],"cells":[{{"lineId":"old","nodeId":"{scene}","text":"nota antigua"}}]}}"##
        );
        let plots = f.root.join("plots");
        std::fs::write(plots.join("grid.json"), legacy).unwrap();
        std::fs::remove_file(plots.join("plot_lines.json")).unwrap();
        std::fs::remove_file(plots.join("plot_cells.json")).unwrap();
        let story = load_story(&REPO, &f.root).unwrap();
        assert_eq!(story.plot_lines[0].title, "Antigua");
        assert_eq!(story.plot_cells[0].summary, "nota antigua");
        assert_eq!(story.plot_cells[0].role, PlotRole::Mention);

        let edit = PlotCellEdit {
            summary: "nota antigua".into(),
            ..cell_edit("old", &scene, PlotRole::Setup)
        };
        let story = upsert_plot_cell(&REPO, &mut f.index, &f.root, edit).unwrap();
        assert_eq!(story.plot_cells.len(), 1);
        assert_eq!(story.plot_cells[0].summary, "nota antigua");
        assert!(plots.join("plot_lines.json").is_file());
        assert!(plots.join("plot_cells.json").is_file());
        assert_eq!(REPO.load_plot_lines(&f.root).unwrap().lines[0].id, "old");
        f.assert_index_fresh();

        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        save_character(
            &REPO,
            &mut f.index,
            &f.root,
            CharacterSheet {
                node_id: ana,
                plot_line_ids: vec!["old".into()],
                ..CharacterSheet::default()
            },
        )
        .unwrap();
        let story = delete_plot_line(&REPO, &mut f.index, &f.root, "old").unwrap();
        assert!(story.plot_lines.is_empty());
        assert!(story.plot_cells.is_empty());
        assert!(story.characters[0].plot_line_ids.is_empty());
        assert!(REPO.load_characters(&f.root).unwrap().characters[0]
            .plot_line_ids
            .is_empty());
        f.assert_index_fresh();

        // Una carpeta no puede llevar trama.
        let line = f.line("Nueva");
        let folder = f.root_of(BinderRole::Manuscript);
        assert!(upsert_plot_cell(
            &REPO,
            &mut f.index,
            &f.root,
            cell_edit(&line, &folder, PlotRole::Setup)
        )
        .is_err());
    }

    #[test]
    fn snowflake_generates_scenes_once_and_refreshes_untouched_synopses() {
        let mut f = fixture();
        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let line = f.line("Viaje");
        let scene = |id: &str, title: &str, summary: &str| SnowflakeScene {
            id: id.into(),
            title: title.into(),
            summary: summary.into(),
            sentence: Some(0),
            character_id: Some(ana.clone()),
            plot_line_id: Some(line.clone()),
            ..SnowflakeScene::default()
        };
        save_snowflake(
            &REPO,
            &mut f.index,
            &f.root,
            SnowflakeState {
                premise: "Ana vuelve a casa".into(),
                scenes: vec![scene("a", "Llegada", "Llega"), scene("b", "", "Duda")],
                ..SnowflakeState::default()
            },
        )
        .unwrap();

        let generated = generate_snowflake_scenes(&REPO, &mut f.index, &f.root, None).unwrap();
        assert_eq!(generated.created_ids.len(), 2);
        let tree = &generated.binder.tree;
        let first = tree.require(&generated.created_ids[0]).unwrap();
        assert_eq!(first.title, "Llegada");
        assert_eq!(first.synopsis, "Llega");
        assert_eq!(
            tree.require(&generated.created_ids[1]).unwrap().title,
            "Escena 2"
        );
        assert!(tree.is_self_or_ancestor(&f.root_of(BinderRole::Manuscript), &first.id));
        assert_eq!(generated.story.plot_cells.len(), 2);
        assert_eq!(
            generated.story.characters[0].scene_ids,
            generated.created_ids
        );
        f.assert_index_fresh();

        // Refinar: la sinopsis intacta se actualiza; la cambiada en el binder, no.
        let (a_node, b_node) = (
            generated.created_ids[0].clone(),
            generated.created_ids[1].clone(),
        );
        crate::application::binder_service::update_metadata(
            &REPO,
            &mut f.index,
            &f.root,
            std::slice::from_ref(&b_node),
            &crate::domain::binder_ops::MetadataPatch {
                synopsis: Some("Mi sinopsis".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let mut edit = generated.story.snowflake.clone();
        edit.scenes[0].summary = "Llega de noche".into();
        edit.scenes[1].summary = "Duda mucho".into();
        // El editor no puede desvincular lo generado.
        edit.scenes[0].node_id = None;
        save_snowflake(&REPO, &mut f.index, &f.root, edit).unwrap();

        let again = generate_snowflake_scenes(&REPO, &mut f.index, &f.root, None).unwrap();
        assert!(again.created_ids.is_empty());
        assert_eq!(
            again.binder.tree.require(&a_node).unwrap().synopsis,
            "Llega de noche"
        );
        assert_eq!(
            again.binder.tree.require(&b_node).unwrap().synopsis,
            "Mi sinopsis"
        );
        assert_eq!(again.story.characters[0].scene_ids.len(), 2);
        assert_eq!(again.story.plot_cells.len(), 2);

        // Una escena no es contenedor válido.
        assert!(generate_snowflake_scenes(&REPO, &mut f.index, &f.root, Some(&a_node)).is_err());
    }

    #[test]
    fn escaleta_and_cell_notes_are_saved_normalized() {
        let mut f = fixture();
        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let scene = f.create(BinderRole::Manuscript, BinderNodeKind::Scene, "Una");
        let line = f.line("Viaje");

        let edit = PlotCellEdit {
            summary: "Ana zarpa".into(),
            intensity: 5,
            character_ids: vec![ana.clone(), scene.clone()],
            ..cell_edit(&line, &scene, PlotRole::Twist)
        };
        let story = upsert_plot_cell(&REPO, &mut f.index, &f.root, edit).unwrap();
        let cell = &story.plot_cells[0];
        assert_eq!(
            (cell.role, cell.summary.as_str(), cell.intensity),
            (PlotRole::Twist, "Ana zarpa", 5)
        );
        assert_eq!(cell.character_ids, vec![ana.clone()], "solo personajes");
        assert!(upsert_plot_cell(
            &REPO,
            &mut f.index,
            &f.root,
            cell_edit(&line, &ana, PlotRole::Setup)
        )
        .is_err());

        f.assert_index_fresh();
    }

    #[test]
    fn escaleta_items_are_created_edited_moved_and_indexed() {
        let mut f = fixture();
        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let port = f.create(BinderRole::World, BinderNodeKind::Location, "Puerto");

        let story =
            apply_escaleta_template(&REPO, &mut f.index, &f.root, EscaletaTemplate::SaveTheCat)
                .unwrap();
        assert_eq!(story.escaleta.template, EscaletaTemplate::SaveTheCat);
        assert_eq!(story.escaleta.acts.len(), 3);

        let act = f.escaleta_item(EscaletaKind::Act, None, None);
        let sequence = f.escaleta_item(EscaletaKind::Sequence, Some(&act), None);
        let beat = f.escaleta_item(EscaletaKind::Beat, Some(&sequence), None);
        let update = |pov: Option<&String>| EscaletaUpdate::Beat {
            id: beat.clone(),
            title: "Imagen inicial".into(),
            description: String::new(),
            tag: "Opening Image".into(),
            goal: "Mostrar la rutina".into(),
            conflict: String::new(),
            outcome: String::new(),
            pov_character_id: pov.cloned(),
            location_id: Some(port.clone()),
            story_time: "Día 1".into(),
            estimated_words: Some(1200),
        };
        let story = update_escaleta_item(&REPO, &mut f.index, &f.root, update(Some(&ana))).unwrap();
        let edited = story.escaleta.beat(&beat).unwrap();
        assert_eq!(edited.goal, "Mostrar la rutina");
        assert_eq!(edited.location_id.as_deref(), Some(port.as_str()));
        assert_eq!(edited.estimated_words, Some(1200));
        // Un lugar no vale como punto de vista.
        assert!(update_escaleta_item(&REPO, &mut f.index, &f.root, update(Some(&port))).is_err());

        let story = move_escaleta_item(
            &REPO,
            &mut f.index,
            &f.root,
            EscaletaKind::Act,
            &act,
            None,
            0,
        )
        .unwrap();
        assert_eq!(story.escaleta.acts[0].id, act);
        let story = delete_escaleta_item(
            &REPO,
            &mut f.index,
            &f.root,
            EscaletaKind::Sequence,
            &sequence,
        )
        .unwrap();
        assert!(story.escaleta.beat(&beat).is_err());
        assert!(f.root.join("escaleta").join("acts.json").exists());
        f.assert_index_fresh();
    }

    #[test]
    fn scene_from_beat_links_both_ways_and_orphans_are_marked_then_cleaned() {
        let mut f = fixture();
        let ana = f.create(BinderRole::Characters, BinderNodeKind::Character, "Ana");
        let port = f.create(BinderRole::World, BinderNodeKind::Location, "Puerto");
        let existing = f.create(BinderRole::Manuscript, BinderNodeKind::Scene, "Existente");
        let escaleta = REPO.load_escaleta(&f.root).unwrap();
        let first = escaleta.acts[0].sequences[0].beats[0].id.clone();
        let second = escaleta.acts[0].sequences[0].beats[1].id.clone();

        link_beat_scene(&REPO, &mut f.index, &f.root, &first, &existing, true).unwrap();
        assert!(
            link_beat_scene(&REPO, &mut f.index, &f.root, &first, &ana, true).is_err(),
            "solo escenas"
        );
        update_escaleta_item(
            &REPO,
            &mut f.index,
            &f.root,
            EscaletaUpdate::Beat {
                id: second.clone(),
                title: "Detonante".into(),
                description: "Llega la carta".into(),
                tag: String::new(),
                goal: "Abrirla".into(),
                conflict: "Miedo".into(),
                outcome: "La abre".into(),
                pov_character_id: Some(ana.clone()),
                location_id: Some(port.clone()),
                story_time: String::new(),
                estimated_words: None,
            },
        )
        .unwrap();

        let created = create_scene_from_beat(&REPO, &mut f.index, &f.root, &second, None).unwrap();
        let tree = &created.binder.tree;
        let node = tree.nodes.iter().find(|n| n.id == created.node_id).unwrap();
        let anchor = tree.nodes.iter().find(|n| n.id == existing).unwrap();
        assert_eq!(node.title, "Detonante");
        assert_eq!(
            node.synopsis,
            "Llega la carta\nObjetivo: Abrirla\nConflicto: Miedo\nDesenlace: La abre"
        );
        assert_eq!(
            (&node.parent_id, node.order),
            (&anchor.parent_id, anchor.order + 1),
            "tras la escena del beat anterior"
        );
        let story = &created.story;
        assert_eq!(
            story.escaleta.beat(&second).unwrap().linked_node_ids,
            vec![created.node_id.clone()]
        );
        assert!(story
            .characters
            .iter()
            .any(|c| c.node_id == ana && c.scene_ids.contains(&created.node_id)));
        assert!(story
            .world
            .iter()
            .any(|w| w.node_id == port && w.scene_ids.contains(&created.node_id)));

        // Papelera y borrado definitivo: la referencia se conserva (huérfana).
        trash_nodes(
            &REPO,
            &mut f.index,
            &f.root,
            &[existing.clone(), created.node_id.clone()],
        )
        .unwrap();
        delete_nodes(
            &REPO,
            &mut f.index,
            &f.root,
            std::slice::from_ref(&existing),
        )
        .unwrap();
        let story = load_story(&REPO, &f.root).unwrap();
        assert_eq!(
            story.escaleta.beat(&first).unwrap().linked_node_ids,
            vec![existing.clone()]
        );
        // Se puede desvincular una huérfana, pero no vincular una escena en la papelera.
        assert!(
            link_beat_scene(&REPO, &mut f.index, &f.root, &first, &created.node_id, true).is_err()
        );

        let cleaned = clean_escaleta_orphans(&REPO, &mut f.index, &f.root).unwrap();
        assert_eq!(cleaned.removed, 2);
        assert!(cleaned
            .story
            .escaleta
            .beats()
            .all(|b| b.linked_node_ids.is_empty()));
        f.assert_index_fresh();
    }

    #[test]
    fn snowflake_outline_builds_escaleta_and_main_plot_once() {
        let mut f = fixture();
        let mut paragraph: Vec<String> = (1..=5).map(|i| format!("Frase {i}")).collect();
        save_snowflake(
            &REPO,
            &mut f.index,
            &f.root,
            SnowflakeState {
                premise: "Premisa".into(),
                paragraph: paragraph.clone(),
                scenes: vec![SnowflakeScene {
                    id: "fin".into(),
                    title: "Final".into(),
                    sentence: Some(4),
                    ..SnowflakeScene::default()
                }],
                ..SnowflakeState::default()
            },
        )
        .unwrap();
        let scenes = generate_snowflake_scenes(&REPO, &mut f.index, &f.root, None).unwrap();

        let outline = generate_snowflake_outline(&REPO, &mut f.index, &f.root).unwrap();
        assert_eq!(outline.beats, 5);
        let main = &outline.story.plot_lines[0];
        assert_eq!(main.title, MAIN_PLOT_TITLE);
        assert_eq!(main.category, PlotCategory::Main);
        assert_eq!(main.description, "Premisa");
        assert_eq!(main.target_resolution, "Frase 5");
        assert_eq!(
            main.resolution_node_id.as_deref(),
            Some(scenes.created_ids[0].as_str())
        );
        // La plantilla inicial ya trae secuencias: Snowflake añade la suya.
        let snowflake_sequences = |act: &crate::domain::escaleta::ActItem| {
            act.sequences
                .iter()
                .filter(|s| s.title == crate::domain::snowflake::OUTLINE_SEQUENCE_TITLE)
                .cloned()
                .collect::<Vec<_>>()
        };
        let escaleta = REPO.load_escaleta(&f.root).unwrap();
        let last_act = &snowflake_sequences(&escaleta.acts[2])[0];
        assert_eq!(last_act.beats[0].linked_node_ids, scenes.created_ids);
        f.assert_index_fresh();

        // Regenerar: no duplica la trama ni las secuencias, y respeta lo editado.
        upsert_plot_line(
            &REPO,
            &mut f.index,
            &f.root,
            PlotLineInput {
                id: Some(main.id.clone()),
                title: "La gran huida".into(),
                description: "Editada a mano".into(),
                ..PlotLineInput::default()
            },
        )
        .unwrap();
        paragraph[0] = "Frase uno".into();
        let mut edit = outline.story.snowflake.clone();
        edit.paragraph = paragraph;
        save_snowflake(&REPO, &mut f.index, &f.root, edit).unwrap();
        let again = generate_snowflake_outline(&REPO, &mut f.index, &f.root).unwrap();
        assert_eq!(again.story.plot_lines.len(), 1);
        assert_eq!(again.story.plot_lines[0].title, "La gran huida");
        assert_eq!(again.story.plot_lines[0].description, "Editada a mano");
        assert_eq!(again.story.plot_lines[0].target_resolution, "Frase 5");
        let escaleta = REPO.load_escaleta(&f.root).unwrap();
        assert_eq!(escaleta.acts.len(), 3);
        let first_act = snowflake_sequences(&escaleta.acts[0]);
        assert_eq!(first_act.len(), 1);
        assert_eq!(first_act[0].beats[0].description, "Frase uno");
    }

    #[test]
    fn type_icons_travel_with_the_bible() {
        let mut f = fixture();
        let role = SheetType::Character(CharacterRole::Antagonist);
        let skull = NodeIcon {
            name: "skull".into(),
            tone: IconTone::Danger,
            image: None,
        };
        let story = set_type_icon(&REPO, &mut f.index, &f.root, role, Some(skull.clone())).unwrap();
        assert_eq!(
            story.type_icons.characters[&CharacterRole::Antagonist],
            skull
        );
        f.assert_index_fresh();
        assert_eq!(
            load_story(&REPO, &f.root).unwrap().type_icons,
            story.type_icons
        );
    }

    #[test]
    fn removing_a_field_keeps_what_was_written() {
        let mut f = fixture();
        let node = f.create(BinderRole::Characters, BinderNodeKind::Character, "Oria");
        let role = SheetType::Character(CharacterRole::Antagonist);
        let debt = FieldDef {
            id: "custom-debt".into(),
            label: "Deuda".into(),
            ..FieldDef::default()
        };
        let with_debt = SheetTemplate {
            always: vec![debt.id.clone()],
            suggested: Vec::new(),
        };
        let story = save_sheet_template(
            &REPO,
            &mut f.index,
            &f.root,
            role,
            Some(with_debt),
            vec![debt.clone()],
        )
        .unwrap();
        assert_eq!(story.templates.get(role).unwrap().always, ["custom-debt"]);
        f.assert_index_fresh();

        let owed = FieldValue::Text("Veinte años".into());
        let sheet = CharacterSheet {
            node_id: node,
            role: CharacterRole::Antagonist,
            fields: [(debt.id.clone(), owed.clone())].into(),
            ..CharacterSheet::default()
        };
        save_character(&REPO, &mut f.index, &f.root, sheet).unwrap();
        let story = save_sheet_template(&REPO, &mut f.index, &f.root, role, None, vec![]).unwrap();
        assert!(story.templates.get(role).is_none());
        assert_eq!(story.characters[0].fields[&debt.id], owed);
        // Con su definición: la ficha sigue sabiendo cómo se llama.
        assert_eq!(story.templates.fields, [debt]);
    }
}
