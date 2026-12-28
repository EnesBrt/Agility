use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use super::{
    CheckStatus, Error, Kind, Project, Result, Stage, tasks::codes, valid_day, valid_line,
};

codes!(ReleaseStatus { Pending => "pending", Failed => "failed", Passed => "passed" });

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ReleaseCheck {
    pub label: String,
    pub status: ReleaseStatus,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReleaseReview {
    pub date: String,
    pub summary: String,
    pub risks: String,
    pub checks: Vec<ReleaseCheck>,
    pub omitted: Vec<Uuid>,
}

impl ReleaseReview {
    pub(crate) fn validate(&self) -> Result<()> {
        let mut seen = HashSet::new();
        if !valid_day(&self.date)
            || self.risks.contains('\0')
            || self.summary.contains('\0')
            || self
                .checks
                .iter()
                .any(|c| !valid_line(&c.label) || !seen.insert(c.label.to_lowercase()))
            || self.omitted.iter().collect::<HashSet<_>>().len() != self.omitted.len()
        {
            return Err(Error::InvalidRelease);
        }
        Ok(())
    }

    pub(crate) fn passed(&self) -> bool {
        self.checks
            .iter()
            .all(|c| c.status == ReleaseStatus::Passed)
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShippedTask {
    pub task_id: String,
    pub code: String,
    pub title: String,
    pub kind: Kind,
    pub required: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct ShippedSprint {
    pub number: i64,
    pub goal: String,
    pub tasks: i64,
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Shipment {
    pub changes: Vec<ShippedTask>,
    pub sprints: Vec<ShippedSprint>,
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Release {
    pub review: Option<ReleaseReview>,
    pub warnings: Vec<String>,
    pub shipment: Option<Shipment>,
}

// The UI and the transaction use the same assessment. Only a shipment freezes
// these findings. An unfinished optional task returns to unscheduled work.
pub(crate) fn assess_releases(project: &mut Project) {
    let tasks: HashMap<_, _> = project.tasks.iter().map(|t| (t.id.as_str(), t)).collect();
    for version in &mut project.versions {
        let release = &mut version.release;
        if release.shipment.is_some() {
            continue;
        }
        for m in &version.plan.milestones {
            if !m.done {
                release
                    .warnings
                    .push(format!("Open milestone · {}", m.name));
            }
        }
        for row in &version.plan.scope {
            let Some(task) = tasks.get(row.task_id.to_string().as_str()) else {
                continue;
            };
            let code = &task.code;
            if !row.required && task.stage != Stage::Done {
                release.warnings.push(format!(
                    "{code} · Unfinished optional task will be unscheduled · {}",
                    task.title
                ));
            }
            if !task.links.reason.is_empty() {
                release
                    .warnings
                    .push(format!("{code} · Blocked · {}", task.links.reason));
            }
            for id in &task.links.depends_on {
                if let Some(other) = tasks.get(id.to_string().as_str())
                    && other.stage != Stage::Done
                {
                    release.warnings.push(format!(
                        "{code} · Waiting on {} · {}",
                        other.code, other.title
                    ));
                }
            }
            for item in &task.plan.criteria {
                if !item.met {
                    release
                        .warnings
                        .push(format!("{code} · Unmet criterion · {}", item.description));
                }
            }
            for check in &task.checks {
                let reason = match check.status {
                    CheckStatus::Passed => continue,
                    CheckStatus::Pending => "Pending check",
                    CheckStatus::Skipped => "Skipped check",
                };
                release
                    .warnings
                    .push(format!("{code} · {reason} · {}", check.label));
            }
        }
    }
}
