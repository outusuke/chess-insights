const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');

export const DIMENSIONS = {
  'Time control': g => g.speed,
  Color: g => g.color,
  Opening: g => g.opening,
  Site: g => g.site,
  'Opponent strength': g => {
    if (g.rating == null || g.oppRating == null) return null;
    const d = g.oppRating - g.rating;
    return d <= -100 ? 'weaker (100+)' : d >= 100 ? 'stronger (100+)' : 'similar';
  },
  Weekday: g => DAYS[new Date(g.date).getDay()],
  Hour: g => pad(new Date(g.date).getHours()) + ':00',
  Month: g => `${new Date(g.date).getFullYear()}-${pad(new Date(g.date).getMonth() + 1)}`,
  'Game length': g => g.moves <= 20 ? '1-20' : g.moves <= 40 ? '21-40' : g.moves <= 60 ? '41-60' : '61+',
  'Game ending': g => g.end,
};

export const METRICS = {
  'Win / draw / loss': null,
  Accuracy: 'accuracy',
  'Centipawn loss': 'acpl',
  'Blunders per game': 'blunders',
  'Seconds per move': 'moveTime',
  'Moves per game': 'moves',
  'Opponent rating': 'oppRating',
};

export function aggregate(games, dimension, metric) {
  const groups = new Map();
  for (const g of games) {
    const key = DIMENSIONS[dimension](g);
    if (key == null) continue;
    const r = groups.get(key) || { key, games: 0, win: 0, draw: 0, loss: 0, sum: 0, n: 0 };
    groups.set(key, r);
    r.games++;
    r[g.result]++;
    const v = g[METRICS[metric]];
    if (v != null) { r.sum += v; r.n++; }
  }
  const rows = [...groups.values()].map(r => ({ ...r, value: r.n ? r.sum / r.n : null }));
  if (dimension === 'Weekday') return rows.sort((a, b) => DAYS.indexOf(a.key) - DAYS.indexOf(b.key));
  if (['Hour', 'Month', 'Game length'].includes(dimension)) return rows.sort((a, b) => a.key.localeCompare(b.key));
  return rows.sort((a, b) => b.games - a.games);
}
