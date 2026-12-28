use std::collections::HashMap;
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{
    Store,
    roadmap::{active_project, owns_task},
};
use crate::{
    domain::{Change, Error, GitKind, GitLink, Home, ProjectGit, Result},
    repository::{HistoryRequest, LocalRepository},
};

impl Store {
    pub fn set_repository(
        &mut self,
        change: Change,
        project_id: Uuid,
        repository: Option<LocalRepository>,
    ) -> Result<Home> {
        self.mutate(change, |db, _, _| {
            let project = project_id.to_string();
            active_project(db, &project)?;
            if let Some(local) = repository {
                let path = local.0.to_str().ok_or(Error::InvalidRepository)?;
                db.execute(
                    "INSERT INTO local_repositories VALUES (?1,?2)
                   ON CONFLICT(project_id) DO UPDATE SET root=excluded.root",
                    [&project, path],
                )?;
            } else {
                db.execute(
                    "DELETE FROM local_repositories WHERE project_id=?1",
                    [project],
                )?;
            }
            Ok(true)
        })?;
        self.home()
    }

    // Return an owned request so the potentially slow read runs off the DB thread.
    pub fn history_request(
        &self,
        project_id: Uuid,
        branch: Option<String>,
        task_id: Option<Uuid>,
    ) -> Result<HistoryRequest> {
        self.require_live()?;
        let project = project_id.to_string();
        active_project(&self.db, &project)?;
        let path: String = self
            .db
            .query_row(
                "SELECT root FROM local_repositories WHERE project_id=?1",
                [&project],
                |r| r.get(0),
            )
            .optional()?
            .ok_or(Error::InvalidRepository)?;
        let mut preferred = vec![];
        if let Some(id) = task_id {
            let task = id.to_string();
            owns_task(&self.db, &project, &task)?;
            preferred=self.db.prepare("SELECT reference FROM git_links WHERE task_id=?1 AND kind='branch' ORDER BY reference")?
                .query_map([task],|r|r.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?;
        }
        Ok(HistoryRequest {
            local: LocalRepository(path.into()),
            branch,
            preferred,
        })
    }
}

pub(super) fn link(db: &Connection, project_id: Uuid, link: GitLink, linked: bool) -> Result<()> {
    let project = project_id.to_string();
    active_project(db, &project)?;
    let task = link.task_id.to_string();
    owns_task(db, &project, &task)?;
    if !link.valid() {
        return Err(Error::InvalidGitLink);
    }
    if linked {
        if !db
            .prepare("SELECT 1 FROM local_repositories WHERE project_id=?1")?
            .exists([project])?
        {
            return Err(Error::InvalidRepository);
        }
        db.execute(
            "INSERT INTO git_links VALUES(?1,?2,?3) ON CONFLICT DO NOTHING",
            params![task, link.kind.code(), link.reference],
        )?;
    } else {
        db.execute(
            "DELETE FROM git_links WHERE task_id=?1 AND kind=?2 AND reference=?3",
            params![task, link.kind.code(), link.reference],
        )?;
    }
    Ok(())
}

pub(super) fn load(db: &Connection, portable: bool) -> Result<HashMap<String, ProjectGit>> {
    let mut result: HashMap<String, ProjectGit> = HashMap::new();
    let mut connections = db.prepare("SELECT project_id,root FROM local_repositories")?;
    let mut rows = connections.query([])?;
    while let Some(row) = rows.next()? {
        let root: String = row.get(1)?;
        // Never touch the filesystem while opening a project or examining a backup.
        if portable || root.contains('\0') || !Path::new(&root).is_absolute() {
            return Err(Error::InvalidWorkspace);
        }
        result.entry(row.get(0)?).or_default().connected = true;
    }
    let mut refs = db.prepare(
        "SELECT t.project_id,g.task_id,g.kind,g.reference FROM git_links g
        JOIN tasks t ON t.id=g.task_id ORDER BY t.number,g.kind,g.reference",
    )?;
    let mut links = refs.query([])?;
    while let Some(row) = links.next()? {
        let link = GitLink {
            task_id: row
                .get::<_, String>(1)?
                .parse()
                .map_err(|_| Error::InvalidWorkspace)?,
            kind: GitKind::parse(&row.get::<_, String>(2)?)?,
            reference: row.get(3)?,
        };
        if !link.valid() {
            return Err(Error::InvalidWorkspace);
        }
        result.entry(row.get(0)?).or_default().links.push(link);
    }
    Ok(result)
}
