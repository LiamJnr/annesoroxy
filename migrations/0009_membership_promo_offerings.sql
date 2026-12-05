-- Expand payment_offerings CHECK constraint to allow membership and holiday promo passes.
PRAGMA foreign_keys = OFF;

CREATE TABLE payment_offerings_new (
  payment_type TEXT PRIMARY KEY CHECK (payment_type IN ('custom', 'premade', 'tip', 'house_1mo', 'promo_3mo', 'promo_5mo')),
  label TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  checkout_limit INTEGER NOT NULL CHECK (checkout_limit >= 0),
  checkout_used INTEGER NOT NULL DEFAULT 0 CHECK (checkout_used >= 0),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  CHECK (checkout_used <= checkout_limit)
);

INSERT INTO payment_offerings_new
  (payment_type, label, amount_cents, currency, checkout_limit, checkout_used, active)
SELECT payment_type, label, amount_cents, currency, checkout_limit, checkout_used, active
  FROM payment_offerings;

DROP TABLE payment_offerings;
ALTER TABLE payment_offerings_new RENAME TO payment_offerings;

INSERT OR IGNORE INTO payment_offerings
  (payment_type, label, amount_cents, currency, checkout_limit, active)
VALUES
  ('house_1mo', 'Join Roxanne’s House (1 Month)', 899, 'usd', 1000, 1),
  ('promo_3mo', 'Holidays Promo (3 Months)', 1999, 'usd', 1000, 1),
  ('promo_5mo', 'Holidays Promo (5 Months)', 3999, 'usd', 1000, 1);

PRAGMA foreign_keys = ON;
