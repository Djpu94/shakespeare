//! Diff por líneas entre dos textos (instantánea → borrador actual).
//!
//! Cada línea va tipada como `unchanged | added | removed`. Además, en las
//! líneas añadidas o eliminadas se marcan las palabras que cambiaron
//! (`segments`): en prosa un párrafo es una sola línea, y sin esto cambiar una
//! palabra resaltaría el párrafo entero.

use std::time::Duration;

use serde::Serialize;
use similar::{Algorithm, ChangeTag, TextDiff};

/// Límite de tiempo del algoritmo: con textos enormes y muy distintos el diff
/// pasa a ser menos fino, pero nunca bloquea la app.
const DIFF_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DiffLineKind {
    Unchanged,
    Added,
    Removed,
}

/// Trozo de una línea; `changed` marca lo que difiere de la línea emparejada.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffSegment {
    pub text: String,
    pub changed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: DiffLineKind,
    /// Texto de la línea sin el salto final.
    pub text: String,
    /// Número de línea (desde 1) en la instantánea; `None` si es añadida.
    pub old_line: Option<u32>,
    /// Número de línea (desde 1) en el borrador; `None` si es eliminada.
    pub new_line: Option<u32>,
    /// Solo en líneas modificadas con pareja; vacío si toda la línea es nueva o se borró.
    pub segments: Vec<DiffSegment>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineDiff {
    pub added_lines: u32,
    pub removed_lines: u32,
    pub lines: Vec<DiffLine>,
}

pub fn diff_lines(old: &str, new: &str) -> LineDiff {
    let diff = TextDiff::configure()
        .algorithm(Algorithm::Myers)
        .timeout(DIFF_TIMEOUT)
        .diff_lines(old, new);

    let mut result = LineDiff {
        added_lines: 0,
        removed_lines: 0,
        lines: Vec::new(),
    };
    for op in diff.ops() {
        for change in diff.iter_inline_changes(op) {
            let kind = match change.tag() {
                ChangeTag::Equal => DiffLineKind::Unchanged,
                ChangeTag::Insert => {
                    result.added_lines += 1;
                    DiffLineKind::Added
                }
                ChangeTag::Delete => {
                    result.removed_lines += 1;
                    DiffLineKind::Removed
                }
            };
            let segments: Vec<DiffSegment> = change
                .iter_strings_lossy()
                .map(|(changed, text)| DiffSegment {
                    text: strip_newline(&text).to_string(),
                    changed,
                })
                .filter(|segment| !segment.text.is_empty())
                .collect();
            let text: String = segments.iter().map(|s| s.text.as_str()).collect();
            // Si toda la línea cambió, los segmentos no aportan nada.
            let informative = kind != DiffLineKind::Unchanged
                && segments.iter().any(|s| !s.changed)
                && segments.iter().any(|s| s.changed);
            result.lines.push(DiffLine {
                kind,
                text,
                old_line: change.old_index().map(line_number),
                new_line: change.new_index().map(line_number),
                segments: if informative { segments } else { Vec::new() },
            });
        }
    }
    result
}

fn strip_newline(text: &str) -> &str {
    text.strip_suffix('\n')
        .map(|t| t.strip_suffix('\r').unwrap_or(t))
        .unwrap_or(text)
}

fn line_number(index: usize) -> u32 {
    u32::try_from(index + 1).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(diff: &LineDiff) -> Vec<(DiffLineKind, &str)> {
        diff.lines
            .iter()
            .map(|l| (l.kind, l.text.as_str()))
            .collect()
    }

    #[test]
    fn identical_texts_have_no_changes() {
        let diff = diff_lines("uno\ndos\n", "uno\ndos\n");
        assert_eq!((diff.added_lines, diff.removed_lines), (0, 0));
        assert!(diff.lines.iter().all(|l| l.kind == DiffLineKind::Unchanged));
    }

    #[test]
    fn types_lines_and_counts_them() {
        let diff = diff_lines("uno\ndos\ntres\n", "uno\ntres\ncuatro\n");
        use DiffLineKind::*;
        assert_eq!(
            kinds(&diff),
            [
                (Unchanged, "uno"),
                (Removed, "dos"),
                (Unchanged, "tres"),
                (Added, "cuatro")
            ]
        );
        assert_eq!((diff.added_lines, diff.removed_lines), (1, 1));
        let added = &diff.lines[3];
        assert_eq!((added.old_line, added.new_line), (None, Some(3)));
        let removed = &diff.lines[1];
        assert_eq!((removed.old_line, removed.new_line), (Some(2), None));
    }

    #[test]
    fn marks_changed_words_inside_a_modified_paragraph() {
        let diff = diff_lines(
            "La luz giraba sobre el mar.\n",
            "La luz giraba sobre el puerto.\n",
        );
        let removed = diff
            .lines
            .iter()
            .find(|l| l.kind == DiffLineKind::Removed)
            .unwrap();
        let changed: Vec<&str> = removed
            .segments
            .iter()
            .filter(|s| s.changed)
            .map(|s| s.text.as_str())
            .collect();
        assert_eq!(changed, ["mar."]);
        assert_eq!(removed.text, "La luz giraba sobre el mar.");
    }

    #[test]
    fn whole_new_lines_have_no_segments() {
        let diff = diff_lines("", "Nuevo párrafo\n");
        assert_eq!(diff.lines.len(), 1);
        assert!(diff.lines[0].segments.is_empty());
    }

    #[test]
    fn handles_missing_final_newline_and_crlf() {
        let diff = diff_lines("a\r\nb", "a\r\nb\r\n");
        assert!(diff.lines.iter().all(|l| !l.text.ends_with(['\r', '\n'])));
    }

    // ----------------------------------------------------------- invariantes

    /// Generador congruencial: textos «aleatorios» pero idénticos en cada
    /// ejecución y plataforma (sin dependencias nuevas ni tests intermitentes).
    struct Lcg(u64);

    impl Lcg {
        fn next(&mut self) -> usize {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (self.0 >> 33) as usize
        }
        fn below(&mut self, n: usize) -> usize {
            self.next() % n
        }
    }

    const WORDS: &[&str] = &[
        "la", "luz", "giraba", "sobre", "el", "mar", "canción", "faro", "niño", "«dijo»", "—Ana",
        "🌊", "año", "Über", "", "  ", "\t", "fin.",
    ];

    fn random_paragraph(rng: &mut Lcg) -> String {
        (0..rng.below(8))
            .map(|_| WORDS[rng.below(WORDS.len())])
            .collect::<Vec<_>>()
            .join(" ")
    }

    fn random_text(rng: &mut Lcg) -> Vec<String> {
        (0..rng.below(12)).map(|_| random_paragraph(rng)).collect()
    }

    /// Variante del texto: borra, inserta, modifica o mueve párrafos.
    fn mutate(rng: &mut Lcg, lines: &[String]) -> Vec<String> {
        let mut out = lines.to_vec();
        for _ in 0..rng.below(5) {
            let at = rng.below(out.len() + 1);
            match rng.below(4) {
                0 if at < out.len() => {
                    out.remove(at);
                }
                1 => out.insert(at, random_paragraph(rng)),
                2 if at < out.len() => {
                    out[at] = format!("{} {}", out[at], WORDS[rng.below(WORDS.len())]);
                }
                _ if at < out.len() => {
                    let moved = out.remove(at);
                    let to = rng.below(out.len() + 1);
                    out.insert(to, moved);
                }
                _ => {}
            }
        }
        out
    }

    fn join(lines: &[String], eol: &str, final_eol: bool) -> String {
        let mut text = lines.join(eol);
        if final_eol && !lines.is_empty() {
            text.push_str(eol);
        }
        text
    }

    /// Propiedades que la vista de comparación da por hechas.
    fn assert_invariants(old: &str, new: &str) {
        let diff = diff_lines(old, new);
        let ctx = || format!("old={old:?}\nnew={new:?}");

        // 1. Con las líneas sin cambios + eliminadas se recompone la instantánea,
        //    y con las sin cambios + añadidas, el borrador.
        let side = |skip: DiffLineKind| -> Vec<&str> {
            diff.lines
                .iter()
                .filter(|l| l.kind != skip)
                .map(|l| l.text.as_str())
                .collect()
        };
        assert_eq!(
            side(DiffLineKind::Added),
            old.lines().collect::<Vec<_>>(),
            "{}",
            ctx()
        );
        assert_eq!(
            side(DiffLineKind::Removed),
            new.lines().collect::<Vec<_>>(),
            "{}",
            ctx()
        );

        // 2. Los contadores cuadran con las líneas tipadas.
        let count = |k| diff.lines.iter().filter(|l| l.kind == k).count() as u32;
        assert_eq!(diff.added_lines, count(DiffLineKind::Added), "{}", ctx());
        assert_eq!(
            diff.removed_lines,
            count(DiffLineKind::Removed),
            "{}",
            ctx()
        );

        // 3. Numeración: 1..n sin saltos en cada lado, y solo donde corresponde.
        let (mut next_old, mut next_new) = (1, 1);
        for line in &diff.lines {
            assert_eq!(
                line.old_line.is_some(),
                line.kind != DiffLineKind::Added,
                "{}",
                ctx()
            );
            assert_eq!(
                line.new_line.is_some(),
                line.kind != DiffLineKind::Removed,
                "{}",
                ctx()
            );
            if let Some(n) = line.old_line {
                assert_eq!(n, next_old, "{}", ctx());
                next_old += 1;
            }
            if let Some(n) = line.new_line {
                assert_eq!(n, next_new, "{}", ctx());
                next_new += 1;
            }
            // 4. Nada de saltos de línea en el texto mostrado.
            assert!(
                !line.text.contains(['\r', '\n']),
                "{:?} {}",
                line.text,
                ctx()
            );
            // 5. Los segmentos, si los hay, recomponen la línea y mezclan
            //    partes cambiadas y sin cambiar.
            if !line.segments.is_empty() {
                assert_ne!(line.kind, DiffLineKind::Unchanged);
                let joined: String = line.segments.iter().map(|s| s.text.as_str()).collect();
                assert_eq!(joined, line.text, "{}", ctx());
                assert!(line.segments.iter().any(|s| s.changed));
                assert!(line.segments.iter().any(|s| !s.changed));
            }
        }

        // 6. Comparar un texto consigo mismo no muestra cambios.
        let same = diff_lines(new, new);
        assert_eq!((same.added_lines, same.removed_lines), (0, 0), "{}", ctx());
    }

    #[test]
    fn invariants_hold_for_edge_cases() {
        for (old, new) in [
            ("", ""),
            ("", "a"),
            ("a", ""),
            ("a", "a\n"),
            ("a\n", "a"),
            ("\n\n\n", "\n"),
            ("a\r\nb\r\n", "a\nb\n"),
            ("uno\r\ndos", "uno\r\ndos modificado\r\n"),
            ("🌊 mar\n", "🌊 mar y faro\n"),
            ("  sangría\n\tcódigo\n", "\tcódigo\n  sangría\n"),
        ] {
            assert_invariants(old, new);
        }
    }

    #[test]
    fn invariants_hold_for_generated_texts() {
        let mut rng = Lcg(0x5ca1_ab1e);
        for _ in 0..400 {
            let eol = if rng.below(3) == 0 { "\r\n" } else { "\n" };
            let old = random_text(&mut rng);
            let new = mutate(&mut rng, &old);
            let (old_final, new_final) = (rng.below(2) == 0, rng.below(2) == 0);
            assert_invariants(&join(&old, eol, old_final), &join(&new, eol, new_final));
        }
    }
}
