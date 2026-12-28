-- Edges point from a task to the task it needs. A manual blocker can
-- coexist with those edges and is never cleared by another task's move.
CREATE TABLE dependencies (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    prerequisite_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    position INTEGER NOT NULL CHECK (position >= 0),
    PRIMARY KEY (task_id, prerequisite_id),
    UNIQUE (task_id, position),
    CHECK (task_id <> prerequisite_id)
) STRICT;
CREATE INDEX downstream_tasks ON dependencies(prerequisite_id);

CREATE TABLE blockers (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
    unblock TEXT NOT NULL
) STRICT;

ALTER TABLE saved_views ADD COLUMN availability TEXT
    CHECK (availability IN ('blocked','available'));
