-- Product scope is independent of sprint membership, board position and focus.
CREATE TABLE product_versions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    goals TEXT NOT NULL,
    target TEXT,
    created_rev INTEGER NOT NULL CHECK (created_rev > 0),
    UNIQUE (project_id, created_rev)
) STRICT;

CREATE TABLE milestones (
    version_id TEXT NOT NULL REFERENCES product_versions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    done INTEGER NOT NULL CHECK (done IN (0,1)),
    PRIMARY KEY (version_id, position)
) STRICT;

CREATE TABLE version_tasks (
    task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    version_id TEXT NOT NULL REFERENCES product_versions(id) ON DELETE CASCADE,
    required INTEGER NOT NULL CHECK (required IN (0,1))
) STRICT;
CREATE INDEX version_scope ON version_tasks(version_id);
