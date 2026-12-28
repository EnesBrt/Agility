use serde::{Deserialize, Serialize};
use time::{Date, macros::format_description};
use uuid::Uuid;

use super::{Error, Result, Stage, tasks::codes};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Review {
    Sessions { count: u16 },
    Date { date: String },
    Goal {},
}

impl Review {
    // Store the calendar day as selected, independent of the device's time zone.
    pub(crate) fn fields(&self) -> Result<(Option<u16>, Option<&str>)> {
        match self {
            Self::Goal {} => Ok((None, None)),
            Self::Sessions { count } if (1..=999).contains(count) => Ok((Some(*count), None)),
            Self::Date { date }
                if date.len() == 10
                    && Date::parse(date, format_description!("[year]-[month]-[day]"))
                        .is_ok_and(|d| d.year() > 0) =>
            {
                Ok((None, Some(date)))
            }
            _ => Err(Error::InvalidReview),
        }
    }

    pub(crate) fn stored(count: Option<u16>, date: Option<String>) -> Result<Self> {
        let value = match (count, date) {
            (None, None) => Self::Goal {},
            (Some(count), None) => Self::Sessions { count },
            (None, Some(date)) => Self::Date { date },
            _ => return Err(Error::InvalidWorkspace),
        };
        value.fields().map_err(|_| Error::InvalidWorkspace)?;
        Ok(value)
    }
}

codes!(GoalOutcome {
    Met => "met",
    Partial => "partial",
    Unmet => "unmet",
    Changed => "changed",
});

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Assessment {
    pub outcome: Option<GoalOutcome>,
    pub result: String,
    pub improvement: String,
}

impl Assessment {
    pub(crate) fn normalize(&self, end: bool) -> Result<Self> {
        if end && self.outcome.is_none() {
            return Err(Error::MissingOutcome);
        }
        if self.result.contains('\0') || self.improvement.contains('\0') {
            return Err(Error::InvalidAssessment);
        }
        Ok(Self {
            outcome: self.outcome,
            result: self.result.trim().to_owned(),
            improvement: self.improvement.trim().to_owned(),
        })
    }

    pub(crate) fn empty(&self) -> bool {
        self.outcome.is_none() && self.result.is_empty() && self.improvement.is_empty()
    }
}

pub(crate) fn sprint_goal(goal: &str) -> Result<&str> {
    if goal.trim().is_empty() || goal.contains(['\0', '\r', '\n']) {
        return Err(Error::InvalidSprintGoal);
    }
    Ok(goal.trim())
}

pub(crate) fn session_note(note: &str) -> Result<&str> {
    if note.contains('\0') {
        return Err(Error::InvalidSessionNote);
    }
    Ok(note.trim())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Selection {
    pub task_id: Uuid,
    pub optional: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum SprintAction {
    Save {
        project_id: Uuid,
        id: Option<Uuid>,
        goal: String,
        review: Review,
        items: Vec<Selection>,
        start: bool,
    },
    Review {
        project_id: Uuid,
        id: Uuid,
        assessment: Assessment,
        end: bool,
    },
    LogSession {
        project_id: Uuid,
        id: Uuid,
        note: String,
    },
    RemoveSession {
        project_id: Uuid,
        id: Uuid,
        session_id: Uuid,
    },
    Discard {
        project_id: Uuid,
        id: Uuid,
    },
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SprintItem {
    pub task_id: String,
    pub optional: bool,
    pub stage_at_end: Option<Stage>,
    pub title_at_end: Option<String>,
    pub column_at_end: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkSession {
    pub id: String,
    pub logged_at: i64,
    pub note: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Sprint {
    pub id: String,
    pub number: i64,
    pub goal: String,
    pub review: Review,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    pub items: Vec<SprintItem>,
    pub sessions: Vec<WorkSession>,
    pub assessment: Option<Assessment>,
}
