-- Idempotency receipt belongs to the operational database, so snapshots preserve it.
CREATE TABLE IF NOT EXISTS premium_operation_receipts (
 request_id TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL,
 signature TEXT NOT NULL,
 response_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
