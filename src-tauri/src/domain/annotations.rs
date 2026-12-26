//! Anotaciones del editor que no son Markdown estándar:
//!
//! - `%%[texto]%%`: comentario de trabajo (como los `%%` de Obsidian). Nunca se compila ni cuenta.
//! - `^[texto]`: nota al pie en línea (sintaxis de Pandoc). Los signos de
//!   Markdown de su texto van como entidades (`&#42;`) o escapados con `\`.
//! - `<ins>…</ins>` y `<del>…</del>`: control de cambios, aún sin aceptar. Un
//!   «¶» final significa que el cambio incluye el salto de párrafo. Al contar y
//!   compilar se dan por aceptados.

use std::borrow::Cow;

use super::mentions::strip_mentions;

const COMMENT_OPEN: &str = "%%[";
const COMMENT_CLOSE: &str = "]%%";
const NOTE_OPEN: &str = "^[";
const PILCROW: char = '¶';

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

/// El texto como se lee en el libro: cambios aceptados, sin comentarios y con
/// las menciones reducidas a sus palabras.
pub fn published_text(text: &str) -> String {
    strip_mentions(&reading_text(text)).into_owned()
}

/// Como `published_text`, pero conserva los enlaces de las menciones.
pub fn reading_text(text: &str) -> String {
    strip_comments(&accept_changes(text)).into_owned()
}

/// Da por aceptados los cambios: quita lo borrado y deja lo añadido sin marca.
/// Lo que hay entre comillas invertidas (código) no se toca.
pub fn accept_changes(text: &str) -> Cow<'_, str> {
    if !text.contains("<ins>") && !text.contains("<del>") {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(['<', '`', '\\']) {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        if let Some(after) = rest.strip_prefix("<ins>") {
            if let Some((inside, after)) = after.split_once("</ins>") {
                out.push_str(inside.strip_suffix(PILCROW).unwrap_or(inside));
                rest = after;
                continue;
            }
        } else if let Some(after) = rest.strip_prefix("<del>") {
            if let Some((inside, after)) = after.split_once("</del>") {
                rest = after;
                if inside.ends_with(PILCROW) {
                    rest = join_next_block(&mut out, rest);
                }
                continue;
            }
        }
        let len = literal_len(rest);
        out.push_str(&rest[..len]);
        rest = &rest[len..];
    }
    out.push_str(rest);
    Cow::Owned(out)
}

/// Bytes que se copian tal cual desde un `<`, una barra o unas comillas invertidas.
fn literal_len(text: &str) -> usize {
    let ticks = text.bytes().take_while(|b| *b == b'`').count();
    if ticks == 0 {
        // Una barra se lleva el carácter que escapa.
        let count = if text.starts_with('\\') { 2 } else { 1 };
        return text.chars().take(count).map(char::len_utf8).sum();
    }
    let mut at = ticks;
    while let Some(next) = text[at..].find('`') {
        at += next;
        let run = text[at..].bytes().take_while(|b| *b == b'`').count();
        at += run;
        if run == ticks {
            return at;
        }
    }
    ticks
}

/// Une lo que sigue a un salto de párrafo borrado con el bloque anterior. Si
/// ese bloque quedó vacío, desaparece entero y el siguiente sigue siendo lo que era.
fn join_next_block<'a>(out: &mut String, rest: &'a str) -> &'a str {
    let line = out.rfind('\n').map_or(0, |i| i + 1);
    let next = rest.trim_start();
    if next.is_empty() {
        return rest;
    }
    if block_prefix_len(&out[line..]) == out.len() - line {
        out.truncate(line);
        let blank = rest.len() - next.len();
        // Se conserva la sangría de una lista anidada.
        return &rest[rest[..blank].rfind('\n').map_or(0, |i| i + 1)..];
    }
    &next[block_prefix_len(next)..]
}

/// Bytes de los signos con los que empieza un bloque: `> `, `- [x] `, `## `, `3. `.
fn block_prefix_len(text: &str) -> usize {
    let mut rest = text;
    loop {
        rest = rest.trim_start();
        let word = rest.split_whitespace().next().unwrap_or_default();
        let number = word.strip_suffix(['.', ')']).unwrap_or_default();
        let is_marker = matches!(word, ">" | "-" | "*" | "+" | "[" | "[x]" | "[ ]")
            || (!word.is_empty() && word.len() <= 6 && word.bytes().all(|b| b == b'#'))
            || (!number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()));
        if rest.starts_with("[ ] ") {
            rest = &rest[4..];
        } else if is_marker && word != "[" {
            rest = &rest[word.len()..];
        } else {
            return text.len() - rest.len();
        }
    }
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
        // En el libro no queda rastro de las menciones.
        assert_eq!(
            published_text("[Mateo](sk:c-1)%%[ojo]%% <ins>subió</ins>."),
            "Mateo subió."
        );
    }

    #[test]
    fn changes_count_as_accepted() {
        let ok = |from: &str, to: &str| assert_eq!(accept_changes(from), to, "{from}");
        ok(
            "El fa<del>ro</del> <ins>más </ins>viejo.",
            "El fa más viejo.",
        );
        ok("<del>*siete*, %%[x]%%</del>ocho", "ocho");
        ok("Uno<ins>¶</ins>\n\ndos", "Uno\n\ndos");
        // Saltos borrados: se unen, y un bloque vacío desaparece.
        ok("Uno.<del>¶</del>\n\nDos.", "Uno.Dos.");
        ok(
            "Uno <del>dos¶</del>\n\n- [ ] <del>tr</del>es\n- 4",
            "Uno es\n- 4",
        );
        ok("A\n\n## <del>Dos¶</del>\n\n- tres", "A\n\n- tres");
        ok("> <del>a¶</del>\n>\n> b", ">\n> b");
        ok("fin<del>¶</del>\n", "fin\n");
        // Ni código, ni escapes, ni etiquetas sin cerrar.
        ok("`<del>a</del>` <ins>b</ins>", "`<del>a</del>` b");
        ok("```\n<ins>\n```\n<ins>b</ins>", "```\n<ins>\n```\nb");
        ok("\\`<del>a</del>\\` ñ <del>b", "\\`\\` ñ <del>b");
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
