-- Accounts are optional. Only a display name is asked for. Times are milliseconds since 1970.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created INTEGER NOT NULL,
  recovery TEXT NOT NULL UNIQUE,      -- SHA-256 of the recovery code, never the code
  recovery_made INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,     -- goes up by one with every synced record
  items INTEGER NOT NULL DEFAULT 0,   -- how much the person has saved, to keep to the limits
  bytes INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX users_created ON users (created);

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,                -- the credential ID
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,                  -- the public key, as JSON
  counter INTEGER NOT NULL,
  synced INTEGER NOT NULL,            -- 1 when a password manager may copy it to other devices
  created INTEGER NOT NULL,
  used INTEGER
);
CREATE INDEX passkeys_user ON passkeys (user_id);

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,              -- SHA-256 of the cookie, never the cookie
  user_id TEXT NOT NULL,
  passkey_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  confirmed INTEGER NOT NULL          -- when the person last used a passkey here
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE challenges (
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  user_id TEXT,
  expires INTEGER NOT NULL,
  data TEXT
);
CREATE INDEX challenges_expires ON challenges (expires);

-- One row for each song, setting or playlist. A deleted one keeps its row with no data.
CREATE TABLE records (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX records_seq ON records (user_id, seq);
