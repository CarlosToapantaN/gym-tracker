// Pure logic: no DOM, no storage. Everything here is covered by tests/.
export const KG_PER_LB = 0.45359237;
const DAY = 86400000;

export function defaultRoutine() {
  const names = {
    'chest-press': 'Machine Chest Press', 'chest-flyes': 'Machine Chest Flyes',
    'rear-delt': 'Rear Delt Machine', 'lat-pulldown': 'Lat Pulldown',
    'reverse-curl': 'Reverse-Grip Biceps Curl', 'leg-ext': 'Leg Extensions',
    'leg-curl': 'Leg Curls', 'split-squat': 'Bulgarian Split Squat', 'calf-raise': 'Calf Raise',
    'lateral-raise': 'Cable Lateral Raise', 'seated-row': 'Seated Row',
    'triceps-ext': 'Overhead Triceps Extension', 'biceps-curl': 'Biceps Curl',
  };
  const ex = (...ids) => ids.map(id => ({ ex: id, sets: 2, min: 8, max: 10 }));
  return {
    updatedAt: 0, names,
    days: [
      { id: 'upper-1', name: 'Upper #1', exercises: ex('chest-press', 'chest-flyes', 'rear-delt', 'lat-pulldown', 'reverse-curl') },
      { id: 'lower', name: 'Lower', exercises: ex('leg-ext', 'leg-curl', 'split-squat', 'calf-raise') },
      { id: 'upper-2', name: 'Upper #2', exercises: ex('chest-press', 'chest-flyes', 'lateral-raise', 'seated-row', 'triceps-ext', 'biceps-curl') },
    ],
  };
}
export const defaultState = () => ({
  v: 1, settings: { unit: 'lb', timer: 0, days: [1, 3, 5], change: null, updatedAt: 0 },
  routine: defaultRoutine(), sessions: {}, active: null,
});

// Accepts "12.5" and "12,5" (iPhone decimal pads follow the phone's region).
export function parseNum(s) {
  const t = String(s ?? '').trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return n <= 5000 ? n : null;
}
export function parseReps(s) {
  const n = parseNum(s);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= 200 ? n : null;
}
export function convert(w, from, to) {
  if (w == null || from === to) return w;
  return to === 'kg' ? w * KG_PER_LB : w / KG_PER_LB;
}
export const round1 = n => Math.round(n * 10) / 10;
export const e1rm = (w, r) => (r <= 1 ? w : w * (1 + r / 30));

export const isLogged = s => s.w != null && s.r != null;
export const finished = state => Object.values(state.sessions)
  .filter(s => !s.deleted).sort((a, b) => a.startedAt - b.startedAt);

// One point per session in which the exercise was logged, oldest first.
export function exerciseHistory(state, exId, unit = state.settings.unit) {
  const out = [];
  for (const s of finished(state)) {
    const sets = s.entries.filter(e => e.ex === exId).flatMap(e => e.sets).filter(isLogged)
      .map(x => ({ w: convert(x.w, x.u, unit), r: x.r }));
    if (!sets.length) continue;
    out.push({
      id: s.id, t: s.startedAt, day: s.dayName, sets,
      top: Math.max(...sets.map(x => x.w)),
      e1rm: Math.max(...sets.map(x => e1rm(x.w, x.r))),
      volume: sets.reduce((a, x) => a + x.w * x.r, 0),
    });
  }
  return out;
}

export function records(history) {
  if (!history.length) return null;
  let weight = null, best = null;
  for (const h of history) for (const x of h.sets) {
    if (!weight || x.w > weight.w || (x.w === weight.w && x.r > weight.r)) weight = { ...x, t: h.t };
    const e = e1rm(x.w, x.r);
    if (!best || e > best.e + 1e-9) best = { ...x, e, t: h.t };
  }
  return { weight, e1rm: best };
}

// Session id -> exercises whose estimated 1RM beat every earlier session. One pass over the log.
export function prMap(state) {
  const best = {}, out = {};
  for (const s of finished(state)) {
    const now = {};
    for (const e of s.entries) for (const x of e.sets) if (isLogged(x)) now[e.ex] = Math.max(now[e.ex] ?? 0, e1rm(convert(x.w, x.u, 'lb'), x.r));
    out[s.id] = Object.keys(now).filter(ex => ex in best && now[ex] > best[ex] + 1e-6);
    for (const ex in now) best[ex] = Math.max(best[ex] ?? 0, now[ex]);
  }
  return out;
}
export const sessionPRs = (state, id) => prMap(state)[id] ?? [];

// Light lifts need smaller jumps: +5 lb on a 12.5 lb raise would be 40%.
export const stepFor = (w, unit) => (unit === 'kg' ? (w < 20 ? 1 : 2.5) : w < 50 ? 2.5 : 5);

export function sessionStats(s, unit) {
  const done = s.entries.filter(e => e.sets.some(isLogged)), sets = done.flatMap(e => e.sets).filter(isLogged);
  const min = s.finishedAt ? Math.round((s.finishedAt - s.startedAt) / 60000) : null;
  return {
    exercises: done.length, sets: sets.length,
    volume: sets.reduce((a, x) => a + convert(x.w, x.u, unit) * x.r, 0),
    minutes: min >= 1 && min <= 240 ? min : null, // longer means it was left open
  };
}

// How an exercise went against the time before: weight first, then reps.
export function compare(now, before, unit) {
  if (!before) return { dir: 0, text: 'First time' };
  const dw = round1(now.top - before.top);
  if (dw) return { dir: Math.sign(dw), text: `${dw > 0 ? '+' : '−'}${fmt(Math.abs(dw))} ${unit}` };
  const reps = h => h.sets.reduce((a, x) => a + x.r, 0), dr = reps(now) - reps(before);
  if (dr) return { dir: Math.sign(dr), text: `${dr > 0 ? '+' : '−'}${Math.abs(dr)} rep${Math.abs(dr) === 1 ? '' : 's'}` };
  return { dir: 0, text: 'Same' };
}

// Double progression: reach the top of the rep range on every set, then add weight.
export function suggestion(last, target, unit) {
  if (!last) return { kind: 'start', text: `Pick a weight you can lift for ${target.min}–${target.max} reps.` };
  const w = last.top, step = stepFor(w, unit);
  const reps = last.sets.map(s => s.r);
  if (last.sets.some(s => s.r < target.min))
    return { kind: 'hold', text: `Below ${target.min} reps last time. Stay at ${fmt(w)} ${unit} or go slightly lighter.` };
  if (last.sets.length >= target.sets && reps.every(r => r >= target.max) && last.sets.every(s => Math.abs(s.w - w) < 0.05))
    return { kind: 'up', text: `You hit ${target.max}+ on every set. Try ${fmt(w + step)} ${unit}.`, w: round1(w + step) };
  return { kind: 'reps', text: `Stay at ${fmt(w)} ${unit} and aim for ${target.max} reps on every set.` };
}
export const fmt = n => round1(n).toLocaleString('en-US', { maximumFractionDigits: 1 });

export function nextDay(state) {
  const days = state.routine.days;
  if (!days.length) return null;
  const last = finished(state).filter(s => days.some(d => d.id === s.dayId)).at(-1);
  return last ? days[(days.findIndex(d => d.id === last.dayId) + 1) % days.length] : days[0];
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function startSession(state, day, now = Date.now()) {
  const unit = state.settings.unit;
  return {
    id: newId(), dayId: day.id, dayName: day.name, startedAt: now, finishedAt: null, updatedAt: now,
    entries: day.exercises.map(x => {
      const last = exerciseHistory(state, x.ex).at(-1);
      return {
        ex: x.ex, target: { sets: x.sets, min: x.min, max: x.max },
        sets: Array.from({ length: x.sets }, (_, i) => {
          const p = last && (last.sets[i] ?? last.sets.at(-1));
          return { w: p ? round1(p.w) : null, u: unit, r: null, done: false };
        }),
      };
    }),
  };
}

// ---------- schedule ----------
// Weekdays as in Date.getDay(): 0 = Sunday. A planned change takes over on its own from its date.
export const dateKey = t => { const d = new Date(t); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
export const schedule = (settings, now = Date.now()) => (settings.change && dateKey(now) >= settings.change.from
  ? { days: settings.change.days, change: null } : { days: settings.days, change: settings.change });
export const isTrainingDay = (settings, t) => schedule(settings, t).days.includes(new Date(t).getDay());
export function weekDays(t = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart(t)); d.setDate(d.getDate() + i); return d.getTime(); });
}
// Next planned day, counting today unless a workout is already done today.
export function nextTraining(state, now = Date.now()) {
  const trained = finished(state).some(s => dateKey(s.startedAt) === dateKey(now));
  for (let i = trained ? 1 : 0; i < 15; i++) {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
    if (isTrainingDay(state.settings, d.getTime())) return { t: d.getTime(), inDays: i };
  }
  return null;
}

export function weekStart(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
export function perWeek(state, weeks = 12, now = Date.now()) {
  const start = new Date(weekStart(now));
  const out = Array.from({ length: weeks }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() - 7 * (weeks - 1 - i));
    return { t: d.getTime(), n: 0 };
  });
  for (const s of finished(state)) {
    const b = out.find(o => o.t === weekStart(s.startedAt));
    if (b) b.n++;
  }
  return out;
}
export const since = (days, now = Date.now()) => (days ? now - days * DAY : 0);

// Only this shape ever leaves the device; the workout in progress stays local.
export const shared = s => ({ v: 1, settings: s.settings, routine: s.routine, sessions: s.sessions });

const newer = (a, b) => ((b?.updatedAt ?? 0) > (a?.updatedAt ?? 0) ? b : a);
export function merge(local, remote) {
  const sessions = { ...local.sessions };
  for (const [id, s] of Object.entries(remote.sessions)) sessions[id] = sessions[id] ? newer(sessions[id], s) : s;
  const routine = { ...newer(local.routine, remote.routine) };
  // Keep every exercise name so older workouts stay readable.
  routine.names = { ...local.routine.names, ...remote.routine.names, ...routine.names };
  return { ...local, settings: newer(local.settings, remote.settings), routine, sessions };
}

const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const str = (x, d = '') => (typeof x === 'string' ? x.slice(0, 200) : d);
const int = (x, lo, hi, d) => (Number.isInteger(x) && x >= lo && x <= hi ? x : d);
const cleanTarget = t => {
  const min = int(t?.min, 1, 200, 8);
  return { sets: int(t?.sets, 1, 20, 2), min, max: Math.max(min, int(t?.max, 1, 200, 10)) };
};
const cleanDays = d => {
  const v = Array.isArray(d) ? [...new Set(d.filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
  return v.length ? v : null;
};
const cleanChange = c => (cleanDays(c?.days) && /^\d{4}-\d{2}-\d{2}$/.test(c.from) ? { from: c.from, days: cleanDays(c.days) } : null);
function cleanSession(s, id) {
  if (s?.deleted) return { id, deleted: true, updatedAt: num(s.updatedAt) };
  if (!Array.isArray(s?.entries) || !num(s.startedAt)) return null;
  return {
    id, dayId: str(s.dayId), dayName: str(s.dayName, 'Workout'), startedAt: s.startedAt,
    finishedAt: num(s.finishedAt, null), updatedAt: num(s.updatedAt),
    entries: s.entries.filter(e => typeof e?.ex === 'string' && Array.isArray(e.sets)).map(e => ({
      ex: e.ex, target: cleanTarget(e.target),
      sets: e.sets.map(x => ({
        w: typeof x?.w === 'number' && x.w >= 0 ? num(x.w, null) : null,
        u: x?.u === 'kg' ? 'kg' : 'lb', r: int(x?.r, 1, 200, null), done: !!x?.done,
      })),
    })),
  };
}
// Validates anything read from a file, from sync or from storage.
export function clean(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1 || !raw.sessions || typeof raw.sessions !== 'object' || !Array.isArray(raw.routine?.days))
    throw new Error('This is not a Gym Tracker backup.');
  const sessions = {};
  for (const [id, s] of Object.entries(raw.sessions)) {
    const c = cleanSession(s, id);
    if (c) sessions[id] = c;
  }
  const names = {};
  for (const [k, v] of Object.entries(raw.routine.names ?? {})) names[k] = str(v, 'Exercise');
  return {
    v: 1,
    settings: { unit: raw.settings?.unit === 'kg' ? 'kg' : 'lb', timer: int(raw.settings?.timer, 0, 900, 0),
      days: cleanDays(raw.settings?.days) ?? [1, 3, 5], change: cleanChange(raw.settings?.change), updatedAt: num(raw.settings?.updatedAt) },
    routine: {
      updatedAt: num(raw.routine.updatedAt), names,
      days: raw.routine.days.filter(d => typeof d?.id === 'string' && Array.isArray(d.exercises)).map(d => ({
        id: d.id, name: str(d.name, 'Day'),
        exercises: d.exercises.filter(e => typeof e?.ex === 'string').map(e => ({ ex: e.ex, ...cleanTarget(e) })),
      })),
    },
    sessions,
    active: raw.active ? cleanSession(raw.active, str(raw.active.id) || newId()) : null,
  };
}

const q = v => `"${String(v).replace(/"/g, '""')}"`;
export function toCSV(state) {
  const rows = [['Date', 'Workout', 'Exercise', 'Set', 'Weight', 'Unit', 'Reps'].join(',')];
  for (const s of finished(state)) {
    const d = new Date(s.startedAt);
    const date = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    for (const e of s.entries) e.sets.forEach((x, i) => {
      if (isLogged(x)) rows.push([date, q(s.dayName), q(state.routine.names[e.ex] ?? e.ex), i + 1, round1(x.w), x.u, x.r].join(','));
    });
  }
  return rows.join('\r\n') + '\r\n';
}
