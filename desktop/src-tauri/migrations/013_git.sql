-- Only a native folder choice can create a local connection. This table is
-- emptied before compacting any transferable backup or recovery snapshot.
CREATE TABLE local_repositories (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    root TEXT NOT NULL CHECK (length(root) > 0)
) STRICT;

-- Links are project data. A branch can be linked to more than one task.
CREATE TABLE git_links (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('branch','commit')),
    reference TEXT NOT NULL,
    PRIMARY KEY (task_id,kind,reference)
) STRICT;
