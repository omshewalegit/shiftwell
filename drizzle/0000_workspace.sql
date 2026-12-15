CREATE TABLE IF NOT EXISTS workspaces (
  key_hash TEXT PRIMARY KEY NOT NULL CHECK(length(key_hash)=64),
  revision INTEGER NOT NULL CHECK(revision > 0),
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot) AND length(CAST(snapshot AS BLOB)) <= 1000000),
  updated_at INTEGER NOT NULL
) STRICT;
