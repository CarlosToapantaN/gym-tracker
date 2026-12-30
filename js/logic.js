// Pure logic: no DOM, no storage. Everything here is covered by tests/.
export const KG_PER_LB = 0.45359237;
const DAY = 86400000;

export const ROUTINE_REV = 3;

// Warm-up sets: [share of the day's working weight, label, reps]. Never logged or counted.
const FULL = [[0.5, '50%', '8'], [0.7, '70%', '4'], [0.875, '85–90%', '1–2']], MINIMAL = [[0.6, '60%', '6']];
export const WARMUPS = {
  min: { name: 'Minimal', sets: MINIMAL }, 'min-opt': { name: 'Minimal, optional', sets: MINIMAL, optional: true },
  short: { name: 'Short', sets: [[0.6, '60%', '5'], [0.8, '80%', '2–3']] },
  full: { name: 'Full', sets: FULL }, 'full-bw': { name: 'Full, first set without weight', sets: [[0, 'No weight', '8'], ...FULL.slice(1)] },
};
export function warmup(kind, w, unit) {
  return (WARMUPS[kind]?.sets ?? []).map(([share, label, reps]) => {
    const x = w * share, step = stepFor(x, unit);
    return { label, reps, w: share && w ? Math.round(x / step) * step : null };
  });
}
export const rirText = r => `${r}–${r + 1} in reserve`;
export const restText = s => (s < 120 ? `${s} s` : `${s / 60} min`);

export function defaultRoutine() {
  const names = {
    'chest-press': 'Machine Chest Press', 'chest-flyes': 'Machine Chest Flyes',
    'rear-delt': 'Rear Delt Machine', 'lat-pulldown': 'Lat Pulldown',
    'reverse-curl': 'Reverse-Grip Biceps Curl', 'leg-ext': 'Leg Extensions',
    'leg-curl': 'Leg Curls', 'split-squat': 'Bulgarian Split Squat', 'calf-raise': 'Calf Raise',
    'lateral-raise': 'Cable Lateral Raise', 'seated-row': 'Seated Row',
    'triceps-ext': 'Overhead Triceps Extension', 'biceps-curl': 'Biceps Curl', 'skull-crushers': 'Skull Crushers',
  };
  // sets, warm-up (see WARMUPS), rest in seconds between working sets
  // rir: fewest reps left in reserve. Compounds stop 1–2 short of failure, isolation work 0–1.
  const HIGH = { min: 10, max: 15 }, COMPOUND = ['chest-press', 'lat-pulldown', 'seated-row', 'split-squat'];
  const ex = (id, sets, warm, rest, more) => ({ ex: id, sets, min: 8, max: 10, rest, ...(warm && { warm }), rir: COMPOUND.includes(id) ? 1 : 0, ...more });
  return {
    updatedAt: 0, rev: ROUTINE_REV, names,
    days: [
      { id: 'upper-1', name: 'Upper #1', exercises: [
        ex('chest-press', 3, 'full', 180), ex('lat-pulldown', 3, 'short', 180), ex('seated-row', 2, 'min-opt', 180), ex('chest-flyes', 2, 'min', 90),
        ex('lateral-raise', 3, 'min', 90, HIGH), ex('rear-delt', 2, null, 90, HIGH), ex('reverse-curl', 2, 'min', 90), ex('skull-crushers', 2, 'short', 90)] },
      { id: 'lower', name: 'Lower + Shoulders & Triceps', exercises: [
        ex('split-squat', 2, 'full-bw', 180, { each: true }), ex('leg-curl', 2, 'short', 90), ex('leg-ext', 2, 'min', 90), ex('calf-raise', 2, 'min', 90),
        ex('lateral-raise', 3, 'min', 90, HIGH), ex('skull-crushers', 2, 'short', 90)] },
      { id: 'upper-2', name: 'Upper #2', exercises: [
        ex('seated-row', 3, 'full', 180), ex('chest-press', 3, 'full', 180), ex('lat-pulldown', 2, 'min-opt', 180), ex('chest-flyes', 2, 'min', 90),
        ex('lateral-raise', 3, 'min', 90, HIGH), ex('rear-delt', 2, null, 90, HIGH), ex('biceps-curl', 3, 'min', 90), ex('skull-crushers', 2, 'short', 90)] },
    ],
  };
}
// Rev 2 -> 3 adjusts the plan in place, so exercises and values changed by hand stay as they are.
function tuneRoutine(r) {
  const rir = Object.fromEntries(defaultRoutine().days.flatMap(d => d.exercises.map(x => [x.ex, x.rir])));
  const skull = Object.keys(r.names).find(k => /^skull ?crushers?$/i.test(r.names[k].trim()));
  if (skull) rir[skull] = 0;
  return { ...r, rev: ROUTINE_REV, updatedAt: Math.max(1, r.updatedAt), days: r.days.map(d => ({ ...d, exercises: d.exercises.map(x => ({ ex: x.ex, ...cleanTarget({ // same key order as everywhere: sync compares text
    ...x, ...(x.rir == null && x.ex in rir && { rir: rir[x.ex] }),
    ...(['lateral-raise', 'rear-delt'].includes(x.ex) && x.min === 8 && x.max === 10 && { min: 10, max: 15 }),
    ...(d.id === 'upper-2' && x.ex === 'biceps-curl' && x.sets === 2 && { sets: 3 }),
  }) })) })) };
}
// Installed copies hold the routine they started with. Rev 1 is replaced once by the current plan;
// exercise ids and names are kept, so all history carries on.
function upgradeRoutine(old) {
  const plan = defaultRoutine(), key = n => n.toLowerCase().trim().replace(/s$/, ''), id = {};
  for (const [k, n] of Object.entries(plan.names)) id[k] = k in old.names ? k : Object.keys(old.names).find(o => key(old.names[o]) === key(n)) ?? k;
  const names = { ...old.names };
  for (const k in plan.names) names[id[k]] ??= plan.names[k];
  return { ...plan, names, updatedAt: Math.max(1, old.updatedAt), days: plan.days.map(d => ({ ...d, exercises: d.exercises.map(x => ({ ...x, ex: id[x.ex] })) })) };
}
export const defaultState = () => ({
  v: 1, settings: { unit: 'lb', timer: 0, days: [1, 3, 5], maxHR: null, speed: 'mph', updatedAt: 0 },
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

// Each exercise keeps the unit it was last logged in: some machines are marked in lb, some plates in kg.
export function exerciseUnit(state, exId) {
  for (const s of finished(state).reverse()) {
    const x = s.entries.filter(e => e.ex === exId).flatMap(e => e.sets).filter(isLogged).at(-1);
    if (x) return x.u;
  }
  return state.settings.unit;
}

// One point per session in which the exercise was logged, oldest first.
// `w` is converted to one unit so sessions compare; `raw` is the set as it was logged.
export function exerciseHistory(state, exId, unit = exerciseUnit(state, exId)) {
  const out = [];
  for (const s of finished(state)) {
    const sets = s.entries.filter(e => e.ex === exId).flatMap(e => e.sets).filter(isLogged)
      .map(x => ({ w: convert(x.w, x.u, unit), r: x.r, raw: { w: x.w, u: x.u, r: x.r } }));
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
// The small margin keeps lb/kg rounding (100 lb = 45.4 kg) from counting as a record.
export function prMap(state) {
  const best = {}, out = {};
  for (const s of finished(state)) {
    const now = {};
    for (const e of s.entries) for (const x of e.sets) if (isLogged(x)) now[e.ex] = Math.max(now[e.ex] ?? 0, e1rm(convert(x.w, x.u, 'lb'), x.r));
    out[s.id] = Object.keys(now).filter(ex => ex in best && now[ex] > best[ex] + Math.min(0.15, best[ex] * 0.01));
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
  if (Math.abs(dw) > 0.2) return { dir: Math.sign(dw), text: `${dw > 0 ? '+' : '−'}${fmt(Math.abs(dw))} ${unit}` };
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

// Each training weekday has its own workout: the first one gets the first day of the routine, and so on.
// If the routine has more or fewer days than the week has slots, they rotate after the last one done.
export function nextDay(state, t = null) {
  const days = state.routine.days, slots = [...state.settings.days].sort((a, b) => a - b);
  if (!days.length) return null;
  const slot = t == null ? -1 : slots.indexOf(new Date(t).getDay());
  if (slot >= 0 && slots.length === days.length) return days[slot];
  const last = finished(state).filter(s => days.some(d => d.id === s.dayId)).at(-1);
  return last ? days[(days.findIndex(d => d.id === last.dayId) + 1) % days.length] : days[0];
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function startSession(state, day, now = Date.now()) {
  return {
    id: newId(), dayId: day.id, dayName: day.name, startedAt: now, finishedAt: null, updatedAt: now,
    entries: day.exercises.map(x => {
      const last = exerciseHistory(state, x.ex).at(-1), unit = exerciseUnit(state, x.ex);
      return {
        ex: x.ex, target: cleanTarget(x),
        sets: Array.from({ length: x.sets }, (_, i) => {
          const p = last && (last.sets[i] ?? last.sets.at(-1));
          return { w: p ? round1(p.raw.w) : null, u: p ? p.raw.u : unit, r: null, done: false };
        }),
      };
    }),
  };
}

// ---------- Norwegian 4x4 ----------
export const CARDIO = 'norwegian-4x4', CARDIO_NAME = 'Norwegian 4x4';
export const ACTS = {
  treadmill: { name: 'Treadmill', measure: 'Speed', units: ['mph', 'km/h'], step: 0.1, digits: 1, from: 6, incline: true },
  run: { name: 'Outdoor run', measure: 'Distance', units: ['mi', 'km'], step: 0.01, digits: 2, from: 0.5 },
  bike: { name: 'Bike', measure: 'Power', units: ['W'], step: 5, digits: 0, from: 150 },
  rower: { name: 'Rower', measure: 'Power', units: ['W'], step: 5, digits: 0, from: 150 },
  elliptical: { name: 'Elliptical', measure: 'Level', units: ['level'], step: 1, digits: 0, from: 8 },
  stairs: { name: 'Stair climber', measure: 'Level', units: ['level'], step: 1, digits: 0, from: 8 },
};
const KM = 1.609344, round2 = n => Math.round(n * 100) / 100;
export const actUnit = (act, settings) => ACTS[act].units[settings.speed === 'km/h' ? ACTS[act].units.length - 1 : 0];
const toUnit = (v, from, to) => (v == null || from === to ? v : from === 'mph' || from === 'mi' ? v * KM : v / KM);
export const effort = (v, u) => (v == null ? '–' : u === 'level' ? `Level ${round1(v)}` : `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${u}`);
export function parseHR(s) { const n = parseNum(s); return Number.isInteger(n) && n >= 40 && n <= 240 ? n : null; }
export const zoneText = (max, lo, hi) => (max ? `${Math.round(max * lo)}–${Math.round(max * hi)} bpm` : `${Math.round(lo * 100)}–${Math.round(hi * 100)}% of max heart rate`);

export function cardioStats(s, settings) {
  const c = s.cardio, u = actUnit(c.act, settings), avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const rounds = c.rounds.filter(r => r.done && r.v != null).map(r => ({ v: round2(toUnit(r.v, c.u, u)), g: r.g, hr: r.hr }));
  const hr = avg(rounds.filter(r => r.hr).map(r => r.hr)), v = avg(rounds.map(r => r.v));
  return { n: rounds.length, u, rounds, v: v == null ? null : round2(v), g: round1(avg(rounds.map(r => r.g ?? 0)) ?? 0), hr: hr && Math.round(hr) };
}
// Activities are never mixed: 8 mph on a treadmill says nothing about 200 W on a bike.
export const cardioHistory = (state, act) => finished(state).filter(s => s.cardio?.act === act)
  .map(s => ({ id: s.id, t: s.startedAt, act, ...cardioStats(s, state.settings) })).filter(x => x.n);
export const cardioActs = state => [...new Set(finished(state).filter(s => s.cardio && cardioStats(s, state.settings).n).map(s => s.cardio.act).reverse())];
export const lastCardio = state => { const [act] = cardioActs(state); return act ? cardioHistory(state, act).at(-1) : null; };
export function cardioTip(last, max) {
  if (!last?.hr || !max) return '';
  const p = last.hr / max;
  if (p < 0.9) return 'Your heart rate stayed below the zone last time. Push a little harder.';
  if (p > 0.95) return 'Your heart rate went above the zone last time. Ease off slightly.';
  return last.n >= 4 ? 'You finished every interval in the zone last time. Go slightly harder if it felt under control.' : 'Aim to complete all 4 intervals before going harder.';
}
export function newCardio(state, act) {
  const last = cardioHistory(state, act).at(-1), { digits, incline } = ACTS[act];
  return { act, u: actUnit(act, state.settings), rounds: [0, 1, 2, 3].map(i => {
    const p = last && (last.rounds[i] ?? last.rounds.at(-1));
    return { v: p ? +p.v.toFixed(digits) : null, g: incline ? p?.g ?? 0 : null, hr: null, done: false };
  }) };
}
export const startCardio = (state, now = Date.now()) => ({
  id: newId(), dayId: CARDIO, dayName: CARDIO_NAME, startedAt: now, finishedAt: null, updatedAt: now, entries: [],
  cardio: newCardio(state, cardioActs(state)[0] ?? 'treadmill'),
});

// ---------- schedule ----------
// Weekdays as in Date.getDay(): 0 = Sunday.
export const dateKey = t => { const d = new Date(t); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
export const isTrainingDay = (settings, t) => settings.days.includes(new Date(t).getDay());
// The 4x4 goes on the rest day before the first lifting day: Sunday for Mon/Wed/Fri, Monday for Tue/Thu/Sat.
export const cardioDay = settings => (settings.days.includes(1) ? 0 : 1);
export const isCardioDay = (settings, t) => new Date(t).getDay() === cardioDay(settings);
export function weekDays(t = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart(t)); d.setDate(d.getDate() + i); return d.getTime(); });
}
// Next planned day, counting today unless that kind of workout is already done today.
export function nextTraining(state, now = Date.now()) {
  const today = finished(state).filter(s => dateKey(s.startedAt) === dateKey(now));
  const lifted = today.some(s => !s.cardio), ran = today.some(s => s.cardio);
  for (let i = 0; i < 15; i++) {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
    if (isTrainingDay(state.settings, d.getTime()) && (i || !lifted)) return { t: d.getTime(), inDays: i, cardio: false };
    if (isCardioDay(state.settings, d.getTime()) && (i || !ran)) return { t: d.getTime(), inDays: i, cardio: true };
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
  return { sets: int(t?.sets, 1, 20, 2), min, max: Math.max(min, int(t?.max, 1, 200, 10)),
    ...(int(t?.rest, 1, 900, 0) && { rest: t.rest }), ...(Object.hasOwn(WARMUPS, t?.warm ?? '') && { warm: t.warm }), ...(int(t?.rir, 0, 4, null) != null && { rir: t.rir }), ...(t?.each === true && { each: true }) };
};
const cleanDays = d => {
  const v = Array.isArray(d) ? [...new Set(d.filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
  return v.length ? v : null;
};
function cleanCardio(c) {
  if (!Object.hasOwn(ACTS, c?.act ?? '') || !Array.isArray(c.rounds)) return null;
  const within = (x, lo, hi) => (typeof x === 'number' && x >= lo && x <= hi ? x : null);
  return { act: c.act, u: ACTS[c.act].units.includes(c.u) ? c.u : ACTS[c.act].units[0], rounds: c.rounds.slice(0, 20).map(r => {
    const v = within(r?.v, 0.001, 5000);
    return { v, g: within(r?.g, 0, 40), hr: int(r?.hr, 40, 240, null), done: !!r?.done && v != null };
  }) };
}
function cleanSession(s, id) {
  if (s?.deleted) return { id, deleted: true, updatedAt: num(s.updatedAt) };
  const cardio = cleanCardio(s?.cardio);
  if (!(Array.isArray(s?.entries) || cardio) || !num(s.startedAt)) return null;
  return {
    id, dayId: str(s.dayId), dayName: str(s.dayName, 'Workout'), startedAt: s.startedAt,
    finishedAt: num(s.finishedAt, null), updatedAt: num(s.updatedAt),
    ...(cardio && { cardio }),
    entries: (s.entries ?? []).filter(e => typeof e?.ex === 'string' && Array.isArray(e.sets)).map(e => ({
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
  const routine = {
    updatedAt: num(raw.routine.updatedAt), rev: ROUTINE_REV, names,
    days: raw.routine.days.filter(d => typeof d?.id === 'string' && Array.isArray(d.exercises)).map(d => ({
      id: d.id, name: str(d.name, 'Day'),
      exercises: d.exercises.filter(e => typeof e?.ex === 'string').map(e => ({ ex: e.ex, ...cleanTarget(e) })),
    })),
  };
  return {
    v: 1,
    settings: { unit: raw.settings?.unit === 'kg' ? 'kg' : 'lb', timer: int(raw.settings?.timer, 0, 900, 0),
      days: cleanDays(raw.settings?.days) ?? [1, 3, 5],
      maxHR: int(raw.settings?.maxHR, 100, 230, null), speed: raw.settings?.speed === 'km/h' ? 'km/h' : 'mph', updatedAt: num(raw.settings?.updatedAt) },
    routine: num(raw.routine.rev) < 2 ? upgradeRoutine(routine) : raw.routine.rev < ROUTINE_REV ? tuneRoutine(routine) : routine,
    sessions,
    active: raw.active ? cleanSession(raw.active, str(raw.active.id) || newId()) : null,
  };
}

const q = v => `"${String(v).replace(/"/g, '""')}"`;
export function toCSV(state) {
  const rows = [['Date', 'Workout', 'Exercise', 'Set', 'Weight', 'Unit', 'Reps', 'Effort', 'Effort unit', 'Incline %', 'Peak heart rate'].join(',')];
  for (const s of finished(state)) {
    const d = new Date(s.startedAt);
    const date = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    for (const e of s.entries) e.sets.forEach((x, i) => {
      if (isLogged(x)) rows.push([date, q(s.dayName), q(state.routine.names[e.ex] ?? e.ex), i + 1, round1(x.w), x.u, x.r, '', '', '', ''].join(','));
    });
    s.cardio?.rounds.forEach((r, i) => {
      if (r.done) rows.push([date, q(s.dayName), q(ACTS[s.cardio.act].name), i + 1, '', '', '', r.v, s.cardio.u, r.g ?? '', r.hr ?? ''].join(','));
    });
  }
  return rows.join('\r\n') + '\r\n';
}
