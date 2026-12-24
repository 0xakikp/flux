// Debug builds (`npm run tauri dev`, `cd desktop && npm run dev`, `cargo run`) are test builds.
// They must never read or write the owner's FLUX data, engine token, settings or engine, even
// when started from the owner's own terminal. Before anything else runs, `isolate` points the
// whole process, and the engine it starts, at a development profile:
//
// - HOME → <profile>/home. The engine keeps its token and tools in HOME/.flux, Node and Tauri's
//   path API (logs) follow HOME, and the app looks for the token there.
// - DOWNLOAD_DIR → <profile>/downloads (FLUX_DOWNLOAD_DIR, which would win, is removed). The queue,
//   credentials and RSS rules live in its .flux folder.
// - PORT → 3311 (the app also tries 3312) unless PORT is set, so the installed app's engine on
//   3001 or 3002 is never used.
// - FLUX_ISOLATED=1: the engine refuses to start on the account's real FLUX folders.
// - A WebView profile of its own. WebKit ignores HOME and keys its storage by the executable's
//   name (`flux-desktop` for every debug build), so without this the interface's stored layout,
//   theme and pairing state would be shared with other builds.
//
// The profile is FLUX_DEV_HOME if set, else desktop/.dev-profile in the checkout the app was built
// from (git-ignored). Release builds do not compile this file.

use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

use sha2::{Digest, Sha256};

/// Default engine port for debug builds; the app also tries the next one.
pub const DEV_PORT: u16 = 3311;

#[derive(Debug, PartialEq)]
pub struct Plan {
    pub root: PathBuf,
    pub home: PathBuf,
    pub downloads: PathBuf,
    pub port: u16,
    /// Variables to set for this process and everything it starts.
    pub set: Vec<(&'static str, OsString)>,
    /// Variables to remove because they would override the ones above.
    pub unset: Vec<&'static str>,
    /// WebKit data store (macOS) / WebView2 profile (Windows) for the main window.
    pub webview_profile: [u8; 16],
}

/// `path` made absolute against `cwd`, with `.` and `..` resolved without touching the disk.
fn absolute(path: &Path, cwd: &Path) -> PathBuf {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    let mut out = PathBuf::new();
    for part in joined.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    out
}

/// The account's real FLUX and Kelex folders: a development profile may not be one of them, or
/// lie inside one.
fn real_folders(real_home: &Path) -> Vec<PathBuf> {
    ["flux-downloads", "kelex-downloads", ".flux", ".kelex"]
        .iter()
        .map(|name| real_home.join(name))
        .collect()
}

/// Works out the development profile. `var` reads the environment; `real_home` is the account's
/// home folder from the user database (HOME may already be overridden).
pub fn plan(
    var: impl Fn(&str) -> Option<OsString>,
    checkout: &Path,
    cwd: &Path,
    real_home: Option<&Path>,
) -> Result<Plan, String> {
    let chosen = var("FLUX_DEV_HOME").filter(|v| !v.is_empty());
    let root = match &chosen {
        Some(dir) => absolute(Path::new(dir), cwd),
        None => absolute(&checkout.join("../.dev-profile"), cwd),
    };
    if let Some(real) = real_home.map(|h| absolute(h, cwd)) {
        if root == real || root.join("home") == real {
            return Err(format!(
                "FLUX_DEV_HOME is your home folder ({}). Debug builds use a separate profile; open the installed FLUX to use your own downloads.",
                real.display()
            ));
        }
        if let Some(folder) = real_folders(&real).iter().find(|f| root.starts_with(f)) {
            return Err(format!(
                "FLUX_DEV_HOME ({}) is inside your FLUX data folder {}. Choose a folder of its own.",
                root.display(),
                folder.display()
            ));
        }
    }
    let home = root.join("home");
    let downloads = root.join("downloads");
    let port = var("PORT")
        .and_then(|p| p.to_str().and_then(|p| p.parse::<u16>().ok()))
        .filter(|p| *p > 0 && *p < u16::MAX)
        .unwrap_or(DEV_PORT);
    let digest = Sha256::digest(format!("flux-dev-profile:{}", root.display()).as_bytes());
    let mut webview_profile = [0u8; 16];
    webview_profile.copy_from_slice(&digest[..16]);
    Ok(Plan {
        set: vec![
            ("HOME", home.clone().into_os_string()),
            ("DOWNLOAD_DIR", downloads.clone().into_os_string()),
            ("PORT", port.to_string().into()),
            ("FLUX_ISOLATED", "1".into()),
            ("FLUX_DEV_PROFILE", root.clone().into_os_string()),
        ],
        unset: vec!["FLUX_DOWNLOAD_DIR"],
        root,
        home,
        downloads,
        port,
        webview_profile,
    })
}

/// The account's home folder from the user database, which HOME cannot change.
#[cfg(unix)]
pub fn real_home() -> Option<PathBuf> {
    use std::ffi::CStr;
    use std::os::unix::ffi::OsStrExt;
    let mut buffer = vec![0 as libc::c_char; 16 * 1024];
    let mut entry: libc::passwd = unsafe { std::mem::zeroed() };
    let mut found: *mut libc::passwd = std::ptr::null_mut();
    let status = unsafe {
        libc::getpwuid_r(
            libc::getuid(),
            &mut entry,
            buffer.as_mut_ptr(),
            buffer.len(),
            &mut found,
        )
    };
    if status != 0 || found.is_null() || entry.pw_dir.is_null() {
        return None;
    }
    let dir = unsafe { CStr::from_ptr(entry.pw_dir) };
    Some(PathBuf::from(std::ffi::OsStr::from_bytes(dir.to_bytes())))
}

#[cfg(not(unix))]
pub fn real_home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").map(PathBuf::from)
}

/// Applies the development profile to this process. Call first thing in main, while the process
/// has a single thread.
pub fn isolate() -> Result<Plan, String> {
    let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
    let plan = plan(
        |name| std::env::var_os(name),
        Path::new(env!("CARGO_MANIFEST_DIR")),
        &cwd,
        real_home().as_deref(),
    )?;
    for dir in [&plan.root, &plan.home, &plan.downloads] {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
        }
    }
    for name in &plan.unset {
        std::env::remove_var(name);
    }
    for (name, value) in &plan.set {
        std::env::set_var(name, value);
    }
    eprintln!(
        "FLUX debug build: profile {} (engine port {}). Your installed FLUX and its data are not used.",
        plan.root.display(),
        plan.port
    );
    Ok(plan)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
        let map: HashMap<String, OsString> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), OsString::from(v)))
            .collect();
        move |name| map.get(name).cloned()
    }

    fn value<'a>(plan: &'a Plan, name: &str) -> &'a OsString {
        &plan.set.iter().find(|(k, _)| *k == name).unwrap().1
    }

    const CHECKOUT: &str = "/work/flux/desktop/src-tauri";
    const REAL: &str = "/Users/owner";

    #[test]
    fn defaults_to_a_profile_in_the_checkout_with_its_own_port() {
        let plan = plan(
            env(&[]),
            Path::new(CHECKOUT),
            Path::new("/"),
            Some(Path::new(REAL)),
        )
        .unwrap();
        assert_eq!(plan.root, PathBuf::from("/work/flux/desktop/.dev-profile"));
        assert_eq!(value(&plan, "HOME"), "/work/flux/desktop/.dev-profile/home");
        assert_eq!(
            value(&plan, "DOWNLOAD_DIR"),
            "/work/flux/desktop/.dev-profile/downloads"
        );
        assert_eq!(value(&plan, "PORT"), "3311");
        assert_eq!(value(&plan, "FLUX_ISOLATED"), "1");
        assert_eq!(plan.unset, vec!["FLUX_DOWNLOAD_DIR"]);
    }

    #[test]
    fn the_owners_home_and_download_folder_variables_are_never_kept() {
        let plan = plan(
            env(&[
                ("HOME", REAL),
                ("DOWNLOAD_DIR", "/Users/owner/kelex-downloads"),
                ("FLUX_DOWNLOAD_DIR", "/Users/owner/flux-downloads"),
            ]),
            Path::new(CHECKOUT),
            Path::new("/"),
            Some(Path::new(REAL)),
        )
        .unwrap();
        assert!(!Path::new(value(&plan, "HOME")).starts_with(REAL));
        assert!(!Path::new(value(&plan, "DOWNLOAD_DIR")).starts_with(REAL));
        assert!(plan.unset.contains(&"FLUX_DOWNLOAD_DIR"));
    }

    #[test]
    fn flux_dev_home_chooses_the_profile_and_a_set_port_is_kept() {
        let plan = plan(
            env(&[("FLUX_DEV_HOME", "scratch/../profile-a"), ("PORT", "3201")]),
            Path::new(CHECKOUT),
            Path::new("/tmp/run"),
            Some(Path::new(REAL)),
        )
        .unwrap();
        assert_eq!(plan.root, PathBuf::from("/tmp/run/profile-a"));
        assert_eq!(plan.port, 3201);
        let other = plan_for("/tmp/run/profile-b");
        assert_ne!(
            plan.webview_profile, other.webview_profile,
            "each profile has its own WebView storage"
        );
        assert_eq!(
            plan.webview_profile,
            plan_for("/tmp/run/profile-a").webview_profile
        );
    }

    fn plan_for(root: &str) -> Plan {
        plan(
            env(&[("FLUX_DEV_HOME", root)]),
            Path::new(CHECKOUT),
            Path::new("/"),
            Some(Path::new(REAL)),
        )
        .unwrap()
    }

    #[test]
    fn the_real_home_and_real_flux_folders_are_refused() {
        for dir in [
            REAL,
            "/Users/owner/",
            "/Users/owner/kelex-downloads",
            "/Users/owner/.flux/dev",
            "/Users/owner/flux-downloads/x",
        ] {
            let result = plan(
                env(&[("FLUX_DEV_HOME", dir)]),
                Path::new(CHECKOUT),
                Path::new("/"),
                Some(Path::new(REAL)),
            );
            assert!(result.is_err(), "{dir} should be refused");
        }
        // A folder of its own elsewhere in the home folder is fine.
        assert!(plan(
            env(&[("FLUX_DEV_HOME", "/Users/owner/flux-dev")]),
            Path::new(CHECKOUT),
            Path::new("/"),
            Some(Path::new(REAL))
        )
        .is_ok());
    }

    #[test]
    fn an_unusable_port_falls_back_to_the_development_port() {
        for port in ["0", "65535", "abc", ""] {
            let plan = plan(
                env(&[("PORT", port)]),
                Path::new(CHECKOUT),
                Path::new("/"),
                None,
            )
            .unwrap();
            assert_eq!(plan.port, DEV_PORT, "{port}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_real_home_comes_from_the_user_database_not_home() {
        let home = real_home().expect("account has a home folder");
        assert!(home.is_absolute());
    }
}
