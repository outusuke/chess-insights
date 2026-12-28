import * as sources from './import.js';
import * as store from './store.js';
import { DIMENSIONS, METRICS, STACKED, aggregate } from './stats.js';
import { derive, positions } from './moves.js';

const $ = id => document.getElementById(id);
let games = [];

const fill = (el, values, all) => {
  const keep = el.value;
  el.replaceChildren(...(all ? [new Option(all, '')] : []), ...values.map(v => new Option(v)));
  if (values.includes(keep)) el.value = keep;
};

function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function render() {
  const since = $('period').value ? Date.now() - $('period').value * 864e5 : 0;
  const shown = games.filter(g => g.date >= since
    && (!$('site').value || g.site === $('site').value)
    && (!$('speed').value || g.speed === $('speed').value)
    && (!$('color').value || g.color === $('color').value)
    && (!$('rated').checked || g.rated));
  const metric = $('metric').value;
  const rows = aggregate(shown, $('dimension').value, metric);
  const max = Math.max(...rows.map(r => Math.abs(r.value || 0)), 1);
  $('summary').textContent = `${shown.length} of ${games.length} games`;
  $('chart').replaceChildren(...rows.map(r => {
    const bar = node('div', 'bar');
    let label;
    if (!STACKED[metric]) {
      const fillBar = node('i', 'value');
      fillBar.style.width = `${100 * Math.abs(r.value || 0) / max}%`;
      bar.append(fillBar);
      label = r.value == null ? 'no data' : `${r.value.toFixed(metric === 'Time variance' ? 2 : 1)} (${r.games} games)`;
    } else {
      const parts = Object.entries(r.parts).sort((x, y) => STACKED[metric].order(x[0], y[0]));
      parts.forEach(([k, n], i) => {
        const part = node('i', k);
        part.style.width = `${100 * n / r.total}%`;
        if (!['win', 'draw', 'loss'].includes(k)) part.style.background = `hsl(${i * 67} 45% 50%)`;
        part.title = `${k}: ${n}`;
        bar.append(part);
      });
      label = `${parts.map(([k, n]) => `${k} ${Math.round(100 * n / r.total)}%`).join(', ') || 'no data'} (${r.games})`;
    }
    const row = node('div', 'row');
    row.append(node('span', '', r.key), bar, node('span', 'muted', label));
    return row;
  }));
}

async function refresh() {
  games = (await store.loadAll()).flat();
  fill($('speed'), [...new Set(games.map(g => g.speed))], 'All speeds');
  render();
}

async function importFrom(source, user) {
  const key = `${source}:${user.toLowerCase()}`;
  const known = new Map(((await store.load(key)) || []).map(g => [g.id, g]));
  // games saved by an older version trigger one full re-import
  const stale = [...known.values()].some(g => g.variant == null);
  const since = stale ? 0 : [...known.values()].reduce((m, g) => Math.max(m, g.date), 0);
  let count = 0;
  try {
    await sources[source](user, since, g => {
      g.evals ??= known.get(g.id)?.evals ?? null;
      try { known.set(g.id, derive(g)); } catch { return; }
      if (++count % 100 === 0) $('status').textContent = `${source}: ${count} games`;
    });
  } catch (e) {
    // lichess sends newest first, so saving a partial run would hide the older games from the next import
    if (source === 'lichess') throw e;
    await store.save(key, [...known.values()]);
    throw e;
  }
  // anything not sent again must not force another full import
  for (const g of known.values()) g.variant ??= 'Standard';
  await store.save(key, [...known.values()]);
}

$('import').onsubmit = async e => {
  e.preventDefault();
  $('go').disabled = true;
  const errors = [];
  for (const source of ['lichess', 'chesscom']) {
    const user = $(source).value.trim();
    if (!user) continue;
    $('status').textContent = `${source}: importing…`;
    try { await importFrom(source, user); } catch (err) { errors.push(`${source}: ${err.message}`); }
  }
  await refresh();
  $('status').textContent = errors.join('; ') || 'Import finished';
  $('go').disabled = false;
};

let stop = false;
$('stop').onclick = () => { stop = true; };
$('analyse').onclick = async () => {
  stop = false;
  $('analyse').disabled = $('go').disabled = $('clear').disabled = true;
  try {
    for (const key of await store.keys()) {
      const list = await store.load(key);
      const todo = list.map((g, i) => i).filter(i => !list[i].evals && list[i].sans && (list[i].variant ?? 'Standard') === 'Standard').reverse();
      for (const [done, i] of todo.entries()) {
        if (stop) break;
        $('status').textContent = `${key}: analysing ${done + 1} of ${todo.length}`;
        const fens = positions(list[i].sans).map(m => m.after);
        const evals = await window.__TAURI__.core.invoke('evaluate', { fens, nodes: 200000 });
        list[i] = derive({ ...list[i], evals });
        if (done % 10 === 9) await store.save(key, list);
      }
      await store.save(key, list);
    }
    $('status').textContent = stop ? 'Analysis paused' : 'Analysis finished';
  } catch (e) {
    $('status').textContent = String(e);
  }
  await refresh();
  $('analyse').disabled = $('go').disabled = $('clear').disabled = false;
};

$('clear').onclick = async () => {
  await store.clear();
  await refresh();
};

fill($('metric'), Object.keys(METRICS));
fill($('dimension'), Object.keys(DIMENSIONS));
$('filters').onchange = render;
refresh().catch(e => { $('status').textContent = e.message; });
