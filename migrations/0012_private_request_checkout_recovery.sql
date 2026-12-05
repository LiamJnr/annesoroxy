-- Track payment-intent generations so a private request can recover from an
-- expired, failed, or cancelled embedded checkout without reusing its prior
-- idempotency key.
ALTER TABLE payment_requests
  ADD COLUMN checkout_attempt INTEGER NOT NULL DEFAULT 0 CHECK (checkout_attempt >= 0);
