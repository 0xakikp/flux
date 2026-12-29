// FLUX desktop app.
//
// The UI (frontend/) is bundled into the app. The download engine (FLUX Engine) is the Node
// backend, shipped as a sidecar executable (built by desktop/scripts/build-sidecar.mjs).
// On launch we start the sidecar (or reuse an engine that is already running, e.g.
// one started from the CLI), wait until it proves it is our engine, and hand its URL and token
// to the UI through the `engine_connection` command. The sidecar is stopped when the app exits.
//
// The engine requires a token on every request (backend/src/utils/auth.ts). It keeps it in
// ~/.flux/engine-token, owner-only. Before using an engine we ask it to answer a random
// challenge with an HMAC of that token bound to its port, so another program listening on
// 3001 cannot pose as FLUX and collect what the UI sends.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};
use tauri::{Manager, RunEvent};

#[cfg(debug_assertions)]
mod dev_profile;
mod engine_log;
mod menu;
mod updates;
// Site logins in the Keychain (docs/design/CREDENTIAL_STORE.md). Off unless built with
// `--features keychain`; compiled for tests either way.
#[cfg(all(unix, any(test, feature = "keychain")))]
mod vault;

const DEFAULT_PORT: u16 = 3001;
/// The engine's exit status when its data folder is in use by another engine (engine-lock.ts).
const LOCKED_EXIT: i32 = 75;
const STARTUP_TIMEOUT: Duration = Duration::from_secs(30);

/// Set once FLUX is quitting, so the window closes for good instead of hiding.
#[derive(Default)]
struct Quitting(AtomicBool);

#[derive(Default)]
struct Backend {
    child: Mutex<Option<Child>>,
    /// The engine's channel to the Keychain; its folder is removed when this is dropped.
    #[cfg(all(target_os = "macos", feature = "keychain"))]
    vault: Mutex<Option<vault::Vault>>,
}

impl Backend {
    fn stop(&self) {
        // Taken first, so the vault's folder goes however this returns.
        #[cfg(all(target_os = "macos", feature = "keychain"))]
        let _vault = self.vault.lock().unwrap().take();
        let Some(mut child) = self.child.lock().unwrap().take() else {
            return;
        };
        // The engine watches this pipe. The OS also closes it if the desktop
        // process is terminated before RunEvent::Exit can run.
        drop(child.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Installs the update the last check found, once its signature checks out, and starts the new
/// version. The engine is stopped first, so nothing replaces it while it runs.
#[tauri::command]
async fn install_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, updates::Pending>,
    version: String,
    proxy: Option<String>,
) -> Result<(), String> {
    let (update, bytes) = updates::fetch_verified(&pending, &version, proxy.as_deref()).await?;
    app.state::<Backend>().stop();
    if let Err(error) = updates::install(update, bytes) {
        let recovery = engine_connection(app.clone()).await;
        return Err(match recovery {
            Ok(_) => error,
            Err(recovery) => format!("{error} FLUX could not restart its engine. {recovery}"),
        });
    }
    // Windows has exited into its installer by now; macOS and Linux start the new copy.
    app.state::<Quitting>().0.store(true, Ordering::SeqCst);
    app.restart()
}

#[tauri::command]
async fn engine_connection(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
        let url = connect_backend(&app.state::<Backend>(), &log_dir)?;
        let token = engine_token().ok_or("The FLUX Engine token is missing.")?;
        Ok(serde_json::json!({ "url": url, "token": token }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum EngineStatus {
    Ready,
    /// A FLUX or Kelex engine from before token authentication.
    Outdated,
    Occupied,
    Free,
}

/// ~/.flux/engine-token, or ~/.kelex/engine-token for installations from before the rename.
/// Mirrors the engine's toolsHome().
fn token_path() -> Option<PathBuf> {
    let home = PathBuf::from(std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"))?);
    let current = home.join(".flux");
    let legacy = home.join(".kelex");
    let dir = if !current.exists() && legacy.exists() {
        legacy
    } else {
        current
    };
    Some(dir.join("engine-token"))
}

fn engine_token() -> Option<String> {
    for name in ["FLUX_TOKEN", "KELEX_TOKEN"] {
        if let Some(token) = std::env::var(name).ok().filter(|t| !t.is_empty()) {
            return Some(token);
        }
    }
    let token = fs::read_to_string(token_path()?).ok()?.trim().to_string();
    (!token.is_empty()).then_some(token)
}

fn hmac_sha256(key: &[u8], message: &[u8]) -> Vec<u8> {
    let mut block = [0u8; 64];
    if key.len() > 64 {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let pad = |byte: u8| block.map(|b| b ^ byte);
    let inner = Sha256::new()
        .chain_update(pad(0x36))
        .chain_update(message)
        .finalize();
    Sha256::new()
        .chain_update(pad(0x5c))
        .chain_update(inner)
        .finalize()
        .to_vec()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The proof an engine holding `token` gives for `challenge` when reached on `port`.
fn expected_proof(token: &str, port: u16, challenge: &str) -> String {
    let key = Sha256::digest(token.as_bytes());
    hex(&hmac_sha256(
        &key,
        format!("flux-proof:{port}:{challenge}").as_bytes(),
    ))
}

fn get_json(mut stream: TcpStream, path: &str) -> Option<serde_json::Value> {
    stream
        .set_read_timeout(Some(Duration::from_millis(800)))
        .ok()?;
    stream
        .set_write_timeout(Some(Duration::from_millis(800)))
        .ok()?;
    write!(
        stream,
        "GET {path} HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n"
    )
    .ok()?;
    let mut response = String::new();
    stream.take(16 * 1024).read_to_string(&mut response).ok()?;
    let (headers, body) = response.split_once("\r\n\r\n")?;
    if headers.split_ascii_whitespace().nth(1)? != "200" {
        return None;
    }
    serde_json::from_str(body).ok()
}

fn engine_status(port: u16) -> EngineStatus {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let connect = || TcpStream::connect_timeout(&addr, Duration::from_millis(300));
    let stream = match connect() {
        Ok(stream) => stream,
        Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => return EngineStatus::Free,
        Err(_) => return EngineStatus::Occupied,
    };
    let mut nonce = [0u8; 16];
    if getrandom::fill(&mut nonce).is_err() {
        return EngineStatus::Occupied;
    }
    let challenge = hex(&nonce);
    let Some(health) = get_json(stream, &format!("/api/v1/health?challenge={challenge}")) else {
        return EngineStatus::Occupied;
    };
    // Engines report "kelex" until extensions installed before the FLUX rename have updated.
    let ours =
        health["status"] == "ok" && (health["service"] == "flux" || health["service"] == "kelex");
    if !ours {
        return EngineStatus::Occupied;
    }
    if health["auth"] != "token" {
        return EngineStatus::Outdated;
    }
    match (engine_token(), health["proof"].as_str()) {
        (Some(token), Some(proof)) if proof == expected_proof(&token, port, &challenge) => {
            EngineStatus::Ready
        }
        // Something answers like FLUX but cannot prove it holds this account's token.
        _ => EngineStatus::Occupied,
    }
}

fn sidecar_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("cannot locate app directory")?;
    Ok(dir.join(format!("flux-engine{}", std::env::consts::EXE_SUFFIX)))
}

/// GUI apps (especially on macOS) start with a minimal PATH; make sure the tools the engine
/// shells out to (yt-dlp, aria2c, ffmpeg, tor) can be found.
fn engine_path() -> String {
    let current = std::env::var("PATH").unwrap_or_default();
    if cfg!(windows) {
        return current;
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let extra = [
        "/opt/homebrew/bin".to_string(),
        "/usr/local/bin".to_string(),
        format!("{home}/.local/bin"),
        format!("{home}/.flux/bin"),
        // Tools updated by versions before the FLUX rename.
        format!("{home}/.kelex/bin"),
    ];
    let mut parts: Vec<String> = extra.into_iter().collect();
    parts.extend(
        current
            .split(':')
            .filter(|p| !p.is_empty())
            .map(String::from),
    );
    parts.dedup();
    parts.join(":")
}

fn pipe_to_log<R: Read + Send + 'static>(reader: R, log: Arc<Mutex<engine_log::EngineLog>>) {
    thread::spawn(move || {
        // Bytes, not lines of text: a line that is not UTF-8 must not end the reading, or the
        // engine's output would stop reaching the log.
        let mut reader = BufReader::new(reader);
        let mut line = Vec::new();
        while matches!(reader.read_until(b'\n', &mut line), Ok(n) if n > 0) {
            let text = String::from_utf8_lossy(&line);
            let _ = log
                .lock()
                .unwrap()
                .write_line(text.trim_end_matches(['\r', '\n']));
            line.clear();
        }
    });
}

/// The engine's port: FLUX_PORT, then PORT, as the engine itself reads them, else 3001.
fn engine_port(var: impl Fn(&str) -> Option<String>) -> u16 {
    ["FLUX_PORT", "PORT"]
        .iter()
        .find_map(|name| var(name).and_then(|p| p.parse::<u16>().ok()))
        .filter(|p| *p > 0 && *p < u16::MAX)
        .unwrap_or(DEFAULT_PORT)
}

/// Where to start an engine when neither port has a ready one. An older engine on either port
/// is refused first: it would share the download folder with a new one on the other port.
fn choose_port(ports: [u16; 2], statuses: [EngineStatus; 2]) -> Result<u16, String> {
    if statuses.contains(&EngineStatus::Outdated) {
        return Err(
            "An older FLUX Engine is running. Quit it (flx server stop), then open FLUX again."
                .into(),
        );
    }
    statuses
        .iter()
        .position(|s| *s == EngineStatus::Free)
        .map(|i| ports[i])
        .ok_or_else(|| {
            format!(
                "Ports {} and {} are in use by other programs. FLUX could not start its engine.",
                ports[0], ports[1]
            )
        })
}

fn connect_backend(backend: &Backend, log_dir: &Path) -> Result<String, String> {
    // Serialize boot and reconnect attempts from this window.
    let mut owned = backend.child.lock().unwrap();
    let port = engine_port(|name| std::env::var(name).ok());
    let ports = [port, port + 1];
    let statuses = ports.map(engine_status);
    if let Some(index) = statuses.iter().position(|s| *s == EngineStatus::Ready) {
        return Ok(format!("http://127.0.0.1:{}", ports[index]));
    }

    if let Some(child) = owned.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Err(
                "FLUX Engine is running but has not answered yet. Try again in a moment.".into(),
            );
        }
        *owned = None;
    }
    let port = choose_port(ports, statuses)?;
    // Owner-only, rotated and redacted (engine_log.rs).
    let log = engine_log::EngineLog::open(log_dir)
        .map_err(|e| format!("cannot open the engine log in {}: {e}", log_dir.display()))?;
    let log_file = log.path().to_path_buf();

    let mut child = {
        let path = sidecar_path()?;
        let log = Arc::new(Mutex::new(log));

        let mut cmd = Command::new(&path);
        // The engine reads FLUX_PORT before PORT: both name the port the app then waits on.
        cmd.env("PORT", port.to_string())
            .env("FLUX_PORT", port.to_string())
            .env("NODE_ENV", "production")
            .env("PATH", engine_path())
            .env("HOST", "127.0.0.1")
            .env("FLUX_DESKTOP_PIPE", "1");
        // The engine moves logins into the Keychain and keeps them there. FLUX_CREDENTIAL_STORE=file
        // when opening the app moves them back into the file.
        #[cfg(all(target_os = "macos", feature = "keychain"))]
        let (channel, listener) =
            vault::Vault::create().map_err(|e| format!("cannot open the login channel: {e}"))?;
        #[cfg(all(target_os = "macos", feature = "keychain"))]
        cmd.env(
            "FLUX_CREDENTIAL_STORE",
            std::env::var("FLUX_CREDENTIAL_STORE").unwrap_or_else(|_| "keychain".into()),
        )
        .env("FLUX_VAULT_SOCKET", &channel.socket);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("cannot start engine at {}: {e}", path.display()))?;
        #[cfg(all(target_os = "macos", feature = "keychain"))]
        {
            vault::Vault::serve(listener, child.id(), Arc::new(vault::KeychainSecrets));
            *backend.vault.lock().unwrap() = Some(channel);
        }
        if let Some(out) = child.stdout.take() {
            pipe_to_log(out, log.clone());
        }
        if let Some(err) = child.stderr.take() {
            pipe_to_log(err, log);
        }
        child
    };
    let deadline = Instant::now() + STARTUP_TIMEOUT;
    while Instant::now() < deadline {
        if engine_status(port) == EngineStatus::Ready {
            *owned = Some(child);
            return Ok(format!("http://127.0.0.1:{port}"));
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            // backend/src/utils/engine-lock.ts: another engine uses the same download folder.
            if status.code() == Some(LOCKED_EXIT) {
                return Err("Another FLUX Engine is already using your downloads folder. Quit it (flx server stop), then open FLUX again.".into());
            }
            return Err(format!(
                "The engine exited ({status}). See {}",
                log_file.display()
            ));
        }
        thread::sleep(Duration::from_millis(200));
    }
    *owned = Some(child);
    Err(format!(
        "The engine did not answer within {}s. See {}",
        STARTUP_TIMEOUT.as_secs(),
        log_file.display()
    ))
}

/// Waits for a helper program in the background, so it does not linger as a zombie.
fn reap(mut child: Child) {
    thread::spawn(move || child.wait());
}

fn show_in_folder(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg("-R").arg(path).spawn();
    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe")
        .arg(format!("/select,{}", path.display()))
        .spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open")
        .arg(if path.is_dir() {
            path
        } else {
            path.parent().unwrap_or(path)
        })
        .spawn();
    result.map(reap).map_err(|err| err.to_string())
}

/// Opens a file with its default app, or a folder in the file manager.
fn open_path(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(path).spawn();
    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe").arg(path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(path).spawn();
    result.map(reap).map_err(|err| err.to_string())
}

/// Programs, scripts, installers and shortcuts. FLUX shows these in their folder instead of
/// opening them, so nothing in FLUX runs a file that came from the internet. The interface hides
/// "Open" for the same list (frontend/src/openable.ts; a test keeps the two equal).
const PROGRAM_TYPES: &[&str] = &[
    "action",
    "afploc",
    "app",
    "appimage",
    "applescript",
    "application",
    "appref-ms",
    "appx",
    "appxbundle",
    "bash",
    "bat",
    "cmd",
    "com",
    "command",
    "cpl",
    "csh",
    "deb",
    "desktop",
    "dmg",
    "exe",
    "fileloc",
    "fish",
    "flatpakref",
    "ftploc",
    "gadget",
    "hta",
    "inetloc",
    "inf",
    "jar",
    "jnlp",
    "js",
    "jse",
    "kext",
    "ksh",
    "lnk",
    "mobileconfig",
    "mpkg",
    "msc",
    "msi",
    "msix",
    "msixbundle",
    "osax",
    "pif",
    "pkg",
    "pl",
    "plugin",
    "prefpane",
    "ps1",
    "psm1",
    "py",
    "pyw",
    "rb",
    "reg",
    "rpm",
    "run",
    "saver",
    "scpt",
    "scptd",
    "scr",
    "sh",
    "shortcut",
    "snap",
    "tcsh",
    "terminal",
    "tool",
    "url",
    "vbe",
    "vbs",
    "vncloc",
    "webloc",
    "workflow",
    "wsf",
    "wsh",
    "zsh",
];

fn is_program(path: &Path) -> bool {
    let named = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| PROGRAM_TYPES.contains(&e.to_ascii_lowercase().as_str()));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // An executable file without a telling name, such as one unpacked from an archive.
        let runnable =
            fs::metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0);
        named || runnable
    }
    #[cfg(not(unix))]
    named
}

/// Mirrors the engine's downloadRoot(): FLUX_DOWNLOAD_DIR, DOWNLOAD_DIR, an existing
/// ~/kelex-downloads from before the FLUX rename, else ~/flux-downloads.
fn download_root(home: &Path) -> PathBuf {
    for name in ["FLUX_DOWNLOAD_DIR", "DOWNLOAD_DIR"] {
        if let Some(dir) = std::env::var_os(name).filter(|d| !d.is_empty()) {
            return PathBuf::from(dir);
        }
    }
    let current = home.join("flux-downloads");
    let legacy = home.join("kelex-downloads");
    if legacy.exists() && !current.exists() {
        legacy
    } else {
        current
    }
}

/// `path`, or the download folder itself, with links resolved, if it lies in the download folder.
fn confined(app: &tauri::AppHandle, path: Option<PathBuf>) -> Result<PathBuf, String> {
    let root = download_root(&app.path().home_dir().map_err(|e| e.to_string())?)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let target = path
        .unwrap_or_else(|| root.clone())
        .canonicalize()
        .map_err(|_| "The saved file is no longer in the download folder.")?;
    if !target.starts_with(root) {
        return Err("File is outside the download folder.".into());
    }
    Ok(target)
}

#[tauri::command]
fn reveal_download(app: tauri::AppHandle, path: Option<PathBuf>) -> Result<(), String> {
    show_in_folder(&confined(&app, path)?)
}

#[tauri::command]
fn open_download(app: tauri::AppHandle, path: PathBuf) -> Result<(), String> {
    let target = confined(&app, Some(path))?;
    if is_program(&target) {
        return Err("FLUX does not open programs, scripts or installers. Show it in its folder and open it yourself if you trust it.".into());
    }
    open_path(&target)
}

#[tauri::command]
fn show_extension(app: tauri::AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("extension");
    if dir.join("manifest.json").is_file() {
        return show_in_folder(&dir);
    }
    #[cfg(debug_assertions)]
    {
        let checkout = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../extension");
        if checkout.join("manifest.json").is_file() {
            return show_in_folder(&checkout);
        }
    }
    Err("The browser extension folder is missing from this installation.".into())
}

#[cfg(target_os = "macos")]
fn set_dock_icon() {
    use objc2::{AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    if let Some(main_thread) = MainThreadMarker::new() {
        let data = NSData::with_bytes(include_bytes!("../icons/icon.icns"));
        if let Some(icon) = NSImage::initWithData(NSImage::alloc(), &data) {
            // Supplying the image directly preserves its padding in the running Dock tile.
            unsafe {
                NSApplication::sharedApplication(main_thread).setApplicationIconImage(Some(&icon))
            };
        }
    }
}

fn main() {
    // Debug builds run on a development profile of their own (dev_profile.rs), never on the
    // owner's data, token, engine or WebView storage.
    #[cfg(debug_assertions)]
    let dev = dev_profile::isolate().unwrap_or_else(|err| {
        eprintln!("FLUX debug build: {err}");
        std::process::exit(1);
    });
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    #[cfg(debug_assertions)]
    for window in &mut context.config_mut().app.windows {
        window.profile_identifier = Some(dev.webview_profile);
    }

    let builder = tauri::Builder::default().manage(Backend::default());
    // Only a build that carries the release key takes updates (updates.rs); without it the
    // plugin is not registered and the interface shows no update controls.
    let builder = if updates::configured(context.config()) {
        builder.plugin(tauri_plugin_updater::Builder::new().build())
    } else {
        builder
    };
    #[cfg(target_os = "macos")]
    let builder = builder.menu(|handle| {
        let (bar, items) = menu::build(handle)?;
        handle.manage(items);
        Ok(bar)
    });
    #[cfg(not(target_os = "macos"))]
    let builder = builder.manage(menu::MenuItems::default());
    let app = builder
        .manage(Quitting::default())
        .manage(updates::Pending::default())
        .on_menu_event(menu::on_event)
        // macOS: closing the window (its button, ⌘W) hides it and FLUX keeps transferring, as Mac
        // apps do; the Dock icon brings it back, and Quit (⌘Q) stops the engine.
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !window.state::<Quitting>().0.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            engine_connection,
            reveal_download,
            open_download,
            show_extension,
            menu::menu_state,
            menu::open_repository,
            updates::update_support,
            updates::check_update,
            install_update
        ])
        .build(context)
        .expect("error while building FLUX");

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Ready = event {
            set_dock_icon();
        }
        // The person chose the Dock icon (or opened FLUX again): show the window it hid.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
        if let RunEvent::ExitRequested { .. } = event {
            app.state::<Quitting>().0.store(true, Ordering::SeqCst);
        }
        if let RunEvent::Exit = event {
            app.state::<Backend>().stop();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    // The widely published HMAC-SHA256 example, and a proof computed with the engine's Node code.
    #[test]
    fn proof_matches_the_engine() {
        assert_eq!(
            hex(&hmac_sha256(
                b"key",
                b"The quick brown fox jumps over the lazy dog"
            )),
            "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"
        );
        assert_eq!(
            expected_proof(&"a".repeat(64), 3001, "00112233445566778899aabbccddeeff"),
            "83c983ba5d2c0601e13f5b399f80aead750275b8e1f19dee6f5ea206ab8fc761"
        );
    }

    #[test]
    fn the_port_comes_from_flux_port_then_port() {
        let vars = |pairs: &'static [(&'static str, &'static str)]| {
            move |name: &str| {
                pairs
                    .iter()
                    .find(|(k, _)| *k == name)
                    .map(|(_, v)| v.to_string())
            }
        };
        assert_eq!(engine_port(vars(&[])), 3001);
        assert_eq!(engine_port(vars(&[("PORT", "3412")])), 3412);
        assert_eq!(
            engine_port(vars(&[("FLUX_PORT", "3411"), ("PORT", "3412")])),
            3411
        );
        assert_eq!(
            engine_port(vars(&[("FLUX_PORT", "x"), ("PORT", "3412")])),
            3412
        );
        assert_eq!(engine_port(vars(&[("FLUX_PORT", "0")])), 3001);
    }

    #[test]
    fn an_older_engine_on_either_port_is_refused_before_a_free_one_is_used() {
        use EngineStatus::*;
        assert_eq!(choose_port([3001, 3002], [Free, Free]), Ok(3001));
        assert_eq!(choose_port([3001, 3002], [Occupied, Free]), Ok(3002));
        for statuses in [[Outdated, Free], [Free, Outdated], [Outdated, Occupied]] {
            let refused = choose_port([3001, 3002], statuses).unwrap_err();
            assert!(refused.contains("older FLUX Engine"), "{statuses:?}");
        }
        assert!(choose_port([3001, 3002], [Occupied, Occupied])
            .unwrap_err()
            .contains("in use by other programs"));
    }

    #[test]
    fn programs_are_not_opened() {
        let dir = std::env::temp_dir().join(format!("flux-open-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for name in [
            "Setup.EXE",
            "install.sh",
            "Thing.app",
            "run.command",
            "a.tar.gz.pkg",
        ] {
            assert!(is_program(&dir.join(name)), "{name}");
        }
        for name in [
            "movie.mkv",
            "paper.pdf",
            "archive.tar.gz",
            ".profile",
            "README",
        ] {
            assert!(!is_program(&dir.join(name)), "{name}");
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let tool = dir.join("unpacked-tool");
            fs::write(&tool, b"#!/bin/sh\n").unwrap();
            fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();
            assert!(is_program(&tool));
            fs::set_permissions(&tool, fs::Permissions::from_mode(0o644)).unwrap();
            assert!(!is_program(&tool));
        }
        fs::remove_dir_all(&dir).unwrap();
    }
}
