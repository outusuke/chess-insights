import { derive } from './moves.js';
import { plainName } from './games.js';

const OPPOSITE = { win: 'loss', loss: 'win', draw: 'draw' };
const TIMEOUTS = ['outoftime', 'timeout'];
const own = new WeakMap();
const other = new WeakMap();

const flip = g => ({
  ...g, color: g.color === 'white' ? 'black' : 'white', result: OPPOSITE[g.result],
  spent: g.oppSpent, clocks: g.oppClocks, accuracy: null, acpl: null, blunders: null,
});

// games saved by an older version lack per-move win chances, so derive those again
function mine(g) {
  if (!g.evals?.length || g.m.some(m => m.win != null)) return g;
  if (!own.has(g)) own.set(g, derive(g));
  return own.get(g);
}

// the same game seen from the other side, so opponents are measured identically
function opponent(g) {
  if (!other.has(g)) other.set(g, derive(flip(g)));
  return other.get(g);
}

const clockUsed = g => g.result === 'loss' && g.initial && g.clocks?.length
  ? [100 - Math.min(100, 100 * g.clocks.at(-1) / g.initial)] : [];

const analysed = g => !!g.evals?.length && (g.variant ?? 'Standard') === 'Standard';

// conversion and resourcefulness thresholds follow lila's tutor module
const METRICS = [
  { name: 'Accuracy', analysis: true, values: g => g.m.map(m => m.accuracy) },
  { name: 'Tactical awareness', analysis: true, values: g => g.m.map(m => m.awareness) },
  { name: 'Conversion', hint: 'won after a winning position', analysis: true,
    values: g => g.m.some(m => m.win > 66.6 && m.imbalance > 1) ? [g.result === 'win' ? 100 : 0] : [] },
  { name: 'Resourcefulness', hint: 'saved a losing position', analysis: true,
    values: g => g.m.some(m => m.win < 33.3 && m.imbalance < -1) ? [g.result === 'loss' ? 0 : 100] : [] },
  { name: 'Clock used in losses', hint: 'more means time was not wasted',
    values: clockUsed },
  // on Lichess "timeout" means the player left, not that the clock ran out
  { name: 'Lost on time', lower: true,
    values: g => [g.result === 'loss' && TIMEOUTS.includes(g.end) && !(g.site === 'Lichess' && g.end === 'timeout') ? 100 : 0] },
];

function measure(games, metric) {
  let sum = 0, n = 0;
  for (const g of games) {
    for (const v of metric.values(g)) {
      if (v == null) continue;
      sum += v;
      n++;
    }
  }
  return { value: n ? sum / n : null, n };
}

function judge(mine, theirs, lower) {
  if (mine.value == null || theirs.value == null || Math.min(mine.n, theirs.n) < 5) return 'not enough data';
  const diff = mine.value - theirs.value;
  return Math.abs(diff) < 3 ? 'about the same' : (diff > 0) !== !!lower ? 'better' : 'worse';
}

// accuracy of both sides over the moves that match, in games that have any
function compare(name, games, others, match = () => true, hint) {
  const [mine, theirs] = [games, others].map(side => {
    const found = side.map(g => g.m.filter(m => match(m) && m.accuracy != null)).filter(moves => moves.length);
    const all = found.flat();
    return { value: all.length ? all.reduce((sum, m) => sum + m.accuracy, 0) / all.length : null, n: found.length };
  });
  return { name, hint, mine: mine.value, theirs: theirs.value, verdict: judge(mine, theirs) };
}

function breakdowns(games, others) {
  const openings = new Map();
  games.forEach((g, i) => {
    const key = `${plainName(g.opening)} (${g.color})`;
    openings.set(key, [...(openings.get(key) || []), i]);
  });
  const score = list => Math.round(100 * list.reduce((sum, i) => sum + { win: 1, draw: 0.5, loss: 0 }[games[i].result], 0) / list.length);
  return [
    { title: 'Accuracy by game phase', rows: ['Opening', 'Middlegame', 'Endgame'].map(p => compare(p, games, others, m => m.phase === p)) },
    { title: 'Accuracy by piece moved', rows: ['Pawn', 'Knight', 'Bishop', 'Rook', 'Queen', 'King'].map(p => compare(p, games, others, m => m.piece === p)) },
    {
      title: 'Accuracy in your most played openings',
      rows: [...openings].sort((a, b) => b[1].length - a[1].length).slice(0, 8).map(([name, list]) =>
        compare(name, list.map(i => games[i]), list.map(i => others[i]), undefined, `${list.length} games, score ${score(list)}%`)),
    },
  ];
}

export function report(games) {
  const speeds = new Map();
  for (const g of games) speeds.set(g.speed, [...(speeds.get(g.speed) || []), g]);
  return [...speeds].sort((a, b) => b[1].length - a[1].length).map(([speed, list]) => {
    const deep = list.filter(analysed);
    // only position metrics replay the moves, which is slow over thousands of games
    const sides = {
      all: [list, list.map(g => ({ ...g, color: null, result: OPPOSITE[g.result], clocks: g.oppClocks }))],
      deep: [deep.map(mine), deep.map(opponent)],
    };
    return {
      speed, games: list.length, analysed: deep.length,
      groups: deep.length ? breakdowns(...sides.deep) : [],
      rows: METRICS.map(metric => {
        const [mine, theirs] = sides[metric.analysis ? 'deep' : 'all'].map(side => measure(side, metric));
        return { name: metric.name, hint: metric.hint, analysis: metric.analysis, mine: mine.value, theirs: theirs.value, verdict: judge(mine, theirs, metric.lower) };
      }),
    };
  });
}
