-- Start tracking at upgrade. Existing task timestamps describe the last focus,
-- not the beginning of a cycle. A direct move to Done has no known start.
CREATE TABLE task_cycles (
    first_rev INTEGER PRIMARY KEY CHECK(first_rev > 0),
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    started_at_ms INTEGER CHECK(started_at_ms BETWEEN 1 AND 253402300799999),
    completed_at_ms INTEGER CHECK(completed_at_ms BETWEEN 1 AND 253402300799999),
    CHECK(started_at_ms IS NOT NULL OR completed_at_ms IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX open_cycle ON task_cycles(task_id) WHERE completed_at_ms IS NULL;

-- Older projects have unknown delivery history before this point. For new
-- projects the project creation timestamp is the start of observation.
CREATE TABLE cycle_origins (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    since_ms INTEGER NOT NULL CHECK(since_ms BETWEEN 1 AND 253402300799999)
) STRICT;
INSERT INTO cycle_origins SELECT id, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM projects;
