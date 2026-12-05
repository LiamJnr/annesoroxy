const HANDYPAY_PAYMENT_INTENTS_URL = "https://api.handypay.me/api/v1/payment-intents";
const VALID_PAYMENT_TYPES = new Set(["custom", "tip", "house_1mo", "promo_3mo", "promo_5mo"]);
const CUSTOM_CONTENT_BASE_AMOUNT_CENTS = 500;
const PASS_OFFERINGS = {
  house_1mo: { payment_type: "house_1mo", label: "Join Roxanne’s House (1 Month)", amount_cents: 899, currency: "usd" },
  promo_3mo: { payment_type: "promo_3mo", label: "Holidays Promo (3 Months)", amount_cents: 1999, currency: "usd" },
  promo_5mo: { payment_type: "promo_5mo", label: "Holidays Promo (5 Months)", amount_cents: 3999, currency: "usd" },
};

async function recordAllocationEvent(database, { reservationId = null, paymentType = null, amountCents, eventType, handypayIntentId = null }) {
  await database
    .prepare(
      `INSERT INTO checkout_allocation_events
        (id, reservation_id, payment_type, amount_cents, event_type, handypay_intent_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), reservationId, paymentType, amountCents, eventType, handypayIntentId, Date.now())
    .run();
}

async function releaseSharedAllocation(database, { reservationId, paymentType, amountCents, recordEvent = true }) {
  const release = await database
    .prepare(
      `UPDATE checkout_allocation
          SET used_cents = used_cents - ?
        WHERE id = 1
          AND used_cents >= ?`,
    )
    .bind(amountCents, amountCents)
    .run();

  if (recordEvent && release.meta.changes === 1) {
    await recordAllocationEvent(database, {
      reservationId,
      paymentType,
      amountCents: -amountCents,
      eventType: "released",
    });
  }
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

const CHECKOUT_PAUSED = false;

export async function onRequestPost(context) {
  const { request, env } = context;

  if (CHECKOUT_PAUSED) {
    return json({ error: "Checkout is temporarily paused while I update the site. Message me on Snapchat!" }, 503);
  }

  if (!env.PAYMENTS_DB || !env.HANDYPAY_API_KEY) {
    return json({ error: "Payments are not configured yet." }, 503);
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

  // HandyPay allocates a single shared monetary balance when an embedded
  // checkout is initiated. Claim the full amount atomically only after all
  // browser-supplied selections have been validated.
  const allocationClaim = await env.PAYMENTS_DB.prepare(
    `UPDATE checkout_allocation
        SET used_cents = used_cents + ?
      WHERE id = 1
        AND used_cents <= limit_cents - ?`,
  )
    .bind(finalAmount, finalAmount)
    .run();

  if (allocationClaim.meta.changes !== 1) {
    return json(
      { error: "Checkout capacity is unavailable right now.", code: "allocation_unavailable" },
      409,
    );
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
    await releaseSharedAllocation(env.PAYMENTS_DB, {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
      recordEvent: false,
    }).catch(() => {});
    return json({ error: "Unable to start secure checkout. Please try again." }, 503);
  }

  try {
    await recordAllocationEvent(env.PAYMENTS_DB, {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
      eventType: "reserved",
    });
  } catch (error) {
    console.error("Unable to record checkout allocation reservation", {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
      error: error instanceof Error ? error.message : String(error),
    });
    await releaseSharedAllocation(env.PAYMENTS_DB, {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
      recordEvent: false,
    }).catch(() => {});
    await env.PAYMENTS_DB.prepare(
      "UPDATE checkout_reservations SET status = 'creation_failed' WHERE id = ?",
    )
      .bind(reservationId)
      .run();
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
        pass_fees_to_customer: true,
        description: finalLabel,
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
    await releaseSharedAllocation(env.PAYMENTS_DB, {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
    }).catch(() => {});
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
    await releaseSharedAllocation(env.PAYMENTS_DB, {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
    }).catch(() => {});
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
    await releaseSharedAllocation(env.PAYMENTS_DB, {
      reservationId,
      paymentType: offering.payment_type,
      amountCents: finalAmount,
    }).catch(() => {});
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

  if (processingFee > 0) {
    const feeAdjustment = await env.PAYMENTS_DB.prepare(
      `UPDATE checkout_allocation
          SET used_cents = used_cents + ?
        WHERE id = 1
          AND used_cents <= limit_cents - ?`,
    )
      .bind(processingFee, processingFee)
      .run();

    if (feeAdjustment.meta.changes === 1) {
      await recordAllocationEvent(env.PAYMENTS_DB, {
        reservationId,
        paymentType: offering.payment_type,
        amountCents: processingFee,
        eventType: "reconciled",
        handypayIntentId: intent.payment_intent_id,
      });
    } else {
      console.error("Unable to record HandyPay fee gross-up against checkout capacity", {
        reservationId,
        chargedAmount,
        processingFee,
      });
    }
  }

  await env.PAYMENTS_DB.prepare(
    `UPDATE checkout_reservations
        SET handypay_intent_id = ?, amount_cents = ?, status = 'checkout_ready'
      WHERE id = ?`,
  )
    .bind(intent.payment_intent_id, chargedAmount, reservationId)
    .run();

  await env.PAYMENTS_DB.prepare(
    `UPDATE checkout_allocation_events
        SET handypay_intent_id = ?
      WHERE reservation_id = ?
        AND event_type = 'reserved'`,
  )
    .bind(intent.payment_intent_id, reservationId)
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
