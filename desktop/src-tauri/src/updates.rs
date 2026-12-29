//! FLUX updates from GitHub Releases, through tauri-plugin-updater.
//!
//! A build takes updates only when its configuration carries the release signing public key
//! (`plugins.updater.pubkey`). The release workflow adds it from the `FLUX_UPDATER_PUBKEY`
//! repository variable, and only when the matching private key is a repository secret, so a build
//! without the key has no update controls at all (docs/RELEASING.md).
//!
//! What protects an update:
//! - The plugin checks every downloaded package against that key before installing it
//!   (`Update::install` verifies first), so an unsigned or altered package is never installed.
//! - `requireSignedVersion` makes the signature name the version the release announces, so a
//!   genuine older build cannot be offered under a newer number.
//! - The endpoint is GitHub's `releases/latest`, which never serves a draft or a pre-release.
//!
//! Checks go out only when the person asks, or after they turned on automatic checks
//! (frontend/src/updates.ts). Under "Use Tor for new downloads" the interface passes the engine's
//! Tor proxy and the check and the download go through it; they are never sent directly instead.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Runtime, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Where a release publishes its update manifest (`latest.json`, written by the release workflow).
pub const ENDPOINT: &str = "https://github.com/0xakikp/flux/releases/latest/download/latest.json";

/// The update a check found, kept so that Install takes exactly what the person was shown.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

/// Whether this build carries the key that update packages must be signed with.
pub fn configured(config: &tauri::Config) -> bool {
    config.plugins.0.get("updater").is_some_and(|updater| {
        updater
            .get("pubkey")
            .and_then(|key| key.as_str())
            .is_some_and(|key| !key.trim().is_empty())
            && updater
                .get("requireSignedVersion")
                .and_then(|flag| flag.as_bool())
                == Some(true)
            && [
                "allowDowngrades",
                "dangerousInsecureTransportProtocol",
                "dangerousAcceptInvalidCerts",
                "dangerousAcceptInvalidHostnames",
            ]
            .iter()
            .all(|flag| updater.get(flag).is_none())
    })
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub version: String,
    pub current: String,
    pub notes: Option<String>,
    pub date: Option<String>,
}

/// The proxy a check must use: the engine's Tor proxy when Tor is the default. Only proxy
/// schemes; anything else is refused rather than ignored, so a check never goes out directly by
/// mistake.
pub fn route(proxy: Option<&str>) -> Result<Option<Url>, String> {
    let Some(proxy) = proxy else {
        return Ok(None);
    };
    let url =
        Url::parse(proxy.trim()).map_err(|_| "The Tor proxy address is not valid.".to_string())?;
    if !matches!(url.scheme(), "socks5h" | "http" | "https")
        || !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
        || !matches!(url.path(), "" | "/")
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "FLUX requires a Tor proxy address that resolves names remotely and carries no login."
                .into(),
        );
    }
    Ok(Some(url))
}

/// Words for a failed check or install. The plugin's own errors name the cause; a signature
/// failure is said plainly, since it means the package was not the one FLUX's key signed.
fn explain(err: tauri_plugin_updater::Error, through_tor: bool) -> String {
    use tauri_plugin_updater::Error;
    match err {
        Error::Minisign(_) | Error::SignatureUtf8(_) | Error::Base64(_) => {
            "The update's signature does not match FLUX's release key, so FLUX did not install it."
                .into()
        }
        Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            "The update's signature is for a different version than the one offered, so FLUX did \
             not install it."
                .into()
        }
        Error::Reqwest(_) | Error::Network(_) if through_tor => {
            "FLUX could not reach GitHub through Tor. Check that Tor is running.".into()
        }
        Error::Reqwest(_) | Error::Network(_) => {
            "FLUX could not reach GitHub. Check your connection.".into()
        }
        other => other.to_string(),
    }
}

#[tauri::command]
pub fn update_support<R: Runtime>(app: AppHandle<R>) -> bool {
    configured(app.config())
}

/// Asks GitHub for the latest release. `proxy` is the engine's Tor proxy when Tor is the default.
#[tauri::command]
pub async fn check_update<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, Pending>,
    proxy: Option<String>,
) -> Result<Option<Found>, String> {
    check(&app, &pending, proxy.as_deref(), None).await
}

/// The check itself; tests give their own endpoint.
pub async fn check<R: Runtime>(
    app: &AppHandle<R>,
    pending: &Pending,
    proxy: Option<&str>,
    endpoint: Option<Url>,
) -> Result<Option<Found>, String> {
    if !configured(app.config()) {
        return Err("This build of FLUX does not take updates.".into());
    }
    *pending.0.lock().unwrap() = None;
    let proxy = route(proxy)?;
    let through_tor = proxy.is_some();
    let https_only = endpoint.is_none();
    let endpoint = match endpoint {
        Some(url) => url,
        None => Url::parse(ENDPOINT).expect("the update endpoint is a valid URL"),
    };
    let mut builder = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|err| explain(err, through_tor))?
        .timeout(Duration::from_secs(60))
        .configure_client(move |client| client.https_only(https_only));
    if let Some(proxy) = proxy {
        // The download that follows uses the same proxy (Update carries it).
        builder = builder.proxy(proxy);
    }
    let update = builder
        .build()
        .map_err(|err| explain(err, through_tor))?
        .check()
        .await
        .map_err(|err| explain(err, through_tor))?;
    let found = update.as_ref().map(|u| Found {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.to_string()),
    });
    *pending.0.lock().unwrap() = update;
    Ok(found)
}

/// Downloads the update the last check found and returns it only once its signature checks out
/// (download() verifies; verify() is the same check, made explicit here).
pub async fn fetch_verified(
    pending: &Pending,
    version: &str,
    proxy: Option<&str>,
) -> Result<(Update, Vec<u8>), String> {
    let proxy = route(proxy)?;
    let Some(update) = pending.0.lock().unwrap().take() else {
        return Err("Check for updates first.".into());
    };
    if update.version != version || update.proxy != proxy {
        return Err("The update or network route changed. Check for updates again.".into());
    }
    let through_tor = update.proxy.is_some();
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|err| explain(err, through_tor))?;
    update
        .verify(&bytes)
        .map_err(|err| explain(err, through_tor))?;
    Ok((update, bytes))
}

/// Installs a package that was downloaded and verified before the engine was stopped.
pub fn install(update: Update, bytes: Vec<u8>) -> Result<(), String> {
    update.install(bytes).map_err(|err| explain(err, false))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    use std::thread;
    use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};

    // A key pair made for these tests only (`tauri signer generate`, no password); its private
    // half was not kept. PACKAGE is signed with it, once bound to 9.9.9 and once to 1.0.0.
    const TEST_PUBKEY: &str = include_str!("../tests/updater/test.pub");
    const PACKAGE: &[u8] = include_bytes!("../tests/updater/package.tar.gz");
    const SIGNED_9_9_9: &str = include_str!("../tests/updater/package.9.9.9.sig");
    const SIGNED_1_0_0: &str = include_str!("../tests/updater/package.1.0.0.sig");

    fn app(pubkey: &str) -> tauri::App<MockRuntime> {
        let mut context = mock_context(noop_assets());
        context.config_mut().plugins.0.insert(
            "updater".into(),
            serde_json::json!({ "pubkey": pubkey, "requireSignedVersion": true }),
        );
        mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .expect("mock app")
    }

    /// Serves a manifest announcing `version` with `signature`, and `body` as the package.
    fn serve(version: &str, signature: &str, body: &'static [u8]) -> (Url, Arc<AtomicBool>) {
        let (_, endpoint, fetched) = serve_fixture(version, signature, body, None);
        (endpoint, fetched)
    }

    fn serve_fixture(
        version: &str,
        signature: &str,
        body: &'static [u8],
        origin: Option<&str>,
    ) -> (String, Url, Arc<AtomicBool>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let origin = origin.unwrap_or(&base);
        let endpoint = Url::parse(&format!("{origin}/latest.json")).unwrap();
        let platforms: serde_json::Map<_, _> = [
            "darwin-aarch64",
            "darwin-x86_64",
            "linux-x86_64",
            "windows-x86_64",
        ]
        .iter()
        .map(|target| {
            (
                target.to_string(),
                serde_json::json!({ "signature": signature, "url": format!("{origin}/package.tar.gz") }),
            )
        })
        .collect();
        let manifest = serde_json::json!({
            "version": version,
            "notes": "Test release",
            "pub_date": "2026-12-25T00:00:00Z",
            "platforms": platforms,
        })
        .to_string();
        let fetched = Arc::new(AtomicBool::new(false));
        let seen = fetched.clone();
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                while {
                    let mut header = String::new();
                    reader.read_line(&mut header).unwrap() > 2
                } {}
                let content: Vec<u8> = if line.contains("package.tar.gz") {
                    seen.store(true, Ordering::SeqCst);
                    body.to_vec()
                } else {
                    manifest.clone().into_bytes()
                };
                let mut stream = stream;
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    content.len()
                );
                let _ = stream.write_all(&content);
            }
        });
        (base, endpoint, fetched)
    }

    fn found(app: &tauri::App<MockRuntime>, pending: &Pending, endpoint: Url) -> Option<Found> {
        tauri::async_runtime::block_on(check(app.handle(), pending, None, Some(endpoint))).unwrap()
    }

    #[test]
    fn only_a_build_with_the_release_key_takes_updates() {
        let mut config = mock_context::<MockRuntime, _>(noop_assets())
            .config()
            .clone();
        assert!(!configured(&config));
        config
            .plugins
            .0
            .insert("updater".into(), serde_json::json!({ "pubkey": "  " }));
        assert!(!configured(&config));
        config.plugins.0.insert(
            "updater".into(),
            serde_json::json!({ "pubkey": TEST_PUBKEY, "requireSignedVersion": true }),
        );
        assert!(configured(&config));
    }

    #[test]
    fn a_check_uses_only_proxy_routes() {
        assert_eq!(route(None).unwrap(), None);
        assert!(route(Some("  ")).is_err());
        assert!(route(Some("socks5://127.0.0.1:9050")).is_err());
        assert_eq!(
            route(Some("socks5h://127.0.0.1:9050"))
                .unwrap()
                .unwrap()
                .as_str(),
            "socks5h://127.0.0.1:9050"
        );
        assert!(route(Some("ftp://127.0.0.1:21")).is_err());
        assert!(route(Some("not a url")).is_err());
    }

    #[test]
    fn a_package_signed_with_the_release_key_for_its_version_is_accepted() {
        let app = app(TEST_PUBKEY);
        let pending = Pending::default();
        let (endpoint, _) = serve("9.9.9", SIGNED_9_9_9, PACKAGE);
        let update = found(&app, &pending, endpoint).expect("an update");
        assert_eq!(update.version, "9.9.9");
        let (_, bytes) =
            tauri::async_runtime::block_on(fetch_verified(&pending, "9.9.9", None)).unwrap();
        assert_eq!(bytes, PACKAGE);
    }

    #[test]
    fn an_altered_package_is_refused_before_anything_is_installed() {
        let app = app(TEST_PUBKEY);
        let pending = Pending::default();
        let mut altered = PACKAGE.to_vec();
        let last = altered.len() - 1;
        altered[last] ^= 0xff;
        let (endpoint, fetched) =
            serve("9.9.9", SIGNED_9_9_9, Box::leak(altered.into_boxed_slice()));
        found(&app, &pending, endpoint).expect("an update");
        // fetch_verified is what install() runs before it stops the engine; tests never install.
        let result = tauri::async_runtime::block_on(fetch_verified(&pending, "9.9.9", None));
        assert!(fetched.load(Ordering::SeqCst), "the package was downloaded");
        assert!(result.err().unwrap().contains("signature does not match"));
    }

    #[test]
    fn an_older_signed_package_offered_as_newer_is_refused() {
        let app = app(TEST_PUBKEY);
        let pending = Pending::default();
        // A genuine signature, but for 1.0.0, announced as 9.9.9: a downgrade.
        let (endpoint, _) = serve("9.9.9", SIGNED_1_0_0, PACKAGE);
        found(&app, &pending, endpoint).expect("an update");
        let result = tauri::async_runtime::block_on(fetch_verified(&pending, "9.9.9", None));
        assert!(result.err().unwrap().contains("different version"));
    }

    #[test]
    fn a_package_signed_with_another_key_is_refused() {
        // The same package and signature, checked against a different public key.
        let other = include_str!("../tests/updater/other.pub");
        let app = app(other);
        let pending = Pending::default();
        let (endpoint, _) = serve("9.9.9", SIGNED_9_9_9, PACKAGE);
        found(&app, &pending, endpoint).expect("an update");
        let result = tauri::async_runtime::block_on(fetch_verified(&pending, "9.9.9", None));
        assert!(result.err().unwrap().contains("signature does not match"));
    }

    #[test]
    fn manifest_and_package_both_use_the_selected_proxy() {
        let app = app(TEST_PUBKEY);
        let pending = Pending::default();
        let (proxy, endpoint, fetched) = serve_fixture(
            "9.9.9",
            SIGNED_9_9_9,
            PACKAGE,
            Some("http://flux-updates.invalid"),
        );
        tauri::async_runtime::block_on(async {
            let update = check(app.handle(), &pending, Some(&proxy), Some(endpoint))
                .await
                .unwrap()
                .unwrap();
            let (_, bytes) = fetch_verified(&pending, &update.version, Some(&proxy))
                .await
                .unwrap();
            assert_eq!(bytes, PACKAGE);
        });
        assert!(fetched.load(Ordering::SeqCst));
    }

    #[test]
    fn a_route_change_requires_a_new_check_before_fetching_the_package() {
        let app = app(TEST_PUBKEY);
        let pending = Pending::default();
        let (endpoint, fetched) = serve("9.9.9", SIGNED_9_9_9, PACKAGE);
        found(&app, &pending, endpoint).expect("an update");
        let result = tauri::async_runtime::block_on(fetch_verified(
            &pending,
            "9.9.9",
            Some("socks5h://127.0.0.1:9050"),
        ));
        assert!(result.err().unwrap().contains("network route changed"));
        assert!(!fetched.load(Ordering::SeqCst));
    }

    #[test]
    fn without_the_key_nothing_is_checked() {
        let app = mock_builder()
            .build(mock_context(noop_assets()))
            .expect("mock app");
        let pending = Pending::default();
        let result = tauri::async_runtime::block_on(check(
            app.handle(),
            &pending,
            None,
            Some(Url::parse("http://127.0.0.1:9/latest.json").unwrap()),
        ));
        assert_eq!(
            result.unwrap_err(),
            "This build of FLUX does not take updates."
        );
    }
}
