use crate::domain::{
    Availability, Error, Filters, Kind, Priority, Result, SavedView, ViewOrder, valid_label,
};
use rusqlite::{Connection, params};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub(super) fn labels(db: &Connection) -> Result<HashMap<String, Vec<String>>> {
    let mut labels: HashMap<String, Vec<String>> = HashMap::new();
    let mut stmt =
        db.prepare("SELECT task_id, position, label FROM task_labels ORDER BY task_id, position")?;
    let mut rows = stmt.query([])?;
    let mut seen = HashSet::new();
    while let Some(row) = rows.next()? {
        let list = labels.entry(row.get(0)?).or_default();
        if list.is_empty() {
            seen.clear();
        }
        let label: String = row.get(2)?;
        if row.get::<_, i64>(1)? != list.len() as i64
            || !valid_label(&label)
            || !seen.insert(label.to_lowercase())
        {
            return Err(Error::InvalidWorkspace);
        }
        list.push(label);
    }
    Ok(labels)
}

pub(super) fn set_labels(db: &Connection, id: Uuid, labels: Vec<String>) -> Result<()> {
    let key = id.to_string();
    db.execute("DELETE FROM task_labels WHERE task_id=?1", [&key])?;
    let mut seen = HashSet::new();
    let mut insert =
        db.prepare("INSERT INTO task_labels (task_id,position,label) VALUES (?1,?2,?3)")?;
    for (position, label) in labels.iter().map(|s| s.trim()).enumerate() {
        if !valid_label(label) || !seen.insert(label.to_lowercase()) {
            return Err(Error::InvalidLabels);
        }
        insert.execute(params![key, position as i64, label])?;
    }
    Ok(())
}

pub(super) fn views(db: &Connection) -> Result<Vec<SavedView>> {
    let mut result = Vec::new();
    let mut seen = HashSet::new();
    // Earlier workspaces are validated before their migrations run.
    let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let mut stmt = db.prepare(if version >= 8 {
        "SELECT id, name, query, project_id, status, kind, priority, label, sort, availability
         FROM saved_views ORDER BY name COLLATE NOCASE, id"
    } else {
        "SELECT id, name, query, project_id, status, kind, priority, label, sort, NULL
         FROM saved_views ORDER BY name COLLATE NOCASE, id"
    })?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let name: String = row.get(1)?;
        if !super::validate::valid_id(&id) || !seen.insert(name.to_lowercase()) {
            return Err(Error::InvalidWorkspace);
        }
        let filters = Filters {
            query: row.get(2)?,
            availability: row
                .get::<_, Option<String>>(9)?
                .as_deref()
                .map(Availability::parse)
                .transpose()?,
            project_id: row
                .get::<_, Option<String>>(3)?
                .map(|s| Uuid::parse_str(&s).map_err(|_| Error::InvalidWorkspace))
                .transpose()?,
            status: row.get(4)?,
            kind: row
                .get::<_, Option<String>>(5)?
                .as_deref()
                .map(Kind::parse)
                .transpose()?,
            priority: row
                .get::<_, Option<String>>(6)?
                .as_deref()
                .map(Priority::parse)
                .transpose()?,
            label: row.get(7)?,
            sort: ViewOrder::parse(&row.get::<_, String>(8)?)?,
        };
        filters
            .validate(&name)
            .map_err(|_| Error::InvalidWorkspace)?;
        result.push(SavedView { id, name, filters });
    }
    Ok(result)
}

pub(super) fn remove(db: &Connection, id: Uuid) -> Result<()> {
    if db.execute("DELETE FROM saved_views WHERE id=?1", [id.to_string()])? != 1 {
        return Err(Error::InvalidView);
    }
    Ok(())
}

pub(super) fn save(db: &Connection, id: Option<Uuid>, name: &str, filters: Filters) -> Result<()> {
    let name = name.trim();
    filters.validate(name)?;
    if let Some(project) = filters.project_id
        && !db
            .prepare("SELECT 1 FROM projects WHERE id=?1")?
            .exists([project.to_string()])?
    {
        return Err(Error::InvalidView);
    }
    // A failed rename or update rolls back the deletion with the enclosing write.
    if let Some(current) = id {
        remove(db, current)?;
    }
    let folded = name.to_lowercase();
    if views(db)?
        .iter()
        .any(|view| view.name.to_lowercase() == folded)
    {
        return Err(Error::DuplicateView);
    }
    db.execute(
        "INSERT INTO saved_views (id,name,query,project_id,status,kind,priority,label,sort,availability)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        params![
            id.unwrap_or_else(Uuid::new_v4).to_string(),
            name,
            filters.query,
            filters.project_id.map(|p| p.to_string()),
            filters.status,
            filters.kind.map(Kind::code),
            filters.priority.map(Priority::code),
            filters.label,
            filters.sort.code(), filters.availability.map(Availability::code)
        ],
    )?;
    Ok(())
}
