-- Store a short rolling checkout-start limit per visitor without retaining raw IP addresses.
CREATE TABLE IF NOT EXISTS checkout_attempt_limits (
  ip_hash TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0)
);
