const HANDYPAY_PAYMENT_INTENTS_URL = "https://api.handypay.me/api/v1/payment-intents";
const VALID_PAYMENT_TYPES = new Set(["custom", "tip", "house_1mo", "promo_3mo", "promo_5mo"]);
const CUSTOM_CONTENT_BASE_AMOUNT_CENTS = 500;
const PASS_OFFERINGS = {
  house_1mo: { payment_type: "house_1mo", label: "Join Roxanne’s House (1 Month)", amount_cents: 999, currency: "usd" },
  promo_3mo: { payment_type: "promo_3mo", label: "Holidays Promo (3 Months)", amount_cents: 1999, currency: "usd" },
  promo_5mo: { payment_type: "promo_5mo", label: "Holidays Promo (5 Months)", amount_cents: 3999, currency: "usd" },
};
const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const CHECKOUT_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_CHECKOUT_ATTEMPTS_PER_WINDOW = 2;
const encoder = new TextEncoder();

async function hasValidTurnstileToken(request, token, secret) {
  if (typeof token !== "string" || !token || !secret) return false;

  const formData = new FormData();
  formData.append("secret", secret);
  formData.append("response", token);
  formData.append("idempotency_key", crypto.randomUUID());

  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) formData.append("remoteip", clientIp);

  try {
    const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      body: formData,
    });
    const result = await response.json().catch(() => null);
    return response.ok && result?.success === true && result.action === "payment_intent";
  } catch {
    return false;
  }
}

async function hashClientIp(ipAddress, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(ipAddress)),
  );
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function claimCheckoutAttempt(database, ipHash, now) {
  const windowExpiresAt = now - CHECKOUT_ATTEMPT_WINDOW_MS;
  const result = await database
    .prepare(
      `INSERT INTO checkout_attempt_limits (ip_hash, window_started_at, attempt_count)
       VALUES (?, ?, 1)
       ON CONFLICT(ip_hash) DO UPDATE SET
         window_started_at = CASE
           WHEN checkout_attempt_limits.window_started_at <= ? THEN excluded.window_started_at
           ELSE checkout_attempt_limits.window_started_at
         END,
         attempt_count = CASE
           WHEN checkout_attempt_limits.window_started_at <= ? THEN 1
           ELSE checkout_attempt_limits.attempt_count + 1
         END
       WHERE checkout_attempt_limits.window_started_at <= ?
          OR checkout_attempt_limits.attempt_count < ?`,
    )
    .bind(ipHash, now, windowExpiresAt, windowExpiresAt, windowExpiresAt, MAX_CHECKOUT_ATTEMPTS_PER_WINDOW)
    .run();

  return result.meta.changes === 1;
}

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=UTF-8",
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { Allow: "OPTIONS, POST" } });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.PAYMENTS_DB || !env.HANDYPAY_API_KEY) {
    return json({ error: "Payments are not configured yet." }, 503);
  }

  if (!env.TURNSTILE_SECRET_KEY) {
    return json({ error: "Checkout protection is not configured yet." }, 503);
  }

  if (!env.CHECKOUT_RATE_LIMIT_SECRET) {
    return json({ error: "Checkout protection is not configured yet." }, 503);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "A JSON payment selection is required." }, 400);
  }

  const paymentType = payload?.paymentType;
  if (!VALID_PAYMENT_TYPES.has(paymentType)) {
    return json({ error: "That payment option is unavailable." }, 400);
  }

  const rawHandle = typeof payload?.snapchatHandle === "string"
    ? payload.snapchatHandle.trim().replace(/^@+/, "")
    : "";
  if (!/^[a-zA-Z0-9._-]{3,15}$/.test(rawHandle)) {
    return json({ error: "Please enter a valid Snapchat username." }, 400);
  }

  const dbOffering = await env.PAYMENTS_DB.prepare(
    `SELECT payment_type, label, amount_cents, currency
       FROM payment_offerings
      WHERE payment_type = ?
        AND active = 1`,
  )
    .bind(paymentType)
    .first();

  const offering = dbOffering || PASS_OFFERINGS[paymentType];

  if (!offering) {
    return json({ error: "This payment option is not configured." }, 503);
  }

  const isPriority = paymentType === "custom" && payload?.priority === true;
  const includesPremadeAccess = paymentType === "custom" && payload?.premadeAccess === true;
  let finalAmount = offering.amount_cents;
  let finalLabel = offering.label;

  if (paymentType === "tip") {
    const parsedTip = Number(payload?.amount);
    if (
      Number.isSafeInteger(parsedTip) &&
      parsedTip % 100 === 0 &&
      parsedTip >= 500 &&
      parsedTip <= 100000
    ) {
      finalAmount = parsedTip;
      finalLabel = `Supporter tip ($${finalAmount / 100})`;
    } else {
      return json({ error: "Invalid tip amount. Please enter a whole-dollar amount between $5 and $1,000." }, 400);
    }
  } else if (paymentType === "custom") {
    // The public interface advertises a $5 baseline. Fail closed if D1 is
    // changed without also updating that approved public price.
    if (offering.amount_cents !== CUSTOM_CONTENT_BASE_AMOUNT_CENTS) {
      return json({ error: "Custom-content pricing is not configured correctly." }, 503);
    }

    finalAmount = CUSTOM_CONTENT_BASE_AMOUNT_CENTS;
    finalAmount += (isPriority ? 1699 : 0) + (includesPremadeAccess ? 1000 : 0);
    const addOns = [isPriority && "Priority push", includesPremadeAccess && "Pre-made access"].filter(Boolean);
    if (addOns.length) finalLabel = `${offering.label} (${addOns.join(" + ")})`;
  }

  const turnstileValid = await hasValidTurnstileToken(
    request,
    payload?.turnstileToken,
    env.TURNSTILE_SECRET_KEY,
  );
  if (!turnstileValid) {
    return json({ error: "Please complete the security check before continuing." }, 400);
  }

  const clientIp = request.headers.get("CF-Connecting-IP");
  if (!clientIp) {
    return json({ error: "Checkout protection could not identify this request. Please try again." }, 503);
  }

  const attemptAllowed = await claimCheckoutAttempt(
    env.PAYMENTS_DB,
    await hashClientIp(clientIp, env.CHECKOUT_RATE_LIMIT_SECRET),
    Date.now(),
  );
  if (!attemptAllowed) {
    return json({ error: "Please wait 15 minutes before starting another checkout." }, 429);
  }

  const reservationId = crypto.randomUUID();
  const createdAt = Date.now();

  try {
    await env.PAYMENTS_DB.prepare(
      `INSERT INTO checkout_reservations
        (id, payment_type, amount_cents, currency, priority, premade_access, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
      .bind(reservationId, offering.payment_type, finalAmount, offering.currency, Number(isPriority), Number(includesPremadeAccess), createdAt)
      .run();
  } catch (error) {
    console.error("Unable to create checkout reservation", {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
      error: error instanceof Error ? error.message : String(error),
    });
    return json({ error: "Unable to start secure checkout. Please try again." }, 503);
  }

  let handypayResponse;
  try {
    handypayResponse = await fetch(HANDYPAY_PAYMENT_INTENTS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.HANDYPAY_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": reservationId,
      },
      body: JSON.stringify({
        amount: finalAmount,
        currency: offering.currency,
        // This live account accepts HandyPay destination payments rather than
        // direct charges. Platform mode returns no connected-account ID.
        charge_scope: "platform",
        // Prices shown on the site are the complete customer total. HandyPay
        // deducts its processing charge from this amount instead of adding a
        // surprise fee at the end of checkout.
        pass_fees_to_customer: false,
        description: `${finalLabel} — @${rawHandle}`,
        metadata: {
          reservation_id: reservationId,
          payment_type: offering.payment_type,
          snapchat_handle: `@${rawHandle}`,
          priority: String(isPriority),
          premade_access: String(includesPremadeAccess),
        },
      }),
    });
  } catch {
    await env.PAYMENTS_DB.prepare(
      "UPDATE checkout_reservations SET status = 'creation_failed' WHERE id = ?",
    )
      .bind(reservationId)
      .run();
    return json({ error: "Unable to start secure checkout. Please try again." }, 502);
  }

  const handypayPayload = await handypayResponse.json().catch(() => null);
  if (!handypayResponse.ok || !handypayPayload?.success || !handypayPayload?.data) {
    console.error("HandyPay PaymentIntent creation failed", {
      status: handypayResponse.status,
      errorCode: handypayPayload?.error?.code ?? null,
      errorMessage: handypayPayload?.error?.message ?? null,
      requestId: handypayPayload?.request_id ?? null,
    });
    await env.PAYMENTS_DB.prepare(
      "UPDATE checkout_reservations SET status = 'creation_failed' WHERE id = ?",
    )
      .bind(reservationId)
      .run();
    return json({ error: "Unable to start secure checkout. Please try again." }, 502);
  }

  const intent = handypayPayload.data;
  if (typeof intent.payment_intent_id !== "string") {
    console.error("HandyPay returned an incomplete PaymentIntent", {
      status: handypayResponse.status,
      requestId: handypayPayload?.request_id ?? null,
    });
    await env.PAYMENTS_DB.prepare(
      "UPDATE checkout_reservations SET status = 'creation_failed' WHERE id = ?",
    )
      .bind(reservationId)
      .run();
    return json({ error: "Unable to start secure checkout. Please try again." }, 502);
  }

  const chargedAmount = Number.isSafeInteger(intent.amount) && intent.amount >= finalAmount
    ? intent.amount
    : finalAmount;
  const processingFee = chargedAmount - finalAmount;

  await env.PAYMENTS_DB.prepare(
    `UPDATE checkout_reservations
        SET handypay_intent_id = ?, amount_cents = ?, status = 'checkout_ready'
      WHERE id = ?`,
  )
    .bind(intent.payment_intent_id, chargedAmount, reservationId)
    .run();

  // HandyPay documents these as the only browser-safe fields for embedded checkout.
  return json({
    reservationId,
    clientSecret: intent.client_secret,
    publishableKey: intent.publishable_key,
    stripeAccount: intent.stripe_account,
    amountCents: chargedAmount,
    processingFeeCents: processingFee,
  });
}
