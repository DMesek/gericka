// Admin-only RSVP list for /admin. Firestore rules block reads from the browser,
// so this function reads with the Admin SDK after checking ADMIN_PASSWORD.
import { createHash, timingSafeEqual } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const hash = (s) => createHash("sha256").update(s).digest();

function passwordOk(given) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof given !== "string") return false;
  return timingSafeEqual(hash(given), hash(expected)); // hashing keeps lengths equal
}

function db() {
  if (!getApps().length) initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  return getFirestore();
}

export default {
  async fetch(request) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

    const { password } = await request.json().catch(() => ({}));
    if (!passwordOk(password)) {
      await new Promise((r) => setTimeout(r, 800)); // slow down guessing
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    const snap = await db().collection("rsvps").orderBy("createdAt", "desc").get();
    const rsvps = snap.docs.map((doc) => {
      const d = doc.data();
      return { id: doc.id, ...d, createdAt: d.createdAt?.toDate().toISOString() ?? null };
    });
    return Response.json({ rsvps }, { headers: { "Cache-Control": "no-store" } });
  },
};
