use super::{Error, Result, tasks::codes};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

codes!(GitKind { Branch => "branch", Commit => "commit" });

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GitLink {
    pub task_id: Uuid,
    pub kind: GitKind,
    pub reference: String,
}

pub(crate) fn valid_branch(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('-')
        && !matches!(name, "HEAD" | "@")
        && !name.ends_with('.')
        && !name.contains("..")
        && !name.contains("@{")
        && !name.contains([' ', '~', '^', ':', '?', '*', '[', '\\'])
        && !name.chars().any(char::is_control)
        && name
            .split('/')
            .all(|part| !part.is_empty() && !part.starts_with('.') && !part.ends_with(".lock"))
}

pub(crate) fn valid_oid(id: &str) -> bool {
    matches!(id.len(), 40 | 64)
        && id
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

impl GitLink {
    pub(crate) fn valid(&self) -> bool {
        match self.kind {
            GitKind::Branch => valid_branch(&self.reference),
            GitKind::Commit => valid_oid(&self.reference),
        }
    }
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct ProjectGit {
    pub connected: bool,
    pub links: Vec<GitLink>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct RepositoryView {
    pub folder: String,
    pub current: Option<String>,
    pub branch: Option<String>,
    pub branches: Vec<String>,
    pub commits: Vec<CommitInfo>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct CommitInfo {
    pub id: String,
    pub subject: String,
    pub at: i64,
}
