-- The guestbook's one table. created_at is UTC, e.g. "2026-12-28 14:03:00".
CREATE TABLE IF NOT EXISTS entries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL DEFAULT '',
    email      TEXT NOT NULL DEFAULT '',   -- private: never sent back to the page
    message    TEXT NOT NULL,
    ip_hash    TEXT NOT NULL DEFAULT '',   -- for the posting limit only
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS entries_ip_time ON entries (ip_hash, created_at);
