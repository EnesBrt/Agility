use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Error, Result, tasks::codes, valid_line};

codes!(JournalKind { Decision => "decision", Problem => "problem", Solution => "solution", Lesson => "lesson" });

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EntryInput {
    pub category: JournalKind,
    pub task_id: Option<Uuid>,
    pub title: String,
    pub body: String,
}
impl EntryInput {
    pub(crate) fn validate(&self) -> Result<()> {
        if !valid_line(&self.title) || self.body.contains('\0') {
            return Err(Error::InvalidJournal);
        }
        Ok(())
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub id: Uuid,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(flatten)]
    pub entry: EntryInput,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum JournalAction {
    Save { id: Option<Uuid>, entry: EntryInput },
    Remove { id: Uuid },
}
