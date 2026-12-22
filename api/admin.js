// Backend for /admin: checks ADMIN_PASSWORD, then through the Firestore REST API (the published
// rules allow public reads and writes) it reads the rsvps collection and the saved prices and
// seating plan, saves one of those two, or adds/edits/deletes a guest's reply.
import { createHash, timingSafeEqual } from "node:crypto";
import { firebaseConfig } from "../public/js/firebase-config.js";

const DOCS = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;

const hash = (s) => createHash("sha256").update(s).digest();

function passwordOk(given) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof given !== "string") return false;
  return timingSafeEqual(hash(given), hash(expected)); // hashing keeps lengths equal
}

// Firestore REST wraps every value in its type, e.g. { integerValue: "2" }.
function decode(v) {
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(decode);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields ?? {});
  return null;
}
const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));

function encode(v) {
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (v && typeof v === "object") return { mapValue: { fields: encodeFields(v) } };
  return { nullValue: null };
}
const encodeFields = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, encode(v)]));

// Older RSVPs were saved before the form asked for names, so fill in what's missing.
// `manual` marks guests the couple entered themselves (replies on paper cards, by phone…).
const DEFAULTS = { name: "", attending: false, adults: 0, children: 0, adultNames: [], childNames: [], note: "", createdAt: null, manual: false };

async function firestore(path, init) {
  const res = await fetch(`${DOCS}${path}`, init && { ...init, headers: { "Content-Type": "application/json" } });
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${await res.text()}`);
  return res.json();
}

async function fetchRsvps() {
  const res = await fetch(`${DOCS}:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "rsvps" }],
        orderBy: [{ field: { fieldPath: "createdAt" }, direction: "DESCENDING" }],
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${await res.text()}`);
  return (await res.json())
    .filter((row) => row.document) // an empty result is a single row with only readTime
    .map(({ document: doc }) => ({ ...DEFAULTS, id: doc.name.split("/").pop(), ...decodeFields(doc.fields ?? {}) }));
}

// Prices and the seating plan are one document each in the "admin" collection.
// Each check returns the cleaned value, or null if it's not valid.
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const SETTINGS = {
  prices: (d) => isObj(d) && [d.adult, d.child].every((p) => typeof p === "string" && p.length <= 20)
    ? { adult: d.adult, child: d.child }
    : null,
  plan: (d) => isObj(d) && isInt(d.tables, 1, 60) && isInt(d.size, 2, 16) && isObj(d.seat)
    && Object.entries(d.seat).every(([at, key]) => /^\d{1,2}:\d{1,2}$/.test(at) && typeof key === "string" && key.length <= 400)
    ? { tables: d.tables, size: d.size, seat: d.seat }
    : null,
};

// `version` is the document's updateTime, null while it doesn't exist yet.
async function getSetting(kind) {
  const res = await fetch(`${DOCS}/admin/${kind}`);
  if (res.status === 404) return { data: null, version: null };
  if (!res.ok) throw new Error(`Firestore ${res.status}: ${await res.text()}`);
  const doc = await res.json();
  return { data: decodeFields(doc.fields ?? {}), version: doc.updateTime };
}

// Saves only if nobody else saved since `version` was read (e.g. from the other phone).
// If they did, their version is returned instead so the page can show it.
async function saveSetting(kind, data, version) {
  const precondition = version
    ? `currentDocument.updateTime=${encodeURIComponent(version)}`
    : "currentDocument.exists=false";
  const res = await fetch(`${DOCS}/admin/${kind}?${precondition}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: encodeFields(data) }),
  });
  if (res.ok) return { version: (await res.json()).updateTime };

  const current = await getSetting(kind);
  if (current.version !== version) return { conflict: true, ...current };
  throw new Error(`Firestore ${res.status}: ${await res.text()}`);
}

// A guest entered by hand has the same shape as an RSVP from the invite form.
const isName = (s) => typeof s === "string" && s.trim().length > 0 && s.length <= 100;
function cleanGuest(g) {
  if (!isObj(g) || !isName(g.name) || typeof g.attending !== "boolean") return null;
  if (typeof g.note !== "string" || g.note.length > 1000) return null;
  const adultNames = g.attending ? g.adultNames : [];
  const childNames = g.attending ? g.childNames : [];
  if (![adultNames, childNames].every((l) => Array.isArray(l) && l.length <= 10 && l.every(isName))) return null;
  if (g.attending && !adultNames.length) return null;
  return {
    name: g.name.trim(),
    attending: g.attending,
    adults: adultNames.length,
    children: childNames.length,
    adultNames: adultNames.map((n) => n.trim()),
    childNames: childNames.map((n) => n.trim()),
    note: g.note.trim(),
  };
}

async function saveGuest(id, guest) {
  if (!id) {
    const createdAt = { timestampValue: new Date().toISOString() };
    const fields = { ...encodeFields(guest), manual: { booleanValue: true }, createdAt };
    return firestore("/rsvps", { method: "POST", body: JSON.stringify({ fields }) });
  }
  // Keep createdAt, so the entry keeps its place among the replies.
  const mask = Object.keys(guest).map((f) => `updateMask.fieldPaths=${f}`).join("&");
  return firestore(`/rsvps/${id}?currentDocument.exists=true&${mask}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: encodeFields(guest) }),
  });
}

const isId = (id) => typeof id === "string" && /^[A-Za-z0-9]{1,64}$/.test(id);
const noStore = { "Cache-Control": "no-store" };

export default {
  async fetch(request) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

    const { password, save, guest, id = null, deleteGuest } = await request.json().catch(() => ({}));
    if (!passwordOk(password)) {
      await new Promise((r) => setTimeout(r, 800)); // slow down guessing
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    if (save) {
      const { kind, data, version = null } = save;
      const clean = Object.hasOwn(SETTINGS, kind) ? SETTINGS[kind](data) : null;
      if (!clean || (version !== null && typeof version !== "string")) {
        return Response.json({ error: "invalid" }, { status: 400 });
      }
      const result = await saveSetting(kind, clean, version);
      return Response.json(result, { status: result.conflict ? 409 : 200, headers: noStore });
    }

    if (guest !== undefined) {
      const clean = cleanGuest(guest);
      if (!clean || (id !== null && !isId(id))) return Response.json({ error: "invalid" }, { status: 400 });
      await saveGuest(id, clean);
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (deleteGuest !== undefined) {
      if (!isId(deleteGuest)) return Response.json({ error: "invalid" }, { status: 400 });
      await firestore(`/rsvps/${deleteGuest}`, { method: "DELETE" });
      return Response.json({ ok: true }, { headers: noStore });
    }

    const [rsvps, prices, plan] = await Promise.all([fetchRsvps(), getSetting("prices"), getSetting("plan")]);
    return Response.json({ rsvps, settings: { prices, plan } }, { headers: noStore });
  },
};
