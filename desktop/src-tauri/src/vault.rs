//! Site logins in the macOS Keychain, kept by the app on the engine's behalf.
//!
//! Built only with the `keychain` cargo feature (and for tests); default builds leave logins in
//! the engine's owner-only file. See docs/design/CREDENTIAL_STORE.md.
//!
//! The engine never calls the Keychain itself. Before starting it, the app makes a folder only
//! this user can open, listens on a Unix socket in it and passes the path in FLUX_VAULT_SOCKET.
//! It accepts connections only from the engine process it started (checked with the socket's
//! peer process id) and answers one JSON request per line; the protocol is documented on
//! VaultSocketBackend in backend/src/services/credential-backends.ts. Secrets never appear in
//! command lines or in the engine log.

use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::os::unix::io::AsRawFd;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{json, Value};

/// Protocol version; the engine refuses a vault that answers hello with another.
pub const PROTOCOL: u64 = 1;
/// Keychain service name of every FLUX site login. One item per domain (the account name).
#[cfg(not(debug_assertions))]
#[cfg_attr(not(feature = "keychain"), allow(dead_code))]
pub const SERVICE: &str = "FLUX site login";
/// Debug builds keep their logins apart: the login keychain does not follow HOME, so with the
/// release name a debug build would load, overwrite and delete the owner's real site logins.
#[cfg(debug_assertions)]
#[cfg_attr(not(feature = "keychain"), allow(dead_code))]
pub const SERVICE: &str = "FLUX site login (development build)";

/// Where the secrets live. `KeychainSecrets` in the app, `MemorySecrets` in tests.
pub trait Secrets: Send + Sync {
    fn name(&self) -> &'static str;
    fn list(&self) -> Result<Vec<String>, String>;
    fn get(&self, account: &str) -> Result<Option<Vec<u8>>, String>;
    fn set(&self, account: &str, data: &[u8]) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<bool, String>;
}

#[derive(Default)]
#[cfg_attr(not(test), allow(dead_code))]
pub struct MemorySecrets(Mutex<HashMap<String, Vec<u8>>>);

impl Secrets for MemorySecrets {
    fn name(&self) -> &'static str {
        "memory"
    }
    fn list(&self) -> Result<Vec<String>, String> {
        Ok(self.0.lock().unwrap().keys().cloned().collect())
    }
    fn get(&self, account: &str) -> Result<Option<Vec<u8>>, String> {
        Ok(self.0.lock().unwrap().get(account).cloned())
    }
    fn set(&self, account: &str, data: &[u8]) -> Result<(), String> {
        self.0.lock().unwrap().insert(account.into(), data.to_vec());
        Ok(())
    }
    fn delete(&self, account: &str) -> Result<bool, String> {
        Ok(self.0.lock().unwrap().remove(account).is_some())
    }
}

/// The login keychain, through Security.framework. Items are created by this app, so the
/// Keychain's access list names the app: once it is signed with a stable identity, other
/// programs (including the `security` tool) are asked before they can read them.
/// Untested against a real keychain; see the design document before enabling it.
#[cfg(all(target_os = "macos", feature = "keychain"))]
pub struct KeychainSecrets;

#[cfg(all(target_os = "macos", feature = "keychain"))]
impl Secrets for KeychainSecrets {
    fn name(&self) -> &'static str {
        "keychain"
    }
    fn list(&self) -> Result<Vec<String>, String> {
        use security_framework::item::{ItemClass, ItemSearchOptions, Limit};
        let found = ItemSearchOptions::new()
            .class(ItemClass::generic_password())
            .service(SERVICE)
            .load_attributes(true)
            .limit(Limit::All)
            .search();
        match found {
            Ok(items) => Ok(items
                .iter()
                .filter_map(|item| item.simplify_dict()?.get("acct").cloned())
                .collect()),
            Err(e) if e.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(Vec::new()),
            Err(e) => Err(e.to_string()),
        }
    }
    fn get(&self, account: &str) -> Result<Option<Vec<u8>>, String> {
        match security_framework::passwords::get_generic_password(SERVICE, account) {
            Ok(data) => Ok(Some(data)),
            Err(e) if e.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    fn set(&self, account: &str, data: &[u8]) -> Result<(), String> {
        security_framework::passwords::set_generic_password(SERVICE, account, data)
            .map_err(|e| e.to_string())
    }
    fn delete(&self, account: &str) -> Result<bool, String> {
        match security_framework::passwords::delete_generic_password(SERVICE, account) {
            Ok(()) => Ok(true),
            Err(e) if e.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(false),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(all(target_os = "macos", feature = "keychain"))]
const ERR_SEC_ITEM_NOT_FOUND: i32 = -25300;

/// Answer one request line. Logins travel as `{"username":"…","password":"…"}`.
pub fn answer(secrets: &dyn Secrets, line: &str) -> Value {
    let request: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(_) => return json!({ "id": Value::Null, "ok": false, "error": "not JSON" }),
    };
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let domain = request
        .get("domain")
        .and_then(Value::as_str)
        .map(|d| d.trim().to_lowercase())
        .filter(|d| !d.is_empty() && d.len() <= 253);
    let fail = |error: String| json!({ "id": id, "ok": false, "error": error });
    match request.get("op").and_then(Value::as_str) {
        Some("hello") => {
            json!({ "id": id, "ok": true, "version": PROTOCOL, "store": secrets.name() })
        }
        Some("list") => match secrets.list() {
            Ok(domains) => json!({ "id": id, "ok": true, "domains": domains }),
            Err(e) => fail(e),
        },
        Some("get") => {
            let Some(domain) = domain else {
                return fail("no domain".into());
            };
            match secrets.get(&domain) {
                Ok(Some(data)) => match serde_json::from_slice::<Value>(&data) {
                    Ok(credential) if is_credential(&credential) => {
                        json!({ "id": id, "ok": true, "credential": credential })
                    }
                    _ => fail(format!("the stored login for {domain} is not readable")),
                },
                Ok(None) => json!({ "id": id, "ok": true, "credential": Value::Null }),
                Err(e) => fail(e),
            }
        }
        Some("set") => {
            let Some(domain) = domain else {
                return fail("no domain".into());
            };
            let Some(credential) = request.get("credential").filter(|c| is_credential(c)) else {
                return fail("a login needs a username and a password".into());
            };
            let data =
                json!({ "username": credential["username"], "password": credential["password"] });
            match secrets.set(&domain, data.to_string().as_bytes()) {
                Ok(()) => json!({ "id": id, "ok": true }),
                Err(e) => fail(e),
            }
        }
        Some("delete") => {
            let Some(domain) = domain else {
                return fail("no domain".into());
            };
            match secrets.delete(&domain) {
                Ok(deleted) => json!({ "id": id, "ok": true, "deleted": deleted }),
                Err(e) => fail(e),
            }
        }
        _ => fail("unknown request".into()),
    }
}

fn is_credential(value: &Value) -> bool {
    value.get("username").is_some_and(Value::is_string)
        && value.get("password").is_some_and(Value::is_string)
}

/// The process id at the other end of a Unix socket.
#[cfg(target_os = "macos")]
fn peer_pid(stream: &UnixStream) -> Option<u32> {
    let mut pid: libc::pid_t = 0;
    let mut len = std::mem::size_of::<libc::pid_t>() as libc::socklen_t;
    // SAFETY: getsockopt writes at most `len` bytes into `pid`.
    let rc = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERPID,
            (&mut pid as *mut libc::pid_t).cast(),
            &mut len,
        )
    };
    (rc == 0 && pid > 0).then_some(pid as u32)
}

#[cfg(target_os = "linux")]
fn peer_pid(stream: &UnixStream) -> Option<u32> {
    let mut cred = libc::ucred {
        pid: 0,
        uid: 0,
        gid: 0,
    };
    let mut len = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
    // SAFETY: getsockopt writes at most `len` bytes into `cred`.
    let rc = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&mut cred as *mut libc::ucred).cast(),
            &mut len,
        )
    };
    (rc == 0 && cred.pid > 0).then_some(cred.pid as u32)
}

/// A socket folder that is removed when the vault is dropped (when the engine stops).
pub struct Vault {
    dir: PathBuf,
    pub socket: PathBuf,
}

impl Drop for Vault {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

impl Vault {
    /// Make a private folder and listen in it. The path stays short: Unix socket paths are
    /// limited to about 100 bytes.
    pub fn create() -> std::io::Result<(Vault, UnixListener)> {
        let mut random = [0u8; 8];
        getrandom::fill(&mut random).map_err(|e| std::io::Error::other(e.to_string()))?;
        let name: String = random.iter().map(|b| format!("{b:02x}")).collect();
        let dir = std::env::temp_dir().join(format!("flux-vault-{name}"));
        fs::DirBuilder::new().mode(0o700).create(&dir)?;
        let socket = dir.join("s");
        let listener = UnixListener::bind(&socket)?;
        fs::set_permissions(&socket, fs::Permissions::from_mode(0o600))?;
        Ok((Vault { dir, socket }, listener))
    }

    /// Answer requests from `engine_pid` until the app quits. Any other process that manages
    /// to connect is hung up on without an answer.
    pub fn serve(listener: UnixListener, engine_pid: u32, secrets: Arc<dyn Secrets>) {
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(stream) = stream else { continue };
                if peer_pid(&stream) != Some(engine_pid) {
                    continue; // dropped: closes the connection
                }
                let secrets = secrets.clone();
                thread::spawn(move || session(stream, secrets.as_ref()));
            }
        });
    }
}

fn session(stream: UnixStream, secrets: &dyn Secrets) {
    let Ok(mut out) = stream.try_clone() else {
        return;
    };
    for line in BufReader::new(stream).lines() {
        let Ok(line) = line else { return };
        let reply = answer(secrets, &line);
        if writeln!(out, "{reply}").is_err() {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::time::Duration;

    #[test]
    fn debug_builds_never_share_the_release_keychain_items() {
        // Tests are debug builds: their service name must not be the installed app's.
        assert_ne!(SERVICE, "FLUX site login");
        assert!(SERVICE.starts_with("FLUX site login"));
    }

    fn ask(secrets: &MemorySecrets, request: Value) -> Value {
        answer(secrets, &request.to_string())
    }

    #[test]
    fn answers_the_engine_protocol() {
        let s = MemorySecrets::default();
        assert_eq!(
            ask(&s, json!({"id": 1, "op": "hello", "version": 1}))["version"],
            1
        );
        let login = json!({"username": "ana", "password": "p\"a ss#\\$(x)"});
        assert_eq!(
            ask(
                &s,
                json!({"id": 2, "op": "set", "domain": " Example.COM ", "credential": login})
            )["ok"],
            true
        );
        assert_eq!(
            ask(&s, json!({"id": 3, "op": "list"}))["domains"],
            json!(["example.com"])
        );
        let got = ask(&s, json!({"id": 4, "op": "get", "domain": "example.com"}));
        assert_eq!(
            (got["id"].clone(), got["credential"].clone()),
            (json!(4), login)
        );
        assert_eq!(
            ask(&s, json!({"id": 5, "op": "get", "domain": "other.example"}))["credential"],
            Value::Null
        );
        assert_eq!(
            ask(
                &s,
                json!({"id": 6, "op": "delete", "domain": "example.com"})
            )["deleted"],
            true
        );
        assert_eq!(
            ask(
                &s,
                json!({"id": 7, "op": "delete", "domain": "example.com"})
            )["deleted"],
            false
        );
    }

    #[test]
    fn refuses_malformed_requests() {
        let s = MemorySecrets::default();
        assert_eq!(answer(&s, "not json")["ok"], false);
        assert_eq!(
            ask(
                &s,
                json!({"id": 1, "op": "set", "domain": "a.example", "credential": {"username": "x"}})
            )["ok"],
            false
        );
        assert_eq!(ask(&s, json!({"id": 2, "op": "get"}))["ok"], false);
        assert_eq!(ask(&s, json!({"id": 3, "op": "drop-table"}))["ok"], false);
        s.set("bad.example", b"not json").unwrap();
        assert_eq!(
            ask(&s, json!({"id": 4, "op": "get", "domain": "bad.example"}))["ok"],
            false
        );
    }

    #[test]
    fn serves_only_the_engine_it_started() {
        let secrets: Arc<dyn Secrets> = Arc::new(MemorySecrets::default());

        // This test process plays the engine: its own pid is the one allowed.
        let (vault, listener) = Vault::create().unwrap();
        let mode = fs::metadata(vault.socket.parent().unwrap())
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
        Vault::serve(listener, std::process::id(), secrets.clone());
        let stream = UnixStream::connect(&vault.socket).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut out = stream.try_clone().unwrap();
        writeln!(out, "{}", json!({"id": 1, "op": "hello", "version": 1})).unwrap();
        let mut line = String::new();
        BufReader::new(stream).read_line(&mut line).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&line).unwrap()["store"],
            "memory"
        );

        // Another vault expecting a different engine hangs up on this process without answering.
        let (other, listener) = Vault::create().unwrap();
        Vault::serve(listener, std::process::id() + 1, secrets);
        let stream = UnixStream::connect(&other.socket).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut out = stream.try_clone().unwrap();
        let _ = writeln!(out, "{}", json!({"id": 1, "op": "list"}));
        let mut line = String::new();
        assert_eq!(
            BufReader::new(stream).read_line(&mut line).unwrap_or(0),
            0,
            "no answer: {line}"
        );

        let dir = other.socket.parent().unwrap().to_path_buf();
        drop(other);
        assert!(!dir.exists(), "the socket folder goes when the vault does");
    }
}
