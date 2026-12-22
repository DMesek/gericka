# Firebase setup for RSVPs

RSVPs are written from the browser straight into Firestore, collection `rsvps`.
Each document has: `name`, `attending` (true/false), `adults`, `children`, `note`, `createdAt`.

## 1. Create the project
1. Go to https://console.firebase.google.com → **Create a project** (e.g. `ana-i-marko`).
2. Google Analytics is not needed; you can turn it off.
3. The free **Spark** plan is enough.

## 2. Create the Firestore database
1. **Build → Firestore Database → Create database**.
2. Edition: **Standard**.
3. Location: pick one in Europe, e.g. `eur3` (multi-region) or `europe-west3` (Frankfurt). This cannot be changed later.
4. Start in **production mode**.

## 3. Publish the security rules
Rules tab → replace everything with the contents of `firestore.rules` → **Publish**.
(Or with the CLI: `npx firebase-tools login`, then `npx firebase-tools deploy --only firestore:rules --project <project-id>`.)

The rules let guests **create** RSVPs only, with validated fields. Nobody can read or change them from the website.

## 4. Register the web app and paste the config
1. Project settings (gear icon) → **General → Your apps → Web (`</>`)**.
2. Nickname: anything. Do **not** tick Firebase Hosting (you're on Vercel).
3. Copy the `firebaseConfig` values into `public/js/firebase-config.js`.

These values are public by design; the rules are what protect the data.

## 5. (Recommended) Lock the API key to your domain
Google Cloud console → **APIs & Services → Credentials** → the "Browser key (auto created by Firebase)" →
**Application restrictions: Websites**, add:
- `https://<your-project>.vercel.app/*`
- your custom domain, if any
- `http://localhost:*/*` (for local testing)

## 6. Test
Deploy, submit a test RSVP, then check **Firestore Database → Data → rsvps**. Delete the test document afterwards.

## Viewing RSVPs: `/admin`
The password-protected page at `/admin` has three tabs:
- **Gosti**: totals, the guest list and guests' notes. **+ Dodaj gosta** adds a reply that came by paper card or phone;
  it's saved in `rsvps` like an online reply (with `manual: true`), so it counts everywhere. **Uredi** on any
  entry edits or deletes it.
- **Troškovi**: enter a price per adult and per child to get the total cost for everyone coming.
- **Stolovi**: set the number of tables and seats per table, then seat guests by tapping a guest and then a seat (or dragging with a mouse).

Prices and the seating plan are saved to Firestore (`admin/prices` and `admin/plan`) as you edit, so they're
the same on every device. If two devices edit at once, a save made on top of an outdated copy is refused
and the page loads the newer version instead of overwriting it.

The page calls `api/admin.js` (a Vercel Function), which checks the password and then reads the `rsvps`
collection and reads/writes the `admin` documents through the Firestore REST API. This relies on the
published rules allowing those reads and writes.

1. Vercel → Project → **Settings → Environment Variables**, add `ADMIN_PASSWORD`.
2. Redeploy (env changes only apply to new deployments).

For local testing, copy `.env.example` to `.env`, set `ADMIN_PASSWORD` and run `npx vercel dev`.
`.env` is git-ignored.

If a guest sends the form again, only their newest reply (matched by name) counts in the totals;
older ones are still listed, dimmed. You can also use the Firestore data viewer in the console.

## Optional: spam protection
If you get junk submissions, enable **App Check** with reCAPTCHA (Build → App Check) and enforce it for Firestore.
This needs a small code addition in `public/js/rsvp.js`.

---

# Mapbox setup for the location maps

1. Create a free account at https://account.mapbox.com (free tier: 50,000 static map loads/month).
2. **Tokens → Create a token**: public scopes only (the default `styles:tiles` is what's needed).
   Under **URL restrictions** add your site, e.g. `https://mia-i-antonio.vercel.app`.
3. Paste the token (starts with `pk.`) into `MAPBOX_TOKEN` at the top of `public/js/maps.js`.

Until a token is set, the maps fall back to a Google Maps embed.
Coordinates and zoom per venue are the `data-lat` / `data-lon` / `data-zoom` attributes on each `.map` in `index.html`.
