use super::{Error, Result, tasks::codes};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

codes!(Level {
    Task => "task",
    Epic => "epic",
    Story => "story",
    Subtask => "subtask",
});

impl Level {
    /// A parent always has a strictly higher role. This makes cycles
    /// impossible even when an existing card changes level.
    pub(crate) fn accepts(self, parent: Option<Self>) -> bool {
        match self {
            Self::Task | Self::Epic => parent.is_none(),
            Self::Story => matches!(parent, None | Some(Self::Epic)),
            Self::Subtask => matches!(parent, Some(Self::Task | Self::Story)),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Criterion {
    pub description: String,
    pub met: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Plan {
    pub level: Level,
    pub parent_id: Option<Uuid>,
    pub estimate_minutes: Option<i64>,
    pub criteria: Vec<Criterion>,
}

impl Default for Plan {
    fn default() -> Self {
        Self {
            level: Level::Task,
            parent_id: None,
            estimate_minutes: None,
            criteria: Vec::new(),
        }
    }
}

impl Plan {
    pub(crate) fn validate(&self) -> Result<()> {
        if self
            .estimate_minutes
            .is_some_and(|n| !(1..=i64::from(i32::MAX)).contains(&n))
        {
            return Err(Error::InvalidEstimate);
        }
        let mut seen = HashSet::new();
        for entry in &self.criteria {
            let text = &entry.description;
            if text.is_empty()
                || text.trim() != text
                || text.contains(['\0', '\r', '\n'])
                || !seen.insert(text)
            {
                return Err(Error::InvalidCriteria);
            }
        }
        Ok(())
    }
}
