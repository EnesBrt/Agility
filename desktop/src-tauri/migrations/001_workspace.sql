-- AGLY. Versioning is managed by rusqlite_migration via PRAGMA user_version.
PRAGMA application_id = 0x41474C59;

CREATE TABLE workspace_meta (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    workspace_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 0),
    last_write_id TEXT,
    snapshot_at_ms INTEGER CHECK (snapshot_at_ms > 0)
) STRICT;

CREATE TABLE device_settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    appearance TEXT NOT NULL DEFAULT 'system' CHECK (appearance IN ('system', 'light', 'dark'))
) STRICT;

CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (length(code) > 0 AND code NOT GLOB '*[^A-Z0-9]*'),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    goal TEXT NOT NULL DEFAULT '',
    next_task_no INTEGER NOT NULL DEFAULT 1 CHECK (next_task_no > 0),
    last_open_rev INTEGER NOT NULL CHECK (last_open_rev > 0),
    created_at_ms INTEGER NOT NULL,
    archived_at_ms INTEGER
) STRICT;

CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    number INTEGER NOT NULL CHECK (number > 0),
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    description TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'idea' CHECK (kind IN ('idea', 'feature', 'bug')),
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
    stage TEXT NOT NULL DEFAULT 'backlog'
        CHECK (stage IN ('backlog', 'ready', 'in_progress', 'testing', 'done')),
    position INTEGER,
    last_focus_rev INTEGER CHECK (last_focus_rev > 0),
    last_focus_at_ms INTEGER,
    paused_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    archived_at_ms INTEGER,
    UNIQUE (project_id, number),
    CHECK ((archived_at_ms IS NULL AND position IS NOT NULL AND position >= 0)
        OR (archived_at_ms IS NOT NULL AND position IS NULL)),
    CHECK ((last_focus_rev IS NULL) = (last_focus_at_ms IS NULL)),
    CHECK (stage NOT IN ('in_progress', 'testing') OR last_focus_rev IS NOT NULL),
    CHECK (paused_at_ms IS NULL OR last_focus_rev IS NOT NULL)
) STRICT;

CREATE TABLE resume_notes (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE RESTRICT,
    last_result TEXT NOT NULL DEFAULT '',
    next_action TEXT NOT NULL DEFAULT '',
    reference TEXT NOT NULL DEFAULT '',
    saved_at_ms INTEGER NOT NULL,
    CHECK (length(trim(last_result || next_action || reference)) > 0)
) STRICT;

CREATE TABLE note_drafts (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE RESTRICT,
    last_result TEXT NOT NULL DEFAULT '',
    next_action TEXT NOT NULL DEFAULT '',
    reference TEXT NOT NULL DEFAULT '',
    drafted_at_ms INTEGER NOT NULL
) STRICT;

CREATE UNIQUE INDEX slot ON tasks(project_id, stage, position) WHERE archived_at_ms IS NULL;
CREATE UNIQUE INDEX activation ON tasks(last_focus_rev) WHERE last_focus_rev IS NOT NULL;
CREATE INDEX recent_projects ON projects(last_open_rev DESC, id) WHERE archived_at_ms IS NULL;
CREATE INDEX eligible_project ON tasks(project_id, last_focus_rev DESC)
    WHERE archived_at_ms IS NULL AND stage IN ('in_progress', 'testing');
CREATE INDEX eligible_global ON tasks(last_focus_rev DESC, project_id)
    WHERE archived_at_ms IS NULL AND stage IN ('in_progress', 'testing');
