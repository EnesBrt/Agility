use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Error, Result};

// Keep the wire and on-disk codes independent of the labels drawn by the UI.
macro_rules! codes {
    ($name:ident { $($variant:ident => $code:literal),+ $(,)? }) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
        pub enum $name {
            $(#[serde(rename = $code)] $variant),+
        }

        impl $name {
            pub fn code(self) -> &'static str {
                match self { $(Self::$variant => $code),+ }
            }

            pub fn parse(value: &str) -> Result<Self> {
                match value {
                    $($code => Ok(Self::$variant),)+
                    _ => Err(Error::InvalidWorkspace),
                }
            }
        }
    };
}
pub(super) use codes;

codes!(Stage {
    Backlog => "backlog",
    Ready => "ready",
    InProgress => "in_progress",
    Testing => "testing",
    Done => "done",
});
codes!(Kind { Idea => "idea", Feature => "feature", Bug => "bug" });
codes!(Priority { Low => "low", Normal => "normal", High => "high" });
codes!(CheckStatus { Pending => "pending", Passed => "passed", Skipped => "skipped" });

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub id: String,
    pub label: String,
    pub from_project: bool,
    pub status: CheckStatus,
}

pub fn check_label(label: &str) -> Result<&str> {
    if label.trim().is_empty() || label.contains(['\0', '\r', '\n']) {
        return Err(Error::InvalidCheck);
    }
    Ok(label.trim())
}

pub(super) fn normalize_definition(labels: Vec<String>) -> Result<Vec<String>> {
    let mut seen = std::collections::HashSet::new();
    labels
        .iter()
        .map(|label| {
            let label = check_label(label)?;
            if !seen.insert(label) {
                return Err(Error::DuplicateCheck);
            }
            Ok(label.to_owned())
        })
        .collect()
}

impl Stage {
    pub fn eligible(self) -> bool {
        matches!(self, Self::InProgress | Self::Testing)
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Details {
    #[serde(default)]
    pub plan: super::Plan,
    #[serde(default)]
    pub labels: Vec<String>,
    pub title: String,
    pub description: String,
    pub kind: Kind,
    pub priority: Priority,
}

impl Details {
    pub fn validate(&self) -> Result<()> {
        if self.title.trim().is_empty()
            || self.title.contains(['\0', '\n', '\r'])
            || self.description.contains('\0')
        {
            return Err(Error::InvalidTask);
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum TaskAction {
    SaveView {
        id: Option<Uuid>,
        name: String,
        filters: super::Filters,
    },
    RemoveView {
        id: Uuid,
    },
    GitLink {
        project_id: Uuid,
        link: super::GitLink,
        linked: bool,
    },
    Retro {
        project_id: Uuid,
        action: super::RetroAction,
    },
    Journal {
        project_id: Uuid,
        action: super::JournalAction,
    },
    Roadmap {
        project_id: Uuid,
        action: super::RoadmapAction,
    },
    ConfigureBoard {
        project_id: Uuid,
        columns: Vec<super::BoardColumn>,
        #[serde(default)]
        proceed_limit: bool,
    },
    Add {
        project_id: Uuid,
        #[serde(default)]
        proceed_limit: bool,
        details: Details,
    },
    Edit {
        id: Uuid,
        details: Details,
    },
    Move {
        id: Uuid,
        column_id: Option<Uuid>,
        #[serde(default)]
        proceed_limit: bool,
        stage: Stage,
        before: Option<Uuid>,
        confirm_focus: Option<Uuid>,
        #[serde(default)]
        proceed_blocked: bool,
        #[serde(default)]
        skip_pending: bool,
    },
    SetLinks {
        id: Uuid,
        links: super::Links,
    },
    SetCriterion {
        id: Uuid,
        index: u32,
        met: bool,
    },
    SaveCheck {
        id: Uuid,
        check_id: Option<Uuid>,
        label: String,
    },
    RemoveCheck {
        id: Uuid,
        check_id: Uuid,
    },
    SetCheck {
        id: Uuid,
        check_id: Uuid,
        status: CheckStatus,
    },
    ApplyDefinition {
        id: Uuid,
    },
    Resume {
        id: Uuid,
        confirm_focus: Option<Uuid>,
        #[serde(default)]
        proceed_blocked: bool,
    },
    Archive {
        id: Uuid,
        #[serde(default)]
        proceed_limit: bool,
        archived: bool,
    },
    DiscardDraft {
        id: Uuid,
    },
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub column_id: Option<Uuid>,
    pub links: super::Links,
    pub plan: super::Plan,
    pub labels: Vec<String>,
    pub created_at: i64,
    pub id: String,
    pub code: String,
    pub title: String,
    pub description: String,
    pub kind: Kind,
    pub priority: Priority,
    pub stage: Stage,
    pub archived: bool,
    pub last_active_at: Option<i64>,
    pub paused_at: Option<i64>,
    pub note: Option<Note>,
    pub draft: Option<Note>,
    pub checks_started: bool,
    pub checks: Vec<Check>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fields {
    pub last_result: String,
    pub next_action: String,
    pub reference: String,
}

impl Fields {
    pub fn validate(&self, allow_blank: bool) -> Result<()> {
        let values = [&self.last_result, &self.next_action, &self.reference];
        if values.iter().any(|field| field.contains('\0'))
            || (!allow_blank && values.iter().all(|field| field.trim().is_empty()))
        {
            return Err(Error::InvalidNote);
        }
        Ok(())
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Note {
    #[serde(flatten)]
    pub fields: Fields,
    pub at: i64,
}

#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Edit {
    pub id: Uuid,
    pub token: Uuid,
    pub sequence: u32,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Finish {
    // The editor closed without confirming the note. Preserve any autosave.
    Leave,
    Discard,
    Save { note: NoteChange, pause: bool },
}

#[derive(Debug, Deserialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum NoteChange {
    Keep,
    Replace { fields: Fields },
    Clear,
}

/// Return the new insertion point in the full destination, after removing the
/// moving task. A missing anchor is different from an omitted one.
pub fn insert_before(column: &mut Vec<String>, id: &str, before: Option<Uuid>) -> Result<usize> {
    let index = if let Some(anchor) = before {
        let anchor = anchor.to_string();
        column
            .iter()
            .position(|item| *item == anchor)
            .ok_or(Error::InvalidMove)?
    } else {
        column.len()
    };
    column.insert(index, id.to_owned());
    Ok(index)
}
