//! Casos de uso de las imágenes del proyecto (`media/`).

use std::collections::HashSet;
use std::path::Path;

use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore};
use super::story_service::load_story;
use crate::domain::error::DomainError;
use crate::domain::media::{ImageInfo, ImageNotes, PreparedImage};

/// Añade imágenes ya convertidas. Repetir una conserva sus anotaciones.
pub fn add_images(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    images: &[PreparedImage],
) -> AppResult<()> {
    let mut media = store.load_media(root)?;
    for image in images {
        // Primero el archivo: `media.json` nunca anuncia una imagen que no está.
        store.write_image(root, &image.asset, &image.bytes)?;
        media
            .images
            .entry(image.asset.clone())
            .or_insert_with(|| ImageInfo {
                width: image.width,
                height: image.height,
                bytes: image.bytes.len() as u64,
                notes: ImageNotes::default(),
            });
    }
    store.save_media(root, &media)?;
    index.touch_fingerprint(&store.fingerprint(root)?)
}

pub fn set_notes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    asset: &str,
    notes: ImageNotes,
) -> AppResult<()> {
    let mut media = store.load_media(root)?;
    media
        .images
        .get_mut(asset)
        .ok_or_else(|| DomainError::ItemNotFound("la imagen".into()))?
        .notes = notes.cleaned();
    store.save_media(root, &media)?;
    index.touch_fingerprint(&store.fingerprint(root)?)
}

/// Borra las imágenes que no usa ninguna ficha ni icono. Devuelve cuántas.
/// Las fichas en la papelera cuentan: se pueden restaurar.
pub fn remove_unused(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<usize> {
    let story = load_story(store, root)?;
    let tree = store.load_tree(root)?;
    let icons = story
        .type_icons
        .characters
        .values()
        .chain(story.type_icons.world.values())
        .chain(tree.nodes.iter().filter_map(|n| n.icon.as_ref()));
    let used: HashSet<&str> = story
        .characters
        .iter()
        .map(|c| &c.media)
        .chain(story.world.iter().map(|w| &w.media))
        .flat_map(|media| &media.images)
        .chain(icons.filter_map(|icon| icon.image.as_ref()))
        .map(String::as_str)
        .collect();

    let mut media = store.load_media(root)?;
    let unused: Vec<String> = media
        .images
        .keys()
        .filter(|asset| !used.contains(asset.as_str()))
        .cloned()
        .collect();
    for asset in &unused {
        store.delete_image(root, asset)?;
        media.images.remove(asset);
    }
    store.save_media(root, &media)?;
    index.touch_fingerprint(&store.fingerprint(root)?)?;
    Ok(unused.len())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::application::binder_service::create_node;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::application::story_service::{load_story, save_character, set_type_icon};
    use crate::domain::bible::{CharacterRole, CharacterSheet, SheetType};
    use crate::domain::binder::{BinderNodeKind, BinderRole};
    use crate::domain::icons::{IconTone, NodeIcon};
    use crate::domain::media::SheetMedia;
    use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    const REPO: FsProjectRepo = FsProjectRepo;

    fn fixture() -> (tempfile::TempDir, PathBuf, SearchIndex) {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&REPO, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
        (dir, root, index)
    }

    fn image(c: char) -> PreparedImage {
        PreparedImage {
            asset: format!("{}.jpg", c.to_string().repeat(64)),
            bytes: vec![c as u8; 10],
            width: 4,
            height: 3,
        }
    }

    #[test]
    fn unused_images_are_removed_only_when_asked() {
        let (_dir, root, mut index) = fixture();
        let images = [image('a'), image('b'), image('c'), image('c')];
        add_images(&REPO, &mut index, &root, &images).unwrap();
        let (a, b, c) = (&images[0].asset, &images[1].asset, &images[2].asset);

        let tree = REPO.load_tree(&root).unwrap();
        let parent = tree
            .root_with_role(BinderRole::Characters)
            .unwrap()
            .id
            .clone();
        let node = create_node(
            &REPO,
            &mut index,
            &root,
            Some(&parent),
            BinderNodeKind::Character,
            "Oria",
            None,
        )
        .unwrap()
        .affected_ids[0]
            .clone();
        let sheet = CharacterSheet {
            node_id: node,
            media: SheetMedia {
                images: vec![a.clone()],
                ..SheetMedia::default()
            },
            ..CharacterSheet::default()
        };
        save_character(&REPO, &mut index, &root, sheet).unwrap();
        let icon = NodeIcon {
            name: "star".into(),
            tone: IconTone::Accent,
            image: Some(b.clone()),
        };
        let role = SheetType::Character(CharacterRole::Minor);
        set_type_icon(&REPO, &mut index, &root, role, Some(icon)).unwrap();

        assert_eq!(load_story(&REPO, &root).unwrap().media.len(), 3);
        assert_eq!(remove_unused(&REPO, &mut index, &root).unwrap(), 1);
        let left = load_story(&REPO, &root).unwrap().media;
        assert!(left.contains_key(a) && left.contains_key(b) && !left.contains_key(c));
        assert!(REPO.read_image(&root, a, false).is_ok());
        assert!(REPO.read_image(&root, c, false).is_err());
        assert!(REPO.read_image(&root, "../project.json", false).is_err());
        assert!(refresh_index_if_stale(&REPO, &mut index, &root)
            .unwrap()
            .is_none());
    }

    #[test]
    fn captions_survive_importing_the_same_image_again() {
        let (_dir, root, mut index) = fixture();
        add_images(&REPO, &mut index, &root, &[image('a')]).unwrap();
        let notes = ImageNotes {
            caption: " En el muelle ".into(),
            credit: "Archivo".into(),
            alt: String::new(),
        };
        let asset = image('a').asset;
        set_notes(&REPO, &mut index, &root, &asset, notes).unwrap();
        add_images(&REPO, &mut index, &root, &[image('a')]).unwrap();
        let info = &load_story(&REPO, &root).unwrap().media[&asset];
        assert_eq!(
            (info.notes.caption.as_str(), info.width),
            ("En el muelle", 4)
        );
        assert!(set_notes(&REPO, &mut index, &root, "nada.jpg", ImageNotes::default()).is_err());
    }
}
