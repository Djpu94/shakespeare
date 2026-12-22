//! Anotaciones del editor que no son Markdown estándar:
//!
//! - `%%[texto]%%`: comentario de trabajo (como los `%%` de Obsidian). Nunca se compila ni cuenta.
//! - `^[texto]`: nota al pie en línea (sintaxis de Pandoc). Los signos de
//!   Markdown de su texto van como entidades (`&#42;`) o escapados con `\`.

use std::borrow::Cow;

const COMMENT_OPEN: &str = "%%[";
const COMMENT_CLOSE: &str = "]%%";
const NOTE_OPEN: &str = "^[";

/// El texto sin los comentarios. Uno sin cerrar se deja como está.
pub fn strip_comments(text: &str) -> Cow<'_, str> {
    if !text.contains(COMMENT_OPEN) {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(COMMENT_OPEN) {
        let Some(len) = rest[start..].find(COMMENT_CLOSE) else {
            break;
        };
        out.push_str(&rest[..start]);
        rest = &rest[start + len + COMMENT_CLOSE.len()..];
    }
    out.push_str(rest);
    Cow::Owned(out)
}

/// Pasa cada nota al pie a una llamada `<sup>n</sup>` y añade los textos,
/// numerados, al final.
pub fn expand_footnotes(text: &str) -> Cow<'_, str> {
    if !text.contains(NOTE_OPEN) {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut notes: Vec<&str> = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find(NOTE_OPEN) {
        let inside = &rest[start + NOTE_OPEN.len()..];
        let Some(len) = note_len(inside) else {
            out.push_str(&rest[..start + NOTE_OPEN.len()]);
            rest = inside;
            continue;
        };
        notes.push(&inside[..len]);
        out.push_str(&rest[..start]);
        out.push_str(&format!("<sup>{}</sup>", notes.len()));
        rest = &inside[len + 1..];
    }
    out.push_str(rest);
    for (i, note) in notes.iter().enumerate() {
        out.push_str(&format!("\n\n<sup>{}</sup> {note}", i + 1));
    }
    Cow::Owned(out)
}

/// Bytes hasta el `]` que cierra; una nota no cruza líneas.
fn note_len(text: &str) -> Option<usize> {
    let mut escaped = false;
    for (i, c) in text.char_indices() {
        match c {
            _ if escaped => escaped = false,
            '\\' => escaped = true,
            '\n' => return None,
            ']' => return (i > 0).then_some(i),
            _ => {}
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comments_disappear_and_unclosed_ones_stay() {
        assert_eq!(strip_comments("Uno%%[¿seguro?]%% dos"), "Uno dos");
        assert_eq!(strip_comments("%%[a]%%x%%[b]%%"), "x");
        assert_eq!(strip_comments("queda %%[abierto"), "queda %%[abierto");
        assert_eq!(strip_comments("nada"), "nada");
    }

    #[test]
    fn footnotes_are_numbered_and_moved_to_the_end() {
        assert_eq!(
            expand_footnotes("Faro^[De *1887*.] y mar^[Ver \\[3\\].]."),
            "Faro<sup>1</sup> y mar<sup>2</sup>.\n\n<sup>1</sup> De *1887*.\n\n<sup>2</sup> Ver \\[3\\]."
        );
        assert_eq!(expand_footnotes("sin ^[cerrar\nfin"), "sin ^[cerrar\nfin");
        assert_eq!(expand_footnotes("x^[]"), "x^[]");
    }
}
