//! Escritura atómica: el archivo destino contiene siempre la versión anterior
//! completa o la nueva completa, nunca una mezcla, aunque se corte la luz a mitad.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::thread;
use std::time::Duration;

use uuid::Uuid;

/// Sufijo de los temporales; el repositorio los ignora al recorrer el proyecto.
pub const TMP_SUFFIX: &str = ".tmp";

const RENAME_ATTEMPTS: u32 = 5;

/// 1. escribe en un temporal oculto del mismo directorio (mismo volumen => `rename` atómico),
/// 2. `sync_all` para que los datos lleguen al disco,
/// 3. `rename` sobre el destino (reemplaza si existe),
/// 4. en Unix, `fsync` del directorio para que el `rename` también sea duradero.
///
/// Si algo falla se borra el temporal y el destino queda intacto.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let (dir, tmp_path) = temp_path_for(path)?;

    let result: io::Result<()> = (|| {
        // `write_new` cierra el archivo al volver: en Windows no se puede
        // renombrar un archivo con handles abiertos.
        write_new(&tmp_path, bytes)?;
        rename_with_retry(&tmp_path, path)?;
        sync_dir(dir)
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

/// Crea `path` con `bytes` **solo si no existe** y lo deja de solo lectura.
/// Nunca sobrescribe: un archivo creado así es inmutable para la app.
///
/// 1. escribe y sincroniza un temporal en el mismo directorio,
/// 2. lo publica con `hard_link`, que falla con `AlreadyExists` si el destino
///    existe (a diferencia de `rename`, que reemplaza): el destino aparece
///    completo o no aparece,
/// 3. borra el temporal y marca el destino como solo lectura.
///
/// En sistemas de archivos sin enlaces duros (FAT/exFAT) se recurre a
/// `create_new`, que tampoco sobrescribe; ahí un corte de luz podría dejar el
/// archivo a medias, lo que detecta el hash que guarda quien llama.
pub fn write_immutable(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let (dir, tmp_path) = temp_path_for(path)?;
    if path.exists() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "el archivo inmutable ya existe",
        ));
    }

    let published: io::Result<()> = (|| {
        write_new(&tmp_path, bytes)?;
        match fs::hard_link(&tmp_path, path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => Err(err),
            Err(_) => write_new(path, bytes),
        }
    })();
    let _ = fs::remove_file(&tmp_path);
    published?;

    let mut permissions = fs::metadata(path)?.permissions();
    permissions.set_readonly(true);
    fs::set_permissions(path, permissions)?;
    sync_dir(dir)
}

/// Crea un archivo nuevo (falla si existe), escribe y sincroniza.
fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn temp_path_for(path: &Path) -> io::Result<(&Path, std::path::PathBuf)> {
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                "la ruta no tiene directorio padre",
            )
        })?;
    let file_name = path
        .file_name()
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                "la ruta no tiene nombre de archivo",
            )
        })?
        .to_string_lossy();
    let tmp = dir.join(format!(
        ".{file_name}.{}{TMP_SUFFIX}",
        Uuid::new_v4().simple()
    ));
    Ok((dir, tmp))
}

/// En Windows el antivirus o el indexador pueden retener el destino unos
/// milisegundos (`PermissionDenied`); se reintenta brevemente antes de fallar.
fn rename_with_retry(from: &Path, to: &Path) -> io::Result<()> {
    let mut attempt = 1;
    loop {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(err)
                if cfg!(windows)
                    && err.kind() == io::ErrorKind::PermissionDenied
                    && attempt < RENAME_ATTEMPTS =>
            {
                thread::sleep(Duration::from_millis(20 * u64::from(attempt)));
                attempt += 1;
            }
            Err(err) => return Err(err),
        }
    }
}

#[cfg(unix)]
fn sync_dir(dir: &Path) -> io::Result<()> {
    fs::File::open(dir)?.sync_all()
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) -> io::Result<()> {
    // NTFS no permite abrir directorios con `File::open`; `MoveFileExW` (que usa
    // `fs::rename`) ya es duradero tras el `sync_all` del contenido.
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_replaces_without_leaving_temporaries() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("tree.json");

        write_atomic(&target, b"v1").unwrap();
        write_atomic(&target, b"version 2").unwrap();

        assert_eq!(fs::read(&target).unwrap(), b"version 2");
        let leftovers = fs::read_dir(dir.path())
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .ends_with(TMP_SUFFIX)
            })
            .count();
        assert_eq!(leftovers, 0);
    }

    #[test]
    fn fails_cleanly_when_directory_is_missing() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("no-existe").join("a.json");
        assert!(write_atomic(&target, b"x").is_err());
        assert!(!target.exists());
    }

    #[test]
    fn immutable_files_are_created_once_and_read_only() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("blob.md");

        write_immutable(&target, b"original").unwrap();
        let err = write_immutable(&target, b"otro").unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::AlreadyExists);

        assert_eq!(fs::read(&target).unwrap(), b"original");
        assert!(fs::metadata(&target).unwrap().permissions().readonly());
        let leftovers = fs::read_dir(dir.path()).unwrap().count();
        assert_eq!(leftovers, 1, "no quedan temporales");
    }

    fn temporaries_in(dir: &Path) -> Vec<String> {
        fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| name.ends_with(TMP_SUFFIX))
            .collect()
    }

    /// En Windows el sistema puede negar el acceso un instante mientras otro
    /// proceso reemplaza el archivo; no es corrupción.
    fn is_transient(err: &io::Error) -> bool {
        cfg!(windows)
            && matches!(
                err.kind(),
                io::ErrorKind::PermissionDenied | io::ErrorKind::NotFound
            )
    }

    /// Varios escritores reemplazan el mismo archivo mientras un lector lo lee
    /// sin parar: cada lectura ve una versión completa (todos los bytes iguales
    /// y la longitud entera), nunca una mezcla ni un archivo truncado.
    #[test]
    fn concurrent_writers_never_expose_partial_or_mixed_content() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;

        const SIZE: usize = 256 * 1024;
        const WRITERS: u8 = 4;
        const ROUNDS: usize = 15;

        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("tree.json");
        write_atomic(&target, &vec![b'0'; SIZE]).unwrap();

        let stop = Arc::new(AtomicBool::new(false));
        let reader = {
            let (stop, target) = (Arc::clone(&stop), target.clone());
            thread::spawn(move || {
                let mut complete_reads = 0;
                while !stop.load(Ordering::Relaxed) {
                    match fs::read(&target) {
                        Ok(bytes) => {
                            assert_eq!(bytes.len(), SIZE, "lectura truncada");
                            assert!(bytes.iter().all(|b| *b == bytes[0]), "versiones mezcladas");
                            complete_reads += 1;
                        }
                        Err(err) if is_transient(&err) => {}
                        Err(err) => panic!("lectura fallida: {err}"),
                    }
                }
                complete_reads
            })
        };

        let writers: Vec<_> = (0..WRITERS)
            .map(|w| {
                let target = target.clone();
                thread::spawn(move || {
                    let payload = vec![b'a' + w; SIZE];
                    let mut written = 0;
                    for _ in 0..ROUNDS {
                        match write_atomic(&target, &payload) {
                            Ok(()) => written += 1,
                            Err(err) if is_transient(&err) => {}
                            Err(err) => panic!("escritura fallida: {err}"),
                        }
                    }
                    written
                })
            })
            .collect();
        let written: usize = writers.into_iter().map(|h| h.join().unwrap()).sum();
        stop.store(true, Ordering::Relaxed);
        let reads = reader.join().unwrap();

        assert!(written > 0, "ninguna escritura terminó");
        assert!(reads > 0, "el lector no llegó a leer");
        let last = fs::read(&target).unwrap();
        assert_eq!(last.len(), SIZE);
        assert!((b'a'..b'a' + WRITERS).contains(&last[0]));
        assert!(last.iter().all(|b| *b == last[0]));
        assert_eq!(temporaries_in(dir.path()), Vec::<String>::new());
    }

    /// Si el reemplazo falla (aquí el destino es un directorio) el destino
    /// queda como estaba y el temporal se borra.
    #[test]
    fn failed_replace_keeps_target_and_removes_temporary() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("ocupado");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("dentro.txt"), b"intacto").unwrap();

        assert!(write_atomic(&target, b"nuevo").is_err());

        assert!(target.is_dir());
        assert_eq!(fs::read(target.join("dentro.txt")).unwrap(), b"intacto");
        assert_eq!(temporaries_in(dir.path()), Vec::<String>::new());
    }

    #[test]
    fn round_trips_empty_large_and_unicode_payloads() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("capítulo ñ 🌊.md");

        write_atomic(&target, b"").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"");

        let text = "---\nid: x\n---\r\n\r\nÁrbol, «niño» y 🌊.\r\n".repeat(2000);
        write_atomic(&target, text.as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), text);

        let big: Vec<u8> = (0..4 * 1024 * 1024).map(|i| (i % 251) as u8).collect();
        write_atomic(&target, &big).unwrap();
        assert_eq!(fs::read(&target).unwrap(), big);
        assert_eq!(temporaries_in(dir.path()), Vec::<String>::new());
    }

    #[test]
    fn rejects_paths_without_directory_or_file_name() {
        for path in [Path::new("suelto.json"), Path::new("/")] {
            let err = write_atomic(path, b"x").unwrap_err();
            assert_eq!(err.kind(), io::ErrorKind::InvalidInput, "{path:?}");
        }
    }

    #[test]
    fn temporaries_are_hidden_siblings_of_the_target() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("tree.json");
        let (parent, tmp) = temp_path_for(&target).unwrap();
        assert_eq!(parent, dir.path(), "mismo directorio => mismo volumen");
        let name = tmp.file_name().unwrap().to_string_lossy();
        assert!(name.starts_with(".tree.json.") && name.ends_with(TMP_SUFFIX));
        assert_ne!(tmp, temp_path_for(&target).unwrap().1, "nombres únicos");
    }
}
