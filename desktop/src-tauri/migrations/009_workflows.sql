-- Store only configured projects. A missing configuration uses the original
-- five columns. A column's stable id and stage survive renames and reordering.
CREATE TABLE workflow_columns (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN ('backlog','ready','in_progress','testing','done')),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    wip_limit INTEGER CHECK (wip_limit BETWEEN 1 AND 2147483647),
    position INTEGER NOT NULL CHECK (position >= 0),
    PRIMARY KEY (project_id, id),
    UNIQUE (project_id, position)
) STRICT;

-- Only extra columns need placements. tasks.stage continues to determine
-- focus, checklists, dependencies and Done in the sprint calculations.
CREATE TABLE task_columns (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL,
    column_id TEXT NOT NULL,
    FOREIGN KEY (project_id,column_id) REFERENCES workflow_columns(project_id,id) ON DELETE CASCADE
) STRICT;
CREATE INDEX column_members ON task_columns(project_id,column_id);

-- Only new reviews have a column name. Earlier ones use their saved stage.
ALTER TABLE sprint_items ADD COLUMN column_at_end TEXT;
