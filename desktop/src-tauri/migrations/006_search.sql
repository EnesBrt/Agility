-- Saved views hold filters, never copies of cards or the resulting order.
CREATE TABLE task_labels (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
    PRIMARY KEY (task_id, position),
    UNIQUE (task_id, label)
) STRICT;

CREATE TABLE saved_views (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
    query TEXT NOT NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT,
    status TEXT NOT NULL CHECK (status IN ('all','open','archived','planned','backlog','ready','in_progress','testing','done')),
    kind TEXT CHECK (kind IN ('idea','feature','bug')),
    priority TEXT CHECK (priority IN ('low','normal','high')),
    label TEXT,
    sort TEXT NOT NULL CHECK (sort IN ('board','priority','title','newest','recent'))
) STRICT;
