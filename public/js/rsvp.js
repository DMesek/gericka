import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.4.0";
const STORAGE_KEY = "rsvp-sent";

const form = document.getElementById("rsvp-form");
const { guest, note, attending } = form.elements;
const counts = document.getElementById("counts");
const adults = document.getElementById("adults");
const kids = document.getElementById("kids");
const adultList = document.getElementById("adult-names");
const childList = document.getElementById("child-names");
const submit = form.querySelector('button[type="submit"]');
const error = form.querySelector(".form-error");
const done = document.getElementById("rsvp-done");

// Load Firebase only once the guest starts filling the form, so the page itself stays light.
let db;
function loadFirestore() {
  db ??= Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-firestore.js`),
  ])
    .then(([{ initializeApp }, fs]) => ({ fs, db: fs.getFirestore(initializeApp(firebaseConfig)) }))
    .catch((err) => { db = null; throw err; }); // e.g. flaky mobile data: retry on next submit
  return db;
}
form.addEventListener("focusin", loadFirestore, { once: true });

// Keep one required name field per person. Existing fields (and what was typed) are kept;
// only the extra ones at the end are added or removed.
function syncNames(list, count) {
  const wanted = count - +list.dataset.offset;
  while (list.children.length > wanted) list.lastElementChild.remove();
  while (list.children.length < wanted) {
    const n = list.children.length + 1 + +list.dataset.offset;
    const input = document.createElement("input");
    input.type = "text";
    input.required = true;
    input.maxLength = 100;
    input.autocomplete = "off";
    input.placeholder = input.ariaLabel = list.dataset.placeholder.replace("{n}", n);
    list.append(input);
  }
}

form.querySelectorAll(".stepper").forEach((st) => {
  const min = +st.dataset.min, max = +st.dataset.max;
  const list = document.getElementById(st.dataset.list);
  st.addEventListener("click", (e) => {
    const step = +e.target.closest("button")?.dataset.step || 0;
    if (!step) return;
    const out = st.querySelector("output");
    const value = Math.min(max, Math.max(min, +out.textContent + step));
    out.value = out.textContent = value;
    syncNames(list, value);
    if (step > 0) list.lastElementChild?.focus();
  });
});

// Not coming → hide and disable the guest counts so their fields aren't validated.
form.addEventListener("change", () => {
  const coming = attending.value === "yes";
  counts.hidden = !coming;
  counts.disabled = !coming;
});
form.addEventListener("input", (e) => e.target.setCustomValidity?.(""));

const namesIn = (list) => [...list.querySelectorAll("input")].map((i) => i.value.trim());

function showDone(data) {
  document.getElementById("rsvp-done-text").textContent = data.attending
    ? `${data.name}, veselimo se što ćete biti s nama! 🥂`
    : `${data.name}, žao nam je što nećete moći doći. Hvala što ste javili.`;
  form.hidden = true;
  done.hidden = false;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const empty = [...form.querySelectorAll('input[type="text"]:enabled')].find((i) => !i.value.trim());
  if (empty) {
    empty.setCustomValidity("Upišite ime i prezime");
    empty.reportValidity();
    return;
  }

  const coming = attending.value === "yes";
  const name = guest.value.trim().slice(0, 100);
  const adultNames = coming ? [name, ...namesIn(adultList)] : [];
  const childNames = coming ? namesIn(childList) : [];
  const data = {
    name,
    attending: coming,
    adults: adultNames.length,
    children: childNames.length,
    adultNames,
    childNames,
    note: note.value.trim().slice(0, 1000),
  };

  error.hidden = true;
  submit.classList.add("loading");
  try {
    const { fs, db } = await loadFirestore();
    await Promise.race([
      fs.addDoc(fs.collection(db, "rsvps"), { ...data, createdAt: fs.serverTimestamp() }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 15000)),
    ]);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch {}
    showDone(data);
    done.focus();
  } catch (err) {
    console.error("RSVP failed", err);
    error.hidden = false;
  } finally {
    submit.classList.remove("loading");
  }
});

document.getElementById("rsvp-again").addEventListener("click", () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  form.reset();
  adults.value = adults.textContent = 1;
  kids.value = kids.textContent = 0;
  syncNames(adultList, 1);
  syncNames(childList, 0);
  counts.hidden = counts.disabled = false;
  done.hidden = true;
  form.hidden = false;
  guest.focus();
});

// Returning guest who already replied on this device
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  if (saved?.name) showDone(saved);
} catch {}
