CREATE TABLE release_reviews (
    version_id TEXT PRIMARY KEY REFERENCES product_versions(id) ON DELETE CASCADE,
    release_date TEXT NOT NULL,
    summary TEXT NOT NULL,
    risks TEXT NOT NULL,
    shipped INTEGER NOT NULL CHECK (shipped IN (0,1))
) STRICT;

CREATE TABLE release_checks (
    version_id TEXT NOT NULL REFERENCES release_reviews(version_id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    label TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','failed','passed')),
    PRIMARY KEY (version_id, position)
) STRICT;

-- A draft tracks exclusions, so newly completed tasks are initially included.
CREATE TABLE release_omissions (
    version_id TEXT NOT NULL REFERENCES release_reviews(version_id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (version_id, task_id)
) STRICT;

-- Snapshot the changelog inputs, acknowledged risks and sprint coverage.
-- Later edits to a task or sprint cannot rewrite a shipped release.
CREATE TABLE shipped_tasks (
    version_id TEXT NOT NULL REFERENCES release_reviews(version_id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('idea','feature','bug')),
    required INTEGER NOT NULL CHECK (required IN (0,1)),
    PRIMARY KEY (version_id, task_id)
) STRICT;

CREATE TABLE shipped_warnings (
    version_id TEXT NOT NULL REFERENCES release_reviews(version_id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    warning TEXT NOT NULL,
    PRIMARY KEY (version_id, position)
) STRICT;

CREATE TABLE shipped_sprints (
    version_id TEXT NOT NULL REFERENCES release_reviews(version_id) ON DELETE CASCADE,
    number INTEGER NOT NULL CHECK (number >= 1),
    goal TEXT NOT NULL,
    tasks INTEGER NOT NULL CHECK (tasks > 0),
    PRIMARY KEY (version_id, number)
) STRICT;
