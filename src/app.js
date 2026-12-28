import * as sources from './import.js';
import * as store from './store.js';
import { DIMENSIONS, METRICS, STACKED, aggregate } from './stats.js';
import { derive, positions } from './moves.js';

const $ = id => document.getElementById(id);
const COLORS = { win: '#629924', draw: '#8a8f99', loss: '#cc3333' };
const SAVED = ['lichess', 'chesscom', 'metric', 'dimension'];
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
  const stack = STACKED[metric];
  const keys = stack ? [...new Set(rows.flatMap(r => Object.keys(r.parts)))].sort(stack.order) : [];
  const color = k => COLORS[k] || `hsl(${keys.indexOf(k) * 360 / keys.length} 45% 45%)`;
  $('summary').textContent = games.length ? `${shown.length} of ${games.length} games` : '';
  $('legend').replaceChildren(...keys.map(k => {
    const item = node('span', '', k);
    const dot = node('i', '');
    dot.style.background = color(k);
    item.prepend(dot);
    return item;
  }));
  $('chart').replaceChildren(...rows.map(r => {
    const bar = node('div', 'bar');
    const figure = node('span', 'figure');
    if (!stack) {
      const fillBar = node('i', 'value');
      fillBar.style.width = `${100 * Math.abs(r.value || 0) / max}%`;
      bar.append(fillBar);
      figure.textContent = r.value == null ? 'no data' : r.value.toFixed(metric === 'Time variance' ? 2 : 1);
    } else {
      for (const k of keys.filter(k => r.parts[k])) {
        const share = 100 * r.parts[k] / r.total;
        const part = node('i', '', share >= 8 ? `${Math.round(share)}%` : '');
        part.style.width = `${share}%`;
        part.style.background = color(k);
        part.title = `${k}: ${r.parts[k]} (${share.toFixed(1)}%)`;
        bar.append(part);
      }
      if (!r.total) figure.textContent = 'no data';
    }
    figure.append(node('small', '', `${r.games} ${r.games === 1 ? 'game' : 'games'}`));
    const row = node('div', 'row');
    row.append(node('span', 'label', r.key), bar, figure);
    return row;
  }));
  if (!rows.length) $('chart').append(node('p', 'muted', 'No data for these filters. Some metrics need analysed games.'));
}

async function refresh() {
  games = (await store.loadAll()).flat();
  fill($('speed'), [...new Set(games.map(g => g.speed))], 'All speeds');
  $('report').hidden = !games.length;
  $('empty').hidden = !!games.length;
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
  $('stop').hidden = false;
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
  $('stop').hidden = true;
  $('analyse').disabled = $('go').disabled = $('clear').disabled = false;
};

let armed = 0;
const disarm = () => {
  clearTimeout(armed);
  armed = 0;
  $('clear').textContent = 'Clear games';
};

$('clear').onclick = async () => {
  // two clicks, as confirm() is unreliable in webviews
  if (!armed) {
    armed = setTimeout(disarm, 4000);
    $('clear').textContent = 'Click again to delete';
    return;
  }
  disarm();
  await store.clear();
  await refresh();
};

fill($('metric'), Object.keys(METRICS));
fill($('dimension'), Object.keys(DIMENSIONS));
$('filters').onchange = render;
// Stockfish is only available in the desktop app
$('analyse').hidden = !window.__TAURI__;
for (const id of SAVED) {
  const value = localStorage.getItem(id);
  if (value) $(id).value = value;
  $(id).addEventListener('change', () => localStorage.setItem(id, $(id).value));
}
refresh().then(() => { $('games').open = !games.length; }).catch(e => { $('status').textContent = e.message; });
