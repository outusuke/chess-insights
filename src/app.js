import * as sources from './import.js';
import * as store from './store.js';
import { DIMENSIONS, METRICS, aggregate } from './stats.js';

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
  const max = Math.max(...rows.map(r => r.value || 0), 1);
  $('summary').textContent = `${shown.length} of ${games.length} games`;
  $('chart').replaceChildren(...rows.map(r => {
    const bar = node('div', 'bar');
    let label;
    if (METRICS[metric]) {
      const fillBar = node('i', 'value');
      fillBar.style.width = `${100 * (r.value || 0) / max}%`;
      bar.append(fillBar);
      label = r.value == null ? 'no data' : `${r.value.toFixed(1)} (${r.n} games)`;
    } else {
      for (const k of ['win', 'draw', 'loss']) {
        const part = node('i', k);
        part.style.width = `${100 * r[k] / r.games}%`;
        bar.append(part);
      }
      label = `${['win', 'draw', 'loss'].map(k => Math.round(100 * r[k] / r.games)).join(' / ')}% (${r.games})`;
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
  const since = [...known.values()].reduce((m, g) => Math.max(m, g.date), 0);
  let count = 0;
  try {
    await sources[source](user, since, g => {
      known.set(g.id, g);
      if (++count % 100 === 0) $('status').textContent = `${source}: ${count} games`;
    });
  } catch (e) {
    // lichess sends newest first, so saving a partial run would hide the older games from the next import
    if (source === 'lichess') throw e;
    await store.save(key, [...known.values()]);
    throw e;
  }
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

$('clear').onclick = async () => {
  await store.clear();
  await refresh();
};

fill($('metric'), Object.keys(METRICS));
fill($('dimension'), Object.keys(DIMENSIONS));
$('filters').onchange = render;
refresh().catch(e => { $('status').textContent = e.message; });
