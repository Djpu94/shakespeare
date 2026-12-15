# Publicar una versión

La versión vive **solo en `package.json`**: `src-tauri/tauri.conf.json` la lee de ahí (`"version": "../package.json"`). El workflow `release.yml` se dispara con un tag `vX.Y.Z` y falla en segundos si el tag no coincide con esa versión.

## Release mínima (sin firmar)

Con `main` al día y el CI en verde:

```bash
git switch main && git pull
npm version 0.2.0 -m "chore(release): v%s"   # o: npm version patch | minor | major
git push --follow-tags
```

`npm version` actualiza `package.json` y `package-lock.json`, hace el commit y crea el tag `v0.2.0`. Con el push del tag:

1. GitHub Actions compila en paralelo Windows (`.msi`, `.exe`), macOS Apple Silicon e Intel (`.dmg`, `.app`) y Linux (`.deb`, `.AppImage`, `.rpm`). Tarda unos 15 minutos.
2. Los instaladores se adjuntan a un release **en borrador**: *Releases* → revisa las notas → **Publish release**.

Las versiones con guion (`0.2.0-beta.1`) se marcan como *prerelease*.

**Si falla un job:** *Re-run failed jobs* desde la pestaña Actions. Si hay que cambiar código, borra el tag y el borrador, corrige, y vuelve a etiquetar:

```bash
git push --delete origin v0.2.0 && git tag -d v0.2.0
```

### Qué verán los usuarios sin firma

| Sistema | Aviso | Cómo abrirla |
|---|---|---|
| Windows | SmartScreen: «Windows protegió su PC» | *Más información* → *Ejecutar de todas formas* |
| macOS | La app lleva firma *ad hoc*; Gatekeeper avisa de un desarrollador no identificado | Clic derecho → *Abrir*, o `xattr -dr com.apple.quarantine /Applications/skakespeare.app` |
| Linux | Ninguno | — |

## Firma (opcional)

Se activa sola en cuanto existan los secretos del repositorio (*Settings → Secrets and variables → Actions*). Si faltan, el workflow sigue funcionando y publica sin firmar.

### macOS: firma y notarización

Requiere una cuenta de Apple Developer (de pago) y un certificado **Developer ID Application**.

| Secreto | Valor |
|---|---|
| `APPLE_CERTIFICATE` | El `.p12` exportado desde Llaveros, en base64: `base64 -i certificado.p12 \| pbcopy` |
| `APPLE_CERTIFICATE_PASSWORD` | La contraseña con la que exportaste el `.p12` |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: Tu Nombre (TEAMID)` |
| `APPLE_ID` | Correo de la cuenta de Apple Developer (para notarizar) |
| `APPLE_PASSWORD` | Contraseña **específica de app**, creada en account.apple.com |
| `APPLE_TEAM_ID` | El Team ID de 10 caracteres |

Con los tres primeros, la app sale firmada. Con los seis, además sale notarizada y abre sin avisos. Guía oficial: <https://v2.tauri.app/distribute/sign/macos/>.

### Windows: firma de código

Hace falta un certificado de firma (OV/EV) o **Azure Artifact Signing**. Ambos se configuran en `bundle.windows` de `tauri.conf.json`: `certificateThumbprint`, o `signCommand` para firmar en la nube. Requiere ajustar el job de Windows. Guía oficial: <https://v2.tauri.app/distribute/sign/windows/>.

Sin firma, SmartScreen deja de avisar cuando el instalador acumula descargas, lo que suele bastar para un proyecto pequeño.

## Compilar instaladores en local

```bash
npm ci
npm run tauri build
```

Los instaladores quedan en `src-tauri/target/release/bundle/`. Solo se generan los del sistema en el que compilas. En Linux sin dependencias instaladas puedes usar Docker: `docker build --target artifacts --output type=local,dest=out .`
