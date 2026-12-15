//! Caso de uso «Compilar». Solo **lee** el proyecto (árbol, colecciones e
//! índice, y el texto de los documentos) y escribe un único archivo: el de
//! salida, que nunca puede estar dentro de la carpeta del proyecto.
//!
//! Se divide en dos fases para no bloquear el proyecto mientras se genera un
//! PDF grande: `gather` (con el proyecto bloqueado: lectura coherente, ningún
//! autoguardado se intercala) y `preview` / `export` (sin bloqueo).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::binder_service::resolve_collection_ids;
use super::error::{AppError, AppResult};
use super::ports::{ProjectIndex, ProjectStore};
use crate::domain::binder::count_words;
use crate::exporter::config::{CompileConfig, CompileScope, ExportFormat};
use crate::exporter::layout::apply_layouts;
use crate::exporter::resolve::{resolve_plan, PlanEntry, ResolvedScope};
use crate::exporter::{build_preview, render, CompilePreview};
use crate::infrastructure::atomic_write::write_atomic;

/// Todo lo que hace falta del proyecto para compilar, ya leído.
#[derive(Debug, Clone)]
pub struct CompileInput {
    pub config: CompileConfig,
    pub plan: Vec<PlanEntry>,
    pub bodies: HashMap<String, String>,
    pub project_root: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    pub path: String,
    pub format: ExportFormat,
    pub bytes: u64,
    pub sections: usize,
    pub word_count: u32,
    /// Avisos sobre el resultado (p. ej. caracteres que el PDF no puede mostrar).
    pub warnings: Vec<String>,
}

/// Configuración inicial con el título del proyecto.
pub fn defaults(store: &impl ProjectStore, root: &Path) -> AppResult<CompileConfig> {
    let meta = store.load_meta(root)?;
    Ok(CompileConfig::defaults(&meta.title))
}

pub fn gather(
    store: &impl ProjectStore,
    index: &impl ProjectIndex,
    root: &Path,
    config: CompileConfig,
) -> AppResult<CompileInput> {
    let config = config.normalized()?;
    let tree = store.load_tree(root)?;
    let scope = match &config.scope {
        CompileScope::Manuscript => ResolvedScope::Manuscript,
        CompileScope::Folder { node_id } => ResolvedScope::Folder(node_id.clone()),
        CompileScope::Collection { collection_id } => {
            ResolvedScope::List(resolve_collection_ids(store, index, root, collection_id)?)
        }
    };
    let plan = resolve_plan(&tree, &scope, &config.filter)?;

    let mut bodies = HashMap::new();
    for entry in plan.iter().filter(|e| e.included && e.with_text) {
        if entry.kind.has_text() {
            bodies.insert(
                entry.node_id.clone(),
                store.read_document(root, &entry.node_id)?,
            );
        }
    }
    Ok(CompileInput {
        config,
        plan,
        bodies,
        project_root: root.to_path_buf(),
    })
}

pub fn preview(input: &CompileInput) -> CompilePreview {
    let doc = apply_layouts(&input.config, &input.plan, &input.bodies);
    build_preview(&input.config, &input.plan, &input.bodies, &doc)
}

/// Genera el documento y lo escribe de forma atómica en `output`: si algo
/// falla, un archivo anterior con ese nombre queda intacto.
pub fn export(input: &CompileInput, output: &Path) -> AppResult<CompileResult> {
    let format = input.config.format;
    let target = validate_output_path(&input.project_root, output, format)?;
    let doc = apply_layouts(&input.config, &input.plan, &input.bodies);
    let rendered = render(&doc, format)?;
    let bytes = rendered.bytes;
    write_atomic(&target, &bytes).map_err(|e| AppError::io(&target, e))?;
    Ok(CompileResult {
        path: target.to_string_lossy().into_owned(),
        format,
        bytes: bytes.len() as u64,
        sections: doc.sections.len(),
        word_count: doc.sections.iter().map(|s| count_words(&s.body)).sum(),
        warnings: rendered.warnings,
    })
}

/// Reglas del archivo de salida:
/// - ruta absoluta con la extensión del formato;
/// - su carpeta existe;
/// - no es una carpeta;
/// - ni la carpeta ni el destino (siguiendo enlaces simbólicos) están dentro
///   del proyecto: compilar nunca puede pisar un archivo fuente.
pub fn validate_output_path(
    project_root: &Path,
    output: &Path,
    format: ExportFormat,
) -> AppResult<PathBuf> {
    let invalid = |msg: String| AppError::InvalidOutputPath(msg);
    if !output.is_absolute() {
        return Err(invalid("la ruta de salida debe ser absoluta".into()));
    }
    let file_name = output
        .file_name()
        .ok_or_else(|| invalid("falta el nombre del archivo de salida".into()))?;
    // Algunos diálogos (GTK) devuelven el nombre sin extensión: se añade,
    // pero sin pisar un archivo que el diálogo no llegó a confirmar.
    let mut file_name = file_name.to_os_string();
    let appended = output.extension().is_none();
    if appended {
        file_name.push(format!(".{}", format.extension()));
    } else {
        let extension = output
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_lowercase)
            .unwrap_or_default();
        if !format.accepted_extensions().contains(&extension.as_str()) {
            return Err(invalid(format!(
                "el archivo debe terminar en .{} para este formato",
                format.extension()
            )));
        }
    }
    let parent = output
        .parent()
        .ok_or_else(|| invalid("la ruta de salida no tiene carpeta".into()))?;
    let canonical_parent = fs::canonicalize(parent)
        .ok()
        .filter(|p| p.is_dir())
        .ok_or_else(|| AppError::DirectoryNotFound(parent.to_path_buf()))?;
    // Se escribe en la ruta tal como la eligió el usuario (en Windows,
    // `canonicalize` añade el prefijo `\\?\`); las comprobaciones usan la canónica.
    let target = parent.join(&file_name);
    let canonical_target = canonical_parent.join(&file_name);
    if target.is_dir() {
        return Err(invalid(format!("{} es una carpeta", target.display())));
    }
    if appended && target.exists() {
        return Err(invalid(format!(
            "ya existe {}; elige otro nombre",
            target.display()
        )));
    }

    let root = fs::canonicalize(project_root).map_err(|e| AppError::io(project_root, e))?;
    let real_target = match fs::symlink_metadata(&target) {
        Ok(meta) if meta.file_type().is_symlink() => {
            fs::canonicalize(&target).map_err(|e| AppError::io(&target, e))?
        }
        _ => canonical_target,
    };
    if canonical_parent.starts_with(&root) || real_target.starts_with(&root) {
        return Err(invalid(
            "no se puede guardar dentro de la carpeta del proyecto: compilar no modifica los archivos del proyecto".into(),
        ));
    }
    Ok(target)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use sha2::{Digest, Sha256};

    use super::*;
    use crate::application::document_service::save_document;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::binder::BinderNodeKind;
    use crate::exporter::config::Separator;
    use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    struct Fixture {
        dir: tempfile::TempDir,
        root: PathBuf,
        index: SearchIndex,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&FsProjectRepo, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&FsProjectRepo, &mut index, &root).unwrap();
        let tree = FsProjectRepo.load_tree(&root).unwrap();
        let scene = tree
            .nodes
            .iter()
            .find(|n| n.kind == BinderNodeKind::Scene)
            .unwrap()
            .id
            .clone();
        save_document(
            &FsProjectRepo,
            &mut index,
            &root,
            &scene,
            "Érase una *vez* un «manuscrito».\n\nSegundo párrafo.",
        )
        .unwrap();
        Fixture { dir, root, index }
    }

    /// Hash y fecha de modificación de cada archivo del proyecto, salvo la
    /// caché derivada (`.cache/`), que no es fuente.
    fn project_state(root: &Path) -> BTreeMap<PathBuf, (Vec<u8>, std::time::SystemTime)> {
        let mut out = BTreeMap::new();
        let mut stack = vec![root.to_path_buf()];
        while let Some(dir) = stack.pop() {
            for entry in fs::read_dir(&dir).unwrap() {
                let path = entry.unwrap().path();
                if path.file_name().is_some_and(|n| n == ".cache") {
                    continue;
                }
                if path.is_dir() {
                    stack.push(path);
                } else {
                    let bytes = fs::read(&path).unwrap();
                    let modified = fs::metadata(&path).unwrap().modified().unwrap();
                    out.insert(path, (Sha256::digest(&bytes).to_vec(), modified));
                }
            }
        }
        out
    }

    #[test]
    fn compiling_every_format_leaves_the_project_untouched() {
        let f = fixture();
        let before = project_state(&f.root);
        let out_dir = f.dir.path().join("salida");
        fs::create_dir(&out_dir).unwrap();

        for format in [
            ExportFormat::Markdown,
            ExportFormat::Html,
            ExportFormat::Docx,
            ExportFormat::Pdf,
        ] {
            let mut config = CompileConfig::defaults("Novela");
            config.format = format;
            let input = gather(&FsProjectRepo, &f.index, &f.root, config).unwrap();
            let preview = preview(&input);
            assert!(preview.html.contains("manuscrito"));
            let path = out_dir.join(format!("novela.{}", format.extension()));
            let result = export(&input, &path).unwrap();
            assert!(result.bytes > 0);
            assert_eq!(result.word_count, 7);
            assert_eq!(fs::metadata(&path).unwrap().len(), result.bytes);
        }

        let md = fs::read_to_string(out_dir.join("novela.md")).unwrap();
        assert!(md.contains("Érase una *vez* un «manuscrito»."), "{md}");
        assert_eq!(
            project_state(&f.root),
            before,
            "la compilación modificó el proyecto"
        );
    }

    #[test]
    fn preview_explains_the_plan() {
        let f = fixture();
        let mut config = CompileConfig::defaults("Novela");
        config.layouts[2].separator = Separator::BlankLine;
        let input = gather(&FsProjectRepo, &f.index, &f.root, config).unwrap();
        let preview = preview(&input);
        assert!(!preview.entries.is_empty());
        assert!(preview.entries.iter().all(|e| e.included));
        assert_eq!(preview.word_count, 7);
        assert!(preview.entries.iter().any(|e| e
            .heading
            .as_deref()
            .is_some_and(|h| h.starts_with("Capítulo 1"))));
    }

    #[test]
    fn refuses_outputs_inside_the_project_or_with_wrong_extension() {
        let f = fixture();
        let inside = f.root.join("binder").join("export.md");
        let err = validate_output_path(&f.root, &inside, ExportFormat::Markdown).unwrap_err();
        assert_eq!(err.kind(), "invalidOutputPath");

        let tree_json = f.root.join("binder").join("tree.json");
        assert!(validate_output_path(&f.root, &tree_json, ExportFormat::Markdown).is_err());

        let outside = f.dir.path().join("libro.txt");
        assert!(validate_output_path(&f.root, &outside, ExportFormat::Markdown).is_err());

        // Sin extensión: se añade, salvo que ya exista un archivo con ese nombre.
        let bare = f.dir.path().join("libro");
        assert_eq!(
            validate_output_path(&f.root, &bare, ExportFormat::Pdf).unwrap(),
            f.dir.path().join("libro.pdf")
        );
        fs::write(f.dir.path().join("libro.pdf"), b"x").unwrap();
        assert!(validate_output_path(&f.root, &bare, ExportFormat::Pdf).is_err());
        // Con extensión, sobrescribir lo decide el diálogo nativo.
        assert!(
            validate_output_path(&f.root, &f.dir.path().join("libro.pdf"), ExportFormat::Pdf)
                .is_ok()
        );

        let relative = Path::new("libro.md");
        assert!(validate_output_path(&f.root, relative, ExportFormat::Markdown).is_err());

        let missing_dir = f.dir.path().join("no-existe").join("libro.md");
        assert_eq!(
            validate_output_path(&f.root, &missing_dir, ExportFormat::Markdown)
                .unwrap_err()
                .kind(),
            "directoryNotFound"
        );

        let ok = f.dir.path().join("Libro.MD");
        assert!(validate_output_path(&f.root, &ok, ExportFormat::Markdown).is_ok());
    }

    #[test]
    fn invalid_configs_are_rejected_before_reading() {
        let f = fixture();
        let mut config = CompileConfig::defaults("Novela");
        config.assignments.scene = "nope".into();
        let err = gather(&FsProjectRepo, &f.index, &f.root, config).unwrap_err();
        assert_eq!(err.kind(), "invalidCompileConfig");

        let mut config = CompileConfig::defaults("Novela");
        config.scope = CompileScope::Folder {
            node_id: "no-existe".into(),
        };
        assert!(gather(&FsProjectRepo, &f.index, &f.root, config).is_err());
    }
}
