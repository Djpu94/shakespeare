//! Imágenes de las fichas: qué imagen usa cada una, su encuadre y sus puntos.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use super::project::{current_format_version, FORMAT_VERSION};

/// Las posiciones van en milésimas del ancho o del alto: no dependen del tamaño.
pub const FULL: u16 = 1000;
/// Aumento del encuadre, en porcentaje.
const ZOOM: std::ops::RangeInclusive<u16> = 100..=500;
const MAX_IMAGES: usize = 60;
const MAX_PINS: usize = 200;
const MAX_LABEL_CHARS: usize = 80;
const MAX_NOTE_CHARS: usize = 500;
const HASH_CHARS: usize = 64;

/// `<sha256>.jpg` o `<sha256>.webp`: el nombre es la huella del contenido.
pub fn is_asset_name(name: &str) -> bool {
    let Some((hash, extension)) = name.split_once('.') else {
        return false;
    };
    hash.len() == HASH_CHARS
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && matches!(extension, "jpg" | "webp")
}

/// Imagen ya convertida, lista para guardarse en `media/`.
#[derive(Debug, Clone)]
pub struct PreparedImage {
    pub asset: String,
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

/// Encuadre cuadrado de una imagen: punto de interés y aumento.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Framing {
    pub asset: String,
    pub x: u16,
    pub y: u16,
    pub zoom: u16,
}

/// Punto sobre una imagen: una parte señalada o un enlace a otra ficha.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePin {
    pub asset: String,
    pub x: u16,
    pub y: u16,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub node_id: Option<String>,
}

/// Imágenes de una ficha.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SheetMedia {
    /// La primera es la principal: cuerpo entero o cabecera.
    pub images: Vec<String>,
    /// Sin encuadre propio, el retrato es la imagen principal.
    pub portrait: Option<Framing>,
    pub pins: Vec<ImagePin>,
}

impl SheetMedia {
    pub fn cleaned(self, is_target: impl Fn(&str) -> bool) -> Self {
        let mut seen = HashSet::new();
        let mut images = self.images;
        images.retain(|name| is_asset_name(name) && seen.insert(name.clone()));
        images.truncate(MAX_IMAGES);
        let portrait = self
            .portrait
            .filter(|p| images.contains(&p.asset))
            .map(|p| Framing {
                x: p.x.min(FULL),
                y: p.y.min(FULL),
                zoom: p.zoom.clamp(*ZOOM.start(), *ZOOM.end()),
                ..p
            });
        let pins = self
            .pins
            .into_iter()
            .filter(|pin| images.contains(&pin.asset))
            .take(MAX_PINS)
            .map(|pin| ImagePin {
                x: pin.x.min(FULL),
                y: pin.y.min(FULL),
                label: clip(&pin.label, MAX_LABEL_CHARS),
                node_id: pin.node_id.filter(|id| is_target(id)),
                ..pin
            })
            .collect();
        Self {
            images,
            portrait,
            pins,
        }
    }

    /// Los puntos que llevaban a una ficha borrada se quedan sin enlace.
    pub fn prune(&mut self, is_target: impl Fn(&str) -> bool) {
        for pin in &mut self.pins {
            pin.node_id = pin.node_id.take().filter(|id| is_target(id));
        }
    }
}

fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

/// Lo que el autor anota sobre una imagen.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageNotes {
    pub caption: String,
    pub credit: String,
    /// Texto alternativo para lectores de pantalla.
    pub alt: String,
}

impl ImageNotes {
    pub fn cleaned(self) -> Self {
        Self {
            caption: clip(&self.caption, MAX_NOTE_CHARS),
            credit: clip(&self.credit, MAX_NOTE_CHARS),
            alt: clip(&self.alt, MAX_NOTE_CHARS),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
    #[serde(flatten)]
    pub notes: ImageNotes,
}

/// Contenido de `media/media.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub images: BTreeMap<String, ImageInfo>,
}

impl MediaState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            images: BTreeMap::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset(c: char) -> String {
        format!("{}.jpg", c.to_string().repeat(64))
    }

    #[test]
    fn asset_names_cannot_leave_the_media_folder() {
        assert!(is_asset_name(&asset('a')));
        assert!(is_asset_name(&asset('0').replace("jpg", "webp")));
        for bad in [
            "",
            "../project.json",
            "a.jpg",
            &asset('G'),
            &asset('a').replace("jpg", "svg"),
        ] {
            assert!(!is_asset_name(bad), "{bad}");
        }
    }

    #[test]
    fn cleaning_drops_what_does_not_belong_to_the_gallery() {
        let pin = |asset: &str, node: Option<&str>| ImagePin {
            asset: asset.into(),
            x: 5000,
            y: 10,
            label: "  Muelle ".into(),
            node_id: node.map(Into::into),
        };
        let media = SheetMedia {
            images: vec![asset('a'), asset('a'), "../x".into(), asset('b')],
            portrait: Some(Framing {
                asset: asset('c'),
                x: 0,
                y: 0,
                zoom: 100,
            }),
            pins: vec![
                pin(&asset('a'), Some("vivo")),
                pin(&asset('b'), Some("roto")),
                pin(&asset('c'), None),
            ],
        }
        .cleaned(|id| id == "vivo");
        assert_eq!(media.images, [asset('a'), asset('b')]);
        assert_eq!(media.portrait, None);
        assert_eq!(media.pins.len(), 2);
        assert_eq!(
            (media.pins[0].x, media.pins[0].label.as_str()),
            (FULL, "Muelle")
        );
        assert_eq!(media.pins[0].node_id.as_deref(), Some("vivo"));
        assert_eq!(media.pins[1].node_id, None);
    }
}
