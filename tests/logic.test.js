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

test('routine matches the sheet', () => {
  const r = L.defaultRoutine();
  const n = r.days.map(d => d.exercises.map(e => r.names[e.ex]));
  assert.deepEqual(n[0], ['Machine Chest Press', 'Machine Chest Flyes', 'Rear Delt Machine', 'Lat Pulldown', 'Reverse-Grip Biceps Curl']);
  assert.deepEqual(n[1], ['Leg Extensions', 'Leg Curls', 'Bulgarian Split Squat', 'Calf Raise']);
  assert.deepEqual(n[2], ['Machine Chest Press', 'Machine Chest Flyes', 'Cable Lateral Raise', 'Seated Row', 'Overhead Triceps Extension', 'Biceps Curl']);
  assert.ok(r.days.flatMap(d => d.exercises).every(e => e.sets === 2 && e.min === 8 && e.max === 10));
  assert.equal(L.defaultState().settings.unit, 'lb');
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
  assert.equal(L.round1(L.exerciseHistory(s, 'x')[1].top), 110.2);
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
test('new session prefills weight but never reps', () => {
  const s = withS(sess('a', 1, 'chest-press', [[100, 10], [95, 8]]));
  const n = L.startSession(s, s.routine.days[2]);
  assert.deepEqual(n.entries[0].sets.map(x => [x.w, x.r]), [[100, null], [95, null]]);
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
