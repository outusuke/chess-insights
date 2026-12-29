import { fromLichess, fromChesscom } from './games.js';

async function get(url, headers) {
  const res = await fetch(url, { headers });
  if (res.status === 404) throw new Error('user not found');
  if (res.status === 429) throw new Error('rate limited, wait a minute and import again');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res;
}

export async function lichess(user, since, onGame, onOngoing) {
  const q = new URLSearchParams({
    perfType: 'ultraBullet,bullet,blitz,rapid,classical,correspondence,chess960,crazyhouse,antichess,atomic,horde,kingOfTheHill,racingKings,threeCheck',
    clocks: true, opening: true, accuracy: true, moves: true, evals: true,
    sort: 'dateAsc', ongoing: true,
  });
  if (since) q.set('since', since);
  const res = await get(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?${q}`, { Accept: 'application/x-ndjson' });
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    const lines = (rest + (value || '')).split('\n');
    rest = done ? '' : lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const raw = JSON.parse(line);
      if (raw.status === 'created' || raw.status === 'started') {
        onOngoing(raw.createdAt);
        continue;
      }
      const game = fromLichess(raw, user);
      if (game) onGame(game);
    }
    if (done) return;
  }
}

export async function chesscom(user, since, onGame) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`;
  const { archives } = await (await get(base)).json();
  const from = since ? new Date(since).toISOString().slice(0, 7).replace('-', '/') : '';
  // one month at a time: parallel requests get 429 from chess.com
  for (const url of archives.filter(a => a.slice(-7) >= from)) {
    for (const raw of (await (await get(url)).json()).games) {
      const game = fromChesscom(raw, user);
      if (game) onGame(game);
    }
  }
}
