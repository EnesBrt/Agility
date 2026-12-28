use super::{Error, Result, Stage};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BoardColumn {
    pub id: String,
    pub stage: Stage,
    pub name: String,
    pub limit: Option<u32>,
}

const BASIC: [(Stage, &str); 5] = [
    (Stage::Backlog, "Backlog"),
    (Stage::Ready, "Ready"),
    (Stage::InProgress, "In Progress"),
    (Stage::Testing, "Testing"),
    (Stage::Done, "Done"),
];

pub fn default_columns() -> Vec<BoardColumn> {
    BASIC
        .into_iter()
        .map(|(stage, name)| BoardColumn {
            id: stage.code().to_string(),
            stage,
            name: name.into(),
            limit: None,
        })
        .collect()
}

pub(crate) fn valid_column_name(name: &str, stage: Stage) -> bool {
    !name.is_empty()
        && name.trim() == name
        && !name.contains(['\0', '\r', '\n'])
        && !BASIC
            .iter()
            .any(|(other, label)| *other != stage && name.eq_ignore_ascii_case(label))
}

pub(crate) fn validate_columns(columns: &[BoardColumn]) -> Result<()> {
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    for column in columns {
        if !ids.insert(column.id.as_str())
            || !names.insert(column.name.to_lowercase())
            || !valid_column_name(&column.name, column.stage)
            || column
                .limit
                .is_some_and(|limit| limit == 0 || limit > i32::MAX as u32)
            || (column.id != column.stage.code()
                && !Uuid::parse_str(&column.id).is_ok_and(|id| id.to_string() == column.id))
        {
            return Err(Error::InvalidWorkflow);
        }
    }
    if !BASIC.iter().all(|(stage, _)| ids.contains(stage.code())) {
        return Err(Error::InvalidWorkflow);
    }
    Ok(())
}
