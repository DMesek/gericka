// Admin-only RSVP list for /admin: checks ADMIN_PASSWORD, then reads the rsvps
// collection through the Firestore REST API (the rules allow public reads).
import { createHash, timingSafeEqual } from "node:crypto";
import { firebaseConfig } from "../public/js/firebase-config.js";

const QUERY_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents:runQuery`;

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

async function fetchRsvps() {
  const res = await fetch(QUERY_URL, {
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
    .map(({ document: doc }) => ({ id: doc.name.split("/").pop(), ...decodeFields(doc.fields ?? {}) }));
}

export default {
  async fetch(request) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

    const { password } = await request.json().catch(() => ({}));
    if (!passwordOk(password)) {
      await new Promise((r) => setTimeout(r, 800)); // slow down guessing
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    return Response.json({ rsvps: await fetchRsvps() }, { headers: { "Cache-Control": "no-store" } });
  },
};
