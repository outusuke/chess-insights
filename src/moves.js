import { Chess } from './vendor/chess.js';

const NAMES = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const winPercent = cp => 100 / (1 + Math.exp(-0.00368208 * cp));
const accuracy = drop => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const range = (v, cuts, labels) => labels[cuts.filter(c => v > c).length];

export function positions(sans) {
  const chess = new Chess();
  return sans.split(' ').filter(Boolean).map(san => ({ ...chess.move(san) }));
}

export function derive(game) {
  const side = game.color[0];
  const history = positions(game.sans);
  const evals = game.evals || [];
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
    const left = game.clocks?.[own] ?? null;
    own++;
    const m = {
      piece: NAMES[mv.piece],
      phase: officers <= 6 ? 'Endgame' : officers <= 10 || ply >= 24 ? 'Middlegame' : 'Opening',
      material: range(before, [-4, -1, 0, 3], ['Down 4+', 'Down 1-3', 'Equal', 'Up 1-3', 'Up 4+']),
      time,
      movetime: time == null ? null : range(time, [1, 3, 10, 30], ['0-1s', '1-3s', '3-10s', '10-30s', '30s+']),
      clockPct: left == null || !game.initial ? null : Math.min(100, 100 * left / game.initial),
      cpl: null, accuracy: null, evalRange: null, blunder: null, awareness: null, luck: null,
    };
    m.pressure = m.clockPct == null ? null : range(m.clockPct, [10, 25, 50], ['under 10%', '10-25%', '25-50%', 'over 50%']);
    const sign = side === 'w' ? 1 : -1;
    const cap = v => v == null ? null : Math.max(-1000, Math.min(1000, v)) * sign;
    const prev = cap(ply ? evals[ply - 1] : 15), next = cap(evals[ply]);
    if (prev != null && next != null) {
      const drop = Math.max(0, winPercent(prev) - winPercent(next));
      m.cpl = Math.max(0, prev - next);
      m.accuracy = accuracy(drop);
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
  return {
    ...game, m: moves,
    moves: moves.length,
    myCastle: castle[side], oppCastle: castle[side === 'w' ? 'b' : 'w'],
    queenTrade: queenTrade ? 'Queen trade' : 'No queen trade',
    moveTime: mean(known('time')),
    accuracy: mean(known('accuracy')) ?? game.accuracy,
    acpl: mean(known('cpl')) ?? game.acpl,
    blunders: sum(known('blunder')) ?? game.blunders,
  };
}
