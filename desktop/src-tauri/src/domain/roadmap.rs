use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use time::{Date, macros::format_description};
use uuid::Uuid;

use super::{Error, Result};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Milestone {
    pub name: String,
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VersionTask {
    pub task_id: Uuid,
    pub required: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReleasePlan {
    pub name: String,
    pub goals: Vec<String>,
    pub target: Option<String>,
    pub milestones: Vec<Milestone>,
    pub scope: Vec<VersionTask>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductVersion {
    pub id: Uuid,
    #[serde(flatten)]
    pub plan: ReleasePlan,
    pub release: super::Release,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum RoadmapAction {
    Review {
        id: Uuid,
        review: super::ReleaseReview,
        ship: bool,
        acknowledge: bool,
    },
    Save {
        id: Option<Uuid>,
        plan: ReleasePlan,
    },
    Move {
        id: Uuid,
        task_id: Uuid,
        destination: Option<Uuid>,
    },
    Remove {
        id: Uuid,
    },
}

pub(crate) fn valid_day(day: &str) -> bool {
    day.len() == 10
        && Date::parse(day, format_description!("[year]-[month]-[day]")).is_ok_and(|d| d.year() > 0)
}

pub(crate) fn valid_line(s: &str) -> bool {
    !s.is_empty() && s == s.trim() && !s.contains(['\0', '\r', '\n'])
}

impl ReleasePlan {
    pub fn validate(&self) -> Result<()> {
        let mut goals = HashSet::new();
        let mut names = HashSet::new();
        let mut tasks = HashSet::new();
        if !valid_line(&self.name)
            || self.target.as_deref().is_some_and(|s| !valid_day(s))
            || self
                .goals
                .iter()
                .any(|g| !valid_line(g) || !goals.insert(g.to_lowercase()))
            || self
                .milestones
                .iter()
                .any(|m| !valid_line(&m.name) || !names.insert(m.name.to_lowercase()))
            || self.scope.iter().any(|entry| !tasks.insert(entry.task_id))
        {
            return Err(Error::InvalidVersion);
        }
        Ok(())
    }
}
