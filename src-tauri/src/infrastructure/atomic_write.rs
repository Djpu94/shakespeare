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
    let tmp_path = dir.join(format!(
        ".{file_name}.{}{TMP_SUFFIX}",
        Uuid::new_v4().simple()
    ));

    let result: io::Result<()> = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file); // en Windows no se puede renombrar un archivo con handles abiertos
        rename_with_retry(&tmp_path, path)?;
        sync_dir(dir)
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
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
}
