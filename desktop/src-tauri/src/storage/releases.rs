use rusqlite::{Connection, params};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use super::roadmap::{active_project, editable};
use crate::domain::{
    Error, Kind, Release, ReleaseCheck, ReleaseReview, ReleaseStatus, Result, Shipment,
    ShippedSprint, ShippedTask, Stage, valid_line,
};

pub(super) fn review(
    db: &Connection,
    project_id: Uuid,
    id: Uuid,
    review: ReleaseReview,
    ship: bool,
    acknowledge: bool,
) -> Result<()> {
    let key = id.to_string();
    let project = project_id.to_string();
    active_project(db, &project)?;
    editable(db, &project, id)?;
    review.validate()?;
    let mut find = db.prepare("SELECT 1 FROM version_tasks WHERE version_id=?1 AND task_id=?2")?;
    for task in &review.omitted {
        if !find.exists([&key, &task.to_string()])? {
            return Err(Error::InvalidRelease);
        }
    }

    // Read before writing. In particular a draft's old checks cannot authorize
    // new unchecked work, and client-supplied titles never enter the record.
    let mut delivered = vec![];
    let mut warnings = vec![];
    let mut coverage = vec![];
    if ship {
        let owner = super::read::projects(db)?
            .active
            .into_iter()
            .find(|p| p.id == project)
            .ok_or(Error::InvalidProject)?;
        let version = owner
            .versions
            .into_iter()
            .find(|v| v.id == id)
            .ok_or(Error::InvalidVersion)?;
        let tasks: HashMap<_, _> = owner.tasks.iter().map(|t| (t.id.as_str(), t)).collect();
        if !review.passed() {
            return Err(Error::ReleaseNotReady);
        }
        for member in version.plan.scope {
            let task = tasks
                .get(member.task_id.to_string().as_str())
                .ok_or(Error::InvalidRelease)?;
            if task.stage == Stage::Done {
                delivered.push(ShippedTask {
                    task_id: task.id.clone(),
                    code: task.code.clone(),
                    title: task.title.clone(),
                    kind: task.kind,
                    required: member.required,
                });
            } else if member.required {
                return Err(Error::ReleaseNotReady);
            }
        }
        let ids: HashSet<_> = delivered.iter().map(|t| t.task_id.as_str()).collect();
        if ids.is_empty()
            || review
                .omitted
                .iter()
                .any(|id| !ids.contains(id.to_string().as_str()))
            || review.omitted.len() >= ids.len()
        {
            return Err(Error::InvalidRelease);
        }
        warnings = version.release.warnings;
        if !acknowledge && (!warnings.is_empty() || !review.risks.trim().is_empty()) {
            return Err(Error::ReleaseRisk);
        }
        for sprint in owner.sprints {
            let tasks = sprint
                .items
                .iter()
                .filter(|item| ids.contains(item.task_id.as_str()))
                .count() as i64;
            if tasks > 0 {
                coverage.push(ShippedSprint {
                    number: sprint.number,
                    goal: sprint.goal,
                    tasks,
                });
            }
        }
    }
    db.execute("DELETE FROM release_reviews WHERE version_id=?1", [&key])?;
    db.execute(
        "INSERT INTO release_reviews VALUES (?1,?2,?3,?4,?5)",
        params![key, review.date, review.summary, review.risks, ship],
    )?;
    for (i, c) in review.checks.iter().enumerate() {
        db.execute(
            "INSERT INTO release_checks VALUES (?1,?2,?3,?4)",
            params![key, i as i64, c.label, c.status.code()],
        )?;
    }
    for task in review.omitted {
        db.execute(
            "INSERT INTO release_omissions VALUES (?1,?2)",
            [&key, &task.to_string()],
        )?;
    }
    if ship {
        for t in delivered {
            db.execute(
                "INSERT INTO shipped_tasks VALUES (?1,?2,?3,?4,?5,?6)",
                params![key, t.task_id, t.code, t.title, t.kind.code(), t.required],
            )?;
        }
        for (i, w) in warnings.iter().enumerate() {
            db.execute(
                "INSERT INTO shipped_warnings VALUES (?1,?2,?3)",
                params![key, i as i64, w],
            )?;
        }
        for s in coverage {
            db.execute(
                "INSERT INTO shipped_sprints VALUES (?1,?2,?3,?4)",
                params![key, s.number, s.goal, s.tasks],
            )?;
        }
        db.execute("DELETE FROM version_tasks WHERE version_id=?1", [&key])?;
    }
    Ok(())
}

fn verify(condition: bool) -> Result<()> {
    condition.then_some(()).ok_or(Error::InvalidWorkspace)
}

pub(super) fn load(db: &Connection) -> Result<HashMap<Uuid, Release>> {
    let mut result = HashMap::new();
    let mut heads = db.prepare(
        "SELECT r.version_id,r.release_date,r.summary,r.risks,r.shipped,v.project_id,
        EXISTS(SELECT 1 FROM version_tasks WHERE version_id=v.id)
        FROM release_reviews r JOIN product_versions v ON v.id=r.version_id",
    )?;
    let mut tests = db.prepare(
        "SELECT position,label,status FROM release_checks WHERE version_id=?1 ORDER BY position",
    )?;
    let mut omissions=db.prepare("SELECT o.task_id,EXISTS(SELECT 1 FROM version_tasks v WHERE v.task_id=o.task_id AND v.version_id=o.version_id)
        FROM release_omissions o WHERE o.version_id=?1 ORDER BY o.task_id")?;
    let mut shipped = db.prepare(
        "SELECT s.task_id,s.code,s.title,s.kind,s.required,t.project_id,p.code||'-'||t.number
        FROM shipped_tasks s JOIN tasks t ON t.id=s.task_id JOIN projects p ON p.id=t.project_id
        WHERE s.version_id=?1 ORDER BY t.number",
    )?;
    let mut findings = db.prepare(
        "SELECT position,warning FROM shipped_warnings WHERE version_id=?1 ORDER BY position",
    )?;
    let mut sprints = db.prepare(
        "SELECT number,goal,tasks FROM shipped_sprints WHERE version_id=?1 ORDER BY number",
    )?;
    let mut records = heads.query([])?;
    while let Some(row) = records.next()? {
        let key: String = row.get(0)?;
        let frozen: bool = row.get(4)?;
        let project: String = row.get(5)?;
        let mut review = ReleaseReview {
            date: row.get(1)?,
            summary: row.get(2)?,
            risks: row.get(3)?,
            checks: vec![],
            omitted: vec![],
        };
        let mut checks = tests.query([&key])?;
        while let Some(check) = checks.next()? {
            verify(check.get::<_, i64>(0)? == review.checks.len() as i64)?;
            review.checks.push(ReleaseCheck {
                label: check.get(1)?,
                status: ReleaseStatus::parse(&check.get::<_, String>(2)?)?,
            });
        }
        let mut history = Shipment::default();
        let mut changes = shipped.query([&key])?;
        let mut ids = HashSet::new();
        while let Some(change) = changes.next()? {
            let task = ShippedTask {
                task_id: change.get(0)?,
                code: change.get(1)?,
                title: change.get(2)?,
                kind: Kind::parse(&change.get::<_, String>(3)?)?,
                required: change.get(4)?,
            };
            verify(
                frozen
                    && change.get::<_, String>(5)? == project
                    && change.get::<_, String>(6)? == task.code
                    && valid_line(&task.title),
            )?;
            ids.insert(task.task_id.clone());
            history.changes.push(task);
        }
        let mut excluded = omissions.query([&key])?;
        while let Some(item) = excluded.next()? {
            let id: String = item.get(0)?;
            verify(if frozen {
                ids.contains(&id)
            } else {
                item.get(1)?
            })?;
            review
                .omitted
                .push(id.parse().map_err(|_| Error::InvalidWorkspace)?);
        }
        let mut notes = findings.query([&key])?;
        let mut warnings = vec![];
        while let Some(note) = notes.next()? {
            let text: String = note.get(1)?;
            verify(
                frozen
                    && note.get::<_, i64>(0)? == warnings.len() as i64
                    && !text.is_empty()
                    && !text.contains('\0'),
            )?;
            warnings.push(text);
        }
        let mut coverage = sprints.query([&key])?;
        while let Some(s) = coverage.next()? {
            let sprint = ShippedSprint {
                number: s.get(0)?,
                goal: s.get(1)?,
                tasks: s.get(2)?,
            };
            verify(
                frozen
                    && !sprint.goal.trim().is_empty()
                    && !sprint.goal.contains('\0')
                    && sprint.tasks <= ids.len() as i64,
            )?;
            history.sprints.push(sprint);
        }
        review.validate().map_err(|_| Error::InvalidWorkspace)?;
        verify(
            !frozen
                || (review.passed() && !row.get::<_, bool>(6)? && ids.len() > review.omitted.len()),
        )?;
        result.insert(
            key.parse().map_err(|_| Error::InvalidWorkspace)?,
            Release {
                review: Some(review),
                warnings,
                shipment: frozen.then_some(history),
            },
        );
    }
    Ok(result)
}
