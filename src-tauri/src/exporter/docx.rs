//! Exportador a DOCX (Office Open XML). El paquete se escribe a mano: un ZIP
//! (crate `zip`, solo *deflate*) con el XML mínimo que Word, LibreOffice y
//! Google Docs abren sin avisos: tipos de contenido, relaciones, documento,
//! estilos con nombre (editables después en Word), pie con número de página y
//! propiedades (título y autor).

use std::fmt::Write as _;
use std::io::{Cursor, Write};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::blocks::{parse_blocks, BlockKind, Run, Script};
use super::config::{Alignment, DocumentSettings};
use super::error::CompileError;
use super::layout::{Break, CompiledDocument, CompiledSection};

const W_NS: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const BODY_FONT: &str = "Times New Roman";
const CODE_FONT: &str = "Consolas";
const SEPARATOR_TEXT: &str = "* * *";

pub fn render_docx(doc: &CompiledDocument) -> Result<Vec<u8>, CompileError> {
    let settings = &doc.settings;
    let parts: [(&str, String); 8] = [
        ("[Content_Types].xml", content_types()),
        ("_rels/.rels", package_rels()),
        ("docProps/core.xml", core_props(settings)),
        ("word/_rels/document.xml.rels", document_rels()),
        ("word/styles.xml", styles(settings)),
        ("word/settings.xml", doc_settings()),
        ("word/footer1.xml", footer()),
        ("word/document.xml", document(doc)),
    ];

    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let zip_err = |e: zip::result::ZipError| CompileError::Render(format!("DOCX: {e}"));
    for (name, xml) in parts {
        zip.start_file(name, options).map_err(zip_err)?;
        zip.write_all(xml.as_bytes())
            .map_err(|e| CompileError::Render(format!("DOCX: {e}")))?;
    }
    Ok(zip.finish().map_err(zip_err)?.into_inner())
}

// ------------------------------------------------------------ Documento

struct Body {
    xml: String,
    /// El próximo párrafo de texto va sin sangría (tras título o separador).
    after_break: bool,
    /// Salto de página pendiente para el próximo párrafo.
    page_break: bool,
    indent: bool,
}

impl Body {
    fn paragraph(&mut self, style: &str, align: Option<&str>, extra_ppr: &str, runs: &str) {
        let _ = write!(self.xml, "<w:p><w:pPr><w:pStyle w:val=\"{style}\"/>");
        if self.page_break {
            self.xml.push_str("<w:pageBreakBefore/>");
            self.page_break = false;
        }
        self.xml.push_str(extra_ppr);
        if let Some(align) = align {
            let _ = write!(self.xml, "<w:jc w:val=\"{align}\"/>");
        }
        let _ = write!(self.xml, "</w:pPr>{runs}</w:p>");
    }

    fn text_paragraph(&mut self, runs: &[Run]) {
        let style = if self.indent && !self.after_break {
            "BodyText"
        } else {
            "FirstParagraph"
        };
        self.paragraph(style, None, "", &runs_xml(runs));
        self.after_break = false;
    }

    fn separator(&mut self, text: &str) {
        self.paragraph("Separator", None, "", &plain_run(text));
        self.after_break = true;
    }
}

fn document(doc: &CompiledDocument) -> String {
    let settings = &doc.settings;
    let mut body = Body {
        xml: String::new(),
        after_break: true,
        page_break: false,
        indent: settings.indent_paragraphs,
    };

    let title_page =
        settings.title_page && (!settings.title.is_empty() || !settings.author.is_empty());
    if title_page {
        if !settings.title.is_empty() {
            body.paragraph("Title", None, "", &plain_run(&settings.title));
        }
        if !settings.author.is_empty() {
            body.paragraph("Author", None, "", &plain_run(&settings.author));
        }
        body.page_break = true;
    }

    for (i, section) in doc.sections.iter().enumerate() {
        render_section(&mut body, section, i > 0);
    }
    if body.xml.is_empty() {
        body.xml.push_str("<w:p/>");
    }

    let (w, h) = settings.page_size.points();
    let margin = mm_to_twips(settings.margin_mm);
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:document xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\"><w:body>{}\
<w:sectPr><w:footerReference w:type=\"default\" r:id=\"rId2\"/>\
<w:pgSz w:w=\"{}\" w:h=\"{}\"/>\
<w:pgMar w:top=\"{margin}\" w:right=\"{margin}\" w:bottom=\"{margin}\" w:left=\"{margin}\" w:header=\"709\" w:footer=\"567\" w:gutter=\"0\"/>\
{}</w:sectPr></w:body></w:document>",
        body.xml,
        (w * 20.0).round() as u32,
        (h * 20.0).round() as u32,
        if title_page { "<w:titlePg/>" } else { "" },
    )
}

fn render_section(body: &mut Body, section: &CompiledSection, has_previous: bool) {
    if has_previous {
        match &section.break_before {
            Break::None => {}
            Break::BlankLine => {
                body.paragraph("FirstParagraph", None, "", "");
                body.after_break = true;
            }
            Break::Separator(text) => body.separator(text),
            Break::Page => body.page_break = true,
        }
    }
    if let Some(heading) = &section.heading {
        let align = match heading.align {
            Alignment::Center => "center",
            Alignment::Left => "left",
        };
        let style = format!("Heading{}", heading.level);
        body.paragraph(&style, Some(align), "", &plain_run(&heading.text));
        body.after_break = true;
    }
    if let Some(synopsis) = &section.synopsis {
        body.paragraph("Synopsis", None, "", &plain_run(synopsis));
        body.after_break = true;
    }

    for block in parse_blocks(&section.body, section.heading_base) {
        match &block.kind {
            BlockKind::Paragraph => body.text_paragraph(&block.runs),
            BlockKind::Heading(level) => {
                body.paragraph(
                    &format!("Heading{level}"),
                    Some("left"),
                    "",
                    &runs_xml(&block.runs),
                );
                body.after_break = true;
            }
            BlockKind::Quote => {
                body.paragraph("Quote", None, "", &runs_xml(&block.runs));
                body.after_break = true;
            }
            BlockKind::ListItem { marker, level } => {
                let left = 360 * u32::from(*level) + 360;
                let ind = format!("<w:ind w:left=\"{left}\" w:hanging=\"360\"/>");
                let mut runs = String::new();
                if !marker.is_empty() {
                    runs.push_str(&plain_run(marker));
                    runs.push_str("<w:r><w:tab/></w:r>");
                }
                runs.push_str(&runs_xml(&block.runs));
                body.paragraph("ListParagraph", None, &ind, &runs);
                body.after_break = true;
            }
            BlockKind::Code => {
                body.paragraph("Code", None, "", &runs_xml(&block.runs));
                body.after_break = true;
            }
            BlockKind::Rule => body.separator(SEPARATOR_TEXT),
        }
    }
}

fn plain_run(text: &str) -> String {
    let mut out = String::new();
    push_text_run(&mut out, "", text);
    out
}

fn runs_xml(runs: &[Run]) -> String {
    let mut out = String::new();
    for run in runs {
        if run.text == "\n" {
            out.push_str("<w:r><w:br/></w:r>");
            continue;
        }
        let mut rpr = String::new();
        if run.style.code {
            let _ = write!(
                rpr,
                "<w:rFonts w:ascii=\"{CODE_FONT}\" w:hAnsi=\"{CODE_FONT}\" w:cs=\"{CODE_FONT}\"/>"
            );
        }
        if run.style.bold {
            rpr.push_str("<w:b/>");
        }
        if run.style.italic {
            rpr.push_str("<w:i/>");
        }
        if run.style.strike {
            rpr.push_str("<w:strike/>");
        }
        if run.style.underline {
            rpr.push_str("<w:u w:val=\"single\"/>");
        }
        match run.style.script {
            Script::Normal => {}
            Script::Super => rpr.push_str("<w:vertAlign w:val=\"superscript\"/>"),
            Script::Sub => rpr.push_str("<w:vertAlign w:val=\"subscript\"/>"),
        }
        push_text_run(&mut out, &rpr, &run.text);
    }
    out
}

/// `<w:r>` con el texto; los tabuladores pasan a `<w:tab/>`.
fn push_text_run(out: &mut String, rpr: &str, text: &str) {
    out.push_str("<w:r>");
    if !rpr.is_empty() {
        let _ = write!(out, "<w:rPr>{rpr}</w:rPr>");
    }
    for (i, part) in text.split('\t').enumerate() {
        if i > 0 {
            out.push_str("<w:tab/>");
        }
        if !part.is_empty() {
            let _ = write!(
                out,
                "<w:t xml:space=\"preserve\">{}</w:t>",
                xml_escape(part)
            );
        }
    }
    out.push_str("</w:r>");
}

/// Escapa para XML y quita los caracteres de control que XML 1.0 no admite.
pub fn xml_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\t' | '\n' | '\r' => out.push(c),
            c if c.is_control() => {}
            '\u{FFFE}' | '\u{FFFF}' => {}
            c => out.push(c),
        }
    }
    out
}

fn mm_to_twips(mm: f32) -> u32 {
    (mm * 1440.0 / 25.4).round() as u32
}

// ------------------------------------------------------------- Estilos

fn styles(s: &DocumentSettings) -> String {
    let size = (s.font_size_pt * 2.0).round() as u32; // medios puntos
    let line = (240.0 * s.line_spacing).round() as u32;
    let indent = (s.font_size_pt * 1.5 * 20.0).round() as u32;
    let para_after = if s.indent_paragraphs {
        0
    } else {
        (s.font_size_pt * 0.8 * 20.0).round() as u32
    };
    let em = |factor: f32| (s.font_size_pt * factor * 20.0).round() as u32;
    let half_points = |factor: f32| (s.font_size_pt * factor * 2.0).round() as u32;

    let mut xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:styles xmlns:w=\"{W_NS}\">\
<w:docDefaults><w:rPrDefault><w:rPr>\
<w:rFonts w:ascii=\"{BODY_FONT}\" w:hAnsi=\"{BODY_FONT}\" w:eastAsia=\"{BODY_FONT}\" w:cs=\"{BODY_FONT}\"/>\
<w:sz w:val=\"{size}\"/><w:szCs w:val=\"{size}\"/><w:lang w:val=\"es-ES\"/>\
</w:rPr></w:rPrDefault>\
<w:pPrDefault><w:pPr><w:spacing w:after=\"{para_after}\" w:line=\"{line}\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault>\
</w:docDefaults>\
<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/>\
<w:pPr><w:widowControl/><w:jc w:val=\"both\"/></w:pPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"FirstParagraph\"><w:name w:val=\"First Paragraph\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"BodyText\"/><w:qFormat/></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"BodyText\"><w:name w:val=\"Body Text\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/>\
<w:pPr><w:ind w:firstLine=\"{first_line}\"/></w:pPr></w:style>",
        first_line = if s.indent_paragraphs { indent } else { 0 },
    );

    for level in 1..=6u8 {
        let factor = match level {
            1 => 1.7,
            2 => 1.35,
            _ => 1.1,
        };
        let before = if level == 1 { em(4.0) } else { em(1.6) };
        let _ = write!(
            xml,
            "<w:style w:type=\"paragraph\" w:styleId=\"Heading{level}\"><w:name w:val=\"heading {level}\"/>\
<w:basedOn w:val=\"Normal\"/><w:next w:val=\"FirstParagraph\"/><w:qFormat/>\
<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before=\"{before}\" w:after=\"{after}\" w:line=\"{hline}\" w:lineRule=\"auto\"/>\
<w:jc w:val=\"left\"/><w:outlineLvl w:val=\"{outline}\"/></w:pPr>\
<w:rPr><w:b/><w:bCs/><w:sz w:val=\"{hsize}\"/><w:szCs w:val=\"{hsize}\"/></w:rPr></w:style>",
            after = em(1.4),
            hline = 276,
            outline = level - 1,
            hsize = half_points(factor),
        );
    }

    let _ = write!(
        xml,
        "<w:style w:type=\"paragraph\" w:styleId=\"Title\"><w:name w:val=\"Title\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/>\
<w:pPr><w:spacing w:before=\"{title_before}\" w:after=\"{title_after}\" w:line=\"276\" w:lineRule=\"auto\"/><w:jc w:val=\"center\"/></w:pPr>\
<w:rPr><w:b/><w:sz w:val=\"{title_size}\"/><w:szCs w:val=\"{title_size}\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Author\"><w:name w:val=\"Author\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/>\
<w:pPr><w:jc w:val=\"center\"/></w:pPr><w:rPr><w:i/><w:sz w:val=\"{author_size}\"/><w:szCs w:val=\"{author_size}\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Separator\"><w:name w:val=\"Scene Separator\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"FirstParagraph\"/><w:qFormat/>\
<w:pPr><w:keepNext/><w:spacing w:before=\"{sep}\" w:after=\"{sep}\"/><w:jc w:val=\"center\"/></w:pPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Synopsis\"><w:name w:val=\"Synopsis\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"FirstParagraph\"/>\
<w:pPr><w:spacing w:after=\"{sep}\"/><w:jc w:val=\"left\"/></w:pPr><w:rPr><w:i/><w:color w:val=\"5D5850\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"FirstParagraph\"/><w:qFormat/>\
<w:pPr><w:spacing w:before=\"{small}\" w:after=\"{small}\"/><w:ind w:left=\"720\" w:right=\"720\"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"ListParagraph\"><w:name w:val=\"List Paragraph\"/><w:basedOn w:val=\"Normal\"/>\
<w:pPr><w:jc w:val=\"left\"/></w:pPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Code\"><w:name w:val=\"Source Code\"/><w:basedOn w:val=\"Normal\"/>\
<w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/><w:jc w:val=\"left\"/></w:pPr>\
<w:rPr><w:rFonts w:ascii=\"{CODE_FONT}\" w:hAnsi=\"{CODE_FONT}\" w:cs=\"{CODE_FONT}\"/><w:sz w:val=\"{code_size}\"/><w:szCs w:val=\"{code_size}\"/></w:rPr></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Footer\"><w:name w:val=\"footer\"/><w:basedOn w:val=\"Normal\"/>\
<w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/><w:jc w:val=\"center\"/></w:pPr><w:rPr><w:sz w:val=\"{footer_size}\"/></w:rPr></w:style>\
</w:styles>",
        title_before = 4800,
        title_after = em(1.5),
        title_size = half_points(2.2),
        author_size = half_points(1.3),
        sep = em(1.0),
        small = em(0.6),
        code_size = half_points(0.85),
        footer_size = half_points(0.8),
    );
    xml
}

// ------------------------------------------------------ Partes fijas

fn content_types() -> String {
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
<Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>\
<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>\
<Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/>\
<Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/>\
<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>\
</Types>"
        .into()
}

fn package_rels() -> String {
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>\
<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>\
</Relationships>"
        .into()
}

fn document_rels() -> String {
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>\
<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/>\
<Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>\
</Relationships>"
        .into()
}

/// Ajustes del documento: idioma y, sobre todo, no estirar las líneas que
/// acaban en un salto de línea manual (Mayús+Intro) en párrafos justificados;
/// sin esto Word y LibreOffice reparten huecos enormes entre las palabras.
fn doc_settings() -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:settings xmlns:w=\"{W_NS}\"><w:defaultTabStop w:val=\"709\"/>\
<w:characterSpacingControl w:val=\"doNotCompress\"/>\
<w:compat><w:doNotExpandShiftReturn/></w:compat>\
<w:themeFontLang w:val=\"es-ES\"/></w:settings>"
    )
}

fn core_props(s: &DocumentSettings) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" \
xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" \
xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">\
<dc:title>{}</dc:title><dc:creator>{}</dc:creator><dc:language>es-ES</dc:language>\
</cp:coreProperties>",
        xml_escape(&s.title),
        xml_escape(&s.author)
    )
}

fn footer() -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:ftr xmlns:w=\"{W_NS}\"><w:p><w:pPr><w:pStyle w:val=\"Footer\"/></w:pPr>\
<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r>\
<w:r><w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r>\
<w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>1</w:t></w:r>\
<w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p></w:ftr>"
    )
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    use super::*;
    use crate::exporter::markdown::tests::sample_doc;

    fn part(bytes: &[u8], name: &str) -> String {
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut file = archive.by_name(name).unwrap();
        let mut xml = String::new();
        file.read_to_string(&mut xml).unwrap();
        xml
    }

    #[test]
    fn writes_a_complete_package() {
        let bytes = render_docx(&sample_doc()).unwrap();
        assert_eq!(&bytes[..2], b"PK");
        let archive = zip::ZipArchive::new(Cursor::new(&bytes[..])).unwrap();
        let mut names: Vec<String> = archive
            .file_names()
            .map(|n| n.unwrap().to_string())
            .collect();
        names.sort_unstable();
        assert_eq!(
            names,
            [
                "[Content_Types].xml",
                "_rels/.rels",
                "docProps/core.xml",
                "word/_rels/document.xml.rels",
                "word/document.xml",
                "word/footer1.xml",
                "word/settings.xml",
                "word/styles.xml"
            ]
        );

        let document = part(&bytes, "word/document.xml");
        assert!(document.contains("<w:pStyle w:val=\"Title\"/>"));
        assert!(document.contains("La novela: &quot;uno&quot;"));
        assert!(document.contains(
            "<w:pStyle w:val=\"Heading1\"/><w:pageBreakBefore/><w:jc w:val=\"center\"/>"
        ));
        assert!(document.contains("<w:pStyle w:val=\"Separator\"/>"));
        assert!(document.contains("<w:i/></w:rPr><w:t xml:space=\"preserve\">una</w:t>"));
        assert!(document.contains("<w:titlePg/>"));
        assert!(part(&bytes, "docProps/core.xml").contains("<dc:creator>Ana</dc:creator>"));
        assert!(part(&bytes, "word/styles.xml").contains("w:styleId=\"BodyText\""));
        assert!(part(&bytes, "word/settings.xml").contains("<w:doNotExpandShiftReturn/>"));
        assert!(part(&bytes, "[Content_Types].xml").contains("/word/settings.xml"));
        assert!(part(&bytes, "word/_rels/document.xml.rels").contains("Target=\"settings.xml\""));
    }

    #[test]
    fn escapes_and_strips_invalid_xml() {
        assert_eq!(xml_escape("a<b>&\"c\u{1}"), "a&lt;b&gt;&amp;&quot;c");
    }
}
