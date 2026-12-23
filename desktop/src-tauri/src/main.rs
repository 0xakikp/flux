// FLUX desktop app.
//
// The UI (frontend/) is bundled into the app. The download engine (FLUX Engine) is the Node
// backend, shipped as a sidecar executable (built by desktop/scripts/build-sidecar.mjs).
// On launch we start the sidecar (or reuse an engine that is already running, e.g.
// one started from the CLI), wait until it answers its health check, and hand its URL to
// the UI through the `backend_url` command. The sidecar is stopped when the app exits.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent};

const DEFAULT_PORT: u16 = 3001;
const STARTUP_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Default)]
struct Backend {
    child: Mutex<Option<Child>>,
}

impl Backend {
    fn stop(&self) {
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

#[tauri::command]
async fn backend_url(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
        connect_backend(&app.state::<Backend>(), &log_dir)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Clone, Copy, PartialEq)]
enum EngineStatus {
    Ready,
    Legacy,
    Occupied,
    Free,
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
    let Some(health) = get_json(stream, "/api/v1/health") else {
        return EngineStatus::Occupied;
    };
    if health["status"] != "ok" {
        return EngineStatus::Occupied;
    }
    // Engines report "kelex" until extensions installed before the FLUX rename have updated.
    if health["service"] == "flux" || health["service"] == "kelex" {
        return EngineStatus::Ready;
    }
    // 2.0 didn't identify itself in /health. Confirm its config API
    // before connecting the UI to a service with this generic version string.
    if health.get("service").is_none() && health["version"] == "2.0.0" {
        if let Some(config) = connect()
            .ok()
            .and_then(|s| get_json(s, "/api/v1/system/config"))
        {
            if config["downloadDir"].is_string() && config.get("defaultBrowser").is_some() {
                return EngineStatus::Legacy;
            }
        }
    }
    EngineStatus::Occupied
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

fn pipe_to_log<R: Read + Send + 'static>(reader: R, log: Arc<Mutex<File>>) {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines().map_while(Result::ok) {
            let _ = writeln!(log.lock().unwrap(), "{line}");
        }
    });
}

fn connect_backend(backend: &Backend, log_dir: &Path) -> Result<String, String> {
    // Serialize boot and reconnect attempts from this window.
    let mut owned = backend.child.lock().unwrap();
    let port = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse::<u16>().ok())
        .filter(|p| *p > 0 && *p < u16::MAX)
        .unwrap_or(DEFAULT_PORT);
    let ports = [port, port + 1];
    let statuses = ports.map(engine_status);
    for wanted in [EngineStatus::Ready, EngineStatus::Legacy] {
        if let Some(index) = statuses.iter().position(|s| *s == wanted) {
            return Ok(format!("http://127.0.0.1:{}", ports[index]));
        }
    }

    if let Some(child) = owned.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Err(
                "FLUX Engine is running but has not answered yet. Try again in a moment.".into(),
            );
        }
        *owned = None;
    }
    let port = statuses
        .iter()
        .position(|s| *s == EngineStatus::Free)
        .map(|i| ports[i])
        .ok_or_else(|| {
            format!(
                "Ports {} and {} are in use. FLUX could not find an available port.",
                ports[0], ports[1]
            )
        })?;
    fs::create_dir_all(log_dir).map_err(|e| e.to_string())?;
    let log_file = log_dir.join("engine.log");

    let mut child = {
        let path = sidecar_path()?;
        let log = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_file)
            .map_err(|e| format!("cannot open {}: {e}", log_file.display()))?;
        let log = Arc::new(Mutex::new(log));

        let mut cmd = Command::new(&path);
        cmd.env("PORT", port.to_string())
            .env("NODE_ENV", "production")
            .env("PATH", engine_path())
            .env("HOST", "127.0.0.1")
            .env("FLUX_DESKTOP_PIPE", "1")
            .stdin(Stdio::piped())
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
    result.map(|_| ()).map_err(|err| err.to_string())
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

#[tauri::command]
fn reveal_download(app: tauri::AppHandle, path: Option<PathBuf>) -> Result<(), String> {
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
    show_in_folder(&target)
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
    let app = tauri::Builder::default()
        .manage(Backend::default())
        .invoke_handler(tauri::generate_handler![
            backend_url,
            reveal_download,
            show_extension
        ])
        .build(tauri::generate_context!())
        .expect("error while building FLUX");

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Ready = event {
            set_dock_icon();
        }
        if let RunEvent::Exit = event {
            app.state::<Backend>().stop();
        }
    });
}
