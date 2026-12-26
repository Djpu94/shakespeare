//! Menciones de fichas en el texto.
//!
//! - Enlazadas: `[Mateo](sk:<id del nodo>)`. El texto visible es del autor y
//!   al compilar queda solo él.
//! - Detectadas: nombres y alias escritos a mano, que la interfaz propone enlazar.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::ops::Range;

use serde::{Deserialize, Serialize};

use super::annotations::reading_text;
use super::binder::is_safe_id;
use super::project::{current_format_version, FORMAT_VERSION};

const LINK_MIDDLE: &str = "](sk:";
/// Un nombre más corto daría falsos avisos sin parar.
const MIN_NAME_CHARS: usize = 2;
const ARTICLES: [&str; 6] = ["el", "la", "los", "las", "un", "una"];

/// Una ficha nombrada en un documento.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mention {
    pub target_id: String,
    pub linked: u32,
    /// Con qué palabras se la enlaza, sin repetir.
    pub linked_as: Vec<String>,
    pub detected: u32,
    /// Tal como está escrita donde aún no hay enlace.
    pub detected_as: Vec<String>,
}

/// Detecciones descartadas por el autor (`bible/mentions.json`), por documento.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IgnoredMentions {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub ignored: BTreeMap<String, BTreeSet<String>>,
}

impl IgnoredMentions {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            ignored: BTreeMap::new(),
        }
    }

    pub fn contains(&self, node_id: &str, target_id: &str) -> bool {
        self.ignored
            .get(node_id)
            .is_some_and(|targets| targets.contains(target_id))
    }

    pub fn set(&mut self, node_id: &str, target_id: &str, ignored: bool) {
        let targets = self.ignored.entry(node_id.into()).or_default();
        if ignored {
            targets.insert(target_id.into());
        } else {
            targets.remove(target_id);
        }
        if targets.is_empty() {
            self.ignored.remove(node_id);
        }
    }
}

/// El texto con cada mención reducida a sus palabras.
pub fn strip_mentions(text: &str) -> Cow<'_, str> {
    retarget_mentions(text, |_| None)
}

/// El texto con cada mención apuntando a su nuevo destino, o reducida a sus
/// palabras si `target` no le da ninguno.
pub fn retarget_mentions(text: &str, target: impl Fn(&str) -> Option<String>) -> Cow<'_, str> {
    let links = links(text);
    if links.is_empty() {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for link in links {
        out.push_str(&text[last..link.span.start]);
        match target(link.target) {
            Some(id) => {
                out.push('[');
                out.push_str(&text[link.words]);
                out.push_str(LINK_MIDDLE);
                out.push_str(&id);
                out.push(')');
            }
            None => out.push_str(&text[link.words]),
        }
        last = link.span.end;
    }
    out.push_str(&text[last..]);
    Cow::Owned(out)
}

struct Link<'a> {
    /// Con corchetes y destino.
    span: Range<usize>,
    words: Range<usize>,
    target: &'a str,
}

fn links(text: &str) -> Vec<Link<'_>> {
    let mut found: Vec<Link<'_>> = Vec::new();
    for (close, _) in text.match_indices(LINK_MIDDLE) {
        let id_start = close + LINK_MIDDLE.len();
        let Some(id_len) = text[id_start..].find(')') else {
            break;
        };
        let target = &text[id_start..id_start + id_len];
        let floor = found.last().map_or(0, |l| l.span.end);
        if close < floor || !is_safe_id(target) {
            continue;
        }
        if let Some(open) = opening_bracket(&text[floor..close]) {
            found.push(Link {
                span: floor + open..id_start + id_len + 1,
                words: floor + open + 1..close,
                target,
            });
        }
    }
    found
}

/// El `[` que casa con un `]` puesto justo detrás de `text`, en su mismo párrafo.
fn opening_bracket(text: &str) -> Option<usize> {
    let mut depth = 0;
    for (at, c) in text.char_indices().rev() {
        let escaped = text[..at].bytes().rev().take_while(|b| *b == b'\\').count() % 2 == 1;
        match c {
            '\n' if text[..at].ends_with('\n') => return None,
            ']' if !escaped => depth += 1,
            '[' if !escaped && depth == 0 => return Some(at),
            '[' if !escaped => depth -= 1,
            _ => {}
        }
    }
    None
}

/// Nombres y alias que se buscan en el texto.
#[derive(Debug, Default)]
pub struct Names {
    by_first: HashMap<String, Vec<Name>>,
}

#[derive(Debug)]
struct Name {
    text: String,
    target: String,
    words: Vec<String>,
    /// Lo que separa cada palabra de la siguiente.
    gaps: Vec<String>,
    /// La primera letra puede ir en mayúscula o en minúscula («el nuevo», «El faro»).
    any_case_start: bool,
}

impl Name {
    fn matches(&self, text: &str, at: &[Range<usize>]) -> bool {
        if at.len() < self.words.len() {
            return false;
        }
        let first = &text[at[0].clone()];
        (first == self.words[0] || self.any_case_start && same_but_initial(first, &self.words[0]))
            && self.words[1..]
                .iter()
                .zip(&at[1..])
                .all(|(word, found)| text[found.clone()] == **word)
            && self
                .gaps
                .iter()
                .zip(at.windows(2))
                .all(|(gap, pair)| same_gap(&text[pair[0].end..pair[1].start], gap))
    }
}

fn same_but_initial(a: &str, b: &str) -> bool {
    let (mut a, mut b) = (a.chars(), b.chars());
    let initials = (a.next(), b.next());
    a.as_str() == b.as_str()
        && matches!(initials, (Some(x), Some(y)) if x.to_lowercase().eq(y.to_lowercase()))
}

/// Un salto de línea suelto vale como espacio; un cambio de párrafo, no.
fn same_gap(found: &str, gap: &str) -> bool {
    let blank = |text: &str| text.chars().all(char::is_whitespace);
    found == gap || (blank(found) && blank(gap) && found.matches('\n').count() < 2)
}

/// Palabras: tramos seguidos de letras y números.
fn words(text: &str) -> Vec<Range<usize>> {
    let mut out: Vec<Range<usize>> = Vec::new();
    for (at, c) in text.char_indices().filter(|(_, c)| c.is_alphanumeric()) {
        let end = at + c.len_utf8();
        match out.last_mut() {
            Some(word) if word.end == at => word.end = end,
            _ => out.push(at..end),
        }
    }
    out
}

impl Names {
    /// Si dos fichas comparten un nombre, se queda con él la primera.
    pub fn add(&mut self, name: &str, target: &str) {
        let name = name.trim();
        if name.chars().count() < MIN_NAME_CHARS {
            return;
        }
        let words = words(name);
        let Some(first) = words.first() else {
            return;
        };
        let first = &name[first.clone()];
        let names = self.by_first.entry(first.to_lowercase()).or_default();
        if names.iter().any(|n| n.text == name) {
            return;
        }
        names.push(Name {
            any_case_start: first.chars().next().is_some_and(char::is_lowercase)
                || ARTICLES.contains(&first.to_lowercase().as_str()),
            words: words.iter().map(|w| name[w.clone()].to_string()).collect(),
            gaps: words
                .windows(2)
                .map(|w| name[w[0].end..w[1].start].to_string())
                .collect(),
            text: name.to_string(),
            target: target.to_string(),
        });
        // El más largo primero: «Mar de Plata» antes que «Mar».
        names.sort_by_key(|n| std::cmp::Reverse(n.words.len()));
    }
}

/// Fichas nombradas en un documento, por orden de aparición.
/// `is_target` descarta enlaces a fichas borradas.
pub fn find_mentions(body: &str, names: &Names, is_target: impl Fn(&str) -> bool) -> Vec<Mention> {
    let text = reading_text(body);
    let mut found: Vec<(usize, Mention)> = Vec::new();
    // Las menciones se tapan para no detectarlas otra vez, sin mover posiciones.
    let mut plain = String::with_capacity(text.len());
    for link in links(&text) {
        plain.push_str(&text[plain.len()..link.span.start]);
        plain.push_str(&".".repeat(link.span.len()));
        if is_target(link.target) {
            let words = text[link.words].replace(['*', '_', '~', '\\'], "");
            let mention = entry(&mut found, link.span.start, link.target);
            mention.linked += 1;
            push_new(&mut mention.linked_as, &words);
        }
    }
    plain.push_str(&text[plain.len()..]);

    let words = words(&plain);
    let mut at = 0;
    while at < words.len() {
        let first = plain[words[at].clone()].to_lowercase();
        let name = names
            .by_first
            .get(&first)
            .and_then(|names| names.iter().find(|n| n.matches(&plain, &words[at..])));
        let Some(name) = name else {
            at += 1;
            continue;
        };
        let span = words[at].start..words[at + name.words.len() - 1].end;
        let mention = entry(&mut found, span.start, &name.target);
        mention.detected += 1;
        push_new(&mut mention.detected_as, &plain[span]);
        at += name.words.len();
    }
    found.sort_by_key(|(first, _)| *first);
    found.into_iter().map(|(_, mention)| mention).collect()
}

fn entry<'a>(found: &'a mut Vec<(usize, Mention)>, at: usize, target: &str) -> &'a mut Mention {
    let index = match found.iter().position(|(_, m)| m.target_id == target) {
        Some(index) => index,
        None => {
            let target_id = target.to_string();
            let mention = Mention {
                target_id,
                ..Mention::default()
            };
            found.push((at, mention));
            found.len() - 1
        }
    };
    found[index].0 = found[index].0.min(at);
    &mut found[index].1
}

fn push_new(list: &mut Vec<String>, text: &str) {
    if !list.iter().any(|t| t == text) {
        list.push(text.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_reduced_to_their_words() {
        let strip = |text: &str| strip_mentions(text).into_owned();
        assert_eq!(strip("[Mateo](sk:c-1) subió."), "Mateo subió.");
        assert_eq!(
            strip("*[el [viejo] farero](sk:c_2)*, no"),
            "*el [viejo] farero*, no"
        );
        assert_eq!(strip("[a](sk:x)[b](sk:y)"), "ab");
        // Lo que no es una mención se queda como está.
        for text in [
            "[web](https://a.es)",
            "[x](sk:../y)",
            "](sk:x)",
            "[x](sk:y",
            "[[x](sk:)",
        ] {
            assert_eq!(strip(text), text);
        }
        assert!(matches!(strip_mentions("nada"), Cow::Borrowed(_)));
    }

    #[test]
    fn links_can_be_pointed_at_other_sheets() {
        let to_copy = |id: &str| (id == "a").then(|| "copia".to_string());
        assert_eq!(
            retarget_mentions("[Oria](sk:a) y [Mateo](sk:b).", to_copy),
            "[Oria](sk:copia) y Mateo."
        );
    }

    fn names() -> Names {
        let mut names = Names::default();
        for (name, target) in [
            ("Mateo", "mateo"),
            ("el nuevo", "mateo"),
            ("Mar", "mar"),
            ("Mar de Plata", "plata"),
            ("El faro", "faro"),
            ("Mateo", "otro"),
            ("X", "corto"),
            ("  ", "vacio"),
        ] {
            names.add(name, target);
        }
        names
    }

    fn detected(body: &str) -> Vec<(String, u32)> {
        find_mentions(body, &names(), |_| true)
            .into_iter()
            .map(|m| (m.target_id, m.detected))
            .collect()
    }

    #[test]
    fn names_and_aliases_are_detected_as_whole_words() {
        let hit = |id: &str, n| (id.to_string(), n);
        assert_eq!(detected("¡Mateo! —dijo—. **Mateo**, X."), [hit("mateo", 2)]);
        assert_eq!(detected("Mateos y amateo"), []);
        // El nombre más largo gana y las mayúsculas distinguen el nombre de la palabra.
        assert_eq!(
            detected("Mar de\nPlata, el mar y Mar."),
            [hit("plata", 1), hit("mar", 1)]
        );
        assert_eq!(detected("Mar.\n\nDe Plata"), [hit("mar", 1)]);
        // La primera palabra puede ir en mayúscula o no si es un artículo o el alias es común.
        assert_eq!(
            detected("El nuevo miró el faro. El Faro no."),
            [hit("mateo", 1), hit("faro", 1)]
        );
    }

    #[test]
    fn linked_names_are_not_detected_again() {
        let body = "[Mateo](sk:mateo) y Mateo con [el **chico**](sk:mateo), [Eva](sk:gone).%%[Mar]%% <del>Mar</del>";
        let found = find_mentions(body, &names(), |id| id != "gone");
        assert_eq!(
            found,
            [Mention {
                target_id: "mateo".into(),
                linked: 2,
                linked_as: vec!["Mateo".into(), "el chico".into()],
                detected: 1,
                detected_as: vec!["Mateo".into()],
            }]
        );
    }
}
