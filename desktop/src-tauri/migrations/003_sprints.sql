-- A project may have one draft or one active sprint, plus its closed sprints.
CREATE TABLE sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    number INTEGER NOT NULL CHECK (number > 0),
    goal TEXT NOT NULL CHECK (length(trim(goal)) > 0),
    session_target INTEGER CHECK (session_target BETWEEN 1 AND 999),
    review_date TEXT,
    started_at_ms INTEGER,
    ended_at_ms INTEGER,
    UNIQUE (project_id, number),
    CHECK ((session_target IS NULL) <> (review_date IS NULL)),
    CHECK (ended_at_ms IS NULL OR started_at_ms IS NOT NULL)
) STRICT;

CREATE UNIQUE INDEX current_sprint ON sprints(project_id) WHERE ended_at_ms IS NULL;

-- Live plans reference cards. On close, freeze the title and column so that
-- later edits, reopening a task or carrying it forward cannot rewrite history.
CREATE TABLE sprint_items (
    sprint_id TEXT NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    optional INTEGER NOT NULL CHECK (optional IN (0, 1)),
    title_at_end TEXT,
    stage_at_end TEXT CHECK (stage_at_end IN ('backlog', 'ready', 'in_progress', 'testing', 'done')),
    PRIMARY KEY (sprint_id, task_id),
    CHECK ((title_at_end IS NULL) = (stage_at_end IS NULL))
) STRICT;

CREATE INDEX task_sprints ON sprint_items(task_id);
