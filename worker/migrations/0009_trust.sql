-- DeviceTally 2.0: the tamper-evident audit log, approvals, and "silence is an alert".

-- Each computer's audit log (hash chain signed with the computer's Ed25519 key, pinned at first upload).
ALTER TABLE devices ADD COLUMN audit_pubkey TEXT;
ALTER TABLE devices ADD COLUMN audit_broken_at INTEGER;
CREATE TABLE audit (
  device_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  prev TEXT NOT NULL,
  hash TEXT NOT NULL,
  at INTEGER,
  received_at INTEGER NOT NULL,
  actor TEXT,
  action TEXT,
  detail TEXT,                          -- JSON
  sig TEXT NOT NULL,
  computer TEXT,
  user TEXT,
  PRIMARY KEY (device_id, seq)
) WITHOUT ROWID;
CREATE INDEX audit_at ON audit (at);

-- Pause / uninstall / disconnect requests, decided by the admin; an approval carries a token signed
-- with the server's own Ed25519 key (made on first need).
CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  action TEXT NOT NULL,
  minutes INTEGER,
  reason TEXT,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_at INTEGER,
  expires_at INTEGER,
  token TEXT
);
CREATE INDEX requests_device ON requests (device_id, action, status);
CREATE INDEX requests_created ON requests (created_at);
CREATE TABLE server_keys (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  private_jwk TEXT NOT NULL,
  public_raw TEXT NOT NULL              -- base64 (std) of the raw 32-byte public key
);
-- What the server itself did about a computer (approvals), shown beside its audit log.
CREATE TABLE server_events (
  at INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  action TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX server_events_device ON server_events (device_id, at);

-- Silence: when a computer stopped checking in (its last check-in) and when the admin was told.
ALTER TABLE devices ADD COLUMN silent_since INTEGER;
ALTER TABLE devices ADD COLUMN silent_alerted_at INTEGER;
-- One row per computer per hour it checked in (hours since the epoch, UTC), kept 7 days.
CREATE TABLE checkins (
  hour INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  PRIMARY KEY (hour, device_id)
) WITHOUT ROWID;
