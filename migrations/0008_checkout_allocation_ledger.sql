-- Start the allocation audit trail from the HandyPay-reconciled live balance
-- on 2026-12-03: $1,120.92 of the $1,500.00 shared capacity is used.
CREATE TABLE IF NOT EXISTS checkout_allocation_events (
  id TEXT PRIMARY KEY,
  reservation_id TEXT,
  payment_type TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents != 0),
  event_type TEXT NOT NULL CHECK (event_type IN ('reserved', 'released', 'reconciled')),
  handypay_intent_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkout_allocation_events_reservation
  ON checkout_allocation_events(reservation_id);

CREATE INDEX IF NOT EXISTS idx_checkout_allocation_events_intent
  ON checkout_allocation_events(handypay_intent_id);

INSERT OR IGNORE INTO checkout_allocation_events
  (id, reservation_id, payment_type, amount_cents, event_type, handypay_intent_id, created_at)
VALUES
  ('handypay-reconciliation-2026-12-03', NULL, NULL, 112092, 'reconciled', NULL, 1796256000000);
