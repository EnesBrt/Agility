mod cycles;
mod dependencies;
mod git;
mod journal;
mod planning;
mod releases;
mod retrospectives;
mod roadmap;
mod search;
mod sprints;
mod tasks;
mod workflow;

pub use cycles::*;
pub use dependencies::*;
pub use git::*;
pub use journal::*;
pub use planning::*;
pub use releases::*;
pub use retrospectives::*;
pub use roadmap::*;
pub use search::*;
pub use sprints::*;
pub use tasks::*;
pub use workflow::*;

use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub type Result<T> = std::result::Result<T, Error>;

/// Only stable, actionable codes cross the webview boundary.
#[derive(Debug, PartialEq, Eq, Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum Error {
    InvalidProject,
    InvalidRelease,
    ReleaseNotReady,
    ReleaseRisk,
    GitUnavailable,
    InvalidRepository,
    MissingBranch,
    InvalidGitLink,
    InvalidReflection,
    InvalidJournal,
    InvalidVersion,
    DuplicateVersion,
    VersionConflict,
    InvalidSprintGoal,
    InvalidReview,
    MissingOutcome,
    InvalidAssessment,
    InvalidScope,
    MissingEssential,
    SprintChanged,
    InvalidSessionNote,
    InvalidTask,
    InvalidView,
    DuplicateView,
    InvalidLabels,
    InvalidEstimate,
    InvalidParent,
    HasChildren,
    InvalidCriteria,
    InvalidBlocker,
    InvalidDependency,
    DependencyCycle,
    BlockedTask,
    InvalidCheck,
    DuplicateCheck,
    PendingChecks,
    UpgradeFailed,
    InvalidMove,
    WipLimit,
    InvalidWorkflow,
    InvalidNote,
    FocusConflict,
    ExpiredEditor,
    StaleWorkspace,
    Busy,
    Full,
    Storage,
    MissingWorkspace,
    InvalidWorkspace,
    NewerVersion,
    InvalidBackup,
    BackupExists,
    BackupExtension,
    BackupLocation,
    RestoreUnconfirmed,
    PendingDraft,
    Unavailable,
}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        match error.kind() {
            std::io::ErrorKind::StorageFull => Self::Full,
            std::io::ErrorKind::AlreadyExists => Self::BackupExists,
            _ => Self::Storage,
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        use rusqlite::ErrorCode::*;
        match error.sqlite_error_code() {
            Some(DatabaseBusy | DatabaseLocked) => Self::Busy,
            Some(DiskFull) => Self::Full,
            Some(DatabaseCorrupt | NotADatabase) => Self::InvalidWorkspace,
            _ => Self::Storage,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Appearance {
    System,
    Light,
    Dark,
}

impl Appearance {
    pub fn value(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }

    pub fn parse(value: &str) -> Result<Self> {
        match value {
            "system" => Ok(Self::System),
            "light" => Ok(Self::Light),
            "dark" => Ok(Self::Dark),
            _ => Err(Error::InvalidWorkspace),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub session: Uuid,
    pub revision: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Change {
    pub version: Version,
    pub operation_id: Uuid,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectInput {
    pub id: Option<Uuid>,
    pub name: String,
    pub goal: String,
    // Omitted on a rename by a caller that isn't editing the definition.
    pub definition: Option<Vec<String>>,
}

impl ProjectInput {
    pub fn normalize(self) -> Result<Self> {
        let name = self.name.trim();
        let goal = self.goal.trim();
        if name.is_empty() || name.contains(['\0', '\n', '\r']) || goal.contains('\0') {
            return Err(Error::InvalidProject);
        }
        let definition = self.definition.map(normalize_definition).transpose()?;
        Ok(Self {
            id: self.id,
            name: name.to_owned(),
            goal: goal.to_owned(),
            definition,
        })
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub columns: Vec<BoardColumn>,
    pub id: String,
    pub code: String,
    pub name: String,
    pub goal: String,
    pub definition: Vec<String>,
    pub retrospectives: Vec<Retrospective>,
    pub cycles: Vec<TaskCycle>,
    pub tracking_since: i64,
    pub git: ProjectGit,
    pub journal: Vec<JournalEntry>,
    pub versions: Vec<ProductVersion>,
    pub sprints: Vec<Sprint>,
    pub open_count: usize,
    pub resume_id: Option<String>,
    pub tasks: Vec<Task>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Home {
    pub version: Version,
    pub appearance: Appearance,
    pub projects: Vec<Project>,
    pub archived_projects: Vec<Project>,
    pub resume_id: Option<String>,
    pub focus_id: Option<String>,
    pub has_recovery: bool,
    pub views: Vec<SavedView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryCopy {
    pub id: Uuid,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub token: Uuid,
    pub captured_at: i64,
    pub first_project: Option<String>,
    pub projects: i64,
    pub tasks: i64,
    pub archived_projects: i64,
    pub archived_tasks: i64,
    pub sprints: i64,
    pub ended_sprints: i64,
    pub work_sessions: i64,
    pub reviews: i64,
    pub review_drafts: i64,
    pub versions: i64,
    pub shipped: i64,
    pub journal_entries: i64,
    pub git_links: i64,
    pub retrospectives: i64,
    pub retrospective_drafts: i64,
}

pub fn now_ms() -> Result<i64> {
    let elapsed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| Error::Storage)?;
    i64::try_from(elapsed.as_millis()).map_err(|_| Error::Storage)
}

pub fn project_code(name: &str, taken: &HashSet<String>) -> String {
    let mut base: String = name
        .to_uppercase()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(2)
        .collect();
    if base.is_empty() {
        base.push('P');
    }
    let mut code = base.clone();
    let mut suffix = 2;
    while taken.contains(&code) {
        code = format!("{base}{suffix}");
        suffix += 1;
    }
    code
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefixes_are_unique_even_for_non_latin_project_names() {
        let taken = HashSet::from(["AG".into(), "AG2".into(), "P".into()]);
        assert_eq!(project_code("Agility", &taken), "AG3");
        assert_eq!(project_code("🌙", &taken), "P2");
        assert_eq!(project_code("Été 25", &taken), "T2");
    }
}
