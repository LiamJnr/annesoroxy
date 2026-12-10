-- Published pass prices include payment processing. Do not enable HandyPay's
-- pass_fees_to_customer option for these offers.
UPDATE payment_offerings
   SET amount_cents = CASE payment_type
     WHEN 'house_1mo' THEN 999
     WHEN 'promo_3mo' THEN 1999
     WHEN 'promo_5mo' THEN 3999
     ELSE amount_cents
   END
 WHERE payment_type IN ('house_1mo', 'promo_3mo', 'promo_5mo');
