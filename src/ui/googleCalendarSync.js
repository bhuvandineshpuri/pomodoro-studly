/**
 * Studly Google Sign-In, Google Calendar Plugin Sync, Deadline Tracker (.ics / OAuth / Templates),
 * and Smart Schedule Fixer.
 */

const DEFAULT_CALENDAR_EVENTS = [
  { id: "ev1", title: "Morning Lecture", startHour: 9.0, endHour: 10.5 },
  { id: "ev2", title: "Lunch Break", startHour: 12.5, endHour: 13.5 },
  { id: "ev3", title: "Lab / Seminar", startHour: 14.0, endHour: 15.5 }
];

const DEADLINE_KEYWORDS = /\b(due|deadline|exam|midterm|final|quiz|test|submit|submission|assignment|project|paper|thesis|lab report|viva|presentation)\b/i;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

export function getAuthState() {
  try {
    const permanent = JSON.parse(localStorage.getItem("studly_auth") || "null");
    if (permanent && permanent.loggedIn) return permanent;
    const guest = JSON.parse(sessionStorage.getItem("studly_guest_session") || "null");
    if (guest && guest.loggedIn) return guest;
    return null;
  } catch (_) {
    return null;
  }
}

export function saveAuthState(auth) {
  const payload = { ...auth, loggedIn: true };
  if (payload.isGuest) {
    sessionStorage.setItem("studly_guest_session", JSON.stringify(payload));
    localStorage.removeItem("studly_auth");
  } else {
    localStorage.setItem("studly_auth", JSON.stringify(payload));
    sessionStorage.removeItem("studly_guest_session");
  }
}

export function signOutGoogle() {
  localStorage.removeItem("studly_auth");
  sessionStorage.removeItem("studly_guest_session");
}

export function signInAsGuest({ name = "Temporary Guest", linkCalendar = false } = {}) {
  const auth = {
    provider: "guest",
    isGuest: true,
    loggedIn: true,
    name: name.trim() || "Temporary Guest",
    email: "guest@temp.studly",
    calendarLinked: Boolean(linkCalendar)
  };
  saveAuthState(auth);
  if (linkCalendar) {
    localStorage.setItem("studly_calendar_events", JSON.stringify(DEFAULT_CALENDAR_EVENTS));
  }
  return { auth, events: DEFAULT_CALENDAR_EVENTS };
}

export function signInWithEmailPassword({ email, password, name = "", age = 20, isSignup = false, linkCalendar = true }) {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) throw new Error("Email and password are required.");
  const users = readJson("studly_users", {});

  if (isSignup) {
    if (users[cleanEmail]) throw new Error("Account already exists. Please Sign In.");
    users[cleanEmail] = {
      name: name.trim() || cleanEmail.split("@")[0],
      age: Number(age) || 20,
      password
    };
    localStorage.setItem("studly_users", JSON.stringify(users));
  } else if (users[cleanEmail]) {
    if (users[cleanEmail].password !== password) {
      throw new Error("Incorrect password.");
    }
  } else {
    users[cleanEmail] = {
      name: name.trim() || cleanEmail.split("@")[0],
      age: Number(age) || 20,
      password
    };
    localStorage.setItem("studly_users", JSON.stringify(users));
  }

  const user = users[cleanEmail];
  const auth = {
    provider: "email",
    loggedIn: true,
    name: user.name,
    email: cleanEmail,
    age: user.age,
    calendarLinked: Boolean(linkCalendar)
  };
  saveAuthState(auth);
  localStorage.setItem("studly_profile", JSON.stringify({ name: auth.name, age: auth.age }));
  if (linkCalendar) localStorage.setItem("studly_calendar_events", JSON.stringify(DEFAULT_CALENDAR_EVENTS));
  return { auth, events: DEFAULT_CALENDAR_EVENTS };
}

export function signInWithProvider(providerName, { name = "", age = 20, linkCalendar = true } = {}) {
  const cleanName = name.trim() || `${providerName} Student`;
  const auth = {
    provider: providerName.toLowerCase(),
    loggedIn: true,
    name: cleanName,
    email: `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@${providerName.toLowerCase()}.oauth`,
    age: Number(age) || 20,
    calendarLinked: Boolean(linkCalendar)
  };
  saveAuthState(auth);
  localStorage.setItem("studly_profile", JSON.stringify({ name: auth.name, age: auth.age }));
  if (linkCalendar) localStorage.setItem("studly_calendar_events", JSON.stringify(DEFAULT_CALENDAR_EVENTS));
  return { auth, events: DEFAULT_CALENDAR_EVENTS };
}

function formatHour(h) {
  const hr = Math.floor(h);
  const min = Math.round((h - hr) * 60);
  const ampm = hr >= 12 ? "PM" : "AM";
  const h12 = hr % 12 || 12;
  return `${h12}:${String(min).padStart(2, "0")} ${ampm}`;
}

/**
 * Finds open gaps between calendar events (8:00 AM - 9:00 PM) and
 * schedules Pomodoro study blocks without overlapping classes, prioritizing upcoming deadlines.
 */
export function fixScheduleAroundCalendar(events = DEFAULT_CALENDAR_EVENTS, sprintMins = 25) {
  const sorted = [...events].sort((a, b) => a.startHour - b.startHour);
  const slots = [];
  let cursor = 8.0;
  const dayEnd = 21.0;

  for (const ev of sorted) {
    if (ev.startHour - cursor >= sprintMins / 60) {
      slots.push({ start: cursor, end: ev.startHour });
    }
    cursor = Math.max(cursor, ev.endHour);
  }
  if (dayEnd - cursor >= sprintMins / 60) {
    slots.push({ start: cursor, end: dayEnd });
  }

  const pendingDeadlines = getDeadlines().filter((d) => !d.done);
  const fixedTasks = [];
  let count = 1;
  const blockHours = sprintMins / 60;
  const breakHours = 5 / 60;

  for (const slot of slots) {
    let t = slot.start;
    while (t + blockHours <= slot.end && fixedTasks.length < 6) {
      const targetDeadline = pendingDeadlines.length
        ? pendingDeadlines[(count - 1) % pendingDeadlines.length]
        : null;
      const focusLabel = targetDeadline
        ? `Prep: ${targetDeadline.title}`
        : `Focus Block #${count}`;
      fixedTasks.push({
        id: Date.now() + count,
        title: `${formatHour(t)}–${formatHour(t + blockHours)} · ${focusLabel}`,
        mins: sprintMins,
        done: false,
        startHour: t
      });
      count += 1;
      t += blockHours + breakHours;
    }
  }

  localStorage.setItem("studly_calendar_events", JSON.stringify(sorted));
  localStorage.setItem("studly_tasks", JSON.stringify(fixedTasks));
  return { events: sorted, fixedTasks };
}

/* ---------------- Deadline & Google Calendar Plugin API ---------------- */

export function getSavedGoogleClientId() {
  try {
    return localStorage.getItem("studly_gcal_client_id") || "";
  } catch (_) {
    return "";
  }
}

export function setSavedGoogleClientId(clientId) {
  try {
    if (clientId && clientId.trim()) {
      localStorage.setItem("studly_gcal_client_id", clientId.trim());
    }
  } catch (_) {}
}

export function getDeadlines() {
  const raw = localStorage.getItem("studly_deadlines");
  let list = [];
  if (raw !== null) {
    list = readJson("studly_deadlines", []);
  } else {
    const legacyExam = readJson("studly_exam", null);
    if (legacyExam?.date) {
      list = [{
        id: "exam-legacy",
        title: legacyExam.name || "Upcoming Exam",
        dueIso: `${legacyExam.date}T09:00`,
        course: "Exam",
        prepMins: 25,
        source: "local",
        done: false
      }];
      localStorage.setItem("studly_deadlines", JSON.stringify(list));
    }
  }
  return [...list].sort((a, b) => {
    if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
    return new Date(a.dueIso).getTime() - new Date(b.dueIso).getTime();
  });
}

export function saveDeadlines(list) {
  localStorage.setItem("studly_deadlines", JSON.stringify(list));
  const nextActive = list.find((d) => !d.done);
  if (nextActive) {
    localStorage.setItem("studly_exam", JSON.stringify({
      name: nextActive.title,
      date: String(nextActive.dueIso).slice(0, 10)
    }));
  }
  return getDeadlines();
}

export function addDeadline({ title, dueIso, course = "Coursework", prepMins = 25, source = "local", gcalEventId = "", gcalLink = "" }) {
  const cleanTitle = (title || "").trim();
  if (!cleanTitle || !dueIso) throw new Error("Deadline title and due date/time are required.");
  const list = getDeadlines();
  const existingIdx = gcalEventId ? list.findIndex((d) => d.gcalEventId === gcalEventId) : -1;
  const entry = {
    id: existingIdx >= 0 ? list[existingIdx].id : `dl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    dueIso,
    course: course.trim() || "Deadline",
    prepMins: Math.max(5, Math.min(60, Number(prepMins) || 25)),
    source,
    gcalEventId,
    gcalLink,
    done: existingIdx >= 0 ? Boolean(list[existingIdx].done) : false
  };
  if (existingIdx >= 0) list[existingIdx] = entry;
  else list.push(entry);
  return { item: entry, deadlines: saveDeadlines(list) };
}

export function toggleDeadlineDone(id) {
  const list = getDeadlines().map((d) => (d.id === id ? { ...d, done: !d.done } : d));
  return saveDeadlines(list);
}

export function deleteDeadline(id) {
  const list = getDeadlines().filter((d) => d.id !== id);
  return saveDeadlines(list);
}

export function getDeadlineCountdown(dueIso, nowMs = Date.now()) {
  const targetMs = new Date(dueIso).getTime();
  if (Number.isNaN(targetMs)) {
    return { label: "Invalid date", urgency: "normal", diffMs: 0 };
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    const pastHrs = Math.max(1, Math.round(Math.abs(diffMs) / 3600000));
    return {
      label: pastHrs < 24 ? `${pastHrs}h overdue` : `${Math.round(pastHrs / 24)}d overdue`,
      urgency: "overdue",
      diffMs
    };
  }
  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (hours < 24) {
    const remM = mins % 60;
    return {
      label: hours > 0 ? `${hours}h ${remM}m left` : `${Math.max(1, mins)}m left`,
      urgency: "urgent",
      diffMs
    };
  }
  const remH = hours % 24;
  return {
    label: `${days}d ${remH}h left`,
    urgency: days <= 3 ? "soon" : "normal",
    diffMs
  };
}

export function getMostUrgentDeadline() {
  return getDeadlines().find((d) => !d.done) || null;
}

function formatGCalUtcStamp(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}T${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z`;
}

export function buildGoogleCalendarTemplateUrl(deadline) {
  const due = new Date(deadline.dueIso);
  const end = new Date(due.getTime() + (deadline.prepMins || 30) * 60000);
  const dates = `${formatGCalUtcStamp(due)}/${formatGCalUtcStamp(end)}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `[Deadline] ${deadline.title}`,
    dates,
    details: `Tracked in Studly (${deadline.course || "Study"}). Recommended focus prep: ${deadline.prepMins || 25}m Pomodoro.`
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export async function pushDeadlineToGoogleCalendar(deadline) {
  const auth = getAuthState();
  const dueDate = new Date(deadline.dueIso);
  if (Number.isNaN(dueDate.getTime())) throw new Error("Invalid deadline date.");

  if (auth?.accessToken) {
    const startIso = dueDate.toISOString();
    const endIso = new Date(dueDate.getTime() + (deadline.prepMins || 30) * 60000).toISOString();
    const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        summary: `[Deadline] ${deadline.title}`,
        description: `Studly Deadline · Course: ${deadline.course || "General"} · Prep sprint: ${deadline.prepMins || 25}m`,
        start: { dateTime: startIso },
        end: { dateTime: endIso },
        reminders: {
          useDefault: false,
          overrides: [
            { method: "popup", minutes: 1440 },
            { method: "popup", minutes: 60 }
          ]
        }
      })
    });
    if (res.ok) {
      const created = await res.json();
      const updated = getDeadlines().map((d) =>
        d.id === deadline.id
          ? { ...d, gcalEventId: created.id || d.gcalEventId, gcalLink: created.htmlLink || d.gcalLink, source: "google-cal" }
          : d
      );
      saveDeadlines(updated);
      return { mode: "api", link: created.htmlLink || buildGoogleCalendarTemplateUrl(deadline) };
    }
  }

  return { mode: "template", link: buildGoogleCalendarTemplateUrl(deadline) };
}

function parseIcsDate(rawVal) {
  if (!rawVal) return null;
  const clean = rawVal.trim().replace(/^.*:/, "");
  // YYYYMMDDTHHMMSS(Z) or YYYYMMDD
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, hh = "09", mm = "00", ss = "00", isUtc] = m;
  if (isUtc) {
    return new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mm, +ss));
  }
  return new Date(+y, +mo - 1, +d, +hh, +mm, +ss);
}

/**
 * Parses Google Calendar / LMS .ics text into today's classes + upcoming deadlines.
 */
export function importIcsCalendarText(icsText, { importAllFutureAsDeadlines = false } = {}) {
  const unfolded = icsText.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const now = new Date();
  const todayStr = now.toDateString();
  const horizonMs = now.getTime() + 45 * 86400000;

  const todayEvents = [];
  let deadlinesAdded = 0;

  for (let i = 0; i < blocks.length; i++) {
    const raw = blocks[i].split(/END:VEVENT/i)[0];
    const getField = (name) => {
      const rx = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, "im");
      const m = raw.match(rx);
      return m ? m[1].trim() : "";
    };
    const summary = getField("SUMMARY").replace(/\\,/g, ",").replace(/\\n/g, " ") || "Calendar Event";
    const startDt = parseIcsDate(getField("DTSTART"));
    const endDt = parseIcsDate(getField("DTEND")) || (startDt ? new Date(startDt.getTime() + 3600000) : null);
    const uid = getField("UID") || `ics-${i}-${summary}`;
    if (!startDt) continue;

    if (startDt.toDateString() === todayStr && endDt) {
      todayEvents.push({
        id: uid,
        title: summary,
        startHour: startDt.getHours() + startDt.getMinutes() / 60,
        endHour: Math.max(startDt.getHours() + startDt.getMinutes() / 60 + 0.5, endDt.getHours() + endDt.getMinutes() / 60)
      });
    }

    const inHorizon = startDt.getTime() >= now.getTime() - 86400000 && startDt.getTime() <= horizonMs;
    if (inHorizon && (importAllFutureAsDeadlines || DEADLINE_KEYWORDS.test(summary))) {
      const localIso = `${startDt.getFullYear()}-${String(startDt.getMonth() + 1).padStart(2, "0")}-${String(startDt.getDate()).padStart(2, "0")}T${String(startDt.getHours()).padStart(2, "0")}:${String(startDt.getMinutes()).padStart(2, "0")}`;
      addDeadline({
        title: summary,
        dueIso: localIso,
        course: "Google Cal (.ics)",
        prepMins: 25,
        source: "ics",
        gcalEventId: uid
      });
      deadlinesAdded += 1;
    }
  }

  if (todayEvents.length) {
    localStorage.setItem("studly_calendar_events", JSON.stringify(todayEvents.sort((a, b) => a.startHour - b.startHour)));
  }
  const auth = getAuthState();
  if (auth) {
    saveAuthState({ ...auth, calendarLinked: true });
  }
  return { todayCount: todayEvents.length, deadlinesAdded, deadlines: getDeadlines() };
}

/**
 * Generates an .ics calendar file for fixed study blocks and tracked deadlines.
 */
export function downloadScheduleIcs(tasks, deadlines = getDeadlines()) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const dateStr = `${y}${m}${d}`;

  const pad2 = (n) => String(n).padStart(2, "0");
  const toIcsTime = (hFloat) => {
    const h = Math.floor(hFloat);
    const min = Math.round((hFloat - h) * 60);
    return `${dateStr}T${pad2(h)}${pad2(min)}00`;
  };
  const toIcsFromDate = (dt) =>
    `${dt.getFullYear()}${pad2(dt.getMonth() + 1)}${pad2(dt.getDate())}T${pad2(dt.getHours())}${pad2(dt.getMinutes())}00`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Studly//Pomodoro Schedule & Deadlines//EN"
  ];

  (tasks || []).forEach((t, i) => {
    const startH = typeof t.startHour === "number" ? t.startHour : 16 + i * 0.6;
    const endH = startH + (t.mins || 25) / 60;
    lines.push(
      "BEGIN:VEVENT",
      `UID:studly-task-${Date.now()}-${i}@studly.app`,
      `DTSTART:${toIcsTime(startH)}`,
      `DTEND:${toIcsTime(endH)}`,
      `SUMMARY:Studly: ${t.title}`,
      "DESCRIPTION:Scheduled automatically by Studly around your Google Calendar.",
      "END:VEVENT"
    );
  });

  (deadlines || []).filter((dl) => !dl.done).forEach((dl, i) => {
    const dt = new Date(dl.dueIso);
    if (Number.isNaN(dt.getTime())) return;
    const endDt = new Date(dt.getTime() + (dl.prepMins || 25) * 60000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${dl.gcalEventId || `studly-dl-${i}-${Date.now()}@studly.app`}`,
      `DTSTART:${toIcsFromDate(dt)}`,
      `DTEND:${toIcsFromDate(endDt)}`,
      `SUMMARY:[Deadline] ${dl.title}`,
      `DESCRIPTION:Course: ${dl.course || "Study"} · Prep sprint: ${dl.prepMins || 25}m`,
      "END:VEVENT"
    );
  });

  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "studly-calendar-deadlines.ics";
  a.click();
}

async function fetchGoogleCalendarRange(accessToken, daysAhead = 30) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const horizonEnd = new Date(startOfDay.getTime() + daysAhead * 86400000);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const calRes = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=100&timeMin=${encodeURIComponent(startOfDay.toISOString())}&timeMax=${encodeURIComponent(horizonEnd.toISOString())}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!calRes.ok) {
    throw new Error(`Google Calendar sync failed (${calRes.status}). Reconnect Google Calendar.`);
  }
  const calData = await calRes.json();
  const items = Array.isArray(calData.items) ? calData.items : [];

  const todayEvents = [];
  let deadlinesSynced = 0;

  for (let i = 0; i < items.length; i++) {
    const ev = items[i];
    const title = ev.summary || "Calendar Event";
    if (ev.start?.dateTime && ev.end?.dateTime) {
      const s = new Date(ev.start.dateTime);
      const e = new Date(ev.end.dateTime);
      if (s <= endOfToday && e >= startOfDay) {
        todayEvents.push({
          id: ev.id || `gcal-${i}`,
          title,
          startHour: s.getHours() + s.getMinutes() / 60,
          endHour: e.getHours() + e.getMinutes() / 60
        });
      }
      if (DEADLINE_KEYWORDS.test(title) || ev.eventType === "focusTime") {
        const localIso = `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, "0")}-${String(s.getDate()).padStart(2, "0")}T${String(s.getHours()).padStart(2, "0")}:${String(s.getMinutes()).padStart(2, "0")}`;
        addDeadline({
          title,
          dueIso: localIso,
          course: "Google Calendar",
          prepMins: 25,
          source: "google-cal",
          gcalEventId: ev.id || "",
          gcalLink: ev.htmlLink || ""
        });
        deadlinesSynced += 1;
      }
    } else if (ev.start?.date) {
      addDeadline({
        title,
        dueIso: `${ev.start.date}T09:00`,
        course: "Google Calendar",
        prepMins: 25,
        source: "google-cal",
        gcalEventId: ev.id || "",
        gcalLink: ev.htmlLink || ""
      });
      deadlinesSynced += 1;
    }
  }

  const events = todayEvents.length ? todayEvents : DEFAULT_CALENDAR_EVENTS;
  localStorage.setItem("studly_calendar_events", JSON.stringify(events));
  return { events, deadlinesSynced, totalFetched: items.length };
}

/**
 * Connects or re-syncs Google Calendar from inside Studly without logging out.
 */
export async function syncGoogleCalendarPlugin({ clientId = getSavedGoogleClientId(), importAllFuture = false } = {}) {
  const cleanId = (clientId || "").trim();
  if (cleanId) setSavedGoogleClientId(cleanId);

  const currentAuth = getAuthState() || { provider: "google-local", name: "Studly Student", email: "student@gmail.com", loggedIn: true };

  if (cleanId && window.google?.accounts?.oauth2) {
    return new Promise((resolve, reject) => {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: cleanId,
        scope: "https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events",
        callback: async (resp) => {
          if (resp.error) {
            reject(new Error(resp.error));
            return;
          }
          try {
            const syncRes = await fetchGoogleCalendarRange(resp.access_token, 30);
            const updatedAuth = { ...currentAuth, calendarLinked: true, accessToken: resp.access_token };
            saveAuthState(updatedAuth);
            resolve({ mode: "google-oauth", auth: updatedAuth, ...syncRes });
          } catch (err) {
            reject(err);
          }
        }
      });
      tokenClient.requestAccessToken({ prompt: currentAuth.accessToken ? "" : "consent" });
    });
  }

  if (currentAuth.accessToken) {
    const syncRes = await fetchGoogleCalendarRange(currentAuth.accessToken, 30);
    saveAuthState({ ...currentAuth, calendarLinked: true });
    return { mode: "google-oauth", auth: currentAuth, ...syncRes };
  }

  // Local Calendar session link when no OAuth Client ID is provided
  const existingEvents = readJson("studly_calendar_events", null) || DEFAULT_CALENDAR_EVENTS;
  localStorage.setItem("studly_calendar_events", JSON.stringify(existingEvents));
  const updatedAuth = { ...currentAuth, calendarLinked: true };
  saveAuthState(updatedAuth);

  if (localStorage.getItem("studly_deadlines") === null) {
    const tomorrow = new Date(Date.now() + 86400000);
    const inThreeDays = new Date(Date.now() + 3 * 86400000);
    const fmt = (dt, hh) =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}T${hh}:00`;
    addDeadline({ title: "Midterm Review & Practice Set", dueIso: fmt(tomorrow, "17"), course: "Google Calendar", prepMins: 25, source: "google-cal" });
    addDeadline({ title: "Lab Report Submission Due", dueIso: fmt(inThreeDays, "23"), course: "Google Calendar", prepMins: 45, source: "google-cal" });
  }

  return { mode: "local", auth: updatedAuth, events: existingEvents, deadlinesSynced: getDeadlines().length, totalFetched: existingEvents.length };
}

/**
 * Signs in with Google: uses real GIS OAuth if clientId is provided,
 * otherwise creates a working local Google profile & calendar session.
 */
export async function signInWithGoogle({ clientId = getSavedGoogleClientId(), name = "", age = 20, linkCalendar = true } = {}) {
  const cleanId = (clientId || "").trim();
  if (cleanId) setSavedGoogleClientId(cleanId);

  if (cleanId && window.google?.accounts?.oauth2) {
    return new Promise((resolve, reject) => {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: cleanId,
        scope: linkCalendar
          ? "https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events"
          : "https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email",
        callback: async (resp) => {
          if (resp.error) {
            reject(new Error(resp.error));
            return;
          }
          try {
            const uRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
              headers: { Authorization: `Bearer ${resp.access_token}` }
            });
            const profile = await uRes.json();
            let events = DEFAULT_CALENDAR_EVENTS;
            if (linkCalendar) {
              const rangeRes = await fetchGoogleCalendarRange(resp.access_token, 30);
              events = rangeRes.events;
            }
            const auth = {
              provider: "google-oauth",
              name: profile.name || name || "Google Student",
              email: profile.email || "",
              age: Number(age) || 20,
              calendarLinked: Boolean(linkCalendar),
              accessToken: resp.access_token
            };
            saveAuthState(auth);
            localStorage.setItem("studly_profile", JSON.stringify({ name: auth.name, age: auth.age }));
            localStorage.setItem("studly_calendar_events", JSON.stringify(events));
            resolve({ auth, events });
          } catch (err) {
            reject(err);
          }
        }
      });
      tokenClient.requestAccessToken({ prompt: "consent" });
    });
  }

  const cleanName = (name || "").trim() || "Studly Student";
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, ".") || "student";
  const auth = {
    provider: "google-local",
    name: cleanName,
    email: `${slug}@gmail.com`,
    age: Number(age) || 20,
    calendarLinked: Boolean(linkCalendar)
  };
  saveAuthState(auth);
  localStorage.setItem("studly_profile", JSON.stringify({ name: auth.name, age: auth.age }));
  if (linkCalendar) {
    await syncGoogleCalendarPlugin({ clientId: "" });
  }
  return { auth, events: readJson("studly_calendar_events", DEFAULT_CALENDAR_EVENTS) };
}
