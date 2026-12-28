-- An empty snapshot is meaningful. A later project edit must not change a
-- task that started before there was a Definition of Done.
ALTER TABLE tasks ADD COLUMN checks_started INTEGER NOT NULL DEFAULT 0
    CHECK (checks_started IN (0, 1));
UPDATE tasks SET checks_started = 1 WHERE last_focus_rev IS NOT NULL OR stage = 'done';

CREATE TABLE project_checks (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    position INTEGER NOT NULL CHECK (position >= 0),
    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
    PRIMARY KEY (project_id, position),
    UNIQUE (project_id, label)
) STRICT;

CREATE TABLE task_checks (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    from_project INTEGER NOT NULL CHECK (from_project IN (0, 1)),
    position INTEGER NOT NULL CHECK (position >= 0),
    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'skipped')),
    UNIQUE (task_id, from_project, position),
    UNIQUE (task_id, label)
) STRICT;
