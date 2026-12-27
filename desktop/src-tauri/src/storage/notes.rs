use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{Activity, Store, tasks::locate};
use crate::domain::{
    Change, Edit, Error, Fields, Finish, Home, NoteChange, Result, Version, now_ms,
};

impl Activity {
    fn check_edit(&self, edit: Edit) -> Result<()> {
        if self.editor.is_some_and(|last| {
            last.id == edit.id && last.token == edit.token && last.sequence < edit.sequence
        }) {
            Ok(())
        } else {
            Err(Error::ExpiredEditor)
        }
    }
}

fn saved(db: &Connection, key: &str) -> Result<Option<Fields>> {
    Ok(db
        .query_row(
            "SELECT last_result, next_action, reference FROM resume_notes WHERE task_id = ?1",
            [key],
            |row| {
                Ok(Fields {
                    last_result: row.get(0)?,
                    next_action: row.get(1)?,
                    reference: row.get(2)?,
                })
            },
        )
        .optional()?)
}

fn confirm(db: &Connection, key: &str, note: NoteChange, now: i64) -> Result<()> {
    match note {
        NoteChange::Keep => (),
        NoteChange::Clear => {
            db.execute("DELETE FROM resume_notes WHERE task_id = ?1", [key])?;
        }
        NoteChange::Replace { fields } => {
            fields.validate(false)?;
            if saved(db, key)?.as_ref() != Some(&fields) {
                db.execute(
                    "INSERT INTO resume_notes (task_id, last_result, next_action, reference, saved_at_ms)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(task_id) DO UPDATE SET last_result = excluded.last_result,
                         next_action = excluded.next_action, reference = excluded.reference,
                         saved_at_ms = excluded.saved_at_ms",
                    params![key, fields.last_result, fields.next_action, fields.reference, now],
                )?;
            }
        }
    }
    Ok(())
}

impl Store {
    pub fn begin_note_edit(&mut self, version: Version, id: Uuid) -> Result<Uuid> {
        self.require_live()?;
        if version != self.version(&self.db)? {
            return Err(Error::StaleWorkspace);
        }
        let card = locate(&self.db, id)?;
        // Settings may resolve a pending draft even when the project is archived.
        if (card.archived || card.project_archived)
            && !self
                .db
                .prepare("SELECT 1 FROM note_drafts WHERE task_id = ?1")?
                .exists([id.to_string()])?
        {
            return Err(Error::InvalidTask);
        }
        let token = Uuid::new_v4();
        self.activity.dismissed = None;
        self.activity.editor = Some(Edit {
            id,
            token,
            sequence: 0,
        });
        Ok(token)
    }

    // A draft acknowledgement needs only a version. Do not serialize every
    // project and note during typing. The modal refreshes Home when it closes.
    pub fn save_draft(&mut self, change: Change, edit: Edit, fields: Fields) -> Result<Version> {
        self.mutate(change, |db, _, activity| {
            activity.check_edit(edit)?;
            fields.validate(true)?;
            let key = edit.id.to_string();
            if saved(db, &key)?.unwrap_or_default() == fields {
                db.execute("DELETE FROM note_drafts WHERE task_id = ?1", [key])?;
            } else {
                db.execute(
                    "INSERT INTO note_drafts (task_id, last_result, next_action, reference, drafted_at_ms)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(task_id) DO UPDATE SET last_result = excluded.last_result,
                         next_action = excluded.next_action, reference = excluded.reference,
                         drafted_at_ms = excluded.drafted_at_ms",
                    params![key, fields.last_result, fields.next_action, fields.reference, now_ms()?],
                )?;
            }
            activity.editor = Some(edit);
            Ok(true)
        })
    }

    pub fn finish_note(&mut self, change: Change, edit: Edit, finish: Finish) -> Result<Home> {
        let operation = change.operation_id;
        self.mutate(change, |db, _, activity| {
            // Leaving a clean editor is session-only. Its acknowledgement
            // can be replayed even though there is no new database revision.
            if matches!(finish, Finish::Leave) && activity.dismissed == Some(operation) {
                return Ok(false);
            }
            activity.check_edit(edit)?;
            activity.editor = None;
            let key = edit.id.to_string();
            match finish {
                Finish::Leave => {
                    activity.dismissed = Some(operation);
                    return Ok(false);
                }
                Finish::Discard => (),
                Finish::Save { note, pause } => {
                    let now = now_ms()?;
                    if pause {
                        let card = locate(db, edit.id)?;
                        card.require_open()?;
                        if !card.stage.eligible() || activity.focus != Some(edit.id) {
                            return Err(Error::InvalidMove);
                        }
                        db.execute(
                            "UPDATE tasks SET paused_at_ms = ?1 WHERE id = ?2",
                            params![now, key],
                        )?;
                        activity.release(edit.id);
                    }
                    confirm(db, &key, note, now)?;
                }
            }
            db.execute("DELETE FROM note_drafts WHERE task_id = ?1", [key])?;
            Ok(true)
        })?;
        self.home()
    }
}
