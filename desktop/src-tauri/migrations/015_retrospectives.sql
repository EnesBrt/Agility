CREATE TABLE retrospectives (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sprint_id TEXT REFERENCES sprints(id),
    created_rev INTEGER NOT NULL UNIQUE CHECK(created_rev > 0),
    completed_at_ms INTEGER CHECK(completed_at_ms BETWEEN 1 AND 253402300799999),
    previous TEXT NOT NULL,
    outcome TEXT CHECK(outcome IN ('helped','mixed','unhelpful','untested')),
    worked TEXT NOT NULL,
    friction TEXT NOT NULL,
    improvement TEXT NOT NULL,
    CHECK(outcome IS NULL OR previous <> '')
) STRICT;
CREATE UNIQUE INDEX current_retro ON retrospectives(project_id) WHERE completed_at_ms IS NULL;
