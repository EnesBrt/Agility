use super::{Error, Result, tasks::codes};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

codes!(Availability { Blocked => "blocked", Available => "available" });

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Links {
    pub depends_on: Vec<Uuid>,
    pub reason: String,
    pub unblock: String,
}
impl Links {
    pub(crate) fn validate(&self, owner: Uuid) -> Result<()> {
        let mut seen = HashSet::new();
        if self
            .depends_on
            .iter()
            .any(|id| *id == owner || !seen.insert(*id))
        {
            return Err(Error::InvalidDependency);
        }
        if (self.reason.is_empty() && !self.unblock.is_empty())
            || self.reason.trim() != self.reason
            || self.unblock.trim() != self.unblock
            || self.reason.contains(['\n', '\r', '\0'])
            || self.unblock.contains('\0')
        {
            return Err(Error::InvalidBlocker);
        }
        Ok(())
    }
}
