//! Optional local Git reads. The storage worker never waits for a subprocess.
use crate::domain::{CommitInfo, Error, RepositoryView, Result, valid_branch, valid_oid};
use std::{
    env,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

const MAX_BYTES: u64 = 2 * 1024 * 1024;

fn executable() -> Result<PathBuf> {
    let paths = env::var_os("PATH").unwrap_or_default();
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    env::split_paths(&paths)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|file| file.is_file())
        .ok_or(Error::GitUnavailable)
}

// Keep stdin closed and drain bounded stdout on another thread. A stalled
// filesystem or subprocess should never stall the app or a workspace write.
fn run(root: &Path, args: &[&str]) -> Result<Vec<u8>> {
    let mut command = Command::new(executable()?);
    for (key, _) in env::vars_os() {
        if key
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("GIT_")
        {
            command.env_remove(key);
        }
    }
    command
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .args([
            "--no-pager",
            "--no-optional-locks",
            "--no-replace-objects",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "protocol.allow=never",
            "-c",
            "log.showSignature=false",
            "-c",
            "i18n.logOutputEncoding=UTF-8",
        ])
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn().map_err(|_| Error::GitUnavailable)?;
    let stdout = child.stdout.take().ok_or(Error::GitUnavailable)?;
    let reader = thread::spawn(move || {
        let mut output = vec![];
        stdout
            .take(MAX_BYTES + 1)
            .read_to_end(&mut output)
            .map_err(|_| Error::GitUnavailable)?;
        if output.len() as u64 > MAX_BYTES {
            return Err(Error::GitUnavailable);
        }
        Ok(output)
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => return Err(Error::InvalidRepository),
            Ok(None) if start.elapsed() < Duration::from_secs(5) => {
                thread::sleep(Duration::from_millis(10))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Error::GitUnavailable);
            }
        }
    }
    reader.join().map_err(|_| Error::GitUnavailable)?
}

#[derive(Debug)]
pub struct LocalRepository(pub(crate) PathBuf);
impl LocalRepository {
    pub fn select(root: &Path) -> Result<Self> {
        let root = root.canonicalize().map_err(|_| Error::InvalidRepository)?;
        let local = Self(root);
        local.check()?;
        Ok(local)
    }
    fn check(&self) -> Result<()> {
        if !self.0.join(".git").exists()
            || !self.0.is_absolute()
            || self
                .0
                .canonicalize()
                .map_err(|_| Error::InvalidRepository)?
                != self.0
        {
            return Err(Error::InvalidRepository);
        }
        let inside = run(
            &self.0,
            &["rev-parse", "--is-inside-work-tree", "--show-prefix"],
        )?;
        if String::from_utf8_lossy(&inside).trim() != "true" {
            return Err(Error::InvalidRepository);
        }
        Ok(())
    }
}

pub struct HistoryRequest {
    pub(crate) local: LocalRepository,
    pub(crate) branch: Option<String>,
    pub(crate) preferred: Vec<String>,
}
impl HistoryRequest {
    pub fn read(self) -> Result<RepositoryView> {
        self.local.check()?;
        let root = &self.local.0;
        let refs = run(
            root,
            &[
                "for-each-ref",
                "--format=%(HEAD)%09%(refname:lstrip=2)",
                "refs/heads/",
            ],
        )?;
        let mut current = None;
        let mut branches = vec![];
        for line in refs.split(|b| *b == b'\n') {
            let Ok(line) = std::str::from_utf8(line) else {
                continue;
            };
            let Some((head, name)) = line.trim_end_matches('\r').split_once('\t') else {
                continue;
            };
            if valid_branch(name) {
                if head == "*" {
                    current = Some(name.to_owned());
                }
                branches.push(name.to_owned());
            }
        }
        // Only full refs from this repository's own enumeration reach Git.
        let branch = match self.branch {
            Some(requested) => Some(
                branches
                    .iter()
                    .find(|b| **b == requested)
                    .cloned()
                    .ok_or(Error::MissingBranch)?,
            ),
            None => current
                .clone()
                .filter(|b| self.preferred.contains(b))
                .or_else(|| {
                    branches
                        .iter()
                        .find(|b| self.preferred.contains(*b))
                        .cloned()
                })
                .or_else(|| current.clone()),
        };
        let reference = branch
            .as_ref()
            .map(|b| format!("refs/heads/{b}"))
            .unwrap_or_else(|| "HEAD".into());
        let has_head =
            branch.is_some() || run(root, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_ok();
        let mut commits = vec![];
        if has_head {
            let data = run(
                root,
                &[
                    "log",
                    "-60",
                    "--no-color",
                    "--no-decorate",
                    "--no-show-signature",
                    "--no-patch",
                    "-z",
                    "--format=%H%x09%ct%x09%s",
                    &reference,
                    "--",
                ],
            )?;
            for line in data.split(|b| *b == 0).filter(|s| !s.is_empty()) {
                let row = String::from_utf8_lossy(line);
                let mut fields = row.splitn(3, '\t');
                let id = fields
                    .next()
                    .filter(|id| valid_oid(id))
                    .ok_or(Error::InvalidRepository)?;
                let at = fields
                    .next()
                    .and_then(|t| t.parse::<i64>().ok())
                    .and_then(|t| t.checked_mul(1000))
                    .filter(|ms| (0..=253_402_300_799_999).contains(ms))
                    .ok_or(Error::InvalidRepository)?;
                let subject = fields
                    .next()
                    .unwrap_or_default()
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(500)
                    .collect();
                commits.push(CommitInfo {
                    id: id.to_owned(),
                    at,
                    subject,
                });
            }
        }
        Ok(RepositoryView {
            folder: root.to_string_lossy().into_owned(),
            current,
            branch,
            branches,
            commits,
        })
    }
}
