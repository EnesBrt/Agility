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

codes!(Stage {
    Backlog => "backlog",
    Ready => "ready",
    InProgress => "in_progress",
    Testing => "testing",
    Done => "done",
});
codes!(Kind { Idea => "idea", Feature => "feature", Bug => "bug" });
codes!(Priority { Low => "low", Normal => "normal", High => "high" });

impl Stage {
    pub fn eligible(self) -> bool {
        matches!(self, Self::InProgress | Self::Testing)
    }
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Details {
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
    Add {
        project_id: Uuid,
        details: Details,
    },
    Edit {
        id: Uuid,
        details: Details,
    },
    Move {
        id: Uuid,
        stage: Stage,
        before: Option<Uuid>,
        confirm_focus: Option<Uuid>,
    },
    Resume {
        id: Uuid,
        confirm_focus: Option<Uuid>,
    },
    Archive {
        id: Uuid,
        archived: bool,
    },
    DiscardDraft {
        id: Uuid,
    },
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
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
