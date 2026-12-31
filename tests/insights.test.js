import test from 'node:test';
import assert from 'node:assert/strict';
import { family, timing, plainName, fromLichess, fromChesscom } from '../src/games.js';
import { derive } from '../src/moves.js';
import { aggregate } from '../src/stats.js';
import { report } from '../src/tutor.js';
import { results } from '../src/export.js';
import { lichess } from '../src/import.js';

const li = derive(fromLichess({
  id: 'a', createdAt: 0, speed: 'blitz', rated: true, status: 'mate', winner: 'black',
  players: { white: { user: { name: 'Other' }, rating: 1500 }, black: { user: { name: 'Me' }, rating: 1400, analysis: { accuracy: 80 } } },
  moves: 'f3 e5 g4 Qh4#', clocks: [18000, 18000, 17800, 17500], clock: { initial: 180, increment: 0 },
}, 'me'));

const cc = derive(fromChesscom({
  rules: 'chess', uuid: 'b', end_time: 0, time_class: 'blitz', time_control: '180+2', rated: true,
  white: { username: 'Me', rating: 1200, result: 'repetition' }, black: { username: 'x', rating: 1210, result: 'repetition' },
  eco: 'https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation',
  pgn: '1. e4 {[%clk 0:03:00]} c5 {[%clk 0:03:01]}',
}, 'me'));

test('normalises both sites', () => {
  assert.deepEqual([li.color, li.result, li.moveTime, li.moves], ['black', 'win', 2.5, 2]);
  assert.deepEqual([cc.color, cc.result, cc.moveTime, cc.opening], ['white', 'draw', 2, 'Sicilian Defense']);
});

test('saved hyphenated and accented openings group with Chess.com ones', () => {
  const games = ['Caro-Kann Defense', 'Caro Kann Defense', 'Grünfeld Defense', 'Grunfeld Defense']
    .map(opening => ({ opening, result: 'win', m: [] }));
  assert.deepEqual(aggregate(games, 'Opening', 'Result').map(r => [r.key, r.games]),
    [['Caro Kann Defense', 2], ['Grunfeld Defense', 2]]);
});

test('opening names match across sites', () => {
  assert.equal(family("King's Indian Defense: Classical"), family('Kings Indian Defense Orthodox'));
});

test('time spent includes the increment', () => {
  assert.deepEqual(timing([180, 170, 175, 160], 0, 2, 180).spent, [2, 7]);
});

test('derives per-move stats from evals', () => {
  const g = derive({ ...li, evals: [-60, -50, -900, -10000] });
  assert.deepEqual([g.moves, g.m[0].piece, g.m[0].phase, g.m[1].awareness], [2, 'Pawn', 'Opening', 100]);
});

test('scores the mating move when its eval is missing', () => {
  const g = derive({ ...li, evals: [-60, -50, -900] });
  assert.deepEqual([g.m.length, g.m[1].cpl, g.m[1].accuracy > 99], [2, 0, true]);
});

test('move dimensions count each game once for game metrics', () => {
  const [row] = aggregate([derive({ ...li, sans: 'e4 e5 d4 d5' })], 'Piece moved', 'Result');
  assert.equal(row.games, 1);
});

test('the first move of a Lichess game takes no time', () => {
  const g = fromLichess({
    players: { white: { user: { name: 'me' } }, black: {} },
    clocks: [18000, 18000, 17900, 17900], clock: { initial: 180, increment: 2 },
  }, 'me');
  assert.deepEqual([g.spent, g.oppSpent], [[0, 3], [0, 3]]);
});

test('a berserked player gets no increment', () => {
  const g = fromLichess({
    source: 'arena', players: { white: { user: { name: 'me' } }, black: {} },
    clocks: [9003, 18003, 8703, 17803], clock: { initial: 180, increment: 2 },
  }, 'me');
  assert.deepEqual([g.spent, g.oppSpent], [[0, 3], [0, 4]]);
});

test('the move that ends a Lichess game gets no increment', () => {
  const g = fromLichess({
    status: 'mate', moves: 'f3 e5 g4 Qh4#', players: { white: { user: { name: 'me' } }, black: {} },
    clocks: [18000, 18000, 17900, 17900], clock: { initial: 180, increment: 2 },
  }, 'me');
  assert.deepEqual([g.spent, g.oppSpent], [[0, 3], [0, 1]]);
});

test('averages skip games without the metric', () => {
  const [row] = aggregate([li, cc], 'Time control', 'Accuracy');
  assert.deepEqual([row.games, row.n, row.value], [2, 1, 80]);
});

test('time variance uses a 13-move window', () => {
  const sans = 'Nf3 Nf6 Ng1 Ng8 '.repeat(7).trim();
  const g = derive({ color: 'white', sans, spent: Array(14).fill(2) });
  assert.deepEqual([g.m[5].variance, g.m[6].variance, g.m[6].varianceRange, g.m[8].variance], [null, 0, 'Very consistent', null]);
});

test('buckets evals into ranges', () => {
  const [a, b] = derive({ color: 'white', sans: 'e4 e5 d4', evals: [15, 15, -585] }).m;
  assert.deepEqual([a.cplRange, a.accuracyRange, a.winRange, b.cplRange], ['Perfect', '90-100%', '50-60%', '>500']);
});

test('per-move stacked metrics count moves', () => {
  const [row] = aggregate([li], 'Color', 'Piece moved');
  assert.deepEqual([row.games, row.total, row.parts], [1, 2, { Pawn: 1, Queen: 1 }]);
});

test('variants that cannot be replayed keep game data', () => {
  const g = derive(fromLichess({
    id: 'v', variant: 'crazyhouse', source: 'pool', players: { white: { user: { name: 'Me' } }, black: {} },
    moves: 'e4 d5 exd5 Qxd5 P@e6',
  }, 'me'));
  assert.deepEqual([g.variant, g.source, g.moves, g.m.length, g.queenTrade], ['Crazyhouse', 'Pool', 3, 0, null]);
});

test('opening variation drops move numbers', () => {
  const g = fromChesscom({
    rules: 'chess', time_control: '60', white: { username: 'me' }, black: { username: 'x', result: 'win' },
    eco: 'https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3',
  }, 'me');
  assert.equal(g.variation, 'Sicilian Defense Najdorf Variation');
});

test('tutor compares both sides of the same games', () => {
  const games = Array.from({ length: 5 }, () => derive({
    color: 'white', result: 'loss', end: 'outoftime', speed: 'blitz', sans: 'e4 e5', evals: [15, 15],
  }));
  const [blitz] = report(games);
  const lost = blitz.rows.at(-1);
  const [phase, piece, openings] = blitz.groups;
  assert.deepEqual([phase.rows[0].verdict, piece.rows[0].name, openings.rows[0].hint], ['about the same', 'Pawn', '5 games, score 0%']);
  assert.deepEqual([blitz.analysed, lost.mine, lost.theirs, lost.verdict], [5, 100, 0, 'worse']);
});

test('tutor handles games saved without win chances', () => {
  const games = Array.from({ length: 5 }, () => {
    const g = derive({ color: 'white', result: 'win', speed: 'blitz', sans: 'e4 d5 exd5 Qxd5 Nc3 Qxg2 Bxg2 a6 d4', evals: [0, 0, 0, 0, 0, -800, 900, 900, 900] });
    return { ...g, m: g.m.map(({ win, ...m }) => m) };
  });
  const conversion = report(games)[0].rows.find(r => r.name === 'Conversion');
  assert.equal(conversion.mine, 100);
});

test('exports results without the games', () => {
  const out = results([li], 'Result', 'Color', {});
  assert.deepEqual(out.insights.rows, [{ key: 'black', games: 1, counts: { win: 1 } }]);
  assert.equal(out.tutor[0].speed, li.speed);
});

test('game metrics work when grouped by move', () => {
  const g = derive({ ...li, sans: 'e4 e5 Qh5 Nc6', evals: [30, 30, -600, -600], oppRating: 1500 });
  const value = metric => aggregate([g, g], 'Game phase', metric)[0].value;
  assert.equal(value('Opponent rating'), 1500);
  assert.equal(value('Moves per game'), g.moves);
  assert.equal(value('Blunders per game'), g.blunders);
});

test('leaving a Lichess game is not a loss on time', () => {
  const lostOnTime = site => report(Array.from({ length: 5 }, () => derive({
    site, color: 'white', result: 'loss', end: 'timeout', speed: 'blitz', sans: 'e4 e5',
  })))[0].rows.find(r => r.name === 'Lost on time').mine;
  assert.deepEqual([lostOnTime('Lichess'), lostOnTime('Chess.com')], [0, 100]);
});

test('Chess.com games are dated by when they started', () => {
  const g = fromChesscom({
    rules: 'chess', time_class: 'daily', time_control: '1/86400', end_time: 1700000000,
    pgn: '[UTCDate "2023.11.01"]\n[UTCTime "09:30:00"]\n\n1. e4 e5 *',
    white: { username: 'me', result: 'win' }, black: { username: 'you', result: 'resigned' },
  }, 'me');
  assert.equal(g.date, Date.UTC(2023, 10, 1, 9, 30));
});

test('both sites share ending names', () => {
  const games = [{ site: 'Lichess', end: 'mate' }, { site: 'Chess.com', end: 'checkmated' }, { site: 'Lichess', end: 'timeout' }];
  const rows = aggregate(games, 'Game ending', 'Result');
  assert.deepEqual(rows.map(r => [r.key, r.games]), [['Checkmate', 2], ['Abandoned', 1]]);
});

test('unfinished Lichess games are reported, not imported', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"status":"started","createdAt":5}\n'));
  const games = [], ongoing = [];
  await lichess('me', 0, g => games.push(g), d => ongoing.push(d));
  assert.deepEqual([games, ongoing], [[], [5]]);
});

test('aborted Lichess games are skipped', () => {
  assert.equal(fromLichess({ status: 'aborted', players: { white: { user: { name: 'me' } }, black: {} } }, 'me'), null);
});

test('Chess.com daily games count as correspondence', () => {
  const g = fromChesscom({
    rules: 'chess', time_class: 'daily', time_control: '1/86400',
    white: { username: 'me', result: 'win' }, black: { username: 'x', result: 'resigned' },
  }, 'me');
  assert.equal(g.speed, 'correspondence');
});

test('rare endings get readable names', () => {
  const games = ['noStart', 'cheat', 'unknownFinish', 'insufficientMaterialClaim', 'bughousepartnerlose'].map(end => ({ end }));
  assert.deepEqual(aggregate(games, 'Game ending', 'Result').map(r => r.key),
    ['No first move', 'Cheat detected', 'Unknown', 'Insufficient material', 'Partner lost']);
});

test('lists one opening under one name', () => {
  for (const [a, b] of [
    ['Alekhines Defense', 'Alekhine Defense'], ['Birds Opening', 'Bird Opening'], ['Owens Defense', 'Owen Defense'],
    ['Van t Kruijs Opening', 'Vant Kruijs Opening'], ['Nimzowitsch-Larsen Attack', 'Nimzo-Larsen Attack'],
    ['Kings Pawn Opening', 'Kings Pawn Game'], ['Queens Pawn Opening', 'Queens Pawn Game'], ['Giuoco Piano Game', 'Italian Game'],
    ['Ruy Lopez Opening', 'Ruy Lopez'], ['Ruy Lopez: Berlin Defense', 'Ruy Lopez'], ['Undefined', 'Unknown'],
  ]) assert.equal(plainName(a), plainName(b));
});
