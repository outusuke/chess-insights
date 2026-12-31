import { CPL_LABELS } from './moves.js';
import { plainName } from './games.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');

// Lichess and Chess.com name the same endings differently
const ENDINGS = {
  mate: 'Checkmate', checkmated: 'Checkmate', resign: 'Resignation', resigned: 'Resignation',
  outoftime: 'Out of time', timeout: 'Out of time', stalemate: 'Stalemate', draw: 'Draw', agreed: 'Draw by agreement',
  repetition: 'Repetition', insufficient: 'Insufficient material', '50move': '50-move rule',
  timevsinsufficient: 'Time vs insufficient material', abandoned: 'Abandoned',
  variantEnd: 'Variant win', kingofthehill: 'Variant win', threecheck: 'Variant win',
  noStart: 'No first move', cheat: 'Cheat detected', unknownFinish: 'Unknown',
  insufficientMaterialClaim: 'Insufficient material', bughousepartnerlose: 'Partner lost',
};

function ending(g) {
  // on Lichess "timeout" means a player left the game
  if (g.site === 'Lichess' && g.end === 'timeout') return 'Abandoned';
  if (g.result === 'draw' && g.end === 'outoftime') return ENDINGS.timevsinsufficient;
  return ENDINGS[g.end] ?? g.end;
}

export const DIMENSIONS = {
  'Time control': g => g.speed,
  Color: g => g.color,
  Opening: g => plainName(g.opening),
  'Opening variation': g => plainName(g.variation),
  Result: g => g.result,
  Variant: g => g.variant,
  'Game source': g => g.source,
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
  'Game ending': ending,
  Rated: g => g.rated ? 'rated' : 'casual',
  'My castling': g => g.myCastle,
  'Opponent castling': g => g.oppCastle,
  'Queen trade': g => g.queenTrade,
};

const MOVE_DIMENSIONS = {
  'Piece moved': 'piece', 'Game phase': 'phase', 'Material imbalance': 'material',
  'CPL range': 'cplRange', 'Accuracy range': 'accuracyRange', 'Win chance range': 'winRange',
  'Time variance': 'varianceRange', 'Move time': 'movetime', 'Time pressure': 'pressure', Evaluation: 'evalRange',
};
for (const [name, key] of Object.entries(MOVE_DIMENSIONS)) DIMENSIONS[name] = (g, m) => m[key];

const byName = (a, b) => a.localeCompare(b);
const OUTCOMES = ['win', 'draw', 'loss'];
export const STACKED = {
  Result: { value: g => g.result, order: (a, b) => OUTCOMES.indexOf(a) - OUTCOMES.indexOf(b) },
  Termination: { value: ending, order: byName },
  'CPL buckets': { value: (g, m) => m.cplRange, order: (a, b) => CPL_LABELS.indexOf(a) - CPL_LABELS.indexOf(b), perMove: true },
  'Piece moved': { value: (g, m) => m.piece, order: byName, perMove: true },
};

// [field, always per move, field to use under a move dimension]
export const METRICS = {
  Result: null,
  Termination: null,
  'CPL buckets': null,
  'Piece moved': null,
  'Material imbalance': ['imbalance', true],
  'Time variance': ['variance', true],
  Accuracy: ['accuracy', false, 'accuracy'],
  'Centipawn loss': ['acpl', false, 'cpl'],
  'Blunders per game': ['blunders', false, 'blunder'],
  'Tactical awareness %': ['awareness', true],
  'Luck %': ['luck', true],
  'Seconds per move': ['time', true],
  'Clock left %': ['clockPct', true],
  'Moves per game': ['moves'],
  'Number of moves': ['count', true],
  'Opponent rating': ['oppRating'],
  Performance: ['performance'],
  'Rating change': ['ratingDiff'],
};

const percents = Array.from({ length: 10 }, (_, i) => `${i * 10}-${i * 10 + 10}%`);
const ORDERS = {
  Weekday: DAYS,
  Result: OUTCOMES,
  'CPL range': CPL_LABELS,
  'Accuracy range': percents,
  'Win chance range': percents,
  'Time variance': ['Very consistent', 'Quite consistent', 'Medium', 'Quite variable', 'Very variable'],
  'Game phase': ['Opening', 'Middlegame', 'Endgame'],
  'Material imbalance': ['Down 4+', 'Down 1-3', 'Equal', 'Up 1-3', 'Up 4+'],
  'Move time': ['0-1s', '1-3s', '3-10s', '10-30s', '30s+'],
  'Time pressure': ['under 10%', '10-25%', '25-50%', 'over 50%'],
  Evaluation: ['Losing', 'Worse', 'Equal', 'Better', 'Winning'],
};

function valueOf(metric, g, m) {
  const [field] = METRICS[metric];
  if (field === 'count') return 1;
  if (field === 'performance') return g.oppRating == null ? null : g.oppRating + { win: 500, draw: 0, loss: -500 }[g.result];
  const [, always, moveField = field] = METRICS[metric];
  if (always) return m[field];
  // some metrics only exist per game, even when grouped by move
  return m && moveField in m ? m[moveField] : g[field];
}

export function aggregate(games, dimension, metric) {
  const perMove = dimension in MOVE_DIMENSIONS || !!METRICS[metric]?.[1] || !!STACKED[metric]?.perMove;
  const pick = typeof dimension === 'function' ? dimension : DIMENSIONS[dimension];
  const groups = new Map();
  for (const g of games) {
    const seen = new Set();
    for (const m of perMove ? g.m : [null]) {
      const key = pick(g, m);
      if (key == null) continue;
      const r = groups.get(key) || { key, games: 0, parts: {}, total: 0, sum: 0, n: 0, list: [] };
      groups.set(key, r);
      const first = !seen.has(key);
      seen.add(key);
      if (first) {
        r.games++;
        r.list.push(g);
      }
      const stack = STACKED[metric];
      if (stack && (stack.perMove || first)) {
        const part = stack.value(g, m);
        if (part != null) {
          r.parts[part] = (r.parts[part] || 0) + 1;
          r.total++;
        }
      }
      if (METRICS[metric] && (first || m && (METRICS[metric][1] || METRICS[metric][2]))) {
        const v = valueOf(metric, g, m);
        if (v != null) {
          r.sum += v;
          // blunders add up over a game's moves, so average them by game
          if (metric !== 'Blunders per game' || r.last !== g) r.n++;
          r.last = g;
        }
      }
    }
  }
  const total = METRICS[metric]?.[0] === 'count';
  const rows = [...groups.values()].map(r => ({ ...r, value: total ? r.sum : r.n ? r.sum / r.n : null }));
  const order = ORDERS[dimension];
  if (order) return rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  if (['Hour', 'Month', 'Game length'].includes(dimension)) return rows.sort((a, b) => byName(a.key, b.key));
  return rows.sort((a, b) => b.games - a.games);
}
