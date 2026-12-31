// ─────────────────────────────────────────────────────────────
//  GRACE BAPTIST DACULA — EVENTS DATA
//
//  The church calendar lives in assets/data/events.json so the
//  website and the mobile app can read the same list.
//  The Worker also serves that file at /api/events.
//
//  recurring  — weekly gatherings (Sunday Worship, Wednesday Bible Study)
//  special    — dated events. Add objects with:
//                 title, date (YYYY-MM-DD), start, end, location, note, joinUrl
//  specialNote — shown when there are no special events
// ─────────────────────────────────────────────────────────────

async function loadGraceEvents() {
  const sources = ["/api/events", "assets/data/events.json"];
  for (const url of sources) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && (Array.isArray(data.recurring) || Array.isArray(data.special))) {
        return data;
      }
    } catch (_) {
      // Try the next source. Local preview may not have /api/events.
    }
  }
  return { recurring: [], special: [], specialNote: "Special events will be posted here" };
}
