//! Números de sección: arábigos, romanos y en palabras (español).

use super::config::NumberStyle;

pub fn format_number(n: u32, style: NumberStyle) -> String {
    match style {
        NumberStyle::None => String::new(),
        NumberStyle::Arabic => n.to_string(),
        NumberStyle::RomanUpper => roman(n).unwrap_or_else(|| n.to_string()),
        NumberStyle::RomanLower => roman(n)
            .map(|r| r.to_lowercase())
            .unwrap_or_else(|| n.to_string()),
        NumberStyle::WordsLower => spanish_words(n).unwrap_or_else(|| n.to_string()),
        NumberStyle::WordsCapitalized => spanish_words(n)
            .map(|w| capitalize(&w))
            .unwrap_or_else(|| n.to_string()),
    }
}

/// Números romanos del 1 al 3999.
fn roman(mut n: u32) -> Option<String> {
    if n == 0 || n > 3999 {
        return None;
    }
    const TABLE: [(u32, &str); 13] = [
        (1000, "M"),
        (900, "CM"),
        (500, "D"),
        (400, "CD"),
        (100, "C"),
        (90, "XC"),
        (50, "L"),
        (40, "XL"),
        (10, "X"),
        (9, "IX"),
        (5, "V"),
        (4, "IV"),
        (1, "I"),
    ];
    let mut out = String::new();
    for (value, symbol) in TABLE {
        while n >= value {
            out.push_str(symbol);
            n -= value;
        }
    }
    Some(out)
}

const UNITS: [&str; 30] = [
    "cero",
    "uno",
    "dos",
    "tres",
    "cuatro",
    "cinco",
    "seis",
    "siete",
    "ocho",
    "nueve",
    "diez",
    "once",
    "doce",
    "trece",
    "catorce",
    "quince",
    "dieciséis",
    "diecisiete",
    "dieciocho",
    "diecinueve",
    "veinte",
    "veintiuno",
    "veintidós",
    "veintitrés",
    "veinticuatro",
    "veinticinco",
    "veintiséis",
    "veintisiete",
    "veintiocho",
    "veintinueve",
];
const TENS: [&str; 10] = [
    "",
    "",
    "",
    "treinta",
    "cuarenta",
    "cincuenta",
    "sesenta",
    "setenta",
    "ochenta",
    "noventa",
];
const HUNDREDS: [&str; 10] = [
    "",
    "ciento",
    "doscientos",
    "trescientos",
    "cuatrocientos",
    "quinientos",
    "seiscientos",
    "setecientos",
    "ochocientos",
    "novecientos",
];

/// Cardinal en español del 1 al 999 999 (forma «uno», no «un»).
fn spanish_words(n: u32) -> Option<String> {
    match n {
        0 => None,
        1..=999 => Some(below_thousand(n)),
        1000..=999_999 => {
            let (thousands, rest) = (n / 1000, n % 1000);
            let head = if thousands == 1 {
                "mil".to_string()
            } else {
                // «veintiún mil», «treinta y un mil».
                let words = below_thousand(thousands);
                let words = match words.strip_suffix("uno") {
                    Some(stem) if stem.ends_with("veinti") => format!("{stem}ún"),
                    Some(stem) => format!("{stem}un"),
                    None => words,
                };
                format!("{words} mil")
            };
            Some(if rest == 0 {
                head
            } else {
                format!("{head} {}", below_thousand(rest))
            })
        }
        _ => None,
    }
}

fn below_thousand(n: u32) -> String {
    debug_assert!((1..1000).contains(&n));
    if n == 100 {
        return "cien".into();
    }
    let (h, rest) = ((n / 100) as usize, n % 100);
    let tail = match rest {
        0 => String::new(),
        1..=29 => UNITS[rest as usize].to_string(),
        _ => {
            let (t, u) = ((rest / 10) as usize, (rest % 10) as usize);
            if u == 0 {
                TENS[t].to_string()
            } else {
                format!("{} y {}", TENS[t], UNITS[u])
            }
        }
    };
    match (h, tail.is_empty()) {
        (0, _) => tail,
        (_, true) => HUNDREDS[h].to_string(),
        (_, false) => format!("{} {tail}", HUNDREDS[h]),
    }
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roman_numerals() {
        assert_eq!(format_number(4, NumberStyle::RomanUpper), "IV");
        assert_eq!(format_number(1994, NumberStyle::RomanUpper), "MCMXCIV");
        assert_eq!(format_number(9, NumberStyle::RomanLower), "ix");
        assert_eq!(format_number(4000, NumberStyle::RomanUpper), "4000");
    }

    #[test]
    fn spanish_cardinals() {
        let w = |n| format_number(n, NumberStyle::WordsLower);
        assert_eq!(w(1), "uno");
        assert_eq!(w(16), "dieciséis");
        assert_eq!(w(22), "veintidós");
        assert_eq!(w(31), "treinta y uno");
        assert_eq!(w(100), "cien");
        assert_eq!(w(101), "ciento uno");
        assert_eq!(w(500), "quinientos");
        assert_eq!(w(1000), "mil");
        assert_eq!(w(21_000), "veintiún mil");
        assert_eq!(w(31_005), "treinta y un mil cinco");
        assert_eq!(format_number(3, NumberStyle::WordsCapitalized), "Tres");
        assert_eq!(format_number(7, NumberStyle::None), "");
    }
}
