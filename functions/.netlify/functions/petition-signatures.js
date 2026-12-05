/**
 * petition-signatures — BrownWaterVet petition signing + public signature list.
 * Contract (from assets/js/petition-signatures.js):
 *   GET  ?petitionId=X -> { petitionId, count, signatures: [{displayName, location, role, message}] }
 *   POST JSON {formName, name, email, location, role, message, consent, updatesConsent?, petitionId, website?}
 *        -> 200 same public shape as GET; 400 { error } on validation failure.
 *
 * Storage note (Oct 31, 2026 reconstruction): the original used an
 * unrecoverable store. Netlify Blobs context is NOT injected for functions
 * deployed through this site's API-digest route (verified across deploy
 * variants — v1 handlers get MissingBlobsEnvironmentError and v2 handlers
 * fail response decoding), so records are stored as messages in a dedicated
 * Fastmail mailbox ("BWV Petition Signatures") via JMAP, using the site's
 * existing function-scoped Fastmail env vars — the same channel form-notify
 * already uses. Public projection NEVER includes email addresses.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const API = "https://api.fastmail.com/jmap/api/";
const MAILBOX_NAME = "BWV Petition Signatures";
const SUBJECT_PREFIX = "BWV Petition ";

let mailboxIdPromise = null;

function clean(value, max) {
  if (value == null) return "";
  let s = String(value).replace(/<[^>]*>/g, " ");
  s = s.replace(/[\u0000-\u001f\u007f]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return max ? s.slice(0, max) : s;
}

function petitionKey(raw) {
  const k = clean(raw, 80).toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-");
  return k || "approved-equipment";
}

function displayName(full) {
  const parts = clean(full, 120).split(" ").filter(Boolean);
  if (!parts.length) return "Anonymous supporter";
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1];
  return `${parts[0]} ${last.charAt(0).toUpperCase()}.`;
}

function publicShape(petitionId, records) {
  const signatures = records
    .slice()
    .reverse() // newest first
    .map((r) => ({
      displayName: r.displayName,
      location: r.location || "",
      role: r.role || "",
      message: r.message || "",
    }));
  return { petitionId, count: records.length, signatures };
}

function json(status, obj) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(obj),
  };
}

async function jmap(methodCalls) {
  const { FASTMAIL_JMAP_TOKEN, FASTMAIL_ACCOUNT_ID } = ENV;
  const resp = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${FASTMAIL_JMAP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"],
      methodCalls,
    }),
  });
  if (!resp.ok) throw new Error(`JMAP HTTP ${resp.status}`);
  const data = await resp.json();
  return data.methodResponses || [];
}

function accountId() {
  return ENV.FASTMAIL_ACCOUNT_ID;
}

async function resolveMailboxId() {
  if (!mailboxIdPromise) {
    mailboxIdPromise = (async () => {
      const [q] = await jmap([
        ["Mailbox/query", { accountId: accountId(), filter: { name: MAILBOX_NAME } }, "0"],
      ]);
      const ids = (q && q[1] && q[1].ids) || [];
      if (ids.length) return ids[0];
      const [s] = await jmap([
        ["Mailbox/set", { accountId: accountId(), create: { mb: { name: MAILBOX_NAME, parentId: null } } }, "0"],
      ]);
      const created = s && s[1] && s[1].created && s[1].created.mb;
      if (created && created.id) return created.id;
      throw new Error("Could not resolve petition mailbox.");
    })().catch((e) => {
      mailboxIdPromise = null;
      throw e;
    });
  }
  return mailboxIdPromise;
}

async function readRecords(petitionId) {
  const mbId = await resolveMailboxId();
  const records = [];
  let position = 0;
  const PAGE = 200;
  for (let page = 0; page < 5; page++) {
    const [q] = await jmap([
      ["Email/query", {
        accountId: accountId(),
        filter: { inMailbox: mbId },
        sort: [{ property: "receivedAt", isAscending: true }],
        position,
        limit: PAGE,
      }, "0"],
    ]);
    const ids = (q && q[1] && q[1].ids) || [];
    if (!ids.length) break;
    const [g] = await jmap([
      ["Email/get", {
        accountId: accountId(),
        ids,
        properties: ["bodyValues"],
        fetchTextBodyValues: true,
        maxBodyValueBytes: 65536,
      }, "0"],
    ]);
    const list = (g && g[1] && g[1].list) || [];
    for (const msg of list) {
      const values = Object.values(msg.bodyValues || {});
      if (!values.length) continue;
      try {
        const rec = JSON.parse(values[0].value);
        if (rec && rec.petitionId === petitionId) records.push(rec);
      } catch (_e) { /* skip unparsable */ }
    }
    if (ids.length < PAGE) break;
    position += ids.length;
  }
  return records;
}

async function appendRecord(record) {
  const mbId = await resolveMailboxId();
  const { FORM_NOTIFICATION_FROM, FORM_NOTIFICATION_TO } = ENV;
  const [s] = await jmap([
    ["Email/set", {
      accountId: accountId(),
      create: {
        sig: {
          mailboxIds: { [mbId]: true },
          from: [{ name: "BrownWaterVet Petitions", email: FORM_NOTIFICATION_FROM }],
          to: [{ email: FORM_NOTIFICATION_TO }],
          subject: SUBJECT_PREFIX + record.petitionId,
          bodyValues: { body: { value: JSON.stringify(record), charset: "utf-8" } },
          textBody: [{ partId: "body", type: "text/plain" }],
        },
      },
    }, "0"],
  ]);
  const created = s && s[1] && s[1].created && s[1].created.sig;
  if (!created) throw new Error("Signature record was not created.");
}

const handler = async (event) => {
  const qs = event.queryStringParameters || {};

  if (event.httpMethod === "GET") {
    const petitionId = petitionKey(qs.petitionId);
    try {
      const records = await readRecords(petitionId);
      return json(200, publicShape(petitionId, records));
    } catch (_e) {
      return json(500, { error: "Signature list is temporarily unavailable." });
    }
  }

  if (event.httpMethod === "POST") {
    let payload;
    try {
      payload = JSON.parse(event.body || "{}");
    } catch (_e) {
      return json(400, { error: "Invalid request body." });
    }
    const petitionId = petitionKey(payload.petitionId);

    try {
      // Honeypot: filled "website" field = bot; answer like success, store nothing.
      if (clean(payload.website, 200)) {
        const records = await readRecords(petitionId);
        return json(200, publicShape(petitionId, records));
      }

      const name = clean(payload.name, 120);
      const email = clean(payload.email, 254).toLowerCase();
      const consent = payload.consent;
      if (!name) return json(400, { error: "Please enter your name." });
      if (!EMAIL_RE.test(email)) return json(400, { error: "Please enter a valid email address." });
      if (!consent || consent === "false" || consent === "no") {
        return json(400, { error: "Consent is required to add your signature." });
      }

      await appendRecord({
        petitionId,
        displayName: displayName(name),
        fullName: name, // private record only — never projected publicly
        email,
        location: clean(payload.location, 120),
        role: clean(payload.role, 40),
        message: clean(payload.message, 280),
        updatesConsent: Boolean(payload.updatesConsent),
        signedAt: new Date().toISOString(),
      });
      const records = await readRecords(petitionId);
      return json(200, publicShape(petitionId, records));
    } catch (_e) {
      return json(500, { error: "Could not save your signature. Please try again." });
    }
  }

  return json(405, { error: "Method not allowed." });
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
