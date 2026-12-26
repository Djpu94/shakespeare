//! Copia de fichas desde otro libro de la saga.
//!
//! El otro proyecto solo se lee. La copia es independiente: cambiar una ficha
//! aquí no la cambia allí.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::Serialize;

use super::binder_service::{commit_tree, load_binder, BinderSnapshot};
use super::error::{AppError, AppResult};
use super::ports::{ProjectIndex, ProjectStore};
use super::project_service::open_project;
use super::story_service::{load_story, touch, StoryBible};
use crate::domain::bible::{
    sheet_facts, CharacterSheet, CharactersState, SheetType, WorldEntry, WorldState,
};
use crate::domain::binder::{BinderDocument, BinderNodeMeta, BinderRole, BinderTreeState};
use crate::domain::binder_ops;
use crate::domain::error::DomainError;
use crate::domain::media::{ImagePin, MediaState, SheetMedia};
use crate::domain::mentions::retarget_mentions;
use crate::domain::project::FORMAT_VERSION;
use crate::domain::relations::Relation;
use crate::domain::sheet_fields::{FieldValue, NodeRef, SheetFields};
use crate::domain::templates::SheetTemplates;

/// Fichas de otro libro, para elegir cuáles copiar.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSheets {
    pub path: String,
    pub title: String,
    pub sheets: Vec<BookSheet>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSheet {
    pub node_id: String,
    pub title: String,
    pub synopsis: String,
    pub sheet_type: SheetType,
    /// El libro abierto ya tiene una ficha con ese nombre.
    pub already_here: bool,
    /// Ese libro cambió los campos de este tipo de ficha.
    pub custom_fields: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetsCopied {
    pub story: StoryBible,
    pub binder: BinderSnapshot,
    /// Las fichas nuevas, en el orden del libro de origen.
    pub created_ids: Vec<String>,
    /// Imágenes que el otro libro anunciaba y no estaban.
    pub missing_images: usize,
}

/// Lo que se lee del otro libro.
struct Source {
    root: PathBuf,
    title: String,
    tree: BinderTreeState,
    characters: CharactersState,
    world: WorldState,
    templates: SheetTemplates,
    /// Fichas fuera de la papelera, en orden.
    sheets: Vec<(String, SheetType)>,
}

impl Source {
    fn open(store: &impl ProjectStore, current: &Path, path: &Path) -> AppResult<Self> {
        let (root, meta) = open_project(store, path)?;
        let canonical = |path: &Path| fs::canonicalize(path).map_err(|e| AppError::io(path, e));
        if canonical(&root)? == canonical(current)? {
            return Err(AppError::InvalidSource("es el que tienes abierto".into()));
        }
        if meta.format_version < FORMAT_VERSION {
            return Err(AppError::InvalidSource(
                "usa un formato anterior; ábrelo una vez para convertirlo".into(),
            ));
        }
        let tree = store.load_tree(&root)?;
        let characters = store.load_characters(&root)?;
        let world = store.load_world(&root)?;
        let sheets = live_sheets(&tree, &characters, &world);
        Ok(Self {
            title: meta.title,
            templates: store.load_templates(&root)?.templates,
            root,
            tree,
            characters,
            world,
            sheets,
        })
    }

    fn title_of(&self, id: &str) -> Option<&str> {
        self.tree.get(id).map(|node| node.title.as_str())
    }
}

fn live_sheets(
    tree: &BinderTreeState,
    characters: &CharactersState,
    world: &WorldState,
) -> Vec<(String, SheetType)> {
    let facts = sheet_facts(tree, characters, world);
    tree.display_order()
        .into_iter()
        .filter(|id| !tree.is_in_trash(id))
        .filter_map(|id| facts.get(&id).map(|f| f.sheet_type).map(|t| (id, t)))
        .collect()
}

/// Fichas del libro abierto por nombre, para enlazar con las que ya están.
struct Existing(HashMap<(BinderRole, String), String>);

impl Existing {
    fn load(store: &impl ProjectStore, root: &Path, tree: &BinderTreeState) -> AppResult<Self> {
        let sheets = live_sheets(
            tree,
            &store.load_characters(root)?,
            &store.load_world(root)?,
        );
        let mut by_name = HashMap::new();
        for (id, sheet_type) in sheets {
            if let Some(node) = tree.get(&id) {
                by_name
                    .entry(name_key(sheet_type, &node.title))
                    .or_insert(id);
            }
        }
        Ok(Self(by_name))
    }

    fn get(&self, sheet_type: SheetType, title: &str) -> Option<&String> {
        self.0.get(&name_key(sheet_type, title))
    }
}

fn name_key(sheet_type: SheetType, title: &str) -> (BinderRole, String) {
    (root_role(sheet_type), title.trim().to_lowercase())
}

fn root_role(sheet_type: SheetType) -> BinderRole {
    match sheet_type {
        SheetType::Character(_) => BinderRole::Characters,
        SheetType::World(_) => BinderRole::World,
    }
}

/// Fichas del libro en `path`, sin abrirlo ni tocarlo.
pub fn list_sheets(
    store: &impl ProjectStore,
    current: &Path,
    path: &Path,
) -> AppResult<BookSheets> {
    let source = Source::open(store, current, path)?;
    let existing = Existing::load(store, current, &store.load_tree(current)?)?;
    let sheets = source
        .sheets
        .iter()
        .filter_map(|(id, sheet_type)| {
            let node = source.tree.get(id)?;
            Some(BookSheet {
                node_id: id.clone(),
                title: node.title.clone(),
                synopsis: node.synopsis.clone(),
                sheet_type: *sheet_type,
                already_here: existing.get(*sheet_type, &node.title).is_some(),
                custom_fields: source.templates.get(*sheet_type).is_some(),
            })
        })
        .collect();
    Ok(BookSheets {
        path: source.root.display().to_string(),
        title: source.title,
        sheets,
    })
}

/// Copia las fichas elegidas a «Personajes» y «Mundo», con su documento,
/// imágenes y relaciones. Lo que apuntaba a otra ficha apunta a su copia o a la
/// que aquí se llame igual; si no hay ninguna, queda escrito su nombre. Las
/// escenas y tramas son del otro libro y no vienen.
pub fn copy_sheets(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    path: &Path,
    node_ids: &[String],
    with_templates: bool,
) -> AppResult<SheetsCopied> {
    let source = Source::open(store, root, path)?;
    let wanted: HashSet<&String> = node_ids.iter().collect();
    let chosen: Vec<&(String, SheetType)> = source
        .sheets
        .iter()
        .filter(|(id, _)| wanted.contains(id))
        .collect();
    if chosen.is_empty() || chosen.len() != wanted.len() {
        return Err(DomainError::ItemNotFound("alguna de las fichas elegidas".into()).into());
    }

    let mut tree = store.load_tree(root)?;
    let existing = Existing::load(store, root, &tree)?;
    let mut targets: HashMap<&str, String> = source
        .sheets
        .iter()
        .filter_map(|(id, sheet_type)| {
            let twin = existing.get(*sheet_type, source.title_of(id)?)?;
            Some((id.as_str(), twin.clone()))
        })
        .collect();

    let mut images = ImageCopy::new(store, &source.root, root)?;
    let now = Utc::now();
    let mut created_ids = Vec::new();
    for (id, sheet_type) in &chosen {
        let original = source.tree.require(id)?;
        let parent = binder_ops::ensure_root(&mut tree, root_role(*sheet_type), now);
        let copy = binder_ops::create_node(
            &mut tree,
            Some(&parent),
            original.kind,
            &original.title,
            None,
            now,
        )?;
        let icon = original.icon.clone().map(|mut icon| {
            icon.image = icon.image.filter(|asset| images.bring(asset));
            icon
        });
        let node = tree.require_mut(&copy)?;
        // Etiquetas, estado y palabras clave son listas de cada libro.
        *node = BinderNodeMeta {
            synopsis: original.synopsis.clone(),
            include_in_compile: original.include_in_compile,
            icon,
            ..node.clone()
        };
        targets.insert(id, copy.clone());
        created_ids.push(copy);
    }
    let links = Links {
        source: &source,
        targets,
    };

    let mut characters = store.load_characters(root)?;
    let mut world = store.load_world(root)?;
    let mut used_fields = HashSet::new();
    let mut documents = Vec::new();
    for ((id, sheet_type), copy) in chosen.iter().zip(&created_ids) {
        let node = tree.require(copy)?;
        if node.kind.has_text() {
            let body = store.read_document(&source.root, id)?;
            let body = retarget_mentions(&body, |id| links.target(id)).into_owned();
            documents.push((node.clone(), body));
        }
        match sheet_type {
            SheetType::Character(_) => {
                let found = source.characters.characters.iter();
                if let Some(sheet) = found.clone().find(|c| c.node_id == *id).cloned() {
                    used_fields.extend(sheet.fields.keys().cloned());
                    let sheet = CharacterSheet {
                        node_id: copy.clone(),
                        fields: links.fields(sheet.fields),
                        media: links.media(sheet.media, &mut images),
                        scene_ids: Vec::new(),
                        plot_line_ids: Vec::new(),
                        ..sheet
                    };
                    characters.upsert(sheet, &tree, &HashSet::new())?;
                }
            }
            SheetType::World(_) => {
                let found = source.world.entries.iter();
                if let Some(entry) = found.clone().find(|e| e.node_id == *id).cloned() {
                    used_fields.extend(entry.fields.keys().cloned());
                    let entry = WorldEntry {
                        node_id: copy.clone(),
                        fields: links.fields(entry.fields),
                        media: links.media(entry.media, &mut images),
                        scene_ids: Vec::new(),
                        ..entry
                    };
                    world.upsert(entry, &tree)?;
                }
            }
        }
    }

    let mut relations = store.load_relations(root)?;
    for relation in store.load_relations(&source.root)?.relations {
        // Entre dos fichas que ya estaban aquí manda lo que diga este libro.
        if !wanted.contains(&relation.from) && !wanted.contains(&relation.to) {
            continue;
        }
        let ends = (links.target(&relation.from), links.target(&relation.to));
        if let (Some(from), Some(to)) = ends {
            let copy = Relation {
                id: String::new(),
                from,
                to,
                ..relation
            };
            relations.upsert(copy, &tree)?;
        }
    }

    let mut templates = store.load_templates(root)?;
    let types: Vec<SheetType> = chosen
        .iter()
        .filter(|_| with_templates)
        .map(|(_, sheet_type)| *sheet_type)
        .collect();
    templates
        .templates
        .import(&source.templates, &types, |id| used_fields.contains(id))?;

    // Todo está preparado: a partir de aquí solo se escribe. El árbol va
    // después de los documentos y antes que las fichas, que dependen de él.
    let missing_images = images.missing.len();
    store.save_media(root, &images.media)?;
    let documents = documents
        .into_iter()
        .map(|(node, body)| {
            store.write_document(root, &node, &body)?;
            Ok(BinderDocument {
                node_id: node.id,
                body,
            })
        })
        .collect::<AppResult<Vec<_>>>()?;
    commit_tree(store, index, root, &tree, &documents, &[])?;
    store.save_templates(root, &templates)?;
    store.save_characters(root, &characters)?;
    store.save_world(root, &world)?;
    store.save_relations(root, &relations)?;
    touch(store, index, root)?;
    Ok(SheetsCopied {
        story: load_story(store, root)?,
        binder: load_binder(store, &*index, root)?,
        created_ids,
        missing_images,
    })
}

/// A qué ficha de este libro corresponde cada una del otro.
struct Links<'a> {
    source: &'a Source,
    targets: HashMap<&'a str, String>,
}

impl Links<'_> {
    fn target(&self, id: &str) -> Option<String> {
        self.targets.get(id).cloned()
    }

    fn fields(&self, fields: SheetFields) -> SheetFields {
        fields
            .into_iter()
            .filter_map(|(field, value)| {
                let value = match value {
                    FieldValue::Ref(old) => match self.target(&old.node_id) {
                        Some(node_id) => FieldValue::Ref(NodeRef { node_id }),
                        None => FieldValue::Text(self.source.title_of(&old.node_id)?.into()),
                    },
                    other => other,
                };
                Some((field, value))
            })
            .collect()
    }

    /// `upsert` quita después el encuadre y los puntos de las que falten.
    fn media<S: ProjectStore>(
        &self,
        media: SheetMedia,
        images: &mut ImageCopy<'_, S>,
    ) -> SheetMedia {
        SheetMedia {
            images: media
                .images
                .into_iter()
                .filter(|asset| images.bring(asset))
                .collect(),
            pins: media
                .pins
                .into_iter()
                .map(|pin| ImagePin {
                    node_id: pin.node_id.and_then(|id| self.target(&id)),
                    ..pin
                })
                .collect(),
            ..media
        }
    }
}

struct ImageCopy<'a, S> {
    store: &'a S,
    from: &'a Path,
    to: &'a Path,
    available: MediaState,
    /// `media.json` de este libro, con las que van llegando.
    media: MediaState,
    missing: HashSet<String>,
}

impl<'a, S: ProjectStore> ImageCopy<'a, S> {
    fn new(store: &'a S, from: &'a Path, to: &'a Path) -> AppResult<Self> {
        Ok(Self {
            store,
            from,
            to,
            available: store.load_media(from)?,
            media: store.load_media(to)?,
            missing: HashSet::new(),
        })
    }

    /// Copia la imagen; `false` si no se pudo y hay que seguir sin ella.
    fn bring(&mut self, asset: &str) -> bool {
        if self.media.images.contains_key(asset) {
            return true;
        }
        let copied = self.available.images.get(asset).filter(|_| {
            self.store
                .read_image(self.from, asset, false)
                .and_then(|bytes| self.store.write_image(self.to, asset, &bytes))
                .is_ok()
        });
        match copied {
            Some(info) => {
                self.media.images.insert(asset.into(), info.clone());
                true
            }
            None => {
                self.missing.insert(asset.into());
                false
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::application::binder_service::create_node;
    use crate::application::media_service::add_images;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::application::story_service::{
        save_character, save_relation, save_sheet_template, save_world_entry,
    };
    use crate::domain::bible::{CharacterRole, WorldCategory};
    use crate::domain::binder::BinderNodeKind;
    use crate::domain::media::{ImagePin, PreparedImage, SheetMedia};
    use crate::domain::sheet_fields::NodeRef;
    use crate::domain::templates::{FieldDef, SheetTemplate};
    use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    const REPO: FsProjectRepo = FsProjectRepo;

    struct Book {
        root: PathBuf,
        index: SearchIndex,
    }

    impl Book {
        fn new(dir: &Path, title: &str) -> Self {
            let (root, _) = create_project(&REPO, dir, title).unwrap();
            let mut index = SearchIndex::open(&index_path(&root)).unwrap();
            refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
            Self { root, index }
        }

        fn add(&mut self, role: BinderRole, title: &str) -> String {
            let tree = REPO.load_tree(&self.root).unwrap();
            let parent = tree.root_with_role(role).unwrap().id.clone();
            let kind = match role {
                BinderRole::Characters => BinderNodeKind::Character,
                _ => BinderNodeKind::Location,
            };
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

        fn character(&mut self, sheet: CharacterSheet) {
            save_character(&REPO, &mut self.index, &self.root, sheet).unwrap();
        }

        fn relate(&mut self, from: &str, to: &str, label: &str) {
            let relation = Relation {
                from: from.into(),
                to: to.into(),
                label: label.into(),
                ..Relation::default()
            };
            save_relation(&REPO, &mut self.index, &self.root, relation).unwrap();
        }

        fn write(&self, id: &str, body: &str) {
            let tree = REPO.load_tree(&self.root).unwrap();
            REPO.write_document(&self.root, tree.get(id).unwrap(), body)
                .unwrap();
        }

        fn copy(&mut self, from: &Book, ids: &[&String], with_templates: bool) -> SheetsCopied {
            let ids: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
            copy_sheets(
                &REPO,
                &mut self.index,
                &self.root,
                &from.root,
                &ids,
                with_templates,
            )
            .unwrap()
        }
    }

    fn books() -> (tempfile::TempDir, Book, Book) {
        let dir = tempfile::tempdir().unwrap();
        let first = Book::new(dir.path(), "Libro uno");
        let second = Book::new(dir.path(), "Libro dos");
        (dir, first, second)
    }

    fn reference(id: &str) -> FieldValue {
        FieldValue::Ref(NodeRef { node_id: id.into() })
    }

    #[test]
    fn a_book_lists_its_sheets_without_being_changed() {
        let (_dir, mut one, mut two) = books();
        let oria = one.add(BinderRole::Characters, "Oria");
        let faro = one.add(BinderRole::World, "El faro");
        two.add(BinderRole::Characters, "oria ");
        one.character(CharacterSheet {
            node_id: oria.clone(),
            role: CharacterRole::Antagonist,
            ..CharacterSheet::default()
        });
        let before = REPO.fingerprint(&one.root).unwrap();
        let book = list_sheets(&REPO, &two.root, &one.root).unwrap();
        assert_eq!(REPO.fingerprint(&one.root).unwrap(), before);
        assert_eq!(book.title, "Libro uno");
        let found: Vec<_> = book
            .sheets
            .iter()
            .map(|s| (s.node_id.as_str(), s.sheet_type, s.already_here))
            .collect();
        assert_eq!(
            found,
            [
                (
                    oria.as_str(),
                    SheetType::Character(CharacterRole::Antagonist),
                    true
                ),
                (faro.as_str(), SheetType::World(WorldCategory::Place), false),
            ]
        );
    }

    #[test]
    fn a_copied_sheet_keeps_its_content_and_links_to_the_copies() {
        let (_dir, mut one, mut two) = books();
        let oria = one.add(BinderRole::Characters, "Oria");
        let mateo = one.add(BinderRole::Characters, "Mateo");
        let isidro = one.add(BinderRole::Characters, "Isidro");
        let faro = one.add(BinderRole::World, "El faro");
        // Ya está en el segundo libro: los enlaces van a esa ficha.
        let isidro_two = two.add(BinderRole::Characters, "Isidro");
        let photo = PreparedImage {
            asset: format!("{}.jpg", "a".repeat(64)),
            bytes: vec![1; 10],
            width: 4,
            height: 3,
        };
        add_images(
            &REPO,
            &mut one.index,
            &one.root,
            std::slice::from_ref(&photo),
        )
        .unwrap();
        one.character(CharacterSheet {
            node_id: oria.clone(),
            role: CharacterRole::Antagonist,
            aliases: vec!["la capitana".into()],
            fields: [
                ("goal".into(), FieldValue::Text("El puerto".into())),
                ("mirror".into(), reference(&mateo)),
                ("mentor".into(), reference(&isidro)),
                ("home".into(), reference(&faro)),
            ]
            .into(),
            media: SheetMedia {
                images: vec![photo.asset.clone()],
                pins: vec![ImagePin {
                    asset: photo.asset.clone(),
                    x: 1,
                    y: 2,
                    label: "Faro".into(),
                    node_id: Some(faro.clone()),
                }],
                ..SheetMedia::default()
            },
            ..CharacterSheet::default()
        });
        one.relate(&oria, &mateo, "persigue a");
        one.relate(&oria, &isidro, "teme a");
        one.relate(&oria, &faro, "vive en");
        one.write(
            &oria,
            &format!("[Mateo](sk:{mateo}), [Isidro](sk:{isidro}) y [el faro](sk:{faro})."),
        );

        let copied = two.copy(&one, &[&mateo, &oria], false);
        // En el orden del libro de origen, no en el de la selección.
        let [oria_two, mateo_two] = copied.created_ids.as_slice() else {
            panic!("dos copias: {:?}", copied.created_ids);
        };
        let tree = &copied.binder.tree;
        let node = tree.get(oria_two).unwrap();
        assert_eq!(node.title, "Oria");
        assert_ne!(*oria_two, oria);
        assert_eq!(
            node.parent_id.as_ref(),
            tree.root_with_role(BinderRole::Characters).map(|r| &r.id)
        );
        let sheet = copied
            .story
            .characters
            .iter()
            .find(|c| c.node_id == *oria_two)
            .unwrap();
        assert_eq!(sheet.role, CharacterRole::Antagonist);
        assert_eq!(sheet.aliases, ["la capitana"]);
        assert_eq!(sheet.fields["goal"], FieldValue::Text("El puerto".into()));
        assert_eq!(sheet.fields["mirror"], reference(mateo_two));
        assert_eq!(sheet.fields["mentor"], reference(&isidro_two));
        // No se copió ni estaba: queda su nombre.
        assert_eq!(sheet.fields["home"], FieldValue::Text("El faro".into()));
        assert_eq!(sheet.media.images, [photo.asset.as_str()]);
        assert_eq!(sheet.media.pins[0].node_id, None);
        assert_eq!(
            REPO.read_image(&two.root, &photo.asset, false).unwrap(),
            photo.bytes
        );
        let links: Vec<_> = copied
            .story
            .relations
            .iter()
            .map(|r| (r.from.as_str(), r.to.as_str(), r.label.as_str()))
            .collect();
        assert_eq!(
            links,
            [
                (oria_two.as_str(), mateo_two.as_str(), "persigue a"),
                (oria_two.as_str(), isidro_two.as_str(), "teme a"),
            ]
        );
        assert_eq!(
            REPO.read_document(&two.root, oria_two).unwrap().trim(),
            format!("[Mateo](sk:{mateo_two}), [Isidro](sk:{isidro_two}) y el faro.")
        );
        assert!(refresh_index_if_stale(&REPO, &mut two.index, &two.root)
            .unwrap()
            .is_none());
    }

    #[test]
    fn a_missing_image_does_not_stop_the_copy() {
        let (_dir, mut one, mut two) = books();
        let faro = one.add(BinderRole::World, "El faro");
        let photo = PreparedImage {
            asset: format!("{}.jpg", "b".repeat(64)),
            bytes: vec![1; 10],
            width: 4,
            height: 3,
        };
        add_images(
            &REPO,
            &mut one.index,
            &one.root,
            std::slice::from_ref(&photo),
        )
        .unwrap();
        let entry = WorldEntry {
            node_id: faro.clone(),
            rules: "Solo hay una escalera".into(),
            media: SheetMedia {
                images: vec![photo.asset.clone()],
                ..SheetMedia::default()
            },
            ..WorldEntry::default()
        };
        save_world_entry(&REPO, &mut one.index, &one.root, entry).unwrap();
        REPO.delete_image(&one.root, &photo.asset).unwrap();
        let copied = two.copy(&one, &[&faro], false);
        assert_eq!(copied.missing_images, 1);
        assert_eq!(copied.story.world[0].rules, "Solo hay una escalera");
        assert!(copied.story.world[0].media.images.is_empty());
        assert!(copied.story.media.is_empty());
    }

    #[test]
    fn custom_fields_travel_and_their_templates_only_when_asked() {
        let (_dir, mut one, mut two) = books();
        let role = SheetType::Character(CharacterRole::Antagonist);
        let define = |label: &str| FieldDef {
            id: "custom-debt".into(),
            label: label.into(),
            ..FieldDef::default()
        };
        let template = SheetTemplate {
            always: vec!["custom-debt".into()],
            suggested: vec![],
        };
        save_sheet_template(
            &REPO,
            &mut one.index,
            &one.root,
            role,
            Some(template.clone()),
            vec![define("Deuda")],
        )
        .unwrap();
        let oria = one.add(BinderRole::Characters, "Oria");
        one.character(CharacterSheet {
            node_id: oria.clone(),
            role: CharacterRole::Antagonist,
            fields: [("custom-debt".into(), FieldValue::Text("Mil".into()))].into(),
            ..CharacterSheet::default()
        });
        assert!(list_sheets(&REPO, &two.root, &one.root).unwrap().sheets[0].custom_fields);

        let story = two.copy(&one, &[&oria], false).story;
        assert_eq!(story.templates.fields, [define("Deuda")]);
        assert!(story.templates.get(role).is_none());

        // Un campo que ya tiene nombre en este libro lo conserva.
        save_sheet_template(
            &REPO,
            &mut two.index,
            &two.root,
            role,
            None,
            vec![define("Lo que debe")],
        )
        .unwrap();
        let story = two.copy(&one, &[&oria], true).story;
        assert_eq!(story.templates.get(role), Some(&template));
        assert_eq!(story.templates.fields, [define("Lo que debe")]);
    }

    #[test]
    fn only_another_up_to_date_book_can_be_the_source() {
        let (_dir, mut one, mut two) = books();
        let oria = one.add(BinderRole::Characters, "Oria");
        let own = list_sheets(&REPO, &two.root, &two.root).unwrap_err();
        assert_eq!(own.kind(), "invalidSource");
        let ids = ["no-existe".to_string()];
        assert!(copy_sheets(&REPO, &mut two.index, &two.root, &one.root, &ids, false).is_err());
        let mut meta = REPO.load_meta(&one.root).unwrap();
        meta.format_version = 1;
        REPO.save_meta(&one.root, &meta).unwrap();
        let ids = [oria];
        let old = copy_sheets(&REPO, &mut two.index, &two.root, &one.root, &ids, false);
        assert_eq!(old.unwrap_err().kind(), "invalidSource");
        assert!(REPO
            .load_characters(&two.root)
            .unwrap()
            .characters
            .is_empty());
    }
}
