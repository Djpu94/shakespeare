//! Imágenes del proyecto: conversión al importarlas y miniaturas.

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::webp::WebPEncoder;
use image::imageops::FilterType;
use image::{
    DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat, ImageReader, Limits,
};

use crate::application::error::{AppError, AppResult};
use crate::domain::media::PreparedImage;
use crate::domain::snapshot::content_hash;

/// Lado mayor de las imágenes guardadas.
pub const MAX_SIDE: u32 = 2400;
pub const THUMB_SIDE: u32 = 320;
const JPEG_QUALITY: u8 = 88;
/// Freno ante archivos que declaran medidas absurdas.
const MAX_SOURCE_SIDE: u32 = 20_000;
const MAX_DECODED_BYTES: u64 = 1 << 30;

/// Valida y normaliza una imagen elegida por el usuario: JPG, PNG o WebP, a
/// `MAX_SIDE` como mucho, derecha y sin metadatos (pueden incluir la ubicación).
pub fn prepare_image(source: &[u8]) -> AppResult<PreparedImage> {
    let (image, profile) = decode(source)?;
    let image = shrink(image, MAX_SIDE);
    let (bytes, extension) = encode(&image, profile)?;
    Ok(PreparedImage {
        asset: format!("{}.{extension}", content_hash(&bytes)),
        width: image.width(),
        height: image.height(),
        bytes,
    })
}

pub fn make_thumbnail(source: &[u8]) -> AppResult<Vec<u8>> {
    let (image, profile) = decode(source)?;
    Ok(encode(&shrink(image, THUMB_SIDE), profile)?.0)
}

type Profile = Option<Vec<u8>>;

fn decode(source: &[u8]) -> AppResult<(DynamicImage, Profile)> {
    let mut reader = ImageReader::new(Cursor::new(source))
        .with_guessed_format()
        .map_err(unreadable)?;
    if !matches!(
        reader.format(),
        Some(ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP)
    ) {
        return Err(AppError::InvalidImage(
            "solo se admiten imágenes JPG, PNG o WebP".into(),
        ));
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SOURCE_SIDE);
    limits.max_image_height = Some(MAX_SOURCE_SIDE);
    limits.max_alloc = Some(MAX_DECODED_BYTES);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(unreadable)?;
    let orientation = decoder.orientation().map_err(unreadable)?;
    // El perfil de color no es un dato personal y sin él cambian los tonos. Se
    // guarda siempre en RGB, así que solo sirve un perfil RGB.
    let profile = decoder
        .icc_profile()
        .ok()
        .flatten()
        .filter(|icc| icc.get(16..20) == Some(b"RGB "));
    let mut image = DynamicImage::from_decoder(decoder).map_err(unreadable)?;
    image.apply_orientation(orientation);
    Ok((image, profile))
}

fn shrink(image: DynamicImage, side: u32) -> DynamicImage {
    if image.width().max(image.height()) <= side {
        image
    } else {
        image.resize(side, side, FilterType::Lanczos3)
    }
}

/// JPG para las fotos; WebP sin pérdida si hay transparencia.
fn encode(image: &DynamicImage, profile: Profile) -> AppResult<(Vec<u8>, &'static str)> {
    let (width, height) = (image.width(), image.height());
    let mut out = Vec::new();
    let rgba = image.color().has_alpha().then(|| image.to_rgba8());
    if let Some(rgba) = rgba.filter(|i| i.pixels().any(|p| p.0[3] < u8::MAX)) {
        let mut encoder = WebPEncoder::new_lossless(&mut out);
        if let Some(icc) = profile {
            let _ = encoder.set_icc_profile(icc);
        }
        encoder
            .write_image(&rgba, width, height, ExtendedColorType::Rgba8)
            .map_err(unreadable)?;
        return Ok((out, "webp"));
    }
    let mut encoder = JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY);
    if let Some(icc) = profile {
        let _ = encoder.set_icc_profile(icc);
    }
    encoder
        .write_image(&image.to_rgb8(), width, height, ExtendedColorType::Rgb8)
        .map_err(unreadable)?;
    Ok((out, "jpg"))
}

fn unreadable(error: impl std::fmt::Display) -> AppError {
    AppError::InvalidImage(format!(
        "la imagen está dañada o no se puede leer ({error})"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::media::is_asset_name;
    use image::{ImageEncoder, Rgb, RgbImage, Rgba, RgbaImage};

    fn jpeg(width: u32, height: u32, exif: Option<Vec<u8>>) -> Vec<u8> {
        let img = RgbImage::from_fn(width, height, |x, _| Rgb([(x % 256) as u8, 90, 40]));
        let mut out = Vec::new();
        let mut encoder = JpegEncoder::new(&mut out);
        if let Some(exif) = exif {
            encoder.set_exif_metadata(exif).unwrap();
        }
        encoder.encode_image(&img).unwrap();
        out
    }

    /// TIFF mínimo con una sola etiqueta: orientación 6 (girar 90°).
    fn rotated_exif() -> Vec<u8> {
        let mut exif = b"II\x2a\x00\x08\x00\x00\x00\x01\x00".to_vec();
        exif.extend(b"\x12\x01\x03\x00\x01\x00\x00\x00\x06\x00\x00\x00\x00\x00\x00\x00");
        exif
    }

    #[test]
    fn large_photos_are_reduced() {
        let photo = prepare_image(&jpeg(3000, 1500, None)).unwrap();
        assert_eq!((photo.width, photo.height), (MAX_SIDE, MAX_SIDE / 2));
        assert!(photo.asset.ends_with(".jpg"));
        assert!(is_asset_name(&photo.asset));
    }

    #[test]
    fn metadata_is_removed_but_the_photo_stays_upright() {
        let source = jpeg(40, 20, Some(rotated_exif()));
        assert!(source.windows(4).any(|w| w == b"Exif"));
        let photo = prepare_image(&source).unwrap();
        assert!(!photo.bytes.windows(4).any(|w| w == b"Exif"));
        assert_eq!((photo.width, photo.height), (20, 40));
    }

    #[test]
    fn transparency_is_kept_and_the_name_depends_on_the_content() {
        let encode = |alpha: u8| {
            let img = RgbaImage::from_pixel(8, 8, Rgba([10, 20, 30, alpha]));
            let mut out = Vec::new();
            image::codecs::png::PngEncoder::new(&mut out)
                .write_image(&img, 8, 8, image::ExtendedColorType::Rgba8)
                .unwrap();
            out
        };
        let clear = prepare_image(&encode(100)).unwrap();
        assert!(clear.asset.ends_with(".webp"));
        let back = image::load_from_memory(&clear.bytes).unwrap().to_rgba8();
        assert_eq!(back.get_pixel(0, 0).0[3], 100);
        assert_eq!(prepare_image(&encode(100)).unwrap().asset, clear.asset);
        // Un PNG con canal alfa pero opaco se guarda como foto.
        assert!(prepare_image(&encode(255)).unwrap().asset.ends_with(".jpg"));
    }

    #[test]
    fn other_files_are_rejected() {
        for bad in [
            &b"<svg xmlns='http://www.w3.org/2000/svg'/>"[..],
            b"GIF89a",
            b"",
        ] {
            assert!(prepare_image(bad).is_err());
        }
    }

    #[test]
    fn thumbnails_are_small() {
        let photo = prepare_image(&jpeg(1000, 500, None)).unwrap();
        let thumb = image::load_from_memory(&make_thumbnail(&photo.bytes).unwrap()).unwrap();
        assert_eq!(
            (thumb.width(), thumb.height()),
            (THUMB_SIDE, THUMB_SIDE / 2)
        );
    }
}
