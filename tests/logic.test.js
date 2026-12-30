import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { syncOnce } from '../js/sync.js';

const sess = (id, t, ex, sets, dayId = 'upper-1', u = 'lb') => ({
  id, dayId, dayName: 'Upper #1', startedAt: t, finishedAt: t + 1, updatedAt: t,
  entries: [{ ex, target: { sets: 2, min: 8, max: 10 }, sets: sets.map(([w, r]) => ({ w, r, u, done: true })) }],
});
const withS = (...ss) => { const s = L.defaultState(); ss.forEach(x => { s.sessions[x.id] = x; }); return s; };
const T = { sets: 2, min: 8, max: 10 };

test('routine matches the plan', () => {
  const r = L.defaultRoutine(), day = i => r.days[i].exercises.map(e => [r.names[e.ex], e.sets, `${e.min}-${e.max}`, e.rir, e.warm ?? 'none', e.rest]);
  const raise = ['Cable Lateral Raise', 3, '10-15', 0, 'min', 90], skull = ['Skull Crushers', 2, '8-10', 0, 'short', 90];
  const mid = [['Machine Chest Flyes', 2, '8-10', 0, 'min', 90], raise, ['Rear Delt Machine', 2, '10-15', 0, 'none', 90]];
  assert.deepEqual(day(0), [['Machine Chest Press', 3, '8-10', 1, 'full', 180], ['Lat Pulldown', 3, '8-10', 1, 'short', 180], ['Seated Row', 2, '8-10', 1, 'min-opt', 180], ...mid, ['Reverse-Grip Biceps Curl', 2, '8-10', 0, 'min', 90], skull]);
  assert.deepEqual(day(1), [['Bulgarian Split Squat', 2, '8-10', 1, 'full-bw', 180], ['Leg Curls', 2, '8-10', 0, 'short', 90], ['Leg Extensions', 2, '8-10', 0, 'min', 90], ['Calf Raise', 2, '8-10', 0, 'min', 90], raise, skull]);
  assert.deepEqual(day(2), [['Seated Row', 3, '8-10', 1, 'full', 180], ['Machine Chest Press', 3, '8-10', 1, 'full', 180], ['Lat Pulldown', 2, '8-10', 1, 'min-opt', 180], ...mid, ['Biceps Curl', 3, '8-10', 0, 'min', 90], skull]);
  assert.deepEqual(r.days.map(d => d.exercises.reduce((a, e) => a + e.sets, 0)), [19, 13, 20]);
  assert.ok(r.days[1].exercises[0].each); assert.equal(L.defaultState().settings.unit, 'lb');
});
test('rev 2 is tuned in place and hand edits survive', () => {
  const s = L.defaultState(), r = s.routine; r.rev = 2; r.updatedAt = 40;
  for (const x of r.days.flatMap(d => d.exercises)) { delete x.rir; x.min = 8; x.max = 10; if (x.ex === 'biceps-curl') x.sets = 2; }
  assert.deepEqual(L.clean(JSON.parse(JSON.stringify(s))).routine, { ...L.defaultRoutine(), updatedAt: 40 });
  r.days[0].exercises = r.days[0].exercises.slice(0, 5); Object.assign(r.days[0].exercises[4], { min: 12, max: 20 }); r.days[0].exercises[0].sets = 5; r.names['lat-pulldown'] = 'Pulldown';
  const t = L.clean(JSON.parse(JSON.stringify(s))).routine;
  assert.equal(t.days[0].exercises.length, 5); assert.equal(t.days[0].exercises[0].sets, 5); assert.equal(t.names['lat-pulldown'], 'Pulldown');
  assert.deepEqual([t.days[0].exercises[4].min, t.days[0].exercises[4].max, t.days[0].exercises[4].rir], [12, 20, 0]);
  assert.deepEqual(L.clean({ ...s, routine: JSON.parse(JSON.stringify(t)) }).routine, t); // only once
});
test('number parsing', () => {
  assert.equal(L.parseNum('12,5'), 12.5); assert.equal(L.parseNum('0'), 0);
  assert.equal(L.parseNum(''), null); assert.equal(L.parseNum('-5'), null); assert.equal(L.parseNum('1e3'), null);
  assert.equal(L.parseReps('8'), 8); assert.equal(L.parseReps('8.5'), null); assert.equal(L.parseReps('0'), null);
});
test('units, e1rm, volume', () => {
  assert.equal(L.round1(L.convert(100, 'lb', 'kg')), 45.4);
  assert.equal(L.round1(L.convert(L.convert(92.5, 'lb', 'kg'), 'kg', 'lb')), 92.5);
  assert.equal(L.e1rm(100, 1), 100); assert.equal(L.round1(L.e1rm(90, 10)), 120);
  const s = withS(sess('a', 1, 'chest-press', [[100, 10], [100, 8]]));
  assert.equal(L.exerciseHistory(s, 'chest-press')[0].volume, 1800);
});
test('mixed units compare correctly', () => {
  const s = withS(sess('a', 1, 'x', [[100, 8]]), sess('b', 2, 'x', [[50, 8]], 'upper-1', 'kg'));
  assert.equal(L.round1(L.exerciseHistory(s, 'x', 'lb')[1].top), 110.2);
  assert.deepEqual(L.sessionPRs(s, 'b'), ['x']);
});
test('suggestions', () => {
  const h = sets => L.exerciseHistory(withS(sess('a', 1, 'x', sets)), 'x')[0];
  assert.equal(L.suggestion(null, T, 'lb').kind, 'start');
  assert.equal(L.suggestion(h([[100, 10], [100, 10]]), T, 'lb').w, 105);
  assert.equal(L.suggestion(h([[100, 10], [100, 9]]), T, 'lb').kind, 'reps');
  assert.equal(L.suggestion(h([[100, 9], [100, 7]]), T, 'lb').kind, 'hold');
  assert.equal(L.suggestion(h([[100, 10]]), T, 'lb').kind, 'reps');
  assert.equal(L.suggestion(h([[100, 10], [90, 10]]), T, 'lb').kind, 'reps');
});
test('PRs: first session is a baseline, ties are not PRs', () => {
  const s = withS(sess('a', 1, 'x', [[100, 8]]), sess('b', 2, 'x', [[100, 8]]), sess('c', 3, 'x', [[100, 9]]));
  assert.deepEqual(['a', 'b', 'c'].map(i => L.sessionPRs(s, i).length), [0, 0, 1]);
});
test('day rotation ignores deleted sessions', () => {
  const s = withS(sess('a', 1, 'x', [[1, 8]], 'upper-1'));
  assert.equal(L.nextDay(L.defaultState()).id, 'upper-1');
  assert.equal(L.nextDay(s).id, 'lower');
  s.sessions.b = sess('b', 2, 'x', [[1, 8]], 'upper-2'); assert.equal(L.nextDay(s).id, 'upper-1');
  s.sessions.b = { id: 'b', deleted: true, updatedAt: 3 }; assert.equal(L.nextDay(s).id, 'lower');
});
test('each training weekday has its own workout, whatever was done before', () => {
  const at = d => new Date(2027, 0, d, 9).getTime(), s = L.defaultState(); // Jan 4 2027 is a Monday
  const up = d => { const n = L.nextTraining(s, at(d)); return n.cardio ? '4x4' : L.nextDay(s, n.t).id; };
  const week = () => [4, 5, 6, 7, 8, 9, 10].map(up);
  const mwf = ['upper-1', 'lower', 'lower', 'upper-2', 'upper-2', '4x4', '4x4'];
  assert.deepEqual(week(), mwf);
  s.sessions.a = sess('a', at(1), 'x', [[1, 8]], 'upper-1'); assert.deepEqual(week(), mwf);
  s.settings.days = [2, 4, 6];
  assert.deepEqual(week(), ['4x4', 'upper-1', 'lower', 'lower', 'upper-2', 'upper-2', '4x4']);
  s.routine.days.pop(); assert.equal(up(5), 'lower'); // two days for three slots: rotate after upper-1
});
test('new session prefills weight but never reps', () => {
  const s = withS(sess('a', 1, 'chest-press', [[100, 10], [95, 8]]));
  const n = L.startSession(s, s.routine.days[2]);
  assert.deepEqual(n.entries[1].sets.map(x => [x.w, x.r]), [[100, null], [95, null], [95, null]]);
  assert.equal(n.entries[2].sets[0].w, null);
});
test('weeks', () => {
  const now = new Date(2026, 11, 26).getTime();
  const w = L.perWeek(withS(sess('a', now, 'x', [[1, 8]]), sess('b', new Date(2026, 11, 20, 23).getTime(), 'x', [[1, 8]])), 3, now);
  assert.deepEqual(w.map(x => x.n), [0, 1, 1]);
});
test('merge keeps newest edit, tombstones, and local workout', () => {
  const a = withS(sess('a', 1, 'x', [[1, 8]]), sess('b', 5, 'x', [[2, 8]]));
  a.active = { id: 'live' };
  const b = withS({ id: 'a', deleted: true, updatedAt: 9 }, sess('b', 4, 'x', [[3, 8]]), sess('c', 6, 'x', [[4, 8]]));
  const m = L.merge(a, b);
  assert.ok(m.sessions.a.deleted); assert.equal(m.sessions.b.entries[0].sets[0].w, 2);
  assert.ok(m.sessions.c); assert.equal(m.active.id, 'live');
});
test('clean rejects junk, round-trips good data', () => {
  assert.throws(() => L.clean({})); assert.throws(() => L.clean(null));
  const s = withS(sess('a', 1, 'x', [[100, 8]]));
  assert.deepEqual(L.clean(JSON.parse(JSON.stringify(s))), s);
});
test('csv', () => assert.match(L.toCSV(withS(sess('a', new Date(2026, 0, 5).getTime(), 'chest-press', [[100, 8]]))), /2026-01-05,"Upper #1","Machine Chest Press",1,100,lb,8/));

function fakeGitHub({ isPrivate = true, conflictOnce = false } = {}) {
  const g = { file: null, sha: 0, puts: 0 };
  const R = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  g.fetch = async (url, o) => {
    if (!url.endsWith('data.json')) return R(200, { private: isPrivate });
    if (o.method === 'PUT') {
      g.puts++;
      if (conflictOnce) { conflictOnce = false; return R(409, {}); }
      const b = JSON.parse(o.body);
      if (g.file && b.sha !== String(g.sha)) return R(409, {});
      g.file = b.content; g.sha++; return R(200, {});
    }
    return g.file ? R(200, { sha: String(g.sha), content: g.file, size: 1 }) : R(404, {});
  };
  return g;
}
const cfg = { repo: 'me/data', token: 't' };
test('sync: two devices converge, no needless writes', async () => {
  const g = fakeGitHub({ conflictOnce: true });
  let phone = withS(sess('a', 1, 'x', [[100, 8]])), laptop = L.defaultState();
  phone.routine.names.x = 'Press ñ 💪';
  phone = await syncOnce(() => phone, cfg, g.fetch);
  laptop = await syncOnce(() => laptop, cfg, g.fetch);
  assert.ok(laptop.sessions.a); assert.equal(laptop.routine.names.x, 'Press ñ 💪');
  const puts = g.puts;
  await syncOnce(() => laptop, cfg, g.fetch); await syncOnce(() => phone, cfg, g.fetch);
  assert.ok(g.puts - puts <= 1);
  const p2 = g.puts; await syncOnce(() => laptop, cfg, g.fetch); assert.equal(g.puts, p2);
});
test('sync refuses a public repository', async () => {
  const g = fakeGitHub({ isPrivate: false });
  await assert.rejects(syncOnce(L.defaultState, cfg, g.fetch), /public/); assert.equal(g.puts, 0);
});

test('small weights move in small steps', () => {
  const h = w => L.exerciseHistory(withS(sess('a', 1, 'x', [[w, 10], [w, 10]])), 'x')[0];
  assert.equal(L.suggestion(h(12.5), T, 'lb').w, 15);
  assert.equal(L.suggestion(h(100), T, 'lb').w, 105);
});
test('compare and stats', () => {
  const s = withS(sess('a', 1, 'x', [[100, 8], [100, 8]]), sess('b', 2, 'x', [[100, 9], [100, 8]]), sess('c', 3, 'x', [[95, 9]]));
  const h = L.exerciseHistory(s, 'x');
  assert.equal(L.compare(h[0], undefined, 'lb').text, 'First time');
  assert.equal(L.compare(h[1], h[0], 'lb').text, '+1 rep');
  assert.equal(L.compare(h[2], h[1], 'lb').text, '−5 lb');
  const st = L.sessionStats(s.sessions.b, 'lb');
  assert.deepEqual([st.sets, st.volume, st.minutes], [2, 1700, null]);
});
test('every script is available offline', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of await readdir(new URL('../js', import.meta.url))) assert.ok(sw.includes(`'js/${f}'`), f);
});

test('rest timer is off by default, also for data saved by the first version', () => {
  assert.equal(L.defaultState().settings.timer, 0);
  const old = L.defaultState(); old.settings = { unit: 'kg', rest: 120, updatedAt: 5 };
  assert.deepEqual(L.clean(old).settings, { unit: 'kg', timer: 0, days: [1, 3, 5], maxHR: null, speed: 'mph', updatedAt: 5 });
});

test('training days switch at once', () => {
  const at = (d, h = 9) => new Date(2027, 0, d, h).getTime(); // Jan 4 2027 is a Monday
  const s = L.defaultState(), week = () => L.weekDays(at(6)).filter(t => L.isTrainingDay(s.settings, t)).map(t => new Date(t).getDate());
  assert.deepEqual(week(), [4, 6, 8]);
  assert.equal(L.nextTraining(s, at(6)).inDays, 0);
  s.sessions.a = sess('a', at(6), 'x', [[1, 8]]);
  assert.equal(L.nextTraining(s, at(6, 23)).inDays, 2);
  s.settings.days = [2, 4, 6];
  assert.deepEqual(week(), [5, 7, 9]);
  assert.equal(L.nextTraining(s, at(6, 23)).inDays, 1);
  assert.deepEqual(L.clean(JSON.parse(JSON.stringify(s))).settings, s.settings);
});
test('bad training days fall back to the default', () => {
  const s = L.defaultState(); s.settings.days = [9];
  assert.deepEqual(L.clean(s).settings.days, [1, 3, 5]);
});

const run = (id, t, act, u, rounds) => ({ id, dayId: L.CARDIO, dayName: L.CARDIO_NAME, startedAt: t, finishedAt: t + 45 * 60000, updatedAt: t, entries: [],
  cardio: { act, u, rounds: rounds.map(([v, hr, g = null]) => ({ v, g, hr, done: v != null })) } });
test('4x4 is on Sunday with Mon/Wed/Fri and on Monday with Tue/Thu/Sat', () => {
  const at = (d, h = 9) => new Date(2027, 0, d, h).getTime(); // Jan 3 2027 is a Sunday
  const s = L.defaultState(), next = d => { const n = L.nextTraining(s, at(d)); return [n.cardio, n.inDays]; };
  assert.deepEqual([next(3), next(4), next(9)], [[true, 0], [false, 0], [true, 1]]);
  s.settings.days = [2, 4, 6];
  assert.deepEqual([next(3), next(4), next(5)], [[true, 1], [true, 0], [false, 0]]);
  s.sessions.a = sess('a', at(4), 'x', [[1, 8]]); assert.deepEqual(next(4), [true, 0]);   // lifting does not tick off the 4x4
  s.sessions.b = run('b', at(4), 'bike', 'W', [[200, 170]]); assert.deepEqual(next(4), [false, 1]);
});
test('4x4 never disturbs the lifting order, records or volume', () => {
  const s = withS(sess('a', 1, 'chest-press', [[100, 8]], 'upper-1'), run('b', 2, 'bike', 'W', [[200, 170]]));
  assert.equal(L.nextDay(s).id, 'lower'); assert.deepEqual(L.sessionPRs(s, 'b'), []); assert.equal(L.sessionStats(s.sessions.b, 'lb').volume, 0);
});
test('4x4 history: averages, units, activities apart', () => {
  const s = withS(run('a', 1, 'treadmill', 'mph', [[8, 170, 1], [8, 174, 1], [8.5, null, 1], [null, null]]), run('b', 2, 'bike', 'W', [[200, 170]]), run('c', 3, 'treadmill', 'km/h', [[16.09344, 180, 0]]));
  const [a, c] = L.cardioHistory(s, 'treadmill');
  assert.deepEqual([a.n, a.v, a.hr, a.g], [3, 8.17, 172, 1]); assert.equal(c.v, 10);
  assert.deepEqual(L.cardioActs(s), ['treadmill', 'bike']);
  s.settings.speed = 'km/h'; assert.equal(L.cardioHistory(s, 'treadmill')[1].v, 16.09); assert.equal(L.cardioHistory(s, 'bike')[0].u, 'W');
});
test('new 4x4 prefills effort but never heart rate', () => {
  const n = L.startCardio(withS(run('a', 1, 'treadmill', 'mph', [[8, 170, 1], [8.5, 174, 2]])), 5);
  assert.deepEqual(n.cardio.rounds.map(r => [r.v, r.g, r.hr, r.done]), [[8, 1, null, false], [8.5, 2, null, false], [8.5, 2, null, false], [8.5, 2, null, false]]);
  assert.equal(L.startCardio(L.defaultState()).cardio.rounds.length, 4);
});
test('4x4 zone and advice', () => {
  assert.equal(L.zoneText(190, 0.9, 0.95), '171–181 bpm'); assert.match(L.zoneText(null, 0.9, 0.95), /^90–95%/);
  const tip = hr => L.cardioTip({ hr, n: 4 }, 190);
  assert.match(tip(150), /harder/); assert.match(tip(168), /below the zone/); assert.match(tip(185), /Ease/); assert.match(tip(175), /every interval/); assert.equal(L.cardioTip({ hr: 170, n: 4 }, null), '');
});
test('4x4 survives storage, backup, sync and CSV; junk is dropped', async () => {
  const s = withS(run('a', new Date(2026, 11, 27).getTime(), 'treadmill', 'mph', [[8.5, 172, 1], [null, null, 0]]));
  assert.deepEqual(L.clean(JSON.parse(JSON.stringify(s))), s);
  const g = fakeGitHub(); await syncOnce(() => s, cfg, g.fetch);
  assert.deepEqual((await syncOnce(L.defaultState, cfg, g.fetch)).sessions.a, s.sessions.a);
  assert.match(L.toCSV(s), /2026-12-27,"Norwegian 4x4","Treadmill",1,,,,8.5,mph,1,172\r\n$/);
  s.sessions.a.cardio.act = 'constructor'; delete s.sessions.a.entries; assert.equal(L.clean(s).sessions.a, undefined);
});

test('each exercise keeps its own unit; lb and kg mix in one workout', () => {
  const s = withS(sess('a', 1, 'chest-press', [[100, 10], [100, 10]]), sess('b', 2, 'chest-flyes', [[20, 10], [20, 10]], 'upper-1', 'kg'));
  assert.deepEqual([L.exerciseUnit(s, 'chest-press'), L.exerciseUnit(s, 'chest-flyes'), L.exerciseUnit(s, 'rear-delt')], ['lb', 'kg', 'lb']);
  const n = L.startSession(s, s.routine.days[0]);
  assert.deepEqual(['chest-press', 'chest-flyes', 'rear-delt'].map(k => n.entries.find(e => e.ex === k)).map(e => [e.sets[0].w, e.sets[0].u]), [[100, 'lb'], [20, 'kg'], [null, 'lb']]);
  s.settings.unit = 'kg'; assert.equal(L.exerciseUnit(s, 'chest-press'), 'lb'); assert.equal(L.exerciseUnit(s, 'rear-delt'), 'kg');
});
test('changing unit on an exercise converts its history, not the log', () => {
  const s = withS(sess('a', 1, 'x', [[100, 8]]), sess('b', 2, 'x', [[45.4, 8]], 'upper-1', 'kg'), sess('c', 3, 'x', [[47.5, 8]], 'upper-1', 'kg'));
  const h = L.exerciseHistory(s, 'x');
  assert.deepEqual(h.map(x => L.round1(x.top)), [45.4, 45.4, 47.5]); assert.deepEqual(h[0].sets[0].raw, { w: 100, u: 'lb', r: 8 });
  assert.equal(L.compare(h[1], h[0], 'kg').text, 'Same');            // the same load is not progress...
  assert.deepEqual([L.sessionPRs(s, 'b'), L.sessionPRs(s, 'c')], [[], ['x']]); // ...nor a record
  assert.equal(L.compare(h[2], h[1], 'kg').text, '+2.1 kg');
});
test('one more rep on a very light weight is still a record', () => {
  const s = withS(sess('a', 1, 'x', [[5, 9]]), sess('b', 2, 'x', [[5, 10]])); assert.deepEqual(L.sessionPRs(s, 'b'), ['x']);
});

const oldRoutine = (updatedAt = 0) => ({ updatedAt, names: { 'chest-press': 'My Press', 'triceps-ext': 'Overhead Triceps Extension', abc: 'skull crusher' },
  days: [{ id: 'upper-1', name: 'Upper #1', exercises: [{ ex: 'chest-press', sets: 2, min: 8, max: 10 }] }] });
test('an installed copy moves to the new routine once and keeps its history', () => {
  const old = withS(sess('a', 1, 'chest-press', [[100, 8]]), sess('b', 2, 'triceps-ext', [[30, 8]]), sess('c', 3, 'abc', [[40, 8]])); old.routine = oldRoutine(50);
  const s = L.clean(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(s.routine.days.map(d => d.exercises.length), [8, 6, 8]); assert.deepEqual(s.sessions, old.sessions);
  assert.equal(s.routine.names['chest-press'], 'My Press'); assert.equal(s.routine.names['triceps-ext'], 'Overhead Triceps Extension');
  assert.equal(s.routine.days[0].exercises.at(-1).ex, 'abc');           // added by hand before: same exercise, same history
  s.routine.days[0].exercises.pop(); s.routine.updatedAt = 99;
  assert.equal(L.clean(JSON.parse(JSON.stringify(s))).routine.days[0].exercises.length, 7); // later edits are not undone
});
test('a device still on the old routine cannot bring it back through sync', async () => {
  const g = fakeGitHub(), old = L.defaultState(); old.routine = oldRoutine(50); await syncOnce(() => old, cfg, g.fetch);
  const phone = L.clean(JSON.parse(JSON.stringify(old))); phone.routine.days[0].name = 'Edited'; phone.routine.updatedAt = 60;
  const m = await syncOnce(() => phone, cfg, g.fetch);
  assert.equal(m.routine.days[0].name, 'Edited'); assert.equal(m.routine.days[1].exercises.length, 6);
});
test('warm-up sets come from the weight of the day', () => {
  const w = (...a) => L.warmup(...a).map(x => [x.w, x.reps]);
  assert.deepEqual(w('full', 155, 'lb'), [[80, '8'], [110, '4'], [135, '1–2']]);
  assert.deepEqual(w('short', 50, 'kg'), [[30, '5'], [40, '2–3']]);
  assert.deepEqual(w('full-bw', 40, 'lb')[0], [null, '8']); assert.deepEqual(w('min', null, 'lb'), [[null, '6']]); assert.deepEqual(w(undefined, 100, 'lb'), []);
  const n = L.startSession(L.defaultState(), L.defaultRoutine().days[0]);
  assert.deepEqual(n.entries[0].target, { sets: 3, min: 8, max: 10, rest: 180, warm: 'full', rir: 1 }); assert.equal(n.entries.flatMap(e => e.sets).length, 19);
  assert.deepEqual([L.restText(90), L.restText(180)], ['90 s', '3 min']);
});

test('new, stored and tuned routines are written identically', () => {
  const text = r => JSON.stringify(r.days), s = L.defaultState(), old = JSON.parse(JSON.stringify(s));
  old.routine.rev = 2; old.routine.days.flatMap(d => d.exercises).forEach(x => { delete x.rir; });
  assert.equal(text(L.clean(JSON.parse(JSON.stringify(s))).routine), text(s.routine));
  assert.equal(text(L.clean(old).routine), text(s.routine));
});
