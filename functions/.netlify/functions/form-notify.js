/**
 * form-notify — BrownWaterVet contact form -> email notification via Fastmail JMAP.
 * Contract (from contact/index.html): classic urlencoded POST, fields
 * { formName, returnTo, website (honeypot), firstName, email, role, message }.
 * Responds 303 to returnTo?status=success|invalid|error.
 * Fastmail credentials come from the site's existing function-scoped env vars:
 * FASTMAIL_JMAP_TOKEN, FASTMAIL_ACCOUNT_ID, FASTMAIL_IDENTITY_ID,
 * FASTMAIL_DRAFTS_MAILBOX_ID, FORM_NOTIFICATION_FROM, FORM_NOTIFICATION_TO.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const API = "https://api.fastmail.com/jmap/api/";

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

function redirect(returnTo, status) {
  const sep = returnTo.includes("?") ? "&" : "?";
  return {
    statusCode: 303,
    headers: { Location: `${returnTo}${sep}status=${status}` },
    body: "",
  };
}

function safeReturnTo(raw) {
  const v = String(raw || "/contact/");
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) return v;
  return "/contact/";
}

const handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers: { Allow: "POST" }, body: "Method not allowed." };
  }
  const f = parseForm(event);
  const returnTo = safeReturnTo(f.returnTo);

  // Honeypot: silently "succeed" without sending.
  if (String(f.website || "").trim()) return redirect(returnTo, "success");

  const email = String(f.email || "").trim().toLowerCase();
  const message = String(f.message || "").trim();
  const firstName = String(f.firstName || "").trim().slice(0, 120);
  const role = String(f.role || "").trim().slice(0, 120);
  const formName = String(f.formName || "Website form").trim().slice(0, 120);
  if (!EMAIL_RE.test(email) || !message) return redirect(returnTo, "invalid");

  const {
    FASTMAIL_JMAP_TOKEN, FASTMAIL_ACCOUNT_ID, FASTMAIL_IDENTITY_ID,
    FASTMAIL_DRAFTS_MAILBOX_ID, FORM_NOTIFICATION_FROM, FORM_NOTIFICATION_TO,
  } = ENV;
  if (!FASTMAIL_JMAP_TOKEN || !FASTMAIL_ACCOUNT_ID || !FASTMAIL_IDENTITY_ID ||
      !FASTMAIL_DRAFTS_MAILBOX_ID || !FORM_NOTIFICATION_FROM || !FORM_NOTIFICATION_TO) {
    return redirect(returnTo, "error");
  }

  const textBody = [
    `New submission from ${formName} (brownwatervet.com)`,
    "",
    `Name: ${firstName || "(not given)"}`,
    `Email: ${email}`,
    role ? `Role / reason: ${role}` : null,
    "",
    "Message:",
    message.slice(0, 10000),
    "",
    `Received: ${new Date().toISOString()}`,
  ].filter((l) => l !== null).join("\n");

  const jmapBody = {
    using: [
      "urn:ietf:params:jmap:core",
      "urn:ietf:params:jmap:mail",
      "urn:ietf:params:jmap:submission",
    ],
    methodCalls: [
      ["Email/set", {
        accountId: FASTMAIL_ACCOUNT_ID,
        create: {
          msg: {
            mailboxIds: { [FASTMAIL_DRAFTS_MAILBOX_ID]: true },
            from: [{ name: "BrownWaterVet Forms", email: FORM_NOTIFICATION_FROM }],
            to: [{ email: FORM_NOTIFICATION_TO }],
            replyTo: [{ name: firstName || undefined, email }],
            subject: `[BrownWaterVet] ${formName}${role ? ` — ${role}` : ""}`,
            bodyValues: { body: { value: textBody, charset: "utf-8" } },
            textBody: [{ partId: "body", type: "text/plain" }],
          },
        },
      }, "0"],
      ["EmailSubmission/set", {
        accountId: FASTMAIL_ACCOUNT_ID,
        create: {
          sub: {
            emailId: "#msg",
            identityId: FASTMAIL_IDENTITY_ID,
            envelope: {
              mailFrom: { email: FORM_NOTIFICATION_FROM },
              rcptTo: [{ email: FORM_NOTIFICATION_TO }],
            },
          },
        },
      }, "1"],
    ],
  };

  try {
    const resp = await fetch(API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FASTMAIL_JMAP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(jmapBody),
    });
    if (!resp.ok) return redirect(returnTo, "error");
    const data = await resp.json();
    const responses = data.methodResponses || [];
    const emailSet = responses.find((r) => r[0] === "Email/set");
    const subSet = responses.find((r) => r[0] === "EmailSubmission/set");
    const emailOk = emailSet && emailSet[1] && emailSet[1].created && emailSet[1].created.msg;
    const subOk = subSet && subSet[1] && subSet[1].created && subSet[1].created.sub;
    if (!emailOk || !subOk) return redirect(returnTo, "error");
    return redirect(returnTo, "success");
  } catch (_e) {
    return redirect(returnTo, "error");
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
