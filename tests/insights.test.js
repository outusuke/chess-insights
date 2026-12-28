import test from 'node:test';
import assert from 'node:assert/strict';
import { family, secondsPerMove, fromLichess, fromChesscom } from '../src/games.js';
import { aggregate } from '../src/stats.js';

const li = fromLichess({
  id: 'a', createdAt: 0, speed: 'blitz', rated: true, status: 'mate', winner: 'black',
  players: { white: { user: { name: 'Other' }, rating: 1500 }, black: { user: { name: 'Me' }, rating: 1400, analysis: { accuracy: 80 } } },
  moves: 'f3 e5 g4 Qh4#', clocks: [18000, 18000, 17800, 17500], clock: { initial: 180, increment: 0 },
}, 'me');

const cc = fromChesscom({
  rules: 'chess', uuid: 'b', end_time: 0, time_class: 'blitz', time_control: '180+2', rated: true,
  white: { username: 'Me', rating: 1200, result: 'repetition' }, black: { username: 'x', rating: 1210, result: 'repetition' },
  eco: 'https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation',
  pgn: '1. e4 {[%clk 0:03:00]} c5 {[%clk 0:03:01]}',
}, 'me');

test('normalises both sites', () => {
  assert.deepEqual([li.color, li.result, li.moveTime, li.moves], ['black', 'win', 2.5, 2]);
  assert.deepEqual([cc.color, cc.result, cc.moveTime, cc.opening], ['white', 'draw', 2, 'Sicilian Defense']);
});

test('opening names match across sites', () => {
  assert.equal(family("King's Indian Defense: Classical"), family('Kings Indian Defense Orthodox'));
});

test('no clocks means no move time', () => {
  assert.equal(secondsPerMove([], 0, 180, 0), null);
});

test('averages skip games without the metric', () => {
  const [row] = aggregate([li, cc], 'Time control', 'Accuracy');
  assert.deepEqual([row.games, row.n, row.value], [2, 1, 80]);
});
