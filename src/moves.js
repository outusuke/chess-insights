import { Chess } from './vendor/chess.js';

const NAMES = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const CPL_CUTS = [0, 10, 25, 50, 100, 200, 500];
export const CPL_LABELS = ['Perfect', '<=10', '<=25', '<=50', '<=100', '<=200', '<=500', '>500'];
const percentRange = v => { const low = Math.min(90, Math.floor(v / 10) * 10); return `${low}-${low + 10}%`; };

export const winPercent = cp => 100 / (1 + Math.exp(-0.00368208 * cp));
const accuracy = drop => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const range = (v, cuts, labels) => labels[cuts.filter(c => v > c).length];

// variants that chess.js can replay
const REPLAYABLE = ['Standard', 'King of the Hill', 'Three-check'];

function timeVariance(spent, i) {
  if (!spent || i < 6 || i + 6 >= spent.length) return null;
  const window = spent.slice(i - 6, i + 7).map(t => Math.round(t * 100) + 10).sort((a, b) => a - b).slice(1, -1);
  const avg = mean(window);
  return Math.sqrt(window.reduce((s, t) => s + (t - avg) ** 2, 0) / (window.length - 1)) / avg;
}

export function positions(sans) {
  const chess = new Chess();
  return sans.split(' ').filter(Boolean).map(san => ({ ...chess.move(san) }));
}

export function derive(game) {
  const side = game.color[0];
  const replay = REPLAYABLE.includes(game.variant ?? 'Standard');
  const history = replay ? positions(game.sans) : [];
  const evals = [...(game.evals || [])];
  // older Lichess analyses have no eval for the mating position
  const last = history.at(-1);
  if (last?.san.endsWith('#') && evals.length === history.length - 1) evals.push(last.color === 'w' ? 10000 : -10000);
  const castle = { w: 'No castling', b: 'No castling' };
  let queens = 2, material = 0, queenTrade = false, own = 0;
  const moves = [];
  history.forEach((mv, ply) => {
    const mine = mv.color === side;
    const board = mv.before.split(' ')[0];
    const officers = board.replace(/[^nbrqNBRQ]/g, '').length;
    const before = material;
    if (mv.san.startsWith('O-O')) castle[mv.color] = mv.san.startsWith('O-O-O') ? 'Queenside' : 'Kingside';
    if (mv.captured) {
      material += (mine ? 1 : -1) * VALUES[mv.captured];
      if (mv.captured === 'q' && --queens === 0 && ply < 40) queenTrade = true;
    }
    if (mv.promotion) material += (mine ? 1 : -1) * (VALUES[mv.promotion] - 1);
    if (!mine) return;
    const time = game.spent?.[own] ?? null;
    const variance = timeVariance(game.spent, own);
    const left = game.clocks?.[own] ?? null;
    own++;
    const m = {
      piece: NAMES[mv.piece],
      phase: officers <= 6 ? 'Endgame' : officers <= 10 || ply >= 24 ? 'Middlegame' : 'Opening',
      imbalance: before,
      variance,
      varianceRange: variance == null ? null : range(variance, [0.25, 0.4, 0.6, 0.75], ['Very consistent', 'Quite consistent', 'Medium', 'Quite variable', 'Very variable']),
      material: range(before, [-4, -1, 0, 3], ['Down 4+', 'Down 1-3', 'Equal', 'Up 1-3', 'Up 4+']),
      time,
      movetime: time == null ? null : range(time, [1, 3, 10, 30], ['0-1s', '1-3s', '3-10s', '10-30s', '30s+']),
      clockPct: left == null || !game.initial ? null : Math.min(100, 100 * left / game.initial),
      win: null, cpl: null, cplRange: null, accuracy: null, accuracyRange: null, winRange: null, evalRange: null, blunder: null, awareness: null, luck: null,
    };
    m.pressure = m.clockPct == null ? null : range(m.clockPct, [10, 25, 50], ['under 10%', '10-25%', '25-50%', 'over 50%']);
    const sign = side === 'w' ? 1 : -1;
    const cap = v => v == null ? null : Math.max(-1000, Math.min(1000, v)) * sign;
    const prev = cap(ply ? evals[ply - 1] : 15), next = cap(evals[ply]);
    if (prev != null && next != null) {
      const drop = Math.max(0, winPercent(prev) - winPercent(next));
      m.cpl = Math.max(0, prev - next);
      m.cplRange = CPL_LABELS[CPL_CUTS.filter(c => m.cpl > c).length];
      m.win = winPercent(prev);
      m.winRange = percentRange(m.win);
      m.accuracy = accuracy(drop);
      m.accuracyRange = percentRange(m.accuracy);
      m.blunder = drop >= 15 ? 1 : 0;
      m.evalRange = range(prev, [-350, -100, 100, 350], ['Losing', 'Worse', 'Equal', 'Better', 'Winning']);
      // awareness: did we keep what the opponent's mistake gave us
      const earlier = cap(evals[ply - 2]);
      if (earlier != null && winPercent(prev) - winPercent(earlier) >= 10) m.awareness = drop < 10 ? 100 : 0;
      const reply = cap(evals[ply + 1]);
      if (drop >= 10 && reply != null) m.luck = winPercent(reply) - winPercent(next) >= 10 ? 100 : 0;
    }
    moves.push(m);
  });
  const known = key => moves.map(m => m[key]).filter(v => v != null);
  const sum = list => list.length ? list.reduce((a, b) => a + b, 0) : null;
  const sanCastle = color => {
    const san = (game.sans || '').split(' ').find((s, i) => i % 2 === (color === 'w' ? 0 : 1) && s.startsWith('O-O'));
    return !san ? 'No castling' : san.startsWith('O-O-O') ? 'Queenside' : 'Kingside';
  };
  if (!replay) for (const color of ['w', 'b']) castle[color] = sanCastle(color);
  return {
    ...game, m: moves,
    moves: replay ? moves.length : game.sans.split(' ').filter((s, i) => s && i % 2 === (side === 'w' ? 0 : 1)).length,
    myCastle: castle[side], oppCastle: castle[side === 'w' ? 'b' : 'w'],
    queenTrade: !replay ? null : queenTrade ? 'Queen trade' : 'No queen trade',
    moveTime: mean(known('time')),
    accuracy: mean(known('accuracy')) ?? game.accuracy,
    acpl: mean(known('cpl')) ?? game.acpl,
    blunders: sum(known('blunder')) ?? game.blunders,
  };
}
