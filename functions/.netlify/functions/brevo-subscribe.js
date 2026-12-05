/**
 * brevo-subscribe — BrownWaterVet updates form -> Brevo contact upsert.
 * Contract (from updates/index.html): urlencoded POST, fields
 * { website (honeypot), email, firstName, role }.
 * Responds 303 to /updates/?status=success|invalid|error|not-configured.
 * not-configured is returned when BREVO_API_KEY / BREVO_LIST_ID are unset
 * (the updates page JS carries a message for exactly that state).
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseForm(event) {
  const ct = (event.headers["content-type"] || event.headers["Content-Type"] || "").toLowerCase();
  const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
  if (ct.includes("application/json")) {
    try { return JSON.parse(raw); } catch (_e) { return {}; }
  }
  const out = {};
  for (const [k, v] of new URLSearchParams(raw)) out[k] = v;
  return out;
}

function redirect(status) {
  return { statusCode: 303, headers: { Location: `/updates/?status=${status}` }, body: "" };
}

const handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers: { Allow: "POST" }, body: "Method not allowed." };
  }
  const f = parseForm(event);

  // Honeypot: silently "succeed" without subscribing.
  if (String(f.website || "").trim()) return redirect("success");

  const email = String(f.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return redirect("invalid");

  const apiKey = ENV.BREVO_API_KEY;
  const listId = parseInt(ENV.BREVO_LIST_ID || "", 10);
  if (!apiKey || !Number.isFinite(listId)) return redirect("not-configured");

  try {
    const resp = await fetch("https://api.brevo.com/v3/contacts", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        email,
        attributes: {
          FIRSTNAME: String(f.firstName || "").trim().slice(0, 100),
          ROLE: String(f.role || "").trim().slice(0, 100),
        },
        listIds: [listId],
        updateEnabled: true,
      }),
    });
    if (resp.status === 201 || resp.status === 204) return redirect("success");
    if (resp.status === 400) {
      // With updateEnabled, a 400 here is a malformed request from this form's
      // data — treat bad email-shaped failures as invalid, anything else error.
      const data = await resp.json().catch(() => ({}));
      if (data && data.code === "invalid_parameter") return redirect("invalid");
      return redirect("error");
    }
    return redirect("error");
  } catch (_e) {
    return redirect("error");
  }
};

let ENV = {};
export async function onRequest(ctx) {
  ENV = ctx.env;
  const req = ctx.request;
  const url = new URL(req.url);
  const qs = {};
  for (const [k, v] of url.searchParams) qs[k] = v;
  const headers = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const body = (req.method === "GET" || req.method === "HEAD") ? "" : await req.text();
  const event = { httpMethod: req.method, headers, body, queryStringParameters: qs, isBase64Encoded: false };
  const res = await handler(event);
  return new Response(res.body || "", { status: res.statusCode, headers: res.headers || {} });
}
