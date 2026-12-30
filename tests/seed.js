// Demo data for checking screens locally: import('/tests/seed.js').then(m => m.seed())
import { defaultState, CARDIO, CARDIO_NAME } from '../js/logic.js';
export function seed(count = 27) {
  const s = defaultState();
  const base = { 'chest-press': 140, 'chest-flyes': 105, 'rear-delt': 92.5, 'lat-pulldown': 100, 'reverse-curl': 25, 'leg-ext': 145, 'leg-curl': 115, 'split-squat': 30, 'calf-raise': 90, 'lateral-raise': 12.5, 'seated-row': 120, 'triceps-ext': 30, 'biceps-curl': 25, 'skull-crushers': 40 };
  const now = new Date(); now.setHours(18, 0, 0, 0);
  for (let i = 0; i < count; i++) {
    const d = s.routine.days[i % 3], k = Math.floor(i / 3);
    const t = now.getTime() - 86400000 * Math.round((count - i) * 7 / 3);
    s.sessions['demo' + i] = {
      id: 'demo' + i, dayId: d.id, dayName: d.name, startedAt: t, finishedAt: t + (42 + i % 9) * 60000, updatedAt: t,
      entries: d.exercises.map((x, n) => ({ ex: x.ex, target: { sets: x.sets, min: 8, max: 10 },
        sets: Array.from({ length: x.sets }, (_, j) => j).map(j => ({ w: base[x.ex] + 5 * Math.floor((k + n % 3) / 3), u: 'lb', r: Math.max(7, 8 + ((k + n) % 3) - (j && (k + n) % 3 === 1 ? 1 : 0)), done: true })) })),
    };
  }
  for (let k = 0; k < 8; k++) {
    const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() || 7) + 7 * (7 - k))); const t = d.getTime();
    s.sessions['run' + k] = { id: 'run' + k, dayId: CARDIO, dayName: CARDIO_NAME, startedAt: t, finishedAt: t + 44 * 60000, updatedAt: t, entries: [],
      cardio: { act: 'treadmill', u: 'mph', rounds: [0, 1, 2, 3].map(i => ({ v: +(7.5 + k * 0.1 + (i === 3 ? 0.2 : 0)).toFixed(1), g: 1, hr: 168 + i * 3 - (k % 3), done: true })) } };
  }
  localStorage.setItem('gym-tracker', JSON.stringify(s));
  return Object.keys(s.sessions).length;
}
