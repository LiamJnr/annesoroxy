function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function onRequestGet({ env }) {
  if (!env.PAYMENTS_DB) {
    return json({ error: "Payments are not configured yet." }, 503);
  }

  const { results } = await env.PAYMENTS_DB.prepare(
    `SELECT payment_type, active
       FROM payment_offerings`,
  ).all();

  const offerings = {};
  for (const row of results ?? []) {
    offerings[row.payment_type] = row.active === 1;
  }

  return json({ offerings });
}
