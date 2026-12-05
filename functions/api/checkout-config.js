function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function onRequestGet({ env }) {
  if (!env.TURNSTILE_SITE_KEY) {
    return json({ error: "Checkout protection is not configured yet." }, 503);
  }

  return json({ turnstileSiteKey: env.TURNSTILE_SITE_KEY });
}
