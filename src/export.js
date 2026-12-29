import { aggregate } from './stats.js';
import { report } from './tutor.js';

// the results on screen, without the games behind them
export function results(games, metric, dimension, filters) {
  const rows = aggregate(games, dimension, metric).map(({ key, games, value, parts, total }) =>
    total ? { key, games, counts: parts } : { key, games, value });
  return {
    exported: new Date().toISOString(),
    filters,
    games: games.length,
    insights: { show: metric, by: dimension, rows },
    tutor: report(games),
  };
}
