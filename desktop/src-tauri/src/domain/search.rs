use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Error, Kind, Priority, Result, Stage, tasks::codes};

codes!(ViewOrder {
    Board => "board",
    Priority => "priority",
    Title => "title",
    Newest => "newest",
    Recent => "recent",
});

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Filters {
    pub query: String,
    pub availability: Option<super::Availability>,
    pub project_id: Option<Uuid>,
    pub status: String,
    pub kind: Option<Kind>,
    pub priority: Option<Priority>,
    pub label: Option<String>,
    pub sort: ViewOrder,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SavedView {
    pub id: String,
    pub name: String,
    pub filters: Filters,
}

fn single_line(value: &str) -> bool {
    !value.contains(['\0', '\n', '\r']) && value.trim() == value
}

pub(crate) fn valid_label(label: &str) -> bool {
    single_line(label) && !label.is_empty() && !label.contains(',')
}

impl Filters {
    pub(crate) fn validate(&self, name: &str) -> Result<()> {
        if name.is_empty()
            || !single_line(name)
            || !single_line(&self.query)
            || self
                .label
                .as_deref()
                .is_some_and(|label| !valid_label(label))
            || (!matches!(
                self.status.as_str(),
                "open" | "all" | "archived" | "planned"
            ) && Stage::parse(&self.status).is_err())
        {
            return Err(Error::InvalidView);
        }
        Ok(())
    }
}
