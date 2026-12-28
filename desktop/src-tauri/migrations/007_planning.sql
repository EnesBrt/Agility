-- A task without a row is an ordinary task with no estimate or criteria.
-- Links reference tasks so an ordinary task can also have subtasks.
CREATE TABLE task_plans (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    level TEXT NOT NULL CHECK (level IN ('task','epic','story','subtask')),
    parent_id TEXT REFERENCES tasks(id) ON DELETE RESTRICT,
    estimate_minutes INTEGER CHECK (estimate_minutes BETWEEN 1 AND 2147483647),
    CHECK (task_id <> parent_id),
    CHECK (parent_id IS NULL OR level IN ('story','subtask')),
    CHECK (parent_id IS NOT NULL OR level <> 'subtask')
) STRICT;
CREATE INDEX task_children ON task_plans(parent_id) WHERE parent_id IS NOT NULL;

CREATE TABLE acceptance_criteria (
    task_id TEXT NOT NULL REFERENCES task_plans(task_id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    description TEXT NOT NULL CHECK (length(trim(description)) > 0),
    met INTEGER NOT NULL CHECK (met IN (0, 1)),
    PRIMARY KEY (task_id, position),
    UNIQUE (task_id, description)
) STRICT;
