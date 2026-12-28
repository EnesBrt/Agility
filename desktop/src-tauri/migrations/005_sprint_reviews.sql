-- A goal-only plan has neither a date nor a session target. The old exclusive
-- constraint requires a table rebuild. Keep foreign keys on and stage the
-- children before removing their parent, which would otherwise cascade.
CREATE TABLE next_sprints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    number INTEGER NOT NULL CHECK (number > 0),
    goal TEXT NOT NULL CHECK (length(trim(goal)) > 0),
    session_target INTEGER CHECK (session_target BETWEEN 1 AND 999),
    review_date TEXT,
    started_at_ms INTEGER,
    ended_at_ms INTEGER,
    UNIQUE (project_id, number),
    CHECK (session_target IS NULL OR review_date IS NULL),
    CHECK (ended_at_ms IS NULL OR started_at_ms IS NOT NULL)
) STRICT;

INSERT INTO next_sprints SELECT * FROM sprints;
CREATE TEMP TABLE saved_scope AS SELECT * FROM sprint_items;
CREATE TEMP TABLE saved_sessions AS SELECT * FROM work_sessions;
DELETE FROM sprint_items;
DELETE FROM work_sessions;
DROP TABLE sprints;
ALTER TABLE next_sprints RENAME TO sprints;
CREATE UNIQUE INDEX current_sprint ON sprints(project_id) WHERE ended_at_ms IS NULL;
INSERT INTO sprint_items SELECT * FROM saved_scope;
INSERT INTO work_sessions SELECT * FROM saved_sessions;
DROP TABLE saved_scope;
DROP TABLE saved_sessions;

-- An active sprint can have a saved review draft. A closed sprint from an
-- older version has no row, since its outcome cannot be inferred from cards.
CREATE TABLE sprint_reviews (
    sprint_id TEXT PRIMARY KEY REFERENCES sprints(id) ON DELETE CASCADE,
    outcome TEXT CHECK (outcome IN ('met', 'partial', 'unmet', 'changed')),
    result TEXT NOT NULL,
    improvement TEXT NOT NULL,
    CHECK (outcome IS NOT NULL OR result <> '' OR improvement <> '')
) STRICT;
