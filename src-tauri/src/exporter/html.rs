//! Exportador a HTML: documento autónomo (sin recursos externos ni scripts)
//! con una hoja de estilos tipográfica para pantalla e impresión. El HTML
//! crudo del texto se escapa: el resultado solo contiene marcado generado aquí.

use std::fmt::Write as _;

use pulldown_cmark::{html, CowStr, Event, HeadingLevel, Parser, Tag, TagEnd};

use super::blocks::{heading_number, is_editor_tag, markdown_options};
use super::config::{Alignment, DocumentSettings, PageSize};
use super::layout::{Break, CompiledDocument, CompiledSection};
use crate::domain::annotations::expand_footnotes;

pub fn render_html(doc: &CompiledDocument) -> String {
    let settings = &doc.settings;
    let mut out =
        String::with_capacity(4096 + doc.sections.iter().map(|s| s.body.len() * 2).sum::<usize>());
    let title = if settings.title.is_empty() {
        "Manuscrito"
    } else {
        &settings.title
    };
    out.push_str("<!DOCTYPE html>\n<html lang=\"es\">\n<head>\n<meta charset=\"utf-8\">\n");
    out.push_str("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n");
    out.push_str("<meta name=\"generator\" content=\"skakespeare\">\n");
    if !settings.author.is_empty() {
        let _ = writeln!(
            out,
            "<meta name=\"author\" content=\"{}\">",
            escape(&settings.author)
        );
    }
    let _ = writeln!(out, "<title>{}</title>", escape(title));
    let _ = writeln!(out, "<style>\n{}</style>", stylesheet(settings));
    out.push_str("</head>\n<body>\n<main class=\"manuscript\">\n");

    if settings.title_page && (!settings.title.is_empty() || !settings.author.is_empty()) {
        out.push_str("<header class=\"title-page\">\n");
        if !settings.title.is_empty() {
            let _ = writeln!(
                out,
                "<h1 class=\"book-title\">{}</h1>",
                escape(&settings.title)
            );
        }
        if !settings.author.is_empty() {
            let _ = writeln!(
                out,
                "<p class=\"book-author\">{}</p>",
                escape(&settings.author)
            );
        }
        out.push_str("</header>\n");
    }

    let title_page =
        settings.title_page && (!settings.title.is_empty() || !settings.author.is_empty());
    for (i, section) in doc.sections.iter().enumerate() {
        // La primera sección solo empieza página si hay portada delante.
        let page = (i > 0 && section.break_before == Break::Page) || (i == 0 && title_page);
        render_section(&mut out, section, i > 0, page);
    }
    out.push_str("</main>\n</body>\n</html>\n");
    out
}

fn render_section(out: &mut String, section: &CompiledSection, has_previous: bool, page: bool) {
    let _ = writeln!(
        out,
        "<section class=\"section{}\" data-layout=\"{}\">",
        if page { " page-break" } else { "" },
        escape(&section.layout_id)
    );
    if has_previous {
        match &section.break_before {
            Break::BlankLine => out.push_str("<div class=\"blank-line\"></div>\n"),
            Break::Separator(text) => {
                let _ = writeln!(
                    out,
                    "<p class=\"separator\" role=\"separator\">{}</p>",
                    escape(text)
                );
            }
            Break::None | Break::Page => {}
        }
    }
    if let Some(heading) = &section.heading {
        let align = match heading.align {
            Alignment::Left => "left",
            Alignment::Center => "center",
        };
        let _ = writeln!(
            out,
            "<h{lvl} class=\"section-title align-{align}\">{}</h{lvl}>",
            escape(&heading.text),
            lvl = heading.level
        );
    }
    if let Some(synopsis) = &section.synopsis {
        let _ = writeln!(out, "<p class=\"synopsis\">{}</p>", escape(synopsis));
    }
    if !section.body.is_empty() {
        out.push_str("<div class=\"body\">\n");
        out.push_str(&body_html(&section.body, section.heading_base));
        out.push_str("</div>\n");
    }
    out.push_str("</section>\n");
}

/// Markdown → HTML con los títulos internos desplazados bajo el de la sección
/// y el HTML crudo convertido en texto escapado.
pub fn body_html(markdown: &str, heading_base: u8) -> String {
    let shift = |level: HeadingLevel| {
        let n = (heading_base + heading_number(level)).min(6);
        HeadingLevel::try_from(usize::from(n)).unwrap_or(HeadingLevel::H6)
    };
    let markdown = expand_footnotes(markdown);
    let events = Parser::new_ext(&markdown, markdown_options()).map(|event| match event {
        Event::Start(Tag::Heading {
            level,
            id,
            classes,
            attrs,
        }) => Event::Start(Tag::Heading {
            level: shift(level),
            id,
            classes,
            attrs,
        }),
        Event::End(TagEnd::Heading(level)) => Event::End(TagEnd::Heading(shift(level))),
        Event::InlineHtml(tag) if is_editor_tag(&tag) => Event::InlineHtml(tag),
        Event::Html(text) | Event::InlineHtml(text) => Event::Text(text),
        // Sin enlaces activos ni imágenes remotas: se conserva su texto.
        Event::Start(Tag::Link { .. }) | Event::End(TagEnd::Link) => {
            Event::Text(CowStr::Borrowed(""))
        }
        Event::Start(Tag::Image { .. }) | Event::End(TagEnd::Image) => {
            Event::Text(CowStr::Borrowed(""))
        }
        other => other,
    });
    let mut out = String::new();
    html::push_html(&mut out, events);
    out
}

pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn stylesheet(s: &DocumentSettings) -> String {
    let page = match s.page_size {
        PageSize::A4 => "A4",
        PageSize::A5 => "A5",
        PageSize::Letter => "letter",
    };
    let paragraphs = if s.indent_paragraphs {
        ".body p { margin: 0; }\n.body p + p { text-indent: 1.5em; }\n"
    } else {
        ".body p { margin: 0 0 0.9em; }\n"
    };
    format!(
        r#":root {{ color-scheme: light; }}
@page {{ size: {page}; margin: {margin}mm; }}
html {{ background: #f4f1ea; }}
body {{
  margin: 0;
  color: #1f1d1a;
  font-family: "Crimson Text", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif;
  font-size: {size}pt;
  line-height: {line};
  font-kerning: normal;
  font-variant-ligatures: common-ligatures;
  hyphens: auto;
  overflow-wrap: break-word;
  text-rendering: optimizeLegibility;
}}
.manuscript {{
  box-sizing: border-box;
  max-width: 38em;
  margin: 2.5rem auto;
  padding: 3.5em 4em;
  background: #fffdf8;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), 0 8px 32px rgba(0, 0, 0, 0.06);
}}
.title-page {{ text-align: center; padding: 30vh 0 6em; }}
.book-title {{ font-size: 2.4em; font-weight: 600; line-height: 1.15; margin: 0 0 0.6em; letter-spacing: 0.01em; }}
.book-author {{ font-size: 1.25em; font-style: italic; margin: 0; }}
.section.page-break {{ margin-top: 5em; }}
.section-title {{ font-weight: 600; line-height: 1.25; margin: 0 0 1.4em; }}
h1.section-title {{ font-size: 1.7em; margin-top: 2.5em; }}
h2.section-title {{ font-size: 1.35em; margin-top: 1.6em; }}
h3.section-title, h4.section-title, h5.section-title, h6.section-title {{ font-size: 1.1em; margin-top: 1.4em; }}
.align-center {{ text-align: center; }}
.align-left {{ text-align: left; }}
.synopsis {{ font-style: italic; color: #5d5850; margin: 0 0 1.2em; }}
.separator {{ text-align: center; margin: 1.4em 0; letter-spacing: 0.4em; text-indent: 0; }}
.blank-line {{ height: {line}em; }}
.body {{ text-align: justify; }}
{paragraphs}.body h1, .body h2, .body h3, .body h4, .body h5, .body h6 {{ font-size: 1.1em; margin: 1.4em 0 0.6em; text-align: left; }}
.body blockquote {{ margin: 1em 2em; font-style: italic; }}
.body blockquote p {{ text-indent: 0; }}
.body ul, .body ol {{ margin: 0.6em 0 0.9em; padding-left: 2em; }}
.body hr {{ border: 0; text-align: center; margin: 1.4em 0; }}
.body hr::after {{ content: "* * *"; letter-spacing: 0.4em; }}
.body pre {{ font-size: 0.85em; white-space: pre-wrap; background: #f3efe6; padding: 0.8em 1em; }}
.body code {{ font-family: ui-monospace, Consolas, monospace; font-size: 0.9em; }}
@media print {{
  html, .manuscript {{ background: none; }}
  .manuscript {{ max-width: none; margin: 0; padding: 0; box-shadow: none; }}
  .title-page {{ padding-top: 35%; break-after: page; }}
  .section.page-break {{ margin-top: 0; break-before: page; }}
  .section-title, .separator {{ break-after: avoid; }}
  .body p {{ orphans: 2; widows: 2; }}
}}
"#,
        margin = fmt_num(s.margin_mm),
        size = fmt_num(s.font_size_pt),
        line = fmt_num(s.line_spacing),
    )
}

fn fmt_num(value: f32) -> String {
    let rounded = (value * 100.0).round() / 100.0;
    format!("{rounded}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exporter::markdown::tests::sample_doc;

    #[test]
    fn renders_a_standalone_document() {
        let html = render_html(&sample_doc());
        assert!(html.starts_with("<!DOCTYPE html>"));
        assert!(html.contains("<title>La novela: &quot;uno&quot;</title>"));
        assert!(html.contains("<h1 class=\"book-title\">"));
        assert!(html.contains("<h1 class=\"section-title align-center\">Capítulo 1: #raro</h1>"));
        assert!(html.contains("<p class=\"separator\" role=\"separator\">* * *</p>"));
        assert!(html.contains("<section class=\"section page-break\" data-layout=\"x\">\n<h1 class=\"section-title align-center\">Capítulo 2</h1>"));
        assert!(html.contains("<em>una</em>"));
        assert!(html.contains("font-size: 12pt"));
        assert!(!html.contains("<script"));
    }

    #[test]
    fn without_title_page_the_first_section_does_not_break_the_page() {
        let mut doc = sample_doc();
        doc.settings.title = String::new();
        doc.settings.author = String::new();
        let html = render_html(&doc);
        assert!(!html.contains("<header class=\"title-page\">"));
        assert!(html.contains("<section class=\"section\" data-layout=\"x\">\n<h1"));
        assert!(html.contains("overflow-wrap: break-word"));
    }

    #[test]
    fn editor_tags_tasks_and_footnotes() {
        let html = body_html("<u>a</u> <b>c</b>^[Nota.]\n\n- [x] hecha", 1);
        assert!(html.contains("<u>a</u> &lt;b&gt;c&lt;/b&gt;<sup>1</sup>"));
        assert!(html.contains("<p><sup>1</sup> Nota.</p>"), "{html}");
        assert!(html.contains("type=\"checkbox\""));
    }

    #[test]
    fn body_headings_shift_and_raw_html_is_escaped() {
        let html = body_html(
            "# Dentro\n\nHola <script>alert(1)</script> [enlace](http://x)",
            1,
        );
        assert!(html.contains("<h2>Dentro</h2>"));
        assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!html.contains("<a "));
        assert!(html.contains("enlace"));
    }
}
