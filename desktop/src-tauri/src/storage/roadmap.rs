use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, params};
use uuid::Uuid;

use crate::domain::{
    Error, Milestone, ProductVersion, ReleasePlan, Result, RoadmapAction, VersionTask,
};

pub(super) fn active_project(db: &Connection, project: &str) -> Result<()> {
    db.prepare_cached("SELECT 1 FROM projects WHERE id=?1 AND archived_at_ms IS NULL")?
        .exists([project])?
        .then_some(())
        .ok_or(Error::InvalidProject)
}

pub(super) fn owns_task(db: &Connection, project: &str, task: &str) -> Result<()> {
    db.prepare_cached("SELECT 1 FROM tasks WHERE project_id=?1 AND id=?2")?
        .exists([project, task])?
        .then_some(())
        .ok_or(Error::InvalidTask)
}

pub(super) fn editable(db: &Connection, project: &str, id: Uuid) -> Result<()> {
    db.prepare_cached(
        "SELECT 1 FROM product_versions WHERE project_id=?1 AND id=?2
        AND NOT EXISTS (SELECT 1 FROM release_reviews WHERE version_id=?2 AND shipped=1)",
    )?
    .exists([project, &id.to_string()])?
    .then_some(())
    .ok_or(Error::InvalidVersion)
}

pub(super) fn apply(
    db: &Connection,
    project_id: Uuid,
    action: RoadmapAction,
    next: i64,
) -> Result<()> {
    let project = project_id.to_string();
    active_project(db, &project)?;
    match action {
        RoadmapAction::Review {
            id,
            review,
            ship,
            acknowledge,
        } => return super::releases::review(db, project_id, id, review, ship, acknowledge),
        RoadmapAction::Save { id, plan } => {
            plan.validate()?;
            let key = id.unwrap_or_else(Uuid::new_v4).to_string();
            let mut names =
                db.prepare("SELECT name FROM product_versions WHERE project_id=?1 AND id<>?2")?;
            for name in names.query_map([&project, &key], |r| r.get::<_, String>(0))? {
                if name?.to_lowercase() == plan.name.to_lowercase() {
                    return Err(Error::DuplicateVersion);
                }
            }
            if let Some(id) = id {
                editable(db, &project, id)?;
                db.execute(
                    "UPDATE product_versions SET name=?2,goals=?3,target=?4 WHERE id=?1",
                    params![key, plan.name, plan.goals.join("\n"), plan.target],
                )?;
                db.execute("DELETE FROM milestones WHERE version_id=?1", [&key])?;
                db.execute("DELETE FROM version_tasks WHERE version_id=?1", [&key])?;
            } else {
                db.execute(
                    "INSERT INTO product_versions VALUES (?1,?2,?3,?4,?5,?6)",
                    params![
                        key,
                        project,
                        plan.name,
                        plan.goals.join("\n"),
                        plan.target,
                        next
                    ],
                )?;
            }
            for (i, item) in plan.milestones.iter().enumerate() {
                db.execute(
                    "INSERT INTO milestones VALUES (?1,?2,?3,?4)",
                    params![key, i as i64, item.name, item.done],
                )?;
            }
            for item in plan.scope {
                let task = item.task_id.to_string();
                owns_task(db, &project, &task)?;
                if db.execute(
                    "INSERT INTO version_tasks VALUES (?1,?2,?3) ON CONFLICT(task_id) DO NOTHING",
                    params![task, key, item.required],
                )? == 0
                {
                    return Err(Error::VersionConflict);
                }
            }
        }
        RoadmapAction::Move {
            id,
            task_id,
            destination,
        } => {
            editable(db, &project, id)?;
            let task = task_id.to_string();
            let from = id.to_string();
            let changed = if let Some(to) = destination {
                editable(db, &project, to)?;
                if to == id {
                    return Err(Error::InvalidVersion);
                }
                db.execute(
                    "UPDATE version_tasks SET version_id=?3 WHERE version_id=?1 AND task_id=?2",
                    params![from, task, to.to_string()],
                )?
            } else {
                db.execute(
                    "DELETE FROM version_tasks WHERE version_id=?1 AND task_id=?2",
                    [from, task],
                )?
            };
            if changed != 1 {
                return Err(Error::VersionConflict);
            }
        }
        RoadmapAction::Remove { id } => {
            editable(db, &project, id)?;
            db.execute("DELETE FROM product_versions WHERE id=?1", [id.to_string()])?;
        }
    }
    // Keep draft exclusions only for tasks still in this version.
    db.execute("DELETE FROM release_omissions WHERE version_id IN (SELECT version_id FROM release_reviews WHERE shipped=0)
                AND NOT EXISTS(SELECT 1 FROM version_tasks v WHERE v.version_id=release_omissions.version_id AND v.task_id=release_omissions.task_id)",[])?;
    Ok(())
}

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Vec<ProductVersion>>> {
    let mut result: HashMap<String, Vec<ProductVersion>> = HashMap::new();
    let mut names = HashSet::new();
    let mut headings = db.prepare(
        "SELECT project_id,id,name,goals,target,created_rev <= (SELECT revision FROM workspace_meta)
         FROM product_versions ORDER BY project_id,target IS NULL,target,created_rev")?;
    let mut steps = db.prepare(
        "SELECT position,name,done FROM milestones WHERE version_id=?1 ORDER BY position",
    )?;
    let mut scope = db.prepare(
        "SELECT v.task_id,v.required,t.project_id FROM version_tasks v JOIN tasks t ON v.task_id=t.id
         WHERE v.version_id=?1 ORDER BY t.number")?;
    let mut rows = headings.query([])?;
    while let Some(row) = rows.next()? {
        let project: String = row.get(0)?;
        let id: String = row.get(1)?;
        let name: String = row.get(2)?;
        let goals: String = row.get(3)?;
        if !super::validate::valid_id(&id)
            || !row.get::<_, bool>(5)?
            || !names.insert((project.clone(), name.to_lowercase()))
        {
            return Err(Error::InvalidWorkspace);
        }
        let mut plan = ReleasePlan {
            name,
            target: row.get(4)?,
            goals: if goals.is_empty() {
                vec![]
            } else {
                goals.split('\n').map(str::to_owned).collect()
            },
            milestones: vec![],
            scope: vec![],
        };
        let mut items = steps.query([&id])?;
        while let Some(item) = items.next()? {
            if item.get::<_, i64>(0)? != plan.milestones.len() as i64 {
                return Err(Error::InvalidWorkspace);
            }
            plan.milestones.push(Milestone {
                name: item.get(1)?,
                done: item.get(2)?,
            });
        }
        let mut tasks = scope.query([&id])?;
        while let Some(task) = tasks.next()? {
            if task.get::<_, String>(2)? != project {
                return Err(Error::InvalidWorkspace);
            }
            plan.scope.push(VersionTask {
                task_id: task
                    .get::<_, String>(0)?
                    .parse()
                    .map_err(|_| Error::InvalidWorkspace)?,
                required: task.get(1)?,
            });
        }
        plan.validate().map_err(|_| Error::InvalidWorkspace)?;
        result.entry(project).or_default().push(ProductVersion {
            id: id.parse().map_err(|_| Error::InvalidWorkspace)?,
            plan,
            release: Default::default(),
        });
    }
    Ok(result)
}
