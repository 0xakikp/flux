// Kelex desktop app.
//
// The UI (frontend/) is bundled into the app. The download engine is the existing Node
// backend, shipped as a sidecar executable (built by desktop/scripts/build-sidecar.mjs).
// On launch we start the sidecar (or reuse a Kelex backend that is already running, e.g.
// one started from the CLI), wait until it answers its health check, and hand its URL to
// the UI through the `backend_url` command. The sidecar is stopped when the app exits.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent};

const DEFAULT_PORT: u16 = 3001;
const STARTUP_TIMEOUT: Duration = Duration::from_secs(30);

struct Backend {
    url: Mutex<Option<Result<String, String>>>,
    ready: Condvar,
    child: Mutex<Option<Child>>,
}

impl Backend {
    fn new() -> Self {
        Self { url: Mutex::new(None), ready: Condvar::new(), child: Mutex::new(None) }
    }

    fn resolve(&self, result: Result<String, String>) {
        let mut url = self.url.lock().unwrap();
        if url.is_none() {
            *url = Some(result);
            self.ready.notify_all();
        }
    }

    fn wait(&self) -> Result<String, String> {
        let guard = self.url.lock().unwrap();
        let (guard, _) = self
            .ready
            .wait_timeout_while(guard, STARTUP_TIMEOUT + Duration::from_secs(5), |u| u.is_none())
            .unwrap();
        guard.clone().unwrap_or_else(|| Err("Timed out waiting for the Kelex engine".into()))
    }

    fn stop(&self) {
        let Some(mut child) = self.child.lock().unwrap().take() else { return };
        #[cfg(unix)]
        {
            // SIGTERM first so the backend can shut down gracefully.
            let _ = Command::new("kill").args(["-TERM", &child.id().to_string()]).status();
            let deadline = Instant::now() + Duration::from_secs(3);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = child.try_wait() {
                    return;
                }
                thread::sleep(Duration::from_millis(100));
            }
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Called by the UI on startup; resolves once the engine is reachable.
#[tauri::command]
async fn backend_url(backend: tauri::State<'_, Arc<Backend>>) -> Result<String, String> {
    let backend = backend.inner().clone();
    tauri::async_runtime::spawn_blocking(move || backend.wait())
        .await
        .map_err(|e| e.to_string())?
}

/// True if a Kelex backend answers on this port.
fn healthy(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    if stream
        .write_all(b"GET /api/v1/health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut body = String::new();
    let _ = stream.read_to_string(&mut body);
    body.contains("\"status\":\"ok\"")
}

fn sidecar_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("cannot locate app directory")?;
    Ok(dir.join(format!("kelex-backend{}", std::env::consts::EXE_SUFFIX)))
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
        format!("{home}/.kelex/bin"),
    ];
    let mut parts: Vec<String> = extra.into_iter().collect();
    parts.extend(current.split(':').filter(|p| !p.is_empty()).map(String::from));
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

fn start_backend(backend: Arc<Backend>, log_dir: &Path) {
    // Reuse an engine that is already running (CLI, `npm start`, or a previous instance).
    if healthy(DEFAULT_PORT) {
        backend.resolve(Ok(format!("http://127.0.0.1:{DEFAULT_PORT}")));
        return;
    }

    let _ = fs::create_dir_all(log_dir);
    let log_file = log_dir.join("engine.log");

    let spawn = || -> Result<Child, String> {
        let path = sidecar_path()?;
        let log = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_file)
            .map_err(|e| format!("cannot open {}: {e}", log_file.display()))?;
        let log = Arc::new(Mutex::new(log));

        let mut cmd = Command::new(&path);
        cmd.env("PORT", DEFAULT_PORT.to_string())
            .env("NODE_ENV", "production")
            .env("PATH", engine_path())
            .stdin(Stdio::null())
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
        Ok(child)
    };

    match spawn() {
        Ok(child) => *backend.child.lock().unwrap() = Some(child),
        Err(e) => {
            backend.resolve(Err(e));
            return;
        }
    }

    // Wait for the engine to come up. It falls back to PORT+1 if PORT is taken.
    thread::spawn(move || {
        let deadline = Instant::now() + STARTUP_TIMEOUT;
        while Instant::now() < deadline {
            for port in [DEFAULT_PORT, DEFAULT_PORT + 1] {
                if healthy(port) {
                    backend.resolve(Ok(format!("http://127.0.0.1:{port}")));
                    return;
                }
            }
            if let Some(child) = backend.child.lock().unwrap().as_mut() {
                if let Ok(Some(status)) = child.try_wait() {
                    backend.resolve(Err(format!(
                        "The engine exited ({status}). See {}",
                        log_file.display()
                    )));
                    return;
                }
            }
            thread::sleep(Duration::from_millis(250));
        }
        backend.resolve(Err(format!(
            "The engine did not start within {}s. See {}",
            STARTUP_TIMEOUT.as_secs(),
            log_file.display()
        )));
    });
}

fn main() {
    let backend = Arc::new(Backend::new());

    let app = tauri::Builder::default()
        .manage(backend.clone())
        .invoke_handler(tauri::generate_handler![backend_url])
        .setup({
            let backend = backend.clone();
            move |app| {
                let log_dir = app
                    .path()
                    .app_log_dir()
                    .unwrap_or_else(|_| std::env::temp_dir().join("kelex"));
                start_backend(backend, &log_dir);
                Ok(())
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Kelex");

    app.run(move |_, event| {
        if let RunEvent::Exit = event {
            backend.stop();
        }
    });
}
