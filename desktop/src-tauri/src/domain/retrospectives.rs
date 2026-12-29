use super::{Error, Result, tasks::codes};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

codes!(ExperimentOutcome { Helped => "helped", Mixed => "mixed", Unhelpful => "unhelpful", Untested => "untested" });

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Reflection {
    pub sprint_id: Option<Uuid>,
    pub outcome: Option<ExperimentOutcome>,
    pub worked: String,
    pub friction: String,
    pub improvement: String,
}

impl Reflection {
    pub(crate) fn validate(&self, previous: &str, finish: bool) -> Result<()> {
        if [
            self.worked.as_str(),
            &self.friction,
            &self.improvement,
            previous,
        ]
        .iter()
        .any(|s| s.contains('\0'))
            || previous.trim().is_empty() && self.outcome.is_some()
            || finish
                && (self.improvement.trim().is_empty()
                    || (self.worked.trim().is_empty() && self.friction.trim().is_empty())
                    || !previous.trim().is_empty() && self.outcome.is_none())
        {
            return Err(Error::InvalidReflection);
        }
        Ok(())
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Retrospective {
    pub id: Uuid,
    pub completed_at: Option<i64>,
    pub previous: String,
    #[serde(flatten)]
    pub reflection: Reflection,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum RetroAction {
    Save {
        id: Option<Uuid>,
        reflection: Reflection,
        finish: bool,
    },
    Discard {
        id: Uuid,
    },
}
