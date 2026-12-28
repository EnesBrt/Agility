use super::tasks::locate;
use crate::domain::{Error, Links, Result};
use rusqlite::{Connection, params};
use std::collections::HashMap;
use uuid::Uuid;

/// Check the whole directed graph iteratively. Deep chains in a transferred
/// workspace must not exhaust the stack. Nodes with no edges need no entry.
fn acyclic(graph: &HashMap<String, Links>) -> bool {
    let mut incoming = HashMap::<String, usize>::new();
    for (task, links) in graph {
        incoming.entry(task.clone()).or_default();
        for dependency in &links.depends_on {
            *incoming.entry(dependency.to_string()).or_default() += 1;
        }
    }
    let mut ready: Vec<_> = incoming
        .iter()
        .filter(|(_, count)| **count == 0)
        .map(|(id, _)| id.clone())
        .collect();
    let mut seen = 0;
    while let Some(id) = ready.pop() {
        seen += 1;
        if let Some(links) = graph.get(&id) {
            for dependency in &links.depends_on {
                let key = dependency.to_string();
                let Some(left) = incoming.get_mut(&key) else {
                    return false;
                };
                *left -= 1;
                if *left == 0 {
                    ready.push(key);
                }
            }
        }
    }
    seen == incoming.len()
}

fn graph(db: &Connection) -> Result<HashMap<String, Links>> {
    let mut entries = HashMap::<String, Links>::new();
    let mut stmt = db.prepare(
        "SELECT d.task_id,d.prerequisite_id,d.position,t.project_id=p.project_id
         FROM dependencies d JOIN tasks t ON d.task_id=t.id JOIN tasks p ON d.prerequisite_id=p.id
         ORDER BY d.task_id,d.position",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let list = &mut entries.entry(row.get(0)?).or_default().depends_on;
        if !row.get::<_, bool>(3)? || row.get::<_, i64>(2)? != list.len() as i64 {
            return Err(Error::InvalidWorkspace);
        }
        list.push(Uuid::parse_str(&row.get::<_, String>(1)?).map_err(|_| Error::InvalidWorkspace)?);
    }
    let mut stmt = db.prepare("SELECT task_id,reason,unblock FROM blockers")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let links = entries.entry(row.get(0)?).or_default();
        links.reason = row.get(1)?;
        links.unblock = row.get(2)?;
        if links.reason.is_empty() {
            return Err(Error::InvalidWorkspace);
        }
    }
    Ok(entries)
}

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Links>> {
    let entries = graph(db)?;
    for (id, links) in &entries {
        let id = Uuid::parse_str(id).map_err(|_| Error::InvalidWorkspace)?;
        links.validate(id).map_err(|_| Error::InvalidWorkspace)?;
    }
    if !acyclic(&entries) {
        return Err(Error::InvalidWorkspace);
    }
    Ok(entries)
}

pub(super) fn save(db: &Connection, id: Uuid, links: Links) -> Result<()> {
    let owner = locate(db, id)?;
    owner.require_open()?;
    links.validate(id)?;
    let key = id.to_string();
    let mut existing =
        db.prepare("SELECT 1 FROM dependencies WHERE task_id=?1 AND prerequisite_id=?2")?;
    for &dependency in &links.depends_on {
        let target = locate(db, dependency).map_err(|error| match error {
            Error::InvalidTask => Error::InvalidDependency,
            other => other,
        })?;
        if target.project != owner.project
            || (target.archived && !existing.exists([&key, &dependency.to_string()])?)
        {
            return Err(Error::InvalidDependency);
        }
    }
    db.execute("DELETE FROM dependencies WHERE task_id=?1", [&key])?;
    let mut insert =
        db.prepare("INSERT INTO dependencies(task_id,prerequisite_id,position) VALUES (?1,?2,?3)")?;
    for (position, dependency) in links.depends_on.iter().enumerate() {
        insert.execute(params![key, dependency.to_string(), position as i64])?;
    }
    if !links.depends_on.is_empty() && !acyclic(&graph(db)?) {
        return Err(Error::DependencyCycle);
    }
    db.execute("DELETE FROM blockers WHERE task_id=?1", [&key])?;
    if !links.reason.is_empty() {
        db.execute(
            "INSERT INTO blockers(task_id,reason,unblock) VALUES (?1,?2,?3)",
            params![key, links.reason, links.unblock],
        )?;
    }
    Ok(())
}

/// Check inside the same transaction as the move. A failed confirmation
/// must not shift a card, release focus or change any pending checks.
pub(super) fn guard(db: &Connection, id: Uuid, proceed: bool) -> Result<()> {
    if !proceed
        && db
            .prepare(
                "SELECT 1 FROM blockers WHERE task_id=?1
         UNION ALL SELECT 1 FROM dependencies d JOIN tasks p ON p.id=d.prerequisite_id
         WHERE d.task_id=?1 AND p.stage<>'done'",
            )?
            .exists([id.to_string()])?
    {
        return Err(Error::BlockedTask);
    }
    Ok(())
}
