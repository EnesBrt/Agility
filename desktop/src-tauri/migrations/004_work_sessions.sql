-- One row means one explicitly logged session. There is no running clock.
-- The write revision preserves entry order even when the system clock changes.
CREATE TABLE work_sessions (
    id TEXT PRIMARY KEY,
    sprint_id TEXT NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    logged_rev INTEGER NOT NULL CHECK (logged_rev > 0),
    logged_at_ms INTEGER NOT NULL,
    note TEXT NOT NULL,
    UNIQUE (sprint_id, logged_rev)
) STRICT;
