# Site logins: credential store and Keychain migration

Status, 2026-12-24: **the engine side and the migration are implemented and tested. The Keychain itself has not been tried.** The Keychain code is in the desktop app behind the `keychain` cargo feature, which release builds do not enable. It compiles, but it has never run against a real keychain. It must be tried on a separate macOS test account before the feature is turned on (see "Trying it" below). This closes most of SECURITY_REVIEW F-07 in design. Until the feature ships, logins stay in the owner-only file, as before.

## What is stored

Video-site logins that yt-dlp needs, one per domain (`flx creds set <domain> <username>`). The API never returns passwords. yt-dlp gets them on its standard input (`--config-locations -`, `source-info.ts`), never on its command line or in a file. Proxy logins are kept in the same store under `flux-proxy:<id>` keys, which are not listed as site logins ([`NETWORK_PRIVACY.md`](../NETWORK_PRIVACY.md)).

Until now they lived in `<download folder>/.flux/credentials.json` (or `.kelex/`): mode 0600 in a 0700 folder, written atomically. The remaining problems were:
- the logins are plaintext;
- they sit inside the download folder, which users sync, share and back up;
- they are readable by anything running as the user.

## Where the Keychain code lives, and why

The decision: **the desktop app (Rust, `security-framework`) holds the Keychain items and answers the engine over a private Unix socket.** The engine never calls the Keychain itself.

| Option | Problem |
| --- | --- |
| Engine calls `/usr/bin/security` | The item's access list would trust Apple's `security` tool. Any process running as the user could then read the password with `security find-generic-password -w`, with no prompt. That is no stronger than the 0600 file against same-user malware. Writing without putting the secret on the command line also needs `security -i` over standard input. |
| Engine loads a native Node module (keytar, which is archived, or `@napi-rs/keyring`) | Adds a native binary to the sidecar bundle. The access list would trust the sidecar executable. Its ad-hoc signature changes with every build, so each update triggers a Keychain prompt. The CLI-started engine would share the code path without a GUI session to answer prompts. |
| **Desktop app (chosen)** | The app is the bundle's signed main executable, the identity that Developer ID signing (F-17) will make stable. It already owns the engine's lifecycle and token. It runs in the user's GUI session, where Keychain prompts can be answered. Secrets stay out of command lines and logs. |

### Protocol

When built with `--features keychain`, the app takes these steps for each engine it starts (`desktop/src-tauri/src/vault.rs`, wired in `connect_backend`):

1. Creates `$TMPDIR/flux-vault-<random>/` with mode 0700, and listens on a socket `s` in it (0600).
2. Starts the engine with `FLUX_VAULT_SOCKET=<path>` and `FLUX_CREDENTIAL_STORE=keychain`. An explicit `FLUX_CREDENTIAL_STORE=file` in the app's environment is passed through instead; see "Rollback".
3. Accepts connections only from the engine process it started. It checks the socket's peer process id (`LOCAL_PEERPID` on macOS, `SO_PEERCRED` on Linux) and hangs up on anyone else without answering.
4. Answers one JSON request per line: `hello` (protocol version), `list`, `get`, `set` and `delete`. The full format is documented on `VaultSocketBackend` in `backend/src/services/credential-backends.ts`.
5. Removes the folder when the engine stops.

There is one Keychain item per domain: service `FLUX site login`, account = domain, data = `{"username","password"}`. Items are created by the app, so the Keychain's access list names the app. Other programs, including `security`, have to ask before reading them.

A headless engine (`flx` without the app) has no socket, so it keeps using the file. If `FLUX_CREDENTIAL_STORE=keychain` is set without the app, the engine logs an error and uses the file. Nothing is lost and nothing pretends to work.

## Engine design

- `credential-backends.ts`: the `CredentialBackend` interface (`list`, `get`, `set`, `delete`), with three backends:
  - `FileCredentialBackend`, the existing file;
  - `VaultSocketBackend`, the app's vault;
  - `MemoryCredentialBackend`, a stand-in for tests with fault injection: fail after N writes, store something different from what was written, or be unavailable.

  Nothing in the module opens a file or a socket on import.
- `credential-migration.ts`: the versioned migration (`credentials-file-to-secure-store`, version 1) and its rollback.
- `credentials.ts`: the store the routes and yt-dlp use. `start()` is idempotent and never rejects; the engine calls it at startup and nothing happens on import. It picks the backend (`openCredentialBackend`), runs the migration, and keeps an in-memory copy for `getForUrl`. `set` and `remove` now wait for the backend: a failed write is a 500 error, not a silently dropped login.
- `routes/settings.ts`: `GET /settings/credentials` also reports `store: "file" | "keychain"`.
- CLI:
  - `flx creds set <domain> <username>` asks for the password without echo, or reads it from standard input (`pass show site | flx creds set example.com me`).
  - A password given on the command line still works, with a warning that it stays in shell history.
  - `--debug` no longer prints passwords or tokens from request bodies.

## Migration rules

The journal is `credentials-migration.json`, next to the file. It names domains and states, never usernames or passwords, and is written atomically with mode 0600.

| Step | Journal | If the process stops here |
| --- | --- | --- |
| Read the file without side effects (no backup copy, no mode change, no renaming) | (unchanged) | Nothing has changed |
| Write and read back each login, then check the store lists all of them | `copying` | The file is intact. The next start copies again; writes are idempotent. |
| Entries that are not a username and password are kept in `credentials.skipped.json` | `copying` | As above |
| All verified | `verified` | The next start removes the file, or only finishes the journal if the file is already gone |
| Remove `credentials.json`, `.bak` and `.tmp` | `done` | — |

- **Unreadable file:** the migration does nothing. The file is not changed, nothing is written to the store, and the engine uses the file backend for that run, as today.
- **Store does not read back what was written:** the migration stops, keeps the file, and the engine uses the file for that run.
- **Conflicts:** the file wins, because it is the active store when a migration runs.

### Rollback

Starting the engine with `FLUX_CREDENTIAL_STORE=file` while the app still offers the vault, and the journal says the move happened (`verified`, `done` or `rolling-back`), moves the logins back:
1. It writes every login from the store into the file. Logins already in the file win, because the file is only written while the store is not in use.
2. It reads the file back and compares it.
3. Only then does it delete the store's items. The journal ends as `rolled-back`.

An unreadable file stops the rollback with nothing deleted. Running the migration again later moves everything forward again.

## Tests

`backend/test/credentials.test.mjs`, 11 tests. Each uses a temporary HOME and download folder, the in-memory store, or a stand-in vault on a Unix socket. None touches a keychain.
- A complete move: the file, its `.bak` and `.tmp` are removed, the journal says `done` and holds no secrets, and a second run has nothing to do.
- Stopped halfway (the store fails on the 2nd write): the file is byte-identical, and the next start resumes and finishes.
- Stopped after `verified`, with and without the file still present.
- An unreadable file: left byte-identical, with no journal, backup or renamed copy, and no writes to the store.
- A store that returns a different password: the move stops and the file is kept.
- Odd entries are kept aside.
- Rollback with a newer login in the file, and forward again.
- Rollback onto an unreadable file changes nothing.
- The engine end to end with a stand-in vault:
  - it moves the logins, and new logins go to the vault, never to a file;
  - **SIGKILL in the middle of the move**, with the vault stalled on the 2nd write: the file survives byte for byte, and the next start finishes;
  - keychain mode without the app falls back to the file;
  - choosing the file again moves the logins back.

`desktop/src-tauri/src/vault.rs` has 3 Rust tests with an in-memory store:
- the protocol;
- malformed requests;
- a real socket, where the folder is 0700, the engine's process is answered, a vault expecting another process id hangs up without answering, and the folder is removed when the vault is dropped.

`cargo test --offline` passes with and without `--features keychain`, and clippy is clean in both.

## Trying it (owner, on a separate macOS test account)

Do this on a **separate macOS user account** that has no real logins:
1. Build with `cd desktop && npx tauri build --bundles app --features keychain --config '{"identifier":"com.flux.keychaintest","productName":"FLUX Keychain Test"}'`.
2. In that account, add a login with `flx creds set example.com tester` against the test app's engine.
3. Check what you see:
   - Keychain Access shows a `FLUX site login` item for `example.com`;
   - `credentials.json` is gone from the test download folder;
   - `security find-generic-password -s "FLUX site login" -a example.com -w` asks for permission instead of printing the password.
4. Quit, start the app with `FLUX_CREDENTIAL_STORE=file` in its environment, and check that the file comes back and the items go.
5. Repeat after rebuilding. An ad-hoc signature changes with every build, so expect a Keychain prompt after each update until the app is Developer ID signed (F-17).

Open questions for that trial: the prompt text and frequency with ad-hoc signing; behaviour when the login keychain is locked; and `list` with many items.

## Not done

- No UI for site logins: they are still CLI-only, as before.
- Not tried on a real keychain (above).
- Windows Credential Manager and the Linux Secret Service: the `Secrets` trait is where they would go. Not started.
- Startup order: transfers that resume at startup can reach yt-dlp before `credentialStore.start()` has finished. This was already true of the file store. In keychain mode the window is longer, by the duration of the move and the socket round trips. Making `downloadManager.ready` wait for the credential store would close it.
