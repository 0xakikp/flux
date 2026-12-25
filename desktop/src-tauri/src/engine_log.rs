// The engine's log file (engine.log in the app's log folder), which the app fills from the engine's
// standard output and error.
//
// - Owner-only: the folder is 0700 and every log file 0600, also one an older version made with
//   default permissions. A link in the file's place is replaced by a plain file.
// - Bounded: past LIMIT bytes the file moves to engine.log.1 (and that one to engine.log.2), and
//   the oldest is dropped, so the logs never hold more than about (KEEP + 1) × LIMIT.
// - Redacted: the engine already removes logins from what it logs (backend/src/utils/redact.ts).
//   Each line is redacted again here, for anything that reaches the pipe some other way: logins in
//   addresses, query strings, Authorization and Cookie values, the gate's logins and long tokens.
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub const LIMIT: u64 = 5 * 1024 * 1024;
pub const KEEP: usize = 2;
const HIDDEN: &str = "***";

pub struct EngineLog {
    path: PathBuf,
    file: File,
    size: u64,
    limit: u64,
    keep: usize,
}

impl EngineLog {
    pub fn open(dir: &Path) -> io::Result<Self> {
        Self::open_with(dir, LIMIT, KEEP)
    }

    pub fn open_with(dir: &Path, limit: u64, keep: usize) -> io::Result<Self> {
        fs::create_dir_all(dir)?;
        set_mode(dir, 0o700)?;
        let path = dir.join("engine.log");
        for n in 1..=keep {
            let old = rotated(&path, n);
            if fs::symlink_metadata(&old).is_ok() {
                set_mode(&old, 0o600)?;
            }
        }
        let file = open_private(&path)?;
        let size = file.metadata()?.len();
        let mut log = Self {
            path,
            file,
            size,
            limit,
            keep,
        };
        if log.size >= limit {
            log.rotate()?;
        }
        Ok(log)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Writes one line, redacted, moving to a new file first if it would pass the limit.
    pub fn write_line(&mut self, line: &str) -> io::Result<()> {
        let mut text = redact(line);
        text.push('\n');
        if self.size > 0 && self.size + text.len() as u64 > self.limit {
            self.rotate()?;
        }
        self.file.write_all(text.as_bytes())?;
        self.size += text.len() as u64;
        Ok(())
    }

    fn rotate(&mut self) -> io::Result<()> {
        if self.keep == 0 {
            self.file.set_len(0)?;
            self.size = 0;
            return Ok(());
        }
        let _ = fs::remove_file(rotated(&self.path, self.keep));
        for n in (1..self.keep).rev() {
            let from = rotated(&self.path, n);
            if fs::symlink_metadata(&from).is_ok() {
                fs::rename(&from, rotated(&self.path, n + 1))?;
            }
        }
        fs::rename(&self.path, rotated(&self.path, 1))?;
        self.file = open_private(&self.path)?;
        self.size = 0;
        Ok(())
    }
}

fn rotated(path: &Path, n: usize) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".{n}"));
    PathBuf::from(name)
}

fn open_private(path: &Path) -> io::Result<File> {
    if fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
        fs::remove_file(path)?;
    }
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.open(path)?;
    set_mode(path, 0o600)?;
    Ok(file)
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
}

#[cfg(not(unix))]
fn set_mode(_: &Path, _: u32) -> io::Result<()> {
    Ok(())
}

/// A line without logins in addresses, query strings, Authorization or Cookie values, gate logins
/// or long hexadecimal tokens.
pub fn redact(line: &str) -> String {
    let text = urls(line);
    let text = after_name(&text, "authorization", true);
    let text = after_name(&text, "cookie", false);
    hex_runs(&text, 48)
}

fn ends_token(c: char) -> bool {
    c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '`')
}

/// Addresses keep their scheme, host and path; a login becomes *** and a query string ?***.
fn urls(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find("://") {
        let scheme_start = rest[..at]
            .rfind(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-')))
            .map_or(0, |i| i + 1);
        if at - scheme_start < 2 {
            out.push_str(&rest[..at + 3]);
            rest = &rest[at + 3..];
            continue;
        }
        out.push_str(&rest[..at + 3]);
        let after = &rest[at + 3..];
        let end = after.find(ends_token).unwrap_or(after.len());
        let address = &after[..end];
        let authority_end = address.find(['/', '?', '#', '\\']).unwrap_or(address.len());
        let (authority, path) = address.split_at(authority_end);
        match authority.rfind('@') {
            Some(login) => {
                out.push_str(HIDDEN);
                out.push_str(&authority[login..]);
            }
            None => out.push_str(authority),
        }
        match path.find('?') {
            Some(query) => {
                out.push_str(&path[..query]);
                out.push('?');
                out.push_str(HIDDEN);
            }
            None => out.push_str(path),
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

/// After `name` and a ':' or '=', hides the value: for Authorization the credentials after the
/// scheme word (Basic, Bearer…), for Cookie and Set-Cookie the rest of the line.
fn after_name(text: &str, name: &str, scheme: bool) -> String {
    let lower = text.to_ascii_lowercase();
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    while let Some(found) = lower[from..].find(name) {
        let start = from + found;
        let mut i = start + name.len();
        let bytes = text.as_bytes();
        let skip_spaces = |mut i: usize| {
            while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
                i += 1;
            }
            i
        };
        i = skip_spaces(i);
        if i >= bytes.len() || !(bytes[i] == b':' || bytes[i] == b'=') {
            out.push_str(&text[from..start + name.len()]);
            from = start + name.len();
            continue;
        }
        i = skip_spaces(i + 1);
        if i < bytes.len() && (bytes[i] == b'"' || bytes[i] == b'\'') {
            i += 1;
        }
        if scheme {
            let word = text[i..]
                .find(|c: char| !c.is_ascii_alphabetic())
                .map_or(text.len(), |n| i + n);
            if word > i && word < bytes.len() && bytes[word] == b' ' {
                i = skip_spaces(word);
            }
            let end = text[i..]
                .find(|c: char| ends_token(c) || c == ',' || c == ';')
                .map_or(text.len(), |n| i + n);
            out.push_str(&text[from..i]);
            if end > i {
                out.push_str(HIDDEN);
            }
            from = end;
        } else {
            let end = text[i..]
                .find(['\r', '\n', '"', '\''])
                .map_or(text.len(), |n| i + n);
            out.push_str(&text[from..i]);
            if end > i {
                out.push_str(HIDDEN);
            }
            from = end;
        }
    }
    out.push_str(&text[from..]);
    out
}

/// Runs of at least `min` hexadecimal digits (tokens, the gate's logins) become ***.
fn hex_runs(text: &str, min: usize) -> String {
    let mut out = String::with_capacity(text.len());
    let mut run = String::new();
    for c in text.chars() {
        if c.is_ascii_hexdigit() {
            run.push(c);
            continue;
        }
        out.push_str(if run.len() >= min { HIDDEN } else { &run });
        run.clear();
        out.push(c);
    }
    out.push_str(if run.len() >= min { HIDDEN } else { &run });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "flux-engine-log-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[cfg(unix)]
    fn mode(path: &Path) -> u32 {
        use std::os::unix::fs::PermissionsExt;
        fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn redacts_logins_queries_headers_and_tokens() {
        let token = "ab".repeat(32);
        let gate = format!("flux-0123456789abcdef01:{}", "cd".repeat(24));
        let cases = [
            (
                "via http://user:pass@127.0.0.1:8080/x",
                "via http://***@127.0.0.1:8080/x",
            ),
            (
                "socks5h://user@10.0.0.1:1080 refused",
                "socks5h://***@10.0.0.1:1080 refused",
            ),
            (
                "GET https://cdn.test/a.m3u8?sig=1&t=2 done",
                "GET https://cdn.test/a.m3u8?*** done",
            ),
            (
                "\"https://u:p@h.test/p?q=1\"",
                "\"https://***@h.test/p?***\"",
            ),
            (
                "Authorization: Bearer abc.def-ghi",
                "Authorization: Bearer ***",
            ),
            (
                "proxy-authorization=basic Zm9vOmJhcg==, next",
                "proxy-authorization=basic ***, next",
            ),
            ("Cookie: sid=1; theme=dark", "Cookie: ***"),
            ("set-cookie: a=b; Path=/\r", "set-cookie: ***\r"),
            ("--cookies /tmp/jar.txt", "--cookies /tmp/jar.txt"),
            (
                "FLUX Engine running on http://127.0.0.1:3001",
                "FLUX Engine running on http://127.0.0.1:3001",
            ),
            (
                "info hash 0123456789abcdef0123456789abcdef01234567",
                "info hash 0123456789abcdef0123456789abcdef01234567",
            ),
        ];
        for (line, expected) in cases {
            assert_eq!(redact(line), expected, "{line}");
        }
        assert_eq!(redact(&format!("token {token} ok")), "token *** ok");
        assert_eq!(
            redact(&format!("gate {gate} refused")),
            "gate flux-0123456789abcdef01:*** refused"
        );
        assert_eq!(redact("Straße und Ünïcode://x"), "Straße und Ünïcode://x");
    }

    #[test]
    fn rotates_within_the_limit_and_keeps_two_older_files() {
        let dir = scratch("rotate");
        let mut log = EngineLog::open_with(&dir, 100, 2).unwrap();
        for n in 0..40 {
            log.write_line(&format!("line {n:02} {}", "x".repeat(20)))
                .unwrap();
        }
        let current = fs::read_to_string(dir.join("engine.log")).unwrap();
        assert!(current.len() <= 100, "{}", current.len());
        assert!(current.contains("line 39"));
        assert!(dir.join("engine.log.1").exists());
        assert!(dir.join("engine.log.2").exists());
        assert!(!dir.join("engine.log.3").exists());
        let total: u64 = ["engine.log", "engine.log.1", "engine.log.2"]
            .iter()
            .map(|n| fs::metadata(dir.join(n)).unwrap().len())
            .sum();
        assert!(total <= 300, "{total}");
        drop(log);
        // A file over the limit from an earlier run moves aside at the next start.
        fs::write(dir.join("engine.log"), "y".repeat(150)).unwrap();
        let log = EngineLog::open_with(&dir, 100, 2).unwrap();
        assert_eq!(fs::metadata(log.path()).unwrap().len(), 0);
        assert_eq!(
            fs::read_to_string(dir.join("engine.log.1")).unwrap(),
            "y".repeat(150)
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn makes_the_folder_and_files_owner_only_also_from_an_older_version() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("modes");
        fs::create_dir_all(&dir).unwrap();
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
        for name in ["engine.log", "engine.log.1"] {
            fs::write(dir.join(name), "old\n").unwrap();
            fs::set_permissions(dir.join(name), fs::Permissions::from_mode(0o644)).unwrap();
        }
        let mut log = EngineLog::open(&dir).unwrap();
        log.write_line("new").unwrap();
        assert_eq!(mode(&dir), 0o700);
        assert_eq!(mode(&dir.join("engine.log")), 0o600);
        assert_eq!(mode(&dir.join("engine.log.1")), 0o600);
        assert_eq!(
            fs::read_to_string(dir.join("engine.log")).unwrap(),
            "old\nnew\n"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn replaces_a_link_in_place_of_the_log() {
        let dir = scratch("link");
        fs::create_dir_all(&dir).unwrap();
        let elsewhere = dir.join("elsewhere.txt");
        fs::write(&elsewhere, "keep\n").unwrap();
        std::os::unix::fs::symlink(&elsewhere, dir.join("engine.log")).unwrap();
        let mut log = EngineLog::open(&dir).unwrap();
        log.write_line("line").unwrap();
        assert!(!fs::symlink_metadata(dir.join("engine.log"))
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&elsewhere).unwrap(), "keep\n");
        assert_eq!(mode(&dir.join("engine.log")), 0o600);
        fs::remove_dir_all(&dir).unwrap();
    }
}
