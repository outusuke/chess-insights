import * as sources from './import.js';
import * as store from './store.js';
import { DIMENSIONS, METRICS, STACKED, aggregate } from './stats.js';
import { derive, positions } from './moves.js';
import { report } from './tutor.js';
import { results } from './export.js';

const $ = id => document.getElementById(id);
const COLORS = { win: '#4d7c1a', draw: '#667080', loss: '#cc3333' };
const SAVED = ['lichess', 'chesscom', 'metric', 'dimension', 'depth', 'account', 'site', 'speed', 'color', 'period', 'rated'];
const PRESETS = [
  ['Openings', 'Result', 'Opening'],
  ['Accuracy by speed', 'Accuracy', 'Time control'],
  ['Best time of day', 'Result', 'Hour'],
  ['Time pressure', 'Centipawn loss', 'Time pressure'],
  ['How games end', 'Termination', 'Color'],
  ['Opponents', 'Result', 'Opponent strength'],
];
const LIMIT = 12;
let showAll = false;
let tab = 'insights';
const NAMES = { lichess: 'Lichess', chesscom: 'Chess.com' };
const capital = text => String(text).replace(/^./, c => c.toUpperCase());

const setStatus = (text, failed = false) => {
  $('status').textContent = text;
  $('status').className = failed ? 'error' : 'muted';
};

function tutorTable(rows) {
  const percent = v => v == null ? '–' : `${v.toFixed(1)}%`;
  const table = node('table', '');
  const head = table.createTHead().insertRow();
  for (const title of ['', 'You', 'Opponents', '']) head.append(node('th', '', title));
  const body = table.createTBody();
  for (const r of rows) {
    const row = body.insertRow();
    const name = node('th', '', r.name);
    if (r.hint) name.append(node('small', 'muted', r.hint));
    row.append(name, node('td', '', percent(r.mine)), node('td', '', percent(r.theirs)), node('td', `verdict ${r.verdict}`, ['better', 'worse'].includes(r.verdict) ? `${r.verdict} by ${gap(r).toFixed(1)}` : r.verdict));
  }
  return table;
}

const gap = r => Math.abs(r.mine - r.theirs);

// the three widest gaps against opponents, across time controls
function focus(sections) {
  const worst = sections.flatMap(s => s.rows.filter(r => r.verdict === 'worse').map(r => ({ ...r, speed: s.speed })))
    .sort((a, b) => gap(b) - gap(a)).slice(0, 3);
  if (!worst.length) return [];
  const card = node('section', 'card focus');
  const list = node('ol', '');
  list.append(...worst.map(r => node('li', '', `${r.name} in ${r.speed}: you ${r.mine.toFixed(1)}%, opponents ${r.theirs.toFixed(1)}%`)));
  card.append(node('h2', '', 'Work on this first'), list);
  return [card];
}

function renderTutor(shown) {
  const sections = report(shown);
  const intro = node('p', 'muted', 'You compared with your opponents in the same games.');
  if (sections.some(s => !s.analysed)) {
    intro.textContent += window.__TAURI__
      ? ' Press Analyse with Stockfish to add accuracy, tactics, conversion and resourcefulness.'
      : ' Accuracy, tactics, conversion and resourcefulness need analysed games.';
  }
  if (shown.some(g => g.oppClocks === undefined)) intro.textContent += ' Press Import once to add your opponents\' clock times.';
  $('tutor').replaceChildren(intro, ...focus(sections), ...sections.map(section => {
    const card = node('section', 'card');
    card.append(node('h2', '', section.speed), node('p', 'muted', `${section.games} games, ${section.analysed} analysed`), tutorTable(section.rows.filter(r => section.analysed || !r.analysis)));
    for (const group of section.groups) {
      const details = node('details', '');
      details.append(node('summary', '', group.title), tutorTable(group.rows));
      card.append(details);
    }
    return card;
  }));
  if (!shown.length) $('tutor').append(node('p', 'muted', 'No games for these filters.'));
}

let visibleGames = [];

function keyLabel(key) {
  if ($('dimension').value !== 'Month') return capital(key);
  const [year, month] = key.split('-');
  return new Date(year, month - 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

const overall = (list, metric) => aggregate(list, () => 'All', metric)[0];
const WHOLE = ['Opponent rating', 'Performance', 'Number of moves'];
const format = (v, metric) => v.toFixed(WHOLE.includes(metric) ? 0 : metric === 'Time variance' ? 2 : 1);

// the takeaway in words, ignoring small samples
function headline(rows, metric) {
  const solid = rows.filter(r => r.games >= 5);
  const winRate = metric === 'Result';
  if (solid.length < 2 || STACKED[metric] && !winRate || winRate && $('dimension').value === 'Result') return '';
  const score = r => winRate ? (r.total ? 100 * (r.parts.win || 0) / r.total : null) : r.value;
  const ranked = solid.filter(r => score(r) != null).sort((a, b) => score(b) - score(a));
  if (ranked.length < 2 || score(ranked[0]) === score(ranked.at(-1))) return '';
  const say = r => `${keyLabel(r.key)} (${winRate ? `${Math.round(score(r))}%` : format(r.value, metric)})`;
  return `${winRate ? 'Best win rate' : 'Highest'}: ${say(ranked[0])}. ${winRate ? 'Worst' : 'Lowest'}: ${say(ranked.at(-1))}.`;
}

function renderTiles(shown) {
  const results = overall(shown, 'Result');
  const rate = k => results ? `${Math.round(100 * (results.parts[k] || 0) / results.total)}%` : '–';
  const average = metric => {
    const v = overall(shown, metric)?.value;
    return v == null ? '–' : format(v, metric);
  };
  const source = field => {
    const count = shown.filter(g => g[field] != null).length;
    return count ? `from ${count} ${count === 1 ? 'game' : 'games'}` : 'needs analysed games';
  };
  $('tiles').replaceChildren(...[
    ['Games', shown.length],
    ['Win rate', rate('win'), results ? `${rate('draw')} draw, ${rate('loss')} loss` : ''],
    ['Accuracy', average('Accuracy'), source('accuracy')],
    ['Blunders per game', average('Blunders per game'), source('blunders')],
  ].map(([name, value, hint]) => {
    const tile = node('div', 'card tile');
    tile.append(node('span', 'muted', name), node('strong', '', value), node('small', 'muted', hint));
    return tile;
  }));
}
let games = [];

const fill = (el, values, all, label = v => v) => {
  // these options only exist once games load, so the saved choice is applied here
  const keep = el.value || localStorage.getItem(el.id);
  el.replaceChildren(...(all ? [new Option(all, '')] : []), ...values.map(v => new Option(label(v), v)));
  if (values.includes(keep)) el.value = keep;
};

function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

const FILTERS = ['account', 'site', 'speed', 'color', 'period', 'rated'];
const isSet = id => id === 'rated' ? $(id).checked : !!$(id).value;

function render() {
  const since = $('period').value ? Date.now() - $('period').value * 864e5 : 0;
  const shown = games.filter(g => g.date >= since
    && (!$('account').value || g.account === $('account').value)
    && (!$('site').value || g.site === $('site').value)
    && (!$('speed').value || g.speed === $('speed').value)
    && (!$('color').value || g.color === $('color').value)
    && (!$('rated').checked || g.rated));
  visibleGames = shown;
  for (const id of FILTERS) $(id).classList.toggle('active', isSet(id));
  $('reset').hidden = !FILTERS.some(isSet);
  const total = shown.length === games.length ? games.length : `${shown.length} of ${games.length}`;
  $('summary').textContent = games.length ? `${total} ${games.length === 1 ? 'game' : 'games'}` : '';
  const tutor = tab === 'tutor';
  $('tutor').hidden = !tutor;
  $('overview').hidden = tutor;
  if (tutor) return renderTutor(shown);
  const metric = $('metric').value;
  const rows = aggregate(shown, $('dimension').value, metric);
  const max = Math.max(...rows.map(r => Math.abs(r.value || 0)), 0) || 1;
  const stack = STACKED[metric];
  const keys = stack ? [...new Set(rows.flatMap(r => Object.keys(r.parts)))].sort(stack.order) : [];
  const color = k => COLORS[k] || `hsl(${keys.indexOf(k) * 360 / keys.length} 45% 32%)`;
  const mean = stack || metric === 'Number of moves' ? null : overall(shown, metric)?.value;
  // bars show size only, so the line can't be compared with values of the other sign
  const marked = mean != null && rows.every(r => (r.value ?? 0) * mean >= 0);
  const empty = !rows.some(r => stack ? r.total : r.value != null);
  // only unordered lists, sorted by game count, are cut short
  const long = !empty && rows.length > LIMIT && ['Opening', 'Opening variation', 'Game ending'].includes($('dimension').value);
  const visible = empty ? [] : long && !showAll ? rows.slice(0, LIMIT) : rows;
  renderTiles(shown);
  $('headline').textContent = shown.length ? headline(rows, metric) : 'No games match these filters. Reset them to see your games.';
  $('more').hidden = !long;
  $('more').textContent = showAll ? 'Show fewer' : `Show all ${rows.length}`;
  $('note').textContent = [
    visible.length ? 'Select a row to see its games.' : '',
    mean == null ? '' : `${marked ? 'The white line marks your' : 'Your'} average: ${format(mean, metric)}.`,
    visible.some(r => r.games < 5) ? 'Faded rows have under 5 games.' : '',
  ].join(' ').trim();
  for (const button of $('presets').children) {
    const [, m, d] = PRESETS[button.dataset.index];
    button.setAttribute('aria-pressed', m === metric && d === $('dimension').value);
  }
  $('legend').replaceChildren(...keys.map(k => {
    const item = node('span', '', k);
    const dot = node('i', '');
    dot.style.background = color(k);
    item.prepend(dot);
    return item;
  }));
  $('chart').replaceChildren(...visible.map(r => {
    const bar = node('div', 'bar');
    const figure = node('span', 'figure');
    if (!stack) {
      const fillBar = node('i', r.value < 0 ? 'value negative' : 'value');
      fillBar.style.width = `${100 * Math.abs(r.value || 0) / max}%`;
      bar.append(fillBar);
      if (marked) {
        const mark = node('b', '');
        mark.style.left = `${Math.min(100, 100 * Math.abs(mean) / max)}%`;
        bar.append(mark);
      }
      figure.textContent = r.value == null ? 'no data' : format(r.value, metric);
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
    const row = node('div', r.games < 5 ? 'row few' : 'row');
    row.append(node('span', 'label', keyLabel(r.key)), bar, figure);
    row.tabIndex = 0;
    // bar segments are told apart by colour alone, so name them for screen readers
    if (stack && r.total) row.setAttribute('aria-label', `${keyLabel(r.key)}: ${keys.filter(k => r.parts[k]).map(k => `${k} ${Math.round(100 * r.parts[k] / r.total)}%`).join(', ')}, ${r.games} ${r.games === 1 ? 'game' : 'games'}`);
    row.setAttribute('role', 'button');
    row.setAttribute('aria-expanded', 'false');
    const toggle = () => {
      const open = row.nextElementSibling?.className === 'games';
      if (open) row.nextElementSibling.remove();
      else row.after(gameList(r.list));
      row.setAttribute('aria-expanded', String(!open));
    };
    row.onclick = toggle;
    row.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggle();
    };
    return row;
  }));
  if (shown.length && empty) {
    const hint = shown.some(g => g.evals) ? '' : window.__TAURI__ ? ' Press Analyse with Stockfish to add more data.' : ' Some metrics need analysed games.';
    $('chart').append(node('p', 'muted', `No data to show for this choice.${hint}`));
  }
}

const gameUrl = g => g.site === 'Lichess' ? `https://lichess.org/${g.id.slice(3)}${g.color === 'black' ? '/black' : ''}` : g.url;

function gameList(list) {
  const box = node('div', 'games');
  const newest = [...list].sort((a, b) => b.date - a.date);
  for (const g of newest.slice(0, 50)) {
    const url = gameUrl(g);
    const item = node(url ? 'a' : 'div', 'game');
    if (url) {
      item.href = url;
      item.target = '_blank';
      item.rel = 'noopener';
      item.onclick = e => {
        if (!window.__TAURI__) return;
        e.preventDefault();
        window.__TAURI__.core.invoke('plugin:opener|open_url', { url }).catch(err => { setStatus(String(err), true); });
      };
    }
    item.append(
      node('span', `tag ${g.result}`, g.result),
      node('span', '', g.opening),
      node('span', 'muted meta', [g.speed, g.color, g.oppRating && `vs ${g.oppRating}`, new Date(g.date).toLocaleDateString()].filter(Boolean).join(' · ')),
    );
    box.append(item);
  }
  if (newest.length > 50) box.append(node('p', 'muted', `Showing the newest 50 of ${newest.length}.`));
  return box;
}

const accountName = key => {
  const [source, user] = key.split(':');
  return `${user} (${source === 'lichess' ? 'Lichess' : 'Chess.com'})`;
};

async function refresh() {
  const [accounts, lists] = await Promise.all([store.keys(), store.loadAll()]);
  // earlier versions saved aborted games as draws
  // both reads come back in key order
  games = lists.flatMap((list, i) => list.map(g => ({ ...g, account: accounts[i] }))).filter(g => g.end !== 'aborted')
    // saved Chess.com games may still use its name for correspondence
    .map(g => g.speed === 'daily' ? { ...g, speed: 'correspondence' } : g);
  // a username with no games can still have a saved entry
  const played = accounts.filter((_, i) => lists[i].length);
  $('clear').hidden = !games.length;
  fill($('account'), played, 'All accounts', accountName);
  $('account').hidden = played.length < 2;
  fill($('speed'), [...new Set(games.map(g => g.speed))], 'All speeds', capital);
  $('report').hidden = !games.length;
  $('empty').hidden = !!games.length;
  // the empty state points at the import form, so it has to be visible
  if (!games.length) $('games').open = true;
  render();
}

async function importFrom(source, user) {
  const key = `${source}:${user.toLowerCase()}`;
  const stored = await store.load(key);
  const saved = stored || [];
  const known = new Map(saved.map(g => [g.id, g]));
  // games saved by an older version trigger one full re-import
  const stale = [...known.values()].some(g => g.variant == null || g.site === 'Chess.com' && g.url == null || g.oppClocks === undefined);
  const since = stale ? 0 : saved.resume ?? [...known.values()].reduce((m, g) => Math.max(m, g.date), 0);
  let count = 0, skipped = 0, last = since, ongoing;
  // IndexedDB keeps extra properties on arrays
  const keep = resume => store.save(key, Object.assign([...known.values()], { resume }));
  try {
    await sources[source](user, since, g => {
      last = g.date;
      g.evals ??= known.get(g.id)?.evals ?? null;
      try { known.set(g.id, derive(g)); } catch { skipped++; return; }
      if (++count % 100 === 0) setStatus(`${NAMES[source]}: ${count} games so far`);
    }, date => { ongoing ??= date; });
  } catch (e) {
    // games arrive oldest first, so the next import resumes where this one stopped
    if (known.size) await keep(ongoing ?? last);
    throw e;
  }
  // anything not sent again must not force another full import
  for (const g of known.values()) {
    g.variant ??= 'Standard';
    if (g.oppClocks === undefined) g.oppClocks = null;
    if (g.site === 'Chess.com') g.url ??= '';
  }
  // Lichess filters by start time, so go back to the oldest unfinished game
  await keep(ongoing);
  // don't let the account filter hide a newly added account
  if (!stored?.length && known.size) {
    $('account').value = '';
    localStorage.setItem('account', '');
  }
  return skipped;
}

// all three write to the store, so they can't overlap
const setBusy = busy => {
  for (const id of ['go', 'analyse', 'clear']) $(id).disabled = busy;
};

$('import').onsubmit = async e => {
  e.preventDefault();
  if (!$('lichess').value.trim() && !$('chesscom').value.trim()) {
    setStatus('Enter a Lichess or Chess.com username, then press Import', true);
    $('lichess').focus?.();
    return;
  }
  setBusy(true);
  $('go').textContent = 'Importing…';
  // no value makes the bar indeterminate, as the game total is unknown
  $('progress').removeAttribute('value');
  $('progress').hidden = false;
  const errors = [];
  for (const source of ['lichess', 'chesscom']) {
    const user = $(source).value.trim();
    if (!user) continue;
    setStatus(`Importing from ${NAMES[source]}…`);
    try {
      const skipped = await importFrom(source, user);
      if (skipped) errors.push(`${NAMES[source]}: skipped ${skipped} unreadable ${skipped === 1 ? 'game' : 'games'}`);
    } catch (err) { errors.push(`${NAMES[source]}: ${err.message}`); }
  }
  try { await refresh(); } catch (err) { errors.push(err.message); }
  setStatus(errors.join('; ') || 'Import finished', errors.length > 0);
  $('go').textContent = 'Import';
  $('progress').hidden = true;
  setBusy(false);
};

$('export').onclick = async () => {
  const filters = {
    account: $('account').value || 'all',
    site: $('site').value || 'all',
    speed: $('speed').value || 'all',
    color: $('color').value || 'all',
    days: $('period').value || 'all',
    ratedOnly: $('rated').checked,
  };
  const data = JSON.stringify(results(visibleGames, $('metric').value, $('dimension').value, filters), null, 2);
  try {
    if (window.__TAURI__) {
      setStatus(`Saved to ${await window.__TAURI__.core.invoke('save_export', { data })}`);
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      link.download = 'chess-insights.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
  } catch (err) {
    setStatus(`Export failed: ${err.message || err}`, true);
  }
};

let stop = false;
$('stop').onclick = () => {
  stop = true;
  $('stop').disabled = true;
  setStatus('Pausing after the current games…');
};
$('analyse').onclick = async () => {
  stop = false;
  $('stop').disabled = false;
  $('stop').hidden = false;
  setBusy(true);
  try {
    const lists = new Map();
    for (const key of await store.keys()) lists.set(key, await store.load(key));
    const shown = new Set(visibleGames.map(g => `${g.account} ${g.id}`));
    // the limit counts analysed games too, so repeat runs never drift into old ones
    const todo = [...lists]
      .flatMap(([key, list]) => list.map((g, i) => ({ key, i, g })))
      .filter(({ key, g }) => shown.has(`${key} ${g.id}`) && g.sans && (g.variant ?? 'Standard') === 'Standard')
      .sort((a, b) => b.g.date - a.g.date)
      .slice(0, +$('depth').value)
      .filter(({ g }) => !g.evals);
    const unsaved = new Set();
    const flush = async () => {
      for (const key of unsaved) await store.save(key, lists.get(key));
      unsaved.clear();
    };
    let next = 0, done = 0, saving = Promise.resolve();
    const started = Date.now();
    const progress = () => {
      $('progress').hidden = !todo.length;
      $('progress').max = todo.length;
      $('progress').value = done;
      const left = done ? Math.ceil((Date.now() - started) / done * (todo.length - done) / 60000) : 0;
      if (!stop) setStatus(`Analysed ${done} of ${todo.length}${left ? `, about ${left} min left` : ''}`);
    };
    const worker = async () => {
      while (!stop && next < todo.length) {
        const { key, i, g } = todo[next++];
        const fens = positions(g.sans).map(m => m.after);
        const evals = await window.__TAURI__.core.invoke('evaluate', { fens, nodes: 10000 });
        lists.get(key)[i] = derive({ ...g, evals });
        unsaved.add(key);
        if (++done % 10 === 0) saving = saving.then(flush);
        progress();
      }
    };
    progress();
    // one single-threaded engine per CPU thread
    const workers = Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2));
    // let every engine finish before saving, even if one fails
    let failure;
    const run = () => worker().catch(e => { stop = true; failure ??= e; });
    await Promise.all(Array.from({ length: workers }, run));
    await saving;
    await flush();
    if (failure) throw failure;
    const finished = todo.length ? 'Analysis finished' : 'Nothing new to analyse for these filters';
    setStatus(stop ? 'Analysis paused. Press Analyse with Stockfish to continue.' : finished);
  } catch (e) {
    setStatus(String(e), true);
  }
  await refresh().catch(e => { setStatus(String(e), true); });
  $('stop').hidden = true;
  $('progress').hidden = true;
  setBusy(false);
};

let armed = false, doomed = '';
const WARNING = 'This cannot be undone. Click elsewhere or press Escape to cancel.';
const disarm = () => {
  armed = false;
  $('clear').textContent = 'Clear games';
  if ($('status').textContent === WARNING) setStatus('');
};
// no timeout, so there is time to read the prompt
document.onclick = e => { if (armed && e.target !== $('clear')) disarm(); };
document.onkeydown = e => { if (armed && e.key === 'Escape') disarm(); };

$('clear').onclick = async e => {
  // a double-click must not confirm its own prompt
  if (e?.detail > 1) return;
  // two clicks, as confirm() is unreliable in webviews
  if (!armed || doomed !== $('account').value) {
    doomed = $('account').value;
    armed = true;
    const count = games.filter(g => !doomed || g.account === doomed).length;
    const what = `${count} ${count === 1 ? 'game' : 'games'}`;
    $('clear').textContent = `Confirm: delete ${doomed ? `${what} of ${accountName(doomed)}` : `all ${what}`}`;
    setStatus(WARNING);
    return;
  }
  disarm();
  try {
    await (doomed ? store.remove(doomed) : store.clear());
    await refresh();
    localStorage.setItem('account', $('account').value);
    setStatus(doomed ? `Deleted ${accountName(doomed)}` : 'Games cleared');
  } catch (e) {
    setStatus(`Could not clear games: ${e?.message ?? e}`, true);
  }
};

function fillGroups(el, names, groups) {
  const listed = Object.values(groups).flat();
  const all = { ...groups, Other: names.filter(n => !listed.includes(n)) };
  el.replaceChildren(...Object.entries(all).filter(([, list]) => list.length).map(([label, list]) => {
    const group = document.createElement('optgroup');
    group.label = label;
    group.append(...list.map(name => new Option(name)));
    return group;
  }));
}

fillGroups($('metric'), Object.keys(METRICS), {
  Results: ['Result', 'Termination', 'Performance', 'Rating change', 'Opponent rating'],
  Quality: ['Accuracy', 'Centipawn loss', 'CPL buckets', 'Blunders per game', 'Tactical awareness %', 'Luck %'],
  Time: ['Seconds per move', 'Clock left %', 'Time variance'],
  Moves: ['Moves per game', 'Number of moves', 'Piece moved', 'Material imbalance'],
});
fillGroups($('dimension'), Object.keys(DIMENSIONS), {
  Game: ['Time control', 'Color', 'Result', 'Game ending', 'Game length', 'Rated', 'Variant', 'Site', 'Game source', 'Opponent strength'],
  Opening: ['Opening', 'Opening variation', 'My castling', 'Opponent castling', 'Queen trade'],
  Date: ['Weekday', 'Hour', 'Month'],
  Move: ['Game phase', 'Piece moved', 'Material imbalance', 'Evaluation', 'Win chance range', 'CPL range', 'Accuracy range'],
  Time: ['Move time', 'Time pressure', 'Time variance'],
});
$('presets').append(...PRESETS.map(([name, metric, dimension], i) => {
  const button = node('button', '', name);
  button.type = 'button';
  button.dataset.index = i;
  button.onclick = () => {
    for (const [id, value] of [['metric', metric], ['dimension', dimension]]) {
      $(id).value = value;
      localStorage.setItem(id, value);
    }
    showAll = false;
    render();
  };
  return button;
}));
for (const button of $('tabs').children) {
  button.onclick = () => {
    tab = button.dataset.tab;
    for (const other of $('tabs').children) {
      other.setAttribute('aria-selected', other === button);
      other.tabIndex = other === button ? 0 : -1;
    }
    render();
  };
}
// arrows only move focus, since building the tutor can be slow
$('tabs').onkeydown = e => {
  const all = [...$('tabs').children];
  const at = all.indexOf(e.target);
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  all.at(to % all.length).focus();
};
$('reset').onclick = () => {
  for (const id of FILTERS) {
    if (id === 'rated') $(id).checked = false;
    else $(id).value = '';
    localStorage.setItem(id, id === 'rated' ? 'false' : '');
  }
  render();
};
$('more').onclick = () => { showAll = !showAll; render(); };
$('filters').onchange = () => { showAll = false; render(); };
$('metric').onchange = $('dimension').onchange = $('filters').onchange;
// Stockfish is only available in the desktop app
$('analyse').hidden = $('depth').hidden = $('divider').hidden = !window.__TAURI__;
for (const id of SAVED) {
  const value = localStorage.getItem(id);
  const prop = id === 'rated' ? 'checked' : 'value';
  if (value) $(id)[prop] = prop === 'checked' ? value === 'true' : value;
  $(id).addEventListener('change', () => localStorage.setItem(id, $(id)[prop]));
}
refresh().then(() => { $('games').open = !games.length; }).catch(e => { setStatus(e.message, true); });
