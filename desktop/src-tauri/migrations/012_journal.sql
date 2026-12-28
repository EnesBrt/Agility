CREATE TABLE journal_entries (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    category TEXT NOT NULL CHECK (category IN ('decision','problem','solution','lesson')),
    title TEXT NOT NULL CHECK(length(trim(title)) > 0),
    body TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL CHECK (created_at_ms > 0),
    updated_at_ms INTEGER NOT NULL CHECK (updated_at_ms > 0)
) STRICT;
CREATE INDEX journal_history ON journal_entries(project_id,created_at_ms DESC,id);
