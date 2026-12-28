const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

export function family(name = '') {
  const clean = name.replace(/['’]/g, '');
  const m = clean.match(/^.*?\b(Defense|Game|Opening|Gambit|Attack|System)\b/);
  return (m ? m[0] : clean.split(/:| \d/)[0]).trim() || 'Unknown';
}

export function secondsPerMove(clocks, side, initial, inc) {
  let prev = initial, total = 0, n = 0;
  for (let i = side; i < clocks.length; i += 2) {
    total += Math.max(0, prev + inc - clocks[i]);
    prev = clocks[i];
    n++;
  }
  return n ? total / n : null;
}

export function fromLichess(g, user) {
  const side = g.players.white.user?.name.toLowerCase() === user.toLowerCase() ? 0 : 1;
  const me = g.players[side ? 'black' : 'white'];
  const opp = g.players[side ? 'white' : 'black'];
  const clocks = (g.clocks || []).map(c => c / 100);
  return {
    id: 'li:' + g.id, site: 'Lichess', date: g.createdAt, speed: g.speed, rated: g.rated,
    color: side ? 'black' : 'white',
    result: !g.winner ? 'draw' : (g.winner === 'black') === !!side ? 'win' : 'loss',
    end: g.status, opening: family(g.opening?.name),
    rating: me.rating ?? null, oppRating: opp.rating ?? null,
    accuracy: me.analysis?.accuracy ?? null, acpl: me.analysis?.acpl ?? null, blunders: me.analysis?.blunder ?? null,
    moves: Math.ceil((g.moves ? g.moves.split(' ').length : 0) / 2),
    moveTime: g.clock ? secondsPerMove(clocks, side, g.clock.initial, g.clock.increment) : null,
  };
}

export function fromChesscom(g, user) {
  if (g.rules !== 'chess') return null;
  const side = g.white.username.toLowerCase() === user.toLowerCase() ? 0 : 1;
  const me = side ? g.black : g.white;
  const opp = side ? g.white : g.black;
  const result = me.result === 'win' ? 'win' : DRAWS.includes(me.result) ? 'draw' : 'loss';
  const pgn = g.pgn || '';
  const clocks = [...pgn.matchAll(/%clk (\d+):(\d+):([\d.]+)/g)].map(m => m[1] * 3600 + m[2] * 60 + +m[3]);
  const [initial, inc = 0] = g.time_control.split('+').map(Number);
  const slug = (g.eco || '').split('/openings/')[1] || '';
  return {
    id: 'cc:' + (g.uuid || g.url), site: 'Chess.com', date: g.end_time * 1000, speed: g.time_class, rated: g.rated,
    color: side ? 'black' : 'white', result,
    end: result === 'win' ? opp.result : me.result,
    opening: family(slug.replace(/-/g, ' ')),
    rating: me.rating, oppRating: opp.rating,
    accuracy: g.accuracies?.[side ? 'black' : 'white'] ?? null, acpl: null, blunders: null,
    moves: Math.ceil(clocks.length / 2),
    moveTime: g.time_class === 'daily' ? null : secondsPerMove(clocks, side, initial, inc),
  };
}
