const VARIANTS = {
  standard: 'Standard', chess960: 'Chess960', crazyhouse: 'Crazyhouse', antichess: 'Antichess', atomic: 'Atomic',
  horde: 'Horde', kingOfTheHill: 'King of the Hill', racingKings: 'Racing Kings', threeCheck: 'Three-check',
};
const RULES = {
  chess: 'Standard', chess960: 'Chess960', bughouse: 'Bughouse', crazyhouse: 'Crazyhouse',
  kingofthehill: 'King of the Hill', threecheck: 'Three-check', oddschess: 'Odds chess',
};
const capital = s => s ? s[0].toUpperCase() + s.slice(1) : null;

export const variation = (name = '') => name.replace(/['’:,]/g, '').trim() || 'Unknown';

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

// Chess.com names come from URL slugs, which lose hyphens and accents
// Chess.com's names on the left, Lichess's on the right
const ALIASES = {
  'Alekhines Defense': 'Alekhine Defense', 'Birds Opening': 'Bird Opening', 'Owens Defense': 'Owen Defense',
  'Van t Kruijs Opening': 'Vant Kruijs Opening', 'Nimzowitsch Larsen Attack': 'Nimzo Larsen Attack',
  'Kings Pawn Opening': 'Kings Pawn Game', 'Queens Pawn Opening': 'Queens Pawn Game',
  'Giuoco Piano Game': 'Italian Game', 'Ruy Lopez Opening': 'Ruy Lopez', Undefined: 'Unknown',
};
export const plainName = name => {
  // family() keeps "Ruy Lopez: Berlin Defense" whole
  const plain = name?.normalize('NFD').replace(/\p{M}/gu, '').replace(/-/g, ' ').replace(/:.*/, '');
  return ALIASES[plain] ?? plain;
};

export function family(name = '') {
  const clean = name.replace(/['’]/g, '');
  const m = clean.match(/^.*?\b(Defense|Game|Opening|Gambit|Attack|System)\b/);
  return (m ? m[0] : clean.split(/:| \d/)[0]).trim() || 'Unknown';
}

export function timing(all, side, inc, initial) {
  const clocks = all.filter((_, i) => i % 2 === side);
  return { clocks, spent: clocks.map((c, i) => Math.max(0, (i ? clocks[i - 1] : initial) + inc - c)) };
}

// Lichess clocks don't run on a player's first move, so it takes no time
function lichessTiming(all, side, { initial, increment }, arena, ending) {
  // the games export doesn't flag berserk, but a berserked clock starts at half
  const inc = arena && all[side] <= initial / 2 + 1 ? 0 : increment;
  const t = timing(all, side, inc, initial);
  // a move that ends the game gets no increment
  if (ending != null && ending % 2 === side) {
    const i = Math.floor(ending / 2);
    if (i < t.spent.length) t.spent[i] = Math.max(0, t.spent[i] - inc);
  }
  if (t.spent.length) t.spent[0] = 0;
  return t;
}

const opponentTiming = t => ({ oppClocks: t ? t.clocks : null, oppSpent: t ? t.spent : null });

export function fromLichess(g, user) {
  // the export includes aborted games when ongoing ones are requested
  if (g.variant === 'fromPosition' || g.status === 'aborted') return null;
  const side = g.players.white.user?.name.toLowerCase() === user.toLowerCase() ? 0 : 1;
  const me = g.players[side ? 'black' : 'white'];
  const opp = g.players[side ? 'white' : 'black'];
  const clocks = (g.clocks || []).map(c => c / 100);
  const ending = ['mate', 'stalemate', 'variantEnd'].includes(g.status) ? (g.moves || '').split(' ').length - 1 : null;
  return {
    id: 'li:' + g.id, site: 'Lichess', date: g.createdAt, speed: g.speed, rated: g.rated,
    color: side ? 'black' : 'white',
    result: !g.winner ? 'draw' : (g.winner === 'black') === !!side ? 'win' : 'loss',
    end: g.status, opening: family(g.opening?.name), variation: variation(g.opening?.name),
    variant: VARIANTS[g.variant || 'standard'] ?? capital(g.variant), source: capital(g.source),
    rating: me.rating ?? null, oppRating: opp.rating ?? null,
    accuracy: me.analysis?.accuracy ?? null, acpl: me.analysis?.acpl ?? null, blunders: me.analysis?.blunder ?? null,
    ratingDiff: me.ratingDiff ?? null,
    sans: g.moves || '',
    evals: g.analysis?.map(a => a.eval ?? (a.mate > 0 ? 10000 : -10000)) ?? null,
    initial: g.clock?.initial ?? null,
    ...(g.clock ? lichessTiming(clocks, side, g.clock, g.source === 'arena', ending) : {}),
    ...opponentTiming(g.clock && lichessTiming(clocks, 1 - side, g.clock, g.source === 'arena', ending)),
  };
}

export function fromChesscom(g, user) {
  if (!RULES[g.rules] || g.rules === 'chess' && g.initial_setup && !g.initial_setup.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) return null;
  const side = g.white.username.toLowerCase() === user.toLowerCase() ? 0 : 1;
  const me = side ? g.black : g.white;
  const opp = side ? g.white : g.black;
  const result = me.result === 'win' ? 'win' : DRAWS.includes(me.result) ? 'draw' : 'loss';
  const pgn = g.pgn || '';
  const clocks = [...pgn.matchAll(/%clk (\d+):(\d+):([\d.]+)/g)].map(m => m[1] * 3600 + m[2] * 60 + +m[3]);
  const [initial, inc = 0] = g.time_control.split('+').map(Number);
  // Lichess dates games by their start, so do the same here
  const day = pgn.match(/\[UTCDate "([\d.]+)"/)?.[1], time = pgn.match(/\[UTCTime "([\d:]+)"/)?.[1];
  const start = day && time ? Date.parse(`${day.replaceAll('.', '-')}T${time}Z`) : g.end_time * 1000;
  const slug = (g.eco || '').split('/openings/')[1] || '';
  return {
    id: 'cc:' + (g.uuid || g.url), site: 'Chess.com', date: start, speed: g.time_class === 'daily' ? 'correspondence' : g.time_class, rated: g.rated,
    color: side ? 'black' : 'white', result,
    end: result === 'win' ? opp.result : me.result,
    opening: family(slug.replace(/-/g, ' ')),
    variation: variation(slug.replace(/-/g, ' ').replace(/[ .]*\b\d+\..*$/, '')),
    variant: RULES[g.rules], url: g.url ?? '', source: g.tournament ? 'Tournament' : g.match ? 'Team match' : 'Other',
    rating: me.rating, oppRating: opp.rating,
    accuracy: g.accuracies?.[side ? 'black' : 'white'] ?? null, acpl: null, blunders: null,
    ratingDiff: null,
    sans: pgn.split(/\n\n/).pop().replace(/\{[^}]*\}|\d+\.+|1-0|0-1|1\/2-1\/2|\*|[?!]/g, ' ').trim().split(/\s+/).join(' '),
    evals: null,
    initial: g.time_class === 'daily' ? null : initial,
    ...(g.time_class === 'daily' ? {} : timing(clocks, side, inc, initial)),
    ...opponentTiming(g.time_class !== 'daily' && timing(clocks, 1 - side, inc, initial)),
  };
}
