'use strict';
/* ---------- Small helpers ---------- */
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const today = () => iso(new Date());
const add = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const gap = (a, b) => Math.round((day(b) - day(a)) / 864e5);
const fmt = (s, o = { day: 'numeric', month: 'short' }) => day(s).toLocaleDateString('en-GB', o);
const long = s => fmt(s, { weekday: 'long', day: 'numeric', month: 'long' });
const near = s => { const n = gap(today(), s); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 && n < 7 ? fmt(s, { weekday: 'long' }) : fmt(s, day(s).getFullYear() === new Date().getFullYear() ? undefined : { day: 'numeric', month: 'short', year: 'numeric' }); };
const pl = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const pct = x => Math.round(x * 100);
const num = x => +(+x).toFixed(2);
const clamp = x => Math.max(0, Math.min(1, x || 0));
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const validDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '') && iso(day(s)) === s;
const local = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WEEK = [1, 2, 3, 4, 5, 6, 0];
const MOODS = ['Rough', 'Low', 'Okay', 'Good', 'Great'];
const KINDS = ['Note', 'Idea', 'Link', 'File', 'Person', 'Book'];
const BAT = 'M100 30L103 31L107 19L110 36C116 40 125 40 130 36C134 32 135 27 134 19C158 25 183 36 198 53C180 50 165 53 156 64C147 57 137 59 130 71C119 65 107 71 100 91C93 71 81 65 70 71C63 59 53 57 44 64C35 53 20 50 2 53C17 36 42 25 66 19C65 27 66 32 70 36C75 40 84 40 90 36L93 19L97 31Z';

/* ---------- Data ---------- */
const BLANK = () => ({ version: 1, name: '', setup: false, reportTime: '21:00', habits: [], log: {}, tasks: [], goals: [], journal: {}, vault: [], trackers: [], readings: {}, focus: {}, collections: [], entries: [], vows: [], dreams: [], spends: [], spendTags: [], earnings: [], budget: null, earnTarget: {}, rain: true });
let S = BLANK(), rev = 0, dirty = false, saving = false, saveTimer = null, ready = false, memo = {};
let ui = { goal: 'active', tag: '', kind: '', q: '', edit: null, year: new Date().getFullYear() };

const WEB = !!$('meta[name=cave-web]');      // the copy GitHub hosts: no Mac server, everything kept in this browser
const api = (path, opt = {}) => fetch(path.slice(1), { ...opt, headers: { 'X-Cave': '1', ...opt.headers } });
function alertBar(msg) { $('#alert').hidden = !msg; $('#alert').textContent = msg || ''; }
function save() {
  memo = {}; dirty = true;
  local.set('cave-unsaved', { rev, data: S });      // safety net until the file is written
  clearTimeout(saveTimer); saveTimer = setTimeout(flush, 250);
}
async function flush() {
  if (saving || !dirty) return;
  saving = true; dirty = false;
  try {
    const r = await api('/api/state', { method: 'PUT', body: JSON.stringify({ rev, data: S }) });
    if (r.status === 409) { local.set('cave-unsaved', null); dirty = false; await pull(); toast('This page was out of date, so it was refreshed. Repeat your last change.'); }
    else if (!r.ok) throw new Error((await r.json()).error);
    else { rev = (await r.json()).rev; soonSync(); if (!dirty) local.set('cave-unsaved', null); else local.set('cave-unsaved', { rev, data: S }); }
    alertBar('');
  } catch (e) {
    dirty = true;
    alertBar(e instanceof TypeError ? WEB ? 'Not saving yet. Your changes are held here; keep this page open.' : 'Not saving: The Cave has stopped. Double-click “Open The Cave” to start it; your changes are held here until then.' : `Not saving: ${e.message}`);
    clearTimeout(saveTimer); saveTimer = setTimeout(flush, 3000);
  }
  saving = false;
  if (dirty) { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 1000); }
}
async function pull() {
  const r = await api('/api/state'), j = await r.json();
  if (!r.ok) throw new Error(j.error);
  rev = j.rev; S = Object.assign(BLANK(), j.data || {}); memo = {}; ready = true; render();
}
const commit = () => { save(); render(); };

/* ---------- What counts, and how much ---------- */
const byId = (list, id) => list.find(x => x.id === id);
const count = (h, d) => S.log[d]?.[h.id] || 0;
const frac = (h, d) => clamp(count(h, d) / h.target);
const planned = (h, d) => h.days.includes(day(d).getDay()) && d >= h.created && (!h.archived || d < h.archived);
const isDue = (h, d) => planned(h, d) || count(h, d) > 0;
const live = () => S.habits.filter(h => !h.archived);
function taskDay() {
  if (memo.tasks) return memo.tasks;
  const m = {}, t = today();
  for (const k of S.tasks) { const d = k.done ? k.doneOn : k.due && (k.due < t ? t : k.due); if (d) (m[d] ||= []).push(k); }
  return memo.tasks = m;
}
function stats(d) {
  memo.days ||= {};
  if (memo.days[d]) return memo.days[d];
  const habits = S.habits.filter(h => isDue(h, d)), tasks = taskDay()[d] || [];
  const total = habits.length + tasks.length;
  const pts = habits.reduce((a, h) => a + frac(h, d), 0) + tasks.filter(t => t.done).length;
  const done = habits.filter(h => frac(h, d) === 1).length + tasks.filter(t => t.done).length;
  return memo.days[d] = { habits, tasks, total, done, left: total - done, score: d > today() || !total ? null : pts / total };
}
const firstDay = h => Object.keys(S.log).filter(d => S.log[d][h.id]).reduce((a, d) => d < a ? d : a, h.created);
function streak(h) {
  memo.streaks ||= {};
  if (memo.streaks[h.id]) return memo.streaks[h.id];
  let run = 0, best = 0, last = null; const t = today();
  for (let d = firstDay(h); d <= t; d = add(d, 1)) {
    if (!isDue(h, d)) continue;
    if (frac(h, d) === 1) best = Math.max(best, ++run);
    else if (d < t) run = 0;
    if (d < t) last = frac(h, d) === 1;
  }
  return memo.streaks[h.id] = { now: run, best, missedLast: last === false };
}
const rate = (h, n, end = today()) => { let due = 0, got = 0; for (let i = 0; i < n; i++) { const d = add(end, -i); if (!isDue(h, d) || (d === today() && frac(h, d) < 1)) continue; due++; got += frac(h, d); } return due ? got / due : null; };
const progress = g => g.type === 'number' ? (g.target === g.start ? 0 : clamp((g.current - g.start) / (g.target - g.start))) : g.steps.length ? g.steps.filter(s => s.done).length / g.steps.length : 0;
function pace(g) {
  const p = progress(g), left = g.deadline ? gap(today(), g.deadline) : null;
  if (g.achieved) return { text: `Achieved ${near(g.achieved).toLowerCase() === 'today' ? 'today' : fmt(g.achieved)}` };
  if (p >= 1) return { text: 'All done. Mark it achieved.' };
  if (left == null) return { text: 'No deadline' };
  if (left < 0) return { text: `${pl(-left, 'day')} past the deadline`, bad: true };
  const span = Math.max(1, gap(g.created, g.deadline)), expected = gap(g.created, today()) / span;
  const when = left === 0 ? 'due today' : `${pl(left, 'day')} left`;
  return p < expected - .1 ? { text: `Behind pace, ${when}`, bad: true } : { text: `${p > expected + .1 ? 'Ahead of pace' : 'On track'}, ${when}` };
}
const nextStep = g => g.steps.find(s => !s.done);
function goalHint(g) {
  if (g.type === 'steps') { const n = nextStep(g); return n ? `Next: ${n.text}` : g.steps.length ? '' : 'Break it into steps to get moving.'; }
  const left = Math.abs(g.target - g.current), weeks = g.deadline ? gap(today(), g.deadline) / 7 : 0;
  const base = `${num(g.current)} of ${num(g.target)} ${g.unit || ''}`.trim();
  return weeks >= 1 && progress(g) < 1 ? `${base}. About ${num((left / weeks).toFixed(1))} ${g.unit || ''} a week gets you there.` : base;
}
const activeGoals = () => S.goals.filter(g => !g.achieved);
const focusOn = d => S.focus[d] || 0;
const mins = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m} min`;

/* Collections: anything you keep a list of */
const TEMPLATES = [['Movies', 'film', ['To watch', 'Watching', 'Watched']], ['TV shows', 'tv', ['To watch', 'Watching', 'Watched']], ['Games', 'game', ['To play', 'Playing', 'Played']], ['Books', 'book', ['To read', 'Reading', 'Read']], ['Recipes', 'food', ['To try', 'Made']], ['Places', 'place', ['To visit', 'Visited']]];
const inCol = id => S.entries.filter(e => e.col === id);
const setStage = (e, c, n) => { const last = c.stages.length - 1; if (n === last && e.stage !== last) e.doneOn = today(); if (n !== last) e.doneOn = null; e.stage = n; };

/* Vows: a run of days without slipping. It counts itself; only a slip needs a click */
const kept = v => Math.max(0, gap(v.start, today()));
const bestRun = v => Math.max(kept(v), ...v.slips.map(x => x.kept), 0);
const freeDay = (v, d) => v.free != null && day(d).getDay() === v.free;
const vowText = v => kept(v) >= v.days ? `${v.days} days kept` : `Day ${kept(v) + 1} of ${v.days}`;
const vowStrip = v => `<div class="vow" style="--n:${Math.min(v.days, 30)}" role="img" aria-label="${vowText(v)}">${[...Array(v.days)].map((_, i) => { const d = add(v.start, i), k = kept(v); return `<i class="${i < k ? 'on' : i === k ? 'now' : ''} ${freeDay(v, d) ? 'free' : ''}" data-tip="Day ${i + 1}, ${near(d).toLowerCase() === 'today' ? 'today' : fmt(d)}${freeDay(v, d) ? ', free day' : ''}"></i>`; }).join('')}</div>`;

/* Dreams */
const PRIO = ['Vital', 'High', 'Medium', 'Low'], DSTAGE = ['Planned', 'Saving', 'Achieved'];
const site = u => { const x = safeUrl(u); return x && new URL(x).hostname.replace(/^www\./, ''); };
const setDream = (x, n) => { if (n === 2 && x.stage !== 2) x.doneOn = today(); if (n !== 2) x.doneOn = null; x.stage = n; };

/* Money */
const CATS = ['Food', 'Eating out', 'Groceries', 'Shopping', 'Home', 'Fuel', 'Learning', 'EMI', 'Business', 'Personal', 'Other'];
const cash = n => '₹' + Math.round(n).toLocaleString('en-IN');
const sum = (list, start) => list.filter(x => x.d.startsWith(start)).reduce((a, x) => a + x.amt, 0);
const tagsOf = x => x.tags || [];
const addTags = f => { const all = [...f.getAll('tag'), ...(f.get('newtag') || '').split(',')].map(t => t.trim().replace(/^#/, '')).filter(Boolean).map(t => S.spendTags.find(k => k.toLowerCase() === t.toLowerCase()) || t); const out = [...new Set(all)]; out.forEach(t => { if (!S.spendTags.includes(t)) S.spendTags.push(t); }); return out; };
const tagPick = on => `<div class="chips">${S.spendTags.map(t => `<label class="chip"><input type="checkbox" name="tag" value="${esc(t)}" ${on.includes(t) ? 'checked' : ''}>${esc(t)}</label>`).join('')}<input name="newtag" class="newtag" aria-label="New tag" placeholder="${S.spendTags.length ? 'New tag' : 'Create a tag, like Trip'}" autocomplete="off"></div>`;
const shotPick = label => `<label class="shot" data-shot><span>${label}</span><input name="shots" type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp"></label>`;
const cats = () => [...new Set([...CATS, ...S.spends.map(x => x.cat)])];

/* Points and rank: worked out from what is already recorded, so undoing something undoes its points */
const RANKS = [[1, 'Recruit'], [3, 'Vigilante'], [6, 'Detective'], [10, 'Guardian'], [15, 'Dark Knight'], [25, 'Legend']];
function points(d) {
  const on = x => x && (!d || x === d); let n = 0;
  for (const k of S.tasks) if (k.done && on(k.doneOn)) n += k.star ? 15 : 10;
  for (const g of S.goals) { for (const x of g.steps) if (x.done && on(x.doneOn) && !S.tasks.some(k => k.stepId === x.id && k.done)) n += 10; if (on(g.achieved)) n += 100; }
  for (const x of S.dreams) if (on(x.doneOn)) n += 100;
  for (const q of d ? [d] : Object.keys(S.log)) for (const h of S.habits) if (S.log[q]?.[h.id] && frac(h, q) === 1) n += 5;
  for (const q of d ? [d] : Object.keys(S.journal)) if (S.journal[q]?.closed) n += 10;
  for (const q of d ? [d] : Object.keys(S.focus)) n += Math.floor(focusOn(q) / 5);
  return n;
}
function rank() {
  if (memo.rank) return memo.rank;
  const p = points(); let lv = 1; while (25 * lv * (lv + 1) <= p) lv++;      // level 2 at 50, 3 at 150, 4 at 300...
  const lo = 25 * lv * (lv - 1), hi = 25 * lv * (lv + 1);
  return memo.rank = { p, lv, name: RANKS.filter(x => x[0] <= lv).pop()[1], left: hi - p, f: (p - lo) / (hi - lo) };
}

/* Things that need a nudge, most useful first */
function nudges() {
  const out = [], t = today(), late = new Date().getHours() >= 17;
  for (const h of live()) {
    if (!isDue(h, t) || frac(h, t) === 1) continue;
    const s = streak(h);
    if (s.missedLast) out.push([`${h.name} slipped last time. Do it today so one miss stays one miss.`, '#habits']);
    else if (late && s.now >= 3) out.push([`Your ${s.now}-day ${h.name} streak ends tonight unless you do it.`, '#habits']);
  }
  for (const g of activeGoals()) {
    const p = pace(g);
    if (p.bad) out.push([`${g.title}: ${p.text.toLowerCase()}. ${g.type === 'steps' && nextStep(g) ? goalHint(g) : ''}`, '#goals']);
    else if (g.type === 'steps' && !g.steps.length) out.push([`${g.title} has no steps yet. Add the first one.`, '#goals']);
  }
  const old = S.tasks.filter(k => !k.done && k.due && gap(k.due, t) >= 3).length;
  if (old) out.push([`${pl(old, 'task')} ${old === 1 ? 'has' : 'have'} been carried over for 3 days or more. Do, move or drop ${old === 1 ? 'it' : 'them'}.`, '#tasks']);
  return out.slice(0, 3);
}

/* ---------- Pieces ---------- */
const ICON = {
  today: '<path d="M3 21V9l5-3v15M8 21V4l8-2v19M16 21V9l5 2v10M2 21h20"/>', tasks: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 12l3 3 5-6"/>',
  habits: '<path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/>', goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  journal: '<path d="M20 14.5A8.5 8.5 0 1 1 9.500 4 7 7 0 0 0 20 14.500z"/>', vault: '<rect x="3" y="3" width="18" height="17" rx="2"/><circle cx="12" cy="11.500" r="4"/><path d="M12 7.500v-1M12 16.500v-1M16 11.500h1M7 11.500h1M6 20v2M18 20v2"/>',
  progress: '<path d="M4 20V11M10 20V4M16 20v-7M22 20H2"/>', settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  film: '<rect x="3" y="4" width="18" height="16"/><path d="M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5"/>', tv: '<rect x="3" y="7" width="18" height="13"/><path d="M8 2l4 5 4-5"/>', game: '<path d="M7 7h10l4 11h-4l-3-4h-4l-3 4H3z"/><path d="M8 9v3M6.500 10.500h3M16 10.500h.01"/>', book: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14"/>', food: '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-7M17 14c-3-3-3-8 0-11 3 3 3 8 0 11z"/>', place: '<path d="M12 21c5-6 7-9 7-12a7 7 0 0 0-14 0c0 3 2 6 7 12z"/><circle cx="12" cy="9" r="2.500"/>', box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/>',
  dreams: '<path d="M12 3l2.700 6 6.300.6-4.800 4.300 1.400 6.300L12 17l-5.600 3.200 1.400-6.300L3 9.600 9.300 9z"/>', money: '<path d="M7 4h11M7 9h11M7 4h3c6 0 6 9 0 9H7l8 8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>', add: '<path d="M12 5v14M5 12h14"/>'
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const PAGES = { today: 'Today', tasks: 'Tasks', habits: 'Habits', goals: 'Goals', dreams: 'Dreams', journal: 'Journal', money: 'Money', vault: 'Vault', progress: 'Progress' };
const lamp = f => `<span class="pane ${f >= 1 ? 'on' : f > 0 ? 'part' : ''}" style="--f:${pct(f)}%"></span>`;
const go = (act, id, label, cls = 'btn', extra = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}" ${extra}>${label}</button>`;

function nav(page) {
  const cur = k => k === page ? 'aria-current="page"' : '';
  $('#nav').innerHTML = `<a class="brand" href="#today" aria-label="The Cave"><svg viewBox="0 14 200 80" aria-hidden="true"><path d="${BAT}"/></svg><span>The Cave</span></a>` +
    Object.entries(PAGES).map(([k, v]) => `<a class="item" href="#${k}" ${cur(k)}>${icon(k)}${v}</a>`).join('') +
    `<div class="tools"><button class="item" data-act="capture" aria-label="Add something" data-tip="Add (N)">${icon('add')}</button><button class="item" data-act="search" aria-label="Search" data-tip="Search (/)">${icon('search')}</button><a class="item icon" href="#settings" aria-label="Settings" data-tip="Settings" ${cur('settings')}>${icon('settings')}</a></div>`;
}
const mobTools = `<div class="mobtools"><button class="btn" data-act="capture">Add</button><button class="btn" data-act="search">Search</button><a class="btn onlysmall" href="#progress">Progress</a><a class="btn" href="#settings">Settings</a></div>`;

/* The dial: one segment per task or habit, a 24-hour ring outside it, and a bat that powers up as the day fills */
const polar = (r, a) => { const t = (a - 90) * Math.PI / 180; return `${(300 + r * Math.cos(t)).toFixed(2)} ${(300 + r * Math.sin(t)).toFixed(2)}`; };
const arc = (r, a, b) => `M${polar(r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${polar(r, b)}`;
function dial(d, big, small) {
  const s = stats(d), items = [...s.tasks.map(k => ['task', k.id, k.text, k.done ? 1 : 0]), ...s.habits.map(h => ['habit', h.id, h.name, frac(h, d)])], n = items.length, step = 360 / (n || 1), pad = n > 1 ? Math.min(1.6, step * .15) : 0;
  let ticks = ''; for (let i = 0; i < 96; i++) { const near = (i + 1) % 12; if (near > 2) ticks += `<path d="M${polar(i % 4 ? 250 : 246, i * 3.75)}L${polar(256, i * 3.75)}" stroke="${i % 4 ? '#2a6172' : '#6fb4c6'}" stroke-width="${i % 4 ? 1 : 1.4}"/>`; else if (near === 1) { const [x, y] = polar(251, i * 3.75).split(' '); ticks += `<text class="hr" x="${x}" y="${+y + 5}" text-anchor="middle" fill="${i % 24 ? '#7fa9b7' : '#dcf6fd'}" font-size="14">${String(i / 4).padStart(2, '0')}</text>`; } }
  const now = new Date(), a = (now.getHours() * 60 + now.getMinutes()) / 4;
  const segs = n ? items.map(([act, id, name, f], i) => { const x = i * step + pad, y = (i + 1) * step - pad - (n === 1 ? .01 : 0); return `<g class="hot" data-act="${act}" data-id="${id}" data-day="${d}" data-tip="${esc(name)}${f > 0 && f < 1 ? `, ${pct(f)}%` : f ? ', done' : ''}"><path class="seg bg" d="${arc(214, x, y)}"/>${f ? `<path class="seg on" d="${arc(214, x, x + (y - x) * f)}"/>` : ''}</g>`; }).join('') : `<circle class="seg bg" cx="300" cy="300" r="214"/>`;
  const trail = [...Array(16)].map((_, i) => `<path d="${arc(190, i * 4, i * 4 + 4.1)}" opacity="${((i + 1) / 16) ** 2 * .9}"/>`).join('');
  return `<svg class="dial" viewBox="20 20 560 560" role="img" aria-label="${s.done} of ${s.total} done"><defs><radialGradient id="dg"><stop stop-color="#0b2029" stop-opacity=".25"/><stop offset=".8" stop-color="#061319" stop-opacity=".55"/><stop offset="1" stop-color="#030b0f" stop-opacity=".8"/></radialGradient><linearGradient id="bg" x2="0" y2="1"><stop style="stop-color:var(--b1)"/><stop offset="1" style="stop-color:var(--b2)"/></linearGradient><linearGradient id="tg" x2="0" y2="1"><stop offset=".35" stop-color="#fff"/><stop offset="1" stop-color="#b5dfeb"/></linearGradient></defs>
    <circle cx="300" cy="300" r="222" fill="url(#dg)"/><g fill="none" stroke="#5c94a4"><circle cx="300" cy="300" r="226" opacity=".45"/><circle cx="300" cy="300" r="202" opacity=".3"/><circle cx="300" cy="300" r="190" opacity=".18"/></g>
    <g class="ring">${ticks}${segs}</g><g class="sweep" fill="none" stroke="#9beeff" stroke-width="1.6">${trail}</g>
    ${d === today() ? `<g data-tip="It’s ${now.toTimeString().slice(0, 5)}"><path d="${arc(270, 0, Math.max(a, .5))}" fill="none" stroke="#5fe3ff" stroke-width="1.5" opacity=".5"/><circle class="now" cx="${polar(270, a).split(' ')[0]}" cy="${polar(270, a).split(' ')[1]}" r="4.5"/></g>` : ''}
    <path class="bat" d="${BAT}" fill="url(#bg)" transform="translate(180 146) scale(1.2)"/>
    <text class="big" x="300" y="360" text-anchor="middle" fill="url(#tg)">${big}</text><text x="300" y="397" text-anchor="middle" fill="#9dc4d0" font-size="18">${small}</text></svg>`;
}
/* The watch: hands and digits are set by setWatch, once a second on the second */
function watch() {
  const at = (r, a) => { const t = (a - 90) * Math.PI / 180; return `${(100 + r * Math.cos(t)).toFixed(2)} ${(120 + r * Math.sin(t)).toFixed(2)}`; };
  let marks = ''; for (let i = 0; i < 60; i++) { const h = i % 5 === 0; if (i === 15) continue; marks += `<path d="M${at(h ? i % 15 ? 58 : 54 : 65, i * 6)}L${at(68, i * 6)}" stroke="${h ? '#d8f7ff' : '#4f8c9c'}" stroke-width="${h ? i % 15 ? 3 : 4.5 : 1}"/>`; }
  return `<section class="p watch"><svg viewBox="8 0 192 240" aria-hidden="true"><defs><linearGradient id="ws" x2="1" y2="1"><stop stop-color="#c3dce4"/><stop offset=".28" stop-color="#4d6c77"/><stop offset=".55" stop-color="#1b2c33"/><stop offset=".8" stop-color="#5b7f8b"/><stop offset="1" stop-color="#1d3038"/></linearGradient><radialGradient id="wf" cx=".5" cy=".38"><stop stop-color="#12323d"/><stop offset="1" stop-color="#030b0f"/></radialGradient><linearGradient id="wt" x2="0" y2="1"><stop stop-color="#0a171c" stop-opacity="0"/><stop offset="1" stop-color="#14252c"/></linearGradient><linearGradient id="wb" x2="0" y2="1"><stop stop-color="#14252c"/><stop offset="1" stop-color="#0a171c" stop-opacity="0"/></linearGradient></defs>
    <path d="M70 0H130L136 48H64Z" fill="url(#wt)"/><path d="M64 192H136L130 240H70Z" fill="url(#wb)"/>
    <path d="M52 62L60 30H72L76 46H124L128 30H140L148 62V178L140 210H128L124 194H76L72 210H60L52 178Z" fill="url(#ws)"/><rect x="183" y="111" width="11" height="18" rx="2" fill="url(#ws)"/>
    <circle cx="100" cy="120" r="86" fill="url(#ws)"/><circle cx="100" cy="120" r="77" fill="#02080b"/><circle cx="100" cy="120" r="74" fill="url(#wf)" stroke="#5fe3ff" stroke-opacity=".35"/>${marks}
    <path d="${BAT}" fill="#7fdcf2" transform="translate(74 74) scale(.26)"/>
    <rect x="144" y="112" width="22" height="16" fill="#02080b" stroke="#6fb4c6"/><text class="wd" x="155" y="124.5" text-anchor="middle" fill="#fff" font-size="13"></text>
    <g class="wh"><path d="M96 130L97 82L100 76L103 82L104 130Z" fill="#e9fbff" stroke="#02080b"/></g><g class="wm"><path d="M97 134L98 62L100 57L102 62L103 134Z" fill="#e9fbff" stroke="#02080b"/></g><g class="wsec"><path d="M100 140V54" stroke="#ffc66b" stroke-width="1.6"/></g><circle cx="100" cy="120" r="4.5" fill="#ffc66b" stroke="#02080b"/></svg>
    <div><p class="time"></p><p class="muted date"></p></div></section>`;
}
function setWatch() {
  const w = $('.watch'); if (!w) return;
  const n = new Date(), h = n.getHours(), m = n.getMinutes(), s = n.getSeconds(), turn = (c, a) => $(c, w).setAttribute('transform', `rotate(${a} 100 120)`);
  turn('.wh', h % 12 * 30 + m / 2); turn('.wm', m * 6 + s / 10); turn('.wsec', s * 6);
  const put = (c, x) => { const e = $(c, w); if (e.textContent !== x) e.textContent = x; };
  put('.wd', String(n.getDate())); put('.time', n.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })); put('.date', long(iso(n)));
}
const KNIGHT = 'M0 33.5L13 37C17 27 21 15 23.5 3C27 20 28 38 28.5 52C30.5 66 29.5 82 24.5 96C23.5 104 26 110 34 115C47 122 66 124 83 131C101 139 109 154 115 175C124 207 132 252 137 304L-137 304C-132 252 -124 207 -115 175C-109 154 -101 139 -83 131C-66 124 -47 122 -34 115C-26 110 -23.5 104 -24.5 96C-29.5 82 -30.5 66 -28.5 52C-28 38 -27 20 -23.5 3C-21 15 -17 27 -13 37L0 33.5Z';
const knight = words => `<div class="knight"><svg viewBox="-190 -4 380 300" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><defs><clipPath id="kc"><path d="${KNIGHT}"/></clipPath><linearGradient id="kf" x2="0" y2="1"><stop offset=".3" stop-color="#010304"/><stop offset="1" stop-color="#05131a"/></linearGradient><linearGradient id="kr" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="215"><stop stop-color="#d8f7ff"/><stop offset=".5" stop-color="#7fdcf2" stop-opacity=".75"/><stop offset="1" stop-color="#5fe3ff" stop-opacity="0"/></linearGradient><filter id="kb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.6"/></filter><filter id="kh" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="11"/></filter></defs><path d="${KNIGHT}" fill="#8fc6d6" opacity=".2" filter="url(#kh)"/><path d="${KNIGHT}" fill="url(#kf)"/><g clip-path="url(#kc)" fill="none" stroke="url(#kr)"><g stroke="#3f7d90" stroke-width="3" opacity=".2" filter="url(#kb)"><path d="M-62 132C-74 200 -84 250 -92 304"/><path d="M62 132C74 200 84 250 92 304"/><path d="M-34 126C-40 200 -46 250 -50 304"/><path d="M34 126C40 200 46 250 50 304"/><path d="M-92 146C-102 200 -110 250 -116 304"/><path d="M92 146C102 200 110 250 116 304"/></g><path d="${KNIGHT}" stroke-width="6" opacity=".5" filter="url(#kb)"/><path d="${KNIGHT}" stroke-width="1.1" opacity=".8"/></g></svg>${words}</div>`;
const gauge = p => `<svg class="gauge" viewBox="0 0 104 104" role="img" aria-label="${pct(p)}%"><circle cx="52" cy="52" r="44" fill="none" stroke="#12323d" stroke-width="4"/><circle cx="52" cy="52" r="44" fill="none" stroke="#7fe6fb" stroke-width="4" stroke-dasharray="${(p * 276.46).toFixed(1)} 277" transform="rotate(-90 52 52)" style="filter:drop-shadow(0 0 4px #35d6ff)"/><text x="52" y="63">${pct(p)}%</text></svg>`;
/* The year: a column per week, a cell per day, brighter for better days */
function yearMap(year) {
  const t = today(), first = `${year}-01-01`, lead = (day(first).getDay() + 6) % 7, days = gap(first, `${year}-12-31`) + 1, cols = Math.ceil((lead + days) / 7), narrow = innerWidth <= 760, C = 20;
  const show = narrow ? 22 : cols, at = year === +t.slice(0, 4) ? Math.floor((lead + gap(first, t)) / 7) : 0, from = narrow ? Math.max(0, Math.min(cols - show, at - show + 3)) : 0;
  let out = '', lit = 0;
  for (let i = 0; i < days; i++) {
    const d = add(first, i), c = Math.floor((lead + i) / 7) - from, w = (lead + i) % 7, s = stats(d).score; if (s > 0) lit++;
    if (c < 0 || c >= show) continue;
    if (d.endsWith('-01')) out += `<text x="${36 + c * C}" y="12">${fmt(d, { month: 'short' })}</text>`;
    out += `<rect class="win" data-day="${d}" x="${36 + c * C}" y="${20 + w * C}" width="16" height="16" ${s > 0 ? `fill="#5fe3ff" fill-opacity="${(.18 + s * .82).toFixed(2)}"` : `fill="${d > t ? '#05181f' : '#0c2e39'}"`} ${d === t ? 'stroke="#fff" stroke-width="2"' : ''} data-tip="${fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ${s == null ? (d > t ? 'still to come' : 'nothing tracked') : pct(s) + '% done'}"/>`;
  }
  return `<svg class="map" viewBox="0 0 ${36 + show * C} 162" role="img" aria-label="${year}: ${pl(lit, 'day')} with something done"><text x="0" y="33">Mon</text><text x="0" y="73">Wed</text><text x="0" y="113">Fri</text>${out}</svg>`;
}

const taskRow = k => {
  const g = byId(S.goals, k.goalId), t = today(), late = !k.done && k.due && k.due < t;
  const meta = [late ? `Carried over from ${fmt(k.due)}` : k.done ? `Done ${near(k.doneOn).toLowerCase()}` : k.due && k.due !== t ? near(k.due) : '', g ? `For ${g.title}` : ''].filter(Boolean).join('. ');
  return `<li class="${k.done ? 'done' : ''}">${go('task', k.id, lamp(k.done ? 1 : 0), 'hit', `role="checkbox" aria-checked="${!!k.done}" aria-label="${esc(k.text)}"`)}
    <button class="t" data-act="editTask" data-id="${k.id}"><span>${esc(k.text)}</span>${meta ? `<small>${esc(meta)}</small>` : ''}</button>
    ${go('star', k.id, k.star ? '★' : '☆', 'star', `aria-pressed="${!!k.star}" aria-label="Priority"`)}</li>`;
};
const order = a => [...a].sort((x, y) => (!!x.done - !!y.done) || (!!y.star - !!x.star) || (x.due || '9').localeCompare(y.due || '9') || x.created - y.created);
const habitRow = h => {
  const t = today(), f = frac(h, t), c = count(h, t), s = streak(h);
  return `<li class="${f === 1 ? 'done' : ''}">${go('habit', h.id, lamp(f), 'hit', `data-day="${t}" aria-label="${esc(h.name)}, ${c} of ${h.target}"`)}
    <button class="t" data-act="habit" data-id="${h.id}" data-day="${t}"><span>${esc(h.name)}</span>${s.now > 1 ? `<small>${s.now} days in a row</small>` : ''}</button>
    ${h.target > 1 ? `<span class="count">${num(c)}/${h.target} ${esc(h.unit || '')}</span>` : ''}</li>`;
};
const moodPick = d => `<div class="moods" role="group" aria-label="Mood">${MOODS.map((m, i) => go('mood', i + 1, m, 'chip', `data-day="${d}" aria-pressed="${S.journal[d]?.mood === i + 1}"`)).join('')}</div>`;

/* ---------- Pages ---------- */
let lastP = 0;
const VIEW = {
  today() {
    const t = today(), s = stats(t), hr = new Date().getHours(), p = s.score || 0, y = add(t, -1), now = new Date().toTimeString().slice(0, 5);
    const hello = hr < 5 ? 'Still up' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const line = !s.total ? 'Add a task or a habit to power up your day.' : s.left === 0 ? 'Everything is done. The night is yours.' : `${pl(s.left, 'thing')} left before the night is yours.`;
    const closed = S.journal[t]?.closed, missed = !S.journal[y]?.closed && stats(y).total, n = nudges(), goals = activeGoals().slice(0, 4);
    return `<div>${mobTools}${!closed && now >= S.reportTime ? `<div class="p notice"><div><b>Your day is ready to review.</b> See what you did and set up tomorrow.</div><a class="btn go" href="#journal/${t}">Review today</a></div>` : missed && hr < 12 ? `<div class="p notice"><div><b>Yesterday isn’t closed yet.</b> Take a minute to look back.</div><a class="btn" href="#journal/${y}">Review yesterday</a></div>` : ''}
      <div class="console"><div class="stack"><section class="p"><h2>Today’s tasks</h2><form class="addbar" data-form="addTask" data-due="${t}"><input name="text" id="addTask" aria-label="New task" placeholder="What needs doing?" autocomplete="off"><button class="btn go">Add</button></form>
          ${s.tasks.length ? `<ul class="list">${order(s.tasks).map(taskRow).join('')}</ul>` : '<p class="empty">Pick the one thing that would make today count.</p>'}</section>
        ${n.length ? `<section class="p"><h2>Keep on track</h2><ul class="list">${n.map(([a, b]) => `<li><a class="t" href="${b}">${esc(a)}</a></li>`).join('')}</ul></section>` : ''}
        <section class="p"><h2>Focus timer</h2><div id="focus">${focusBox()}</div></section></div>
      <div class="hero ${p === 1 ? 'full' : ''}" style="--p:${lastP}" data-p="${p}">${dial(t, `${pct(p)}%`, s.total ? `${s.done} of ${s.total} done` : 'Nothing planned')}${knight(`<h1>${hello}${S.name ? `, ${esc(S.name)}` : ''}</h1><p>${line}</p><p class="rank"><a href="#progress">${rank().name}, level ${rank().lv}</a></p>`)}</div>
      <div class="stack">${watch()}<section class="p"><h2>Habits</h2>${s.habits.length ? `<ul class="list">${s.habits.map(habitRow).join('')}</ul>` : `<p class="empty">No habits due today.</p>${go('editHabit', '', 'Add a habit')}`}</section>
        ${S.vows.length ? `<section class="p"><h2>Vows</h2>${S.vows.map(v => `<a class="gl" href="#habits" style="display:block;color:inherit;text-decoration:none"><span class="row"><span class="t">${esc(v.name)}</span><span class="count">${vowText(v)}</span></span>${vowStrip(v)}</a>`).join('')}</section>` : ''}
        <section class="p"><h2>Goals</h2>${goals.length ? goals.map(g => `<a class="gl" href="#goals" style="display:block;color:inherit;text-decoration:none"><span class="row"><span class="t">${esc(g.title)}</span><span class="count">${pct(progress(g))}%</span></span><span class="bar"><i style="width:${pct(progress(g))}%"></i></span></a>`).join('') : `<p class="empty">Name something you want to be true by a certain date.</p>${go('editGoal', '', 'Set a goal')}`}</section>
        <section class="p"><h2>How’s today going?</h2>${moodPick(t)}</section></div></div>
      <section class="p gap"><h2>${t.slice(0, 4)}, day by day</h2>${yearMap(+t.slice(0, 4))}</section></div>`;
  },
  setup() {
    const ideas = ['Exercise', 'Read', 'Study', 'Drink water', 'Meditate', 'Sleep by 11', 'No junk food', 'Practise a skill'];
    return `<div class="boot-grid"><div class="hero setup-knight" style="--p:${lastP}" data-p="1">${dial(today(), 'Hello', 'Let’s set up your space')}${knight('')}</div>
      <form class="setup p" data-form="setup"><h1 style="margin-bottom:26px">Welcome to the Cave</h1><label class="f">What should I call you?<input name="name" autocomplete="off" maxlength="40"></label>
      <fieldset><legend>Which habits do you want to build? Two or three is a strong start.</legend><div class="chips">${ideas.map(i => `<label class="chip"><input type="checkbox" name="habit" value="${i}">${i}</label>`).join('')}</div></fieldset>
      <div class="two"><label class="f">One goal you’re working towards<input name="goal" placeholder="Run a half marathon" autocomplete="off"></label><label class="f">By when<input name="deadline" type="date" min="${today()}"></label></div>
      <div class="row"><button class="btn go">Open the Cave</button>${go('connect', '', 'I already have a Cave', 'btn quiet')}</div></form></div>`;
  },
  tasks() {
    const t = today(), open = S.tasks.filter(k => !k.done), sec = (h, a, e) => `<section class="p"><h2>${h}</h2>${a.length ? `<ul class="list">${order(a).map(taskRow).join('')}</ul>` : `<p class="empty">${e}</p>`}</section>`;
    const done = S.tasks.filter(k => k.done).sort((a, b) => b.doneOn.localeCompare(a.doneOn)).slice(0, 30);
    return page('Tasks', '', `<form class="addbar" data-form="addTask" style="margin-bottom:20px"><input name="text" id="addTask" aria-label="New task" placeholder="Add a task" autocomplete="off"><input name="due" type="date" aria-label="Due date" value="${t}" style="width:170px"><button class="btn go">Add</button></form>
      <div class="g3">${sec('Today', open.filter(k => k.due && k.due <= t), 'Clear for today.')}${sec('Coming up', open.filter(k => k.due > t), 'Nothing scheduled. Add a task with a later date.')}${sec('Someday', open.filter(k => !k.due), 'Tasks without a date wait here.')}</div>
      ${done.length ? `<section class="p gap"><h2>Recently done</h2><ul class="list">${done.map(taskRow).join('')}</ul></section>` : ''}`);
  },
  habits() {
    const t = today(), N = innerWidth <= 1180 ? 7 : 14, wk = [...Array(N)].map((_, i) => add(t, i - N + 1)), old = S.habits.filter(h => h.archived);
    return page('Habits', go('editHabit', '', 'Add a habit', 'btn go'), `<section class="p" style="--n:${N}">` + (live().length ? `<div class="habit top"><span></span><div class="week">${wk.map(d => `<span class="${d === t ? 'now' : ''}">${fmt(d, { weekday: 'short' })}<br>${+d.slice(8)}</span>`).join('')}</div><span></span></div>
      ${live().map(h => { const s = streak(h), r = rate(h, 30), g = byId(S.goals, h.goalId); return `<div class="habit"><button data-act="editHabit" data-id="${h.id}"><h3>${esc(h.name)}</h3><span class="muted small">${h.days.length === 7 ? 'Every day' : WEEK.filter(d => h.days.includes(d)).map(d => DAYS[d]).join(', ')}${h.target > 1 ? `, ${h.target} ${esc(h.unit || 'times')}` : ''}${g ? `. For ${esc(g.title)}` : ''}</span></button>
        <div class="week">${wk.map(d => go('habit', h.id, `<span class="pane ${frac(h, d) === 1 ? 'on' : frac(h, d) ? 'part' : planned(h, d) ? '' : 'off'}" style="--f:${pct(frac(h, d))}%"></span>`, 'hit', `data-day="${d}" aria-label="${esc(h.name)}, ${long(d)}: ${num(count(h, d))} of ${h.target}" data-tip="${near(d)}: ${num(count(h, d))} of ${h.target}"`)).join('')}</div>
        <div class="streak"><b>${pl(s.now, 'day')}</b><div class="muted small">Best ${s.best}${r == null ? '' : `, ${pct(r)}% this month`}</div></div></div>`; }).join('')}<p class="muted small" style="margin-top:12px">Click any marker to fill in a day you forgot.</p>` : '<p class="empty">No habits yet. Start with one small enough that you can’t say no to it.</p>') + '</section>' +
      `<section class="p gap"><div class="head" style="margin:0 0 6px"><h2 style="margin:0 auto 0 0">Vows</h2>${go('editVow', '', 'Make a vow')}</div>${S.vows.map(v => `<div class="tracker"><div class="row" style="margin-bottom:14px"><button data-act="editVow" data-id="${v.id}" style="margin-right:auto"><h3>${esc(v.name)}</h3><span class="muted small">Best ${pl(bestRun(v), 'day')}${v.slips.length ? `, restarted ${pl(v.slips.length, 'time')}` : ''}${v.free != null ? `. ${DAYS[v.free]} is a free day` : ''}</span></button><b class="count">${vowText(v)}</b>${kept(v) >= v.days ? go('longerVow', v.id, `Go for ${v.days * 2} days`, 'btn go') : ''}${go('slip', v.id, 'I slipped')}</div>${vowStrip(v)}</div>`).join('') || '<p class="empty">Promise yourself 21 days without something. The days count themselves, and you only click if you slip.</p>'}</section>` +
      (old.length ? `<details><summary>Paused habits (${old.length})</summary><ul class="list">${old.map(h => `<li><span class="t">${esc(h.name)}</span>${go('resumeHabit', h.id, 'Resume')}${go('dropHabit', h.id, 'Delete', 'btn quiet danger')}</li>`).join('')}</ul></details>` : ''));
  },
  goals() {
    const list = S.goals.filter(g => ui.goal === 'active' ? !g.achieved : g.achieved), n = S.goals.filter(g => g.achieved).length;
    return page('Goals', `${n ? `<div class="chips">${go('goalTab', 'active', 'Active', 'chip', `aria-pressed="${ui.goal === 'active'}"`)}${go('goalTab', 'won', `Achieved (${n})`, 'chip', `aria-pressed="${ui.goal === 'won'}"`)}</div>` : ''}${go('editGoal', '', 'Set a goal', 'btn go')}`,
      list.length ? `<div class="g2">${list.map(g => {
        const p = progress(g), c = pace(g), hs = live().filter(h => h.goalId === g.id), nx = nextStep(g), queued = nx && S.tasks.some(k => k.stepId === nx.id && !k.done);
        return `<article class="p goal">${gauge(p)}<div><h3 style="font-size:23px">${esc(g.title)}</h3>${g.why ? `<p class="muted">${esc(g.why)}</p>` : ''}
          <p class="small ${c.bad ? 'alarm' : 'muted'}" style="margin:5px 0 10px">${esc(c.text)}${hs.length ? `. Backed by ${esc(hs.map(h => h.name).join(', '))}` : ''}</p>
          ${g.type === 'number' ? `<p>${esc(goalHint(g))}</p>${g.achieved ? '' : `<form class="row" data-form="goalNum" data-id="${g.id}" style="margin-top:10px"><input name="v" type="number" step="any" required aria-label="Current number for ${esc(g.title)}" placeholder="Now at" style="width:130px"><button class="btn">Update</button></form>`}`
            : `<ul class="list steps">${g.steps.map(s => `<li class="${s.done ? 'done' : ''}">${go('step', s.id, lamp(s.done ? 1 : 0), 'hit', `data-goal="${g.id}" role="checkbox" aria-checked="${!!s.done}" aria-label="${esc(s.text)}"`)}<span class="t"><span>${esc(s.text)}</span></span>${s === nx && !g.achieved ? (queued ? '<span class="muted small">In your tasks</span>' : go('stepToday', s.id, 'Do it today', 'link small', `data-goal="${g.id}"`)) : ''}</li>`).join('')}</ul>
              ${g.achieved ? '' : `<form class="addbar" data-form="addStep" data-id="${g.id}" style="margin-top:8px"><input name="text" id="step-${g.id}" aria-label="New step for ${esc(g.title)}" placeholder="Add a step" autocomplete="off"><button class="btn">Add</button></form>`}`}
          <div class="row" style="margin-top:10px">${p >= 1 && !g.achieved ? go('achieve', g.id, 'Mark achieved', 'btn go') : ''}${g.achieved ? go('reopenGoal', g.id, 'Reopen') : ''}${go('editGoal', g.id, 'Edit', 'btn quiet', 'style="padding-left:0"')}</div></div></article>`;
      }).join('')}</div>` : '<div class="p"><p class="empty">No goals here yet. Name something you want, give it a date, and break it into steps.</p></div>');
  },
  journal(d) {
    d = validDate(d) && d <= today() ? d : today();
    const s = stats(d), j = S.journal[d] || {}, isT = d === today(), steps = S.goals.flatMap(g => g.steps.filter(x => x.doneOn === d).map(x => [g, x])), nums = S.goals.filter(g => g.history?.some(h => h.d === d));
    const wins = [...s.habits.filter(h => frac(h, d) === 1).map(h => h.name), ...s.tasks.filter(k => k.done).map(k => k.text)], miss = [...s.habits.filter(h => frac(h, d) < 1).map(h => h.name), ...s.tasks.filter(k => !k.done).map(k => k.text)];
    const past = [...Array(7)].map((_, i) => stats(add(d, -i - 1)).score).filter(x => x != null), base = avg(past), saved = S.vault.filter(v => iso(new Date(v.created)) === d).length;
    let v = s.score == null ? 'Nothing was tracked on this day.' : `${wins.length} of ${s.total} done, ${pct(s.score)}%.`;
    if (s.score != null && base != null && (!isT || new Date().getHours() >= 18)) { const k = pct(s.score) - pct(base); v += Math.abs(k) < 5 ? ' Right around your usual week.' : k > 0 ? ` That beats your last seven days by ${k} points.` : ` That’s ${-k} points under your last seven days.`; }
    if (s.score === 1) v += ' A perfect day.';
    const extra = [focusOn(d) ? `${mins(focusOn(d))} of focused work` : '', ...steps.map(([g, x]) => `Finished “${x.text}” for ${g.title}`), ...nums.map(g => { const h = g.history.filter(h => h.d === d).pop(); return `${g.title} is at ${num(h.v)} ${g.unit || ''}`; }), ...S.entries.filter(e => e.doneOn === d).map(e => { const c = byId(S.collections, e.col); return c ? `${c.stages[c.stages.length - 1]}: ${e.title}` : ''; }), saved ? `${pl(saved, 'item')} saved to the vault` : '', ...S.dreams.filter(x => x.doneOn === d).map(x => `Dream achieved: ${x.title}`), sum(S.spends, d) ? `Spent ${cash(sum(S.spends, d))}` : '', ...S.vows.filter(v => d >= v.start || v.slips.some(x => x.d === d)).map(v => v.slips.some(x => x.d === d) ? `${v.name}: slipped, started again` : `${v.name}: day ${gap(v.start, d) + 1}`), points(d) ? `${points(d)} points earned` : ''].filter(Boolean);
    const area = (k, l, ph, rows = 3) => `<label class="f">${l}<textarea data-j="${k}" data-day="${d}" id="j-${k}" rows="${rows}" placeholder="${ph}">${esc(j[k])}</textarea></label>`;
    const entries = Object.keys(S.journal).filter(k => k !== d && k <= today() && (S.journal[k].closed || ['note', 'win', 'lesson'].some(f => S.journal[k][f]))).sort().reverse().slice(0, 20);
    const bit = (h, a, mark) => a.length ? `<h2>${h}</h2><ul>${a.map(w => `<li>${mark == null ? '' : lamp(mark)}${esc(w)}</li>`).join('')}</ul>` : '';
    return page(isT ? 'Your day' : long(d), `<a class="btn" href="#journal/${add(d, -1)}">Previous</a>${isT ? '' : `<a class="btn" href="#journal/${add(d, 1)}">Next</a>`}<input type="date" data-pick aria-label="Go to a day" value="${d}" max="${today()}" style="width:165px">`,
      `<div class="g2"><div class="stack"><div class="hero ${s.score === 1 ? 'full' : ''}" style="--p:${s.score || 0}">${dial(d, s.score == null ? '0%' : pct(s.score) + '%', s.total ? `${s.done} of ${s.total} done` : 'Nothing tracked').replace('class="dial"', 'class="dial" style="max-width:380px"')}</div><section class="p"><p class="verdict">${esc(v)}</p></section>
        ${wins.length + miss.length + extra.length ? `<section class="p sheet">${bit('Done', wins, 1)}${bit(isT ? 'Still open' : 'Not done', miss, 0)}${bit(isT ? 'Also today' : 'Also that day', extra)}</section>` : ''}</div>
      <div class="stack"><section class="p"><h2>Look back</h2><fieldset><legend>How was it?</legend>${moodPick(d)}</fieldset>${area('win', 'What went well?', 'Even a small thing counts', 2)}${area('lesson', 'What would you do differently?', 'One honest line is enough', 2)}${area('note', 'Anything else on your mind', 'Write freely', 5)}
      ${isT ? `<fieldset><legend>Three things for tomorrow. They become tasks when you close the day.</legend>${[0, 1, 2].map(i => `<input data-plan="${i}" data-day="${d}" id="plan-${i}" aria-label="Tomorrow, number ${i + 1}" value="${esc(j.plan?.[i])}" autocomplete="off" style="margin-bottom:8px">`).join('')}</fieldset>` : ''}
      <div class="row">${go('closeDay', d, j.closed ? 'Save the day again' : 'Close the day', 'btn go')}${j.closed ? '<span class="muted">Closed. You can still edit it.</span>' : ''}</div></section>
      ${entries.length ? `<section class="p"><h2>Past days</h2><ul class="list">${entries.slice(0, 10).map(k => { const e = S.journal[k], q = stats(k).score; return `<li><a class="t" href="#journal/${k}"><span>${long(k)}</span><small>${esc((e.win || e.note || e.lesson || 'No notes').slice(0, 130))}</small></a><span class="count">${e.mood ? MOODS[e.mood - 1] : ''}</span><span class="count">${q == null ? '' : pct(q) + '%'}</span></li>`; }).join('')}</ul></section>` : ''}</div></div>`);
  },
  vault(id) {
    if (id?.startsWith('c-')) return VIEW.collection(id.slice(2));
    if (id) return VIEW.item(id);
    const q = ui.q.toLowerCase(), tags = [...new Set(S.vault.flatMap(v => v.tags))].sort(), kinds = KINDS.filter(k => S.vault.some(v => v.kind === k));
    if (ui.tag && !tags.includes(ui.tag)) ui.tag = ''; if (ui.kind && !kinds.includes(ui.kind)) ui.kind = '';
    const list = S.vault.filter(v => (!ui.kind || v.kind === ui.kind) && (!ui.tag || v.tags.includes(ui.tag)) && (!q || hay(v).includes(q))).sort((a, b) => !!b.pinned - !!a.pinned || b.updated - a.updated);
    return page('Vault', `<label class="btn">Upload files<input type="file" multiple data-upload hidden></label>${go('newItem', 'Note', 'New note', 'btn go')}`, `<h2>Collections</h2><div class="tiles">${S.collections.map(c => { const l = inCol(c.id), n = l.filter(e => e.stage === c.stages.length - 1).length; return `<a class="p tile" href="#vault/c-${c.id}">${icon(ICON[c.icon] ? c.icon : 'box')}<h3>${esc(c.name)}</h3><small>${l.length ? `${n} of ${l.length} ${esc(c.stages[c.stages.length - 1].toLowerCase())}` : 'Empty'}</small></a>`; }).join('')}${go('newCollection', '', `${icon('add')}<h3>New collection</h3><small>Movies, books, anything</small>`, 'p tile')}</div><h2>Notes and files</h2>` + (
      S.vault.length ? `<input id="vq" data-vq type="search" aria-label="Search the vault" placeholder="Search your vault" value="${esc(ui.q)}"><div class="chips" style="margin:14px 0 24px">${kinds.length > 1 ? kinds.map(k => go('kind', k, k, 'chip', `aria-pressed="${ui.kind === k}"`)).join('') : ''}${tags.map(k => go('tag', k, '#' + esc(k), 'chip', `aria-pressed="${ui.tag === k}"`)).join('')}</div>
      ${list.length ? `<div class="shelf">${list.map(card).join('')}</div>` : '<p class="empty">Nothing matches. Try fewer filters.</p>'}` : `<p class="empty">Your second brain starts here. Keep notes, ideas, links, people, books and files, then find any of them with search. You can also drop files anywhere on this page.</p><div class="chips">${KINDS.filter(k => k !== 'File').map(k => go('newItem', k, k, 'chip')).join('')}</div>`));
  },
  dreams() {
    const t = today(), f = ui.dream ?? -1, n = i => S.dreams.filter(x => x.stage === i).length, list = S.dreams.filter(x => f < 0 || x.stage === f).sort((a, b) => (a.stage === 2) - (b.stage === 2) || a.prio - b.prio || b.created - a.created);
    const open = S.dreams.filter(x => x.stage < 2 && x.price), want = open.reduce((a, x) => a + x.price, 0), have = open.reduce((a, x) => a + Math.min(x.saved || 0, x.price), 0);
    return page('Dreams', go('editDream', '', 'Add a dream', 'btn go'), S.dreams.length ? `<div class="row" style="margin-bottom:20px"><div class="chips">${['All', ...DSTAGE].map((l, i) => go('dreamTab', i - 1, `${l} ${i ? n(i - 1) : S.dreams.length}`, 'chip', `aria-pressed="${f === i - 1}"`)).join('')}</div>${want ? `<span class="muted" style="margin-left:auto">${cash(have)} saved of ${cash(want)}</span>` : ''}</div>
      ${list.length ? `<div class="dreams">${list.map(x => { const won = x.stage === 2, late = !won && x.by && x.by < t, link = safeUrl(x.url); return `<article class="p dream ${won ? 'won' : ''}"><button class="open" data-act="editDream" data-id="${x.id}" aria-label="Edit ${esc(x.title)}"><span class="pic">${x.cover ? `<img src="${furl(x.cover)}" alt="" loading="lazy">` : `<svg viewBox="0 14 200 80" aria-hidden="true"><path d="${BAT}"/></svg>`}</span><h3>${esc(x.title)}</h3></button>${won ? '<span class="badge">Achieved</span>' : ''}
        <div class="tags"><span class="pr${x.prio}">${PRIO[x.prio]}</span><span>${won && x.doneOn ? `Achieved ${fmt(x.doneOn)}` : DSTAGE[x.stage]}</span>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(site(x.url))}</a>` : ''}</div>
        <div class="low">${x.price && !won ? `<span class="bar"><i style="width:${pct(clamp((x.saved || 0) / x.price))}%"></i></span>` : ''}<div class="row small muted" style="justify-content:space-between"><span>${!x.price ? '' : won ? cash(x.price) : `<b>${cash(x.saved || 0)}</b> of ${cash(x.price)}, ${pct(clamp((x.saved || 0) / x.price))}%`}</span>${x.by && !won ? `<span class="${late ? 'alarm' : ''}">${late ? 'Was due' : 'By'} ${fmt(x.by, x.by.slice(0, 4) === t.slice(0, 4) ? undefined : { day: 'numeric', month: 'short', year: 'numeric' })}</span>` : ''}</div>
        ${won ? '' : `<div class="row" style="margin-top:12px">${x.price && (x.saved || 0) < x.price ? go('saveUp', x.id, 'Add savings', 'link small') : ''}${go('winDream', x.id, 'Mark achieved', 'link small')}</div>`}</div></article>`; }).join('')}</div>` : '<p class="empty">Nothing here yet.</p>'}` : `<section class="p"><p class="empty">Things to buy, places to go, a life to build. Add a picture so you see what you’re working for.</p>${go('editDream', '', 'Add your first dream', 'btn go')}</section>`);
  },
  money() {
    const t = today(), m = t.slice(0, 7), y = t.slice(0, 4), out = sum(S.spends, m), got = sum(S.earnings, y), goal = S.earnTarget[y], b = S.budget, end = new Date(+y, +m.slice(5), 0).getDate(), left = end - +t.slice(8) + 1;
    const by = Object.entries(S.spends.filter(x => x.d.startsWith(m)).reduce((a, x) => (a[x.cat] = (a[x.cat] || 0) + x.amt, a), {})).sort((a, c) => c[1] - a[1]), days = gap(t, `${y}-12-31`) + 1;
    const six = [...Array(6)].map((_, i) => { const d = new Date(+y, +m.slice(5) - 6 + i, 1, 12); return iso(d).slice(0, 7); }).map(k => [k, sum(S.spends, k)]), top = Math.max(1, ...six.map(x => x[1])), q = ui.mq || '', tg = S.spendTags.includes(ui.mtag) ? ui.mtag : '';
    const byTag = S.spendTags.map(k => [k, S.spends.filter(x => x.d.startsWith(m) && tagsOf(x).includes(k)).reduce((a, x) => a + x.amt, 0)]).filter(x => x[1]).sort((a, c) => c[1] - a[1]);
    const all = [...S.spends.map(x => ['spends', x]), ...S.earnings.map(x => ['earnings', x])].filter(([, x]) => !tg || tagsOf(x).includes(tg)).filter(([, x]) => `${x.what} ${x.cat || 'earned'} ${tagsOf(x).join(' ')} ${fmt(x.d, { month: 'long', year: 'numeric' })}`.toLowerCase().includes(q.toLowerCase())).sort((a, c) => c[1].d.localeCompare(a[1].d) || c[1].id.localeCompare(a[1].id));
    return page('Money', '', `<form class="p spend" data-form="spend"><input name="amt" id="spendAmt" type="number" min="0.01" step="any" required aria-label="Amount" placeholder="₹ Amount"><input name="what" aria-label="What was it for?" placeholder="What was it for?" autocomplete="off"><input name="cat" list="cats" aria-label="Category" placeholder="Category" autocomplete="off"><datalist id="cats">${cats().map(c => `<option value="${esc(c)}">`).join('')}</datalist><input name="d" type="date" required value="${t}" max="${t}" aria-label="Date"><button class="btn go">Log spending</button><div class="more">${shotPick('Add a screenshot')}<div>${tagPick([])}</div></div></form>
      <div class="g3 gap"><section class="p"><div class="row"><h2 style="margin:0 auto 0 0">Spent this month</h2>${go('budget', '', b ? 'Change budget' : 'Set a budget', 'link small')}</div><div class="sumup">${cash(out)}</div>${b ? `<span class="bar ${out > b ? 'over' : ''}"><i style="width:${pct(clamp(out / b))}%"></i></span><p class="muted small" style="margin-top:10px">${out > b ? `<span class="alarm">${cash(out - b)} over your ${cash(b)} budget</span>` : `${cash(b - out)} left of ${cash(b)}, about ${cash((b - out) / left)} a day`}</p>` : `<p class="muted small">${cash(sum(S.spends, t))} of it today</p>`}</section>
        <section class="p"><div class="row"><h2 style="margin:0 auto 0 0">Earned in ${y}</h2>${go('earnTarget', '', goal ? 'Change target' : 'Set a target', 'link small')}</div><div class="sumup">${cash(got)}</div>${goal ? `<span class="bar"><i style="width:${pct(clamp(got / goal))}%"></i></span><p class="muted small" style="margin-top:10px">${got >= goal ? `Target of ${cash(goal)} reached` : `${pct(got / goal)}% of ${cash(goal)}, ${pl(days, 'day')} left`}</p>` : ''}<div style="margin-top:14px">${go('earn', '', 'Add a payment')}</div></section>
        <section class="p"><h2>Where it went</h2>${by.length ? by.slice(0, 6).map(([c, n]) => `<div class="hbar wide"><span style="overflow-wrap:anywhere">${esc(c)}</span><span class="bar"><i style="width:${pct(n / by[0][1])}%"></i></span><b>${cash(n)}</b></div>`).join('') : '<p class="empty">Nothing logged this month.</p>'}${byTag.length ? `<h2 style="margin-top:20px">By tag</h2>${byTag.slice(0, 6).map(([c, n]) => `<div class="hbar wide"><span style="overflow-wrap:anywhere">${esc(c)}</span><span class="bar"><i style="width:${pct(n / byTag[0][1])}%"></i></span><b>${cash(n)}</b></div>`).join('')}` : ''}</section></div>
      <div class="g2 gap"><section class="p"><h2>Spending, last 6 months</h2><div class="months">${six.map(([k, n]) => `<div><span>${n ? cash(n) : ''}</span><i style="height:${pct(n / top) * .7}%"></i><small>${fmt(k + '-01', { month: 'short' })}</small></div>`).join('')}</div></section>
        <section class="p"><div class="row"><h2 style="margin:0 auto 0 0">Entries</h2>${S.spendTags.length ? go('editTags', '', 'Edit tags', 'link small') : ''}</div>${S.spends.length + S.earnings.length ? `<input data-mq id="mq" type="search" aria-label="Search entries" placeholder="Search by note, category, tag or month" value="${esc(q)}" autocomplete="off" style="margin-top:12px">${S.spendTags.length ? `<div class="chips" style="margin:10px 0 2px">${S.spendTags.map(k => go('moneyTag', k, esc(k), 'chip', `aria-pressed="${tg === k}"`)).join('')}</div>` : ''}<ul class="list" style="max-height:420px;overflow:auto;margin-top:6px">${all.slice(0, 200).map(([k, x]) => `<li>${x.shots?.length ? `<a class="mini" href="${furl(x.shots[0])}" target="_blank" aria-label="Open the screenshot"><img src="${furl(x.shots[0])}" alt="" loading="lazy">${x.shots.length > 1 ? `<b>${x.shots.length}</b>` : ''}</a>` : ''}<button class="t" data-act="editMoney" data-id="${x.id}" data-list="${k}">${esc(x.what || x.cat || 'Payment')}<small>${near(x.d)}${k === 'spends' ? `, ${esc(x.cat)}` : ''}${tagsOf(x).map(t => ` #${esc(t)}`).join('')}</small></button><span class="count" ${k === 'earnings' ? 'style="color:var(--gold)"' : ''}>${k === 'earnings' ? '+' : ''}${cash(x.amt)}</span></li>`).join('') || '<li class="muted">Nothing matches.</li>'}</ul>` : '<p class="empty">Log what you spend above and it shows up here.</p>'}</section></div>`);
  },
  collection(id) {
    const c = byId(S.collections, id); if (!c) return page('Not here', '', '<p class="empty">This collection was deleted.</p><a class="btn" href="#vault">Back to the vault</a>');
    const all = inCol(id), last = c.stages.length - 1, on = ui.stage?.id === id && ui.stage.n <= last ? ui.stage.n : -1, list = all.filter(e => on < 0 || e.stage === on).sort((a, b) => (a.stage === last) - (b.stage === last) || b.created - a.created);
    return page(esc(c.name), `<a class="btn quiet" href="#vault">Back to the vault</a>${go('editCollection', id, 'Edit')}`, `<form class="addbar" data-form="addEntry" data-id="${id}"><input name="text" id="addEntry" aria-label="Add to ${esc(c.name)}" placeholder="Add a title" autocomplete="off"><button class="btn go">Add</button></form>
      <div class="chips">${go('stage', -1, `All ${all.length}`, 'chip', `data-col="${id}" aria-pressed="${on < 0}"`)}${c.stages.map((x, i) => go('stage', i, `${esc(x)} ${all.filter(e => e.stage === i).length}`, 'chip', `data-col="${id}" aria-pressed="${on === i}"`)).join('')}</div>
      ${list.length ? `<div class="posters">${list.map(e => `<article class="poster"><button class="art" data-act="editEntry" data-id="${e.id}" aria-label="Edit ${esc(e.title)}">${e.cover ? `<img src="${furl(e.cover)}" alt="">` : `<span>${esc(e.title)}</span>`}</button><h3>${esc(e.title)}</h3><div class="row"><span class="muted small">${esc(c.stages[e.stage])}</span>${e.stage < last ? go('advance', e.id, `Mark ${esc(c.stages[e.stage + 1].toLowerCase())}`, 'link small', `aria-label="Move ${esc(e.title)} to ${esc(c.stages[e.stage + 1])}"`) : e.rating ? `<span class="stars" role="img" aria-label="${e.rating} of 5">${'★'.repeat(e.rating)}</span>` : go('editEntry', e.id, 'Rate it', 'link small')}</div></article>`).join('')}</div>` : `<p class="empty" style="margin-top:20px">${all.length ? 'Nothing at this stage.' : 'Add your first title above, then open it to add a cover, rating and notes.'}</p>`}`);
  },
  item(id) {
    const v = byId(S.vault, id);
    if (!v) return page('Not here', '', '<p class="empty">This item was deleted.</p><a class="btn" href="#vault">Back to the vault</a>');
    const back = S.vault.filter(o => o !== v && v.title && (o.body || '').toLowerCase().includes(`[[${v.title.toLowerCase()}]]`));
    const bar = editing => `<div class="row" style="margin-bottom:22px"><a class="btn quiet" href="#vault" style="padding-left:0;margin-right:auto">Back to the vault</a>${go('pin', id, v.pinned ? 'Unpin' : 'Pin')}${go('dropItem', id, 'Delete', 'btn danger')}${go('editItem', id, editing ? 'Done' : 'Edit', 'btn go')}</div>`;
    const files = v.files.map(f => `<li>${/^image\/(png|jpe?g|gif|webp)$/.test(f.type) ? `<a href="${furl(f)}" target="_blank"><img class="thumb" src="${furl(f)}" alt="${esc(f.name)}"></a>` : `<a href="${furl(f)}" target="_blank">${esc(f.name)}</a> <span class="muted">${size(f.size)}</span>`}${ui.edit === id ? ` ${go('dropFile', f.id, 'Remove', 'link small', `data-item="${id}"`)}` : ''}</li>`).join('');
    if (ui.edit === id) return `<div class="doc p">${bar(true)}<input class="title" data-v="title" data-id="${id}" id="v-title" aria-label="Title" placeholder="Title" value="${esc(v.title)}">
      <div class="two"><label class="f">Type<select data-v="kind" data-id="${id}">${KINDS.map(k => `<option ${k === v.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></label><label class="f">Tags<input data-v="tags" data-id="${id}" value="${esc(v.tags.join(', '))}" placeholder="health, money" autocomplete="off"></label></div>
      <label class="f">Link<input data-v="url" data-id="${id}" value="${esc(v.url)}" placeholder="https://" autocomplete="off"></label>
      <label class="f">Notes<textarea data-v="body" data-id="${id}" id="v-body">${esc(v.body)}</textarea></label><p class="muted small" style="margin-bottom:16px"># heading, **bold**, - list, - [ ] checkbox, [[Title of another item]] to connect them</p>
      <ul>${files}</ul><label class="btn">Attach files<input type="file" multiple data-upload="${id}" hidden></label></div>`;
    return `<div class="doc p">${bar(false)}<h1 style="margin-bottom:8px">${esc(v.title || 'Untitled')}</h1><p class="muted small" style="margin-bottom:22px">${esc(v.kind)}, updated ${near(iso(new Date(v.updated))).toLowerCase()}${v.tags.length ? '. ' + v.tags.map(t => '#' + esc(t)).join(' ') : ''}</p>
      ${safeUrl(v.url) ? `<p style="margin-bottom:16px;overflow-wrap:anywhere"><a href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener noreferrer">${esc(v.url)}</a></p>` : ''}<div class="md">${md(v.body, id)}</div><ul>${files}</ul>${back.length ? `<section><h2>Mentioned in</h2><ul class="list">${back.map(o => `<li><a href="#vault/${o.id}">${esc(o.title || 'Untitled')}</a></li>`).join('')}</ul></section>` : ''}</div>`;
  },
  progress() {
    const t = today(), d30 = [...Array(30)].map((_, i) => add(t, i - 29)), w = o => [...Array(7)].map((_, i) => stats(add(t, -i - o)).score).filter(x => x != null), a = avg(w(0)), b = avg(w(7));
    const best = d30.filter(d => stats(d).score != null).sort((x, y) => stats(y).score - stats(x).score)[0], wkT = S.tasks.filter(k => k.done && gap(k.doneOn, t) < 7).length, wkF = [...Array(7)].reduce((n, _, i) => n + focusOn(add(t, -i)), 0);
    const say = a == null ? 'Your progress shows up here after your first tracked day.' : `You’ve averaged ${pct(a)}% over the last 7 days${b == null ? '' : pct(a) === pct(b) ? ', the same as the week before' : `, ${pct(a) > pct(b) ? 'up' : 'down'} from ${pct(b)}% the week before`}. ${pl(wkT, 'task')} finished${wkF ? ` and ${mins(wkF)} of focus` : ''}.${best && d30.filter(d => stats(d).score != null).length > 6 ? ` Your best day in the last 30 was ${fmt(best, { weekday: 'long', day: 'numeric', month: 'long' })}.` : ''}`;
    const hs = live().map(h => [h, rate(h, 30)]).filter(x => x[1] != null).sort((x, y) => y[1] - x[1]), moods = d30.filter(d => S.journal[d]?.mood).map(d => [d, S.journal[d].mood]);
    const wd = WEEK.map(k => [k, avg([...Array(84)].map((_, i) => add(t, -i)).filter(d => day(d).getDay() === k).map(d => stats(d).score).filter(x => x != null))]), hasWd = wd.filter(x => x[1] != null).length === 7;
    return page('Progress', '', `<div class="g2"><section class="p"><p class="verdict">${say}</p></section><section class="p"><div class="row" style="align-items:baseline;margin-bottom:12px"><span style="font:400 40px/1 var(--num);color:var(--gold);margin-right:auto">${rank().name}</span><span>Level ${rank().lv}</span></div><span class="bar"><i style="width:${pct(rank().f)}%;background:var(--gold);box-shadow:0 0 10px #ffab2e"></i></span><p class="muted small" style="margin-top:12px">${rank().p} points, ${rank().left} to level ${rank().lv + 1}. Tasks earn 10, habits 5, closing a day 10, achieving a goal or a dream 100.</p></section></div>
      <section class="p gap">${yearMap(ui.year)}<div class="row" style="margin-top:12px">${go('year', -1, `Show ${ui.year - 1}`, 'btn quiet')}<b>${ui.year}</b>${ui.year < +t.slice(0, 4) ? go('year', 1, `Show ${ui.year + 1}`, 'btn quiet') : ''}<span class="muted small" style="margin-left:auto">One square per day. Brighter means more done.</span></div></section>
      <section class="p gap"><h2>Last 30 days</h2><div class="bars">${d30.map(d => { const s = stats(d).score, l = `${near(d)}: ${s == null ? 'nothing tracked' : pct(s) + '% done'}`; return `<a href="#journal/${d}" data-tip="${l}" aria-label="${l}"><i style="height:${s ? pct(s) : 0}%"></i></a>`; }).join('')}</div><div class="axis"><span>${fmt(d30[0])}</span><span>Share of each day’s plan done</span><span>Today</span></div>
        <details><summary>Show as a table</summary><table><tr><th>Day</th><th>Done</th><th>Score</th></tr>${d30.filter(d => stats(d).score != null).reverse().map(d => `<tr><td>${fmt(d)}</td><td>${stats(d).done} of ${stats(d).total}</td><td>${pct(stats(d).score)}%</td></tr>`).join('')}</table></details></section>
      <div class="g2 gap">${hs.length ? `<section class="p"><h2>Habit consistency, 30 days</h2>${hs.map(([h, r]) => hbar(h.name, r)).join('')}</section>` : ''}${hasWd ? `<section class="p"><h2>Your week</h2>${wd.map(([k, r]) => hbar(DAYS[k], r)).join('')}</section>` : ''}</div>
      ${moods.length > 1 ? `<section class="p gap"><h2>Mood</h2><div class="line" data-line='${esc(JSON.stringify({ pts: moods, lo: 1, hi: 5, names: MOODS }))}'></div></section>` : ''}
      <section class="p gap"><div class="head" style="margin:0 0 6px"><h2 style="margin:0 auto 0 0">Numbers you track</h2>${go('editTracker', '', 'Track a number')}</div>${S.trackers.length ? S.trackers.map(k => { const r = S.readings[k.id] || {}, pts = Object.keys(r).sort().map(d => [d, r[d]]), z = pts[pts.length - 1]; return `<div class="tracker"><div class="row"><button data-act="editTracker" data-id="${k.id}" style="margin-right:auto"><h3>${esc(k.name)}</h3><span class="muted small">${z ? `${num(z[1])} ${esc(k.unit)}, ${near(z[0]).toLowerCase()}` : 'No entries yet'}</span></button><form class="row" data-form="reading" data-id="${k.id}"><input name="v" type="number" step="any" required aria-label="${esc(k.name)}" placeholder="${esc(k.unit || 'Value')}" style="width:110px"><input name="d" type="date" value="${t}" max="${t}" required aria-label="Date" style="width:160px"><button class="btn">Log</button></form></div>${pts.length > 1 ? `<div class="line" style="margin-top:20px" data-line='${esc(JSON.stringify({ pts: pts.slice(-90), unit: k.unit }))}'></div>` : ''}</div>`; }).join('') : '<p class="empty">Weight, sleep, spending, pages read: anything you can count. Log it here and watch the line move.</p>'}</section>`);
  },
  settings() {
    return page('Settings', '', `<div class="g3"><form class="p" data-form="settings"><h2>You</h2><label class="f">Your name<input name="name" value="${esc(S.name)}" maxlength="40"></label><label class="f">Remind me to review my day at<input name="reportTime" type="time" required value="${esc(S.reportTime)}"></label><div class="chips" style="margin-bottom:18px"><label class="chip"><input type="checkbox" name="rain" ${S.rain ? 'checked' : ''}>Rain in the background</label></div><button class="btn go">Save changes</button></form>
      <section class="p"><h2>Sync between devices</h2><div id="sync"></div></section>
      <section class="p"><h2>Your data</h2><p class="muted" style="margin-bottom:16px">${WEB ? 'Everything lives in this browser, on this device. Turn on sync to keep a second copy and see it on your other devices. If you clear this site’s data without sync, it’s gone.' : 'Everything lives in the “data” folder inside your Life tracker folder on your Mac. A backup is kept for each of the last 60 days you used it. Copy that folder to move or protect everything, uploaded files included.'}</p><div class="row">${go('export', '', 'Download a copy')}${local.get('sanctum.v1') ? go('fromSanctum', '', 'Bring in your Sanctum') : '<label class="btn">Bring in your Sanctum<input type="file" accept=".json,application/json" data-sanctum hidden></label>'}<label class="btn">Restore a copy<input type="file" accept=".json,application/json" data-import hidden></label></div></section>
      ${WEB ? '' : `<section class="p"><h2>Phone on your Wi-Fi</h2><div id="phone"><p class="muted">Checking…</p></div></section>
      <section class="p"><h2>Shut down</h2><p class="muted" style="margin-bottom:16px">Stops The Cave running in the background. Double-click “Open The Cave” to start it again.</p>${go('quit', '', 'Shut down')}</section>`}</div>`);
  }
};
const page = (title, tools, body) => `<div class="page">${mobTools}<div class="head"><h1>${title}</h1>${tools}</div>${body}</div>`;
const hbar = (name, r) => `<div class="hbar"><span style="overflow-wrap:anywhere">${esc(name)}</span><span class="bar"><i style="width:${pct(r)}%"></i></span><b>${pct(r)}%</b></div>`;
const furl = f => `files/${esc(f.id)}/${encodeURIComponent(f.name)}`;
const size = n => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
const hay = v => [v.title, v.body, v.url, v.kind, ...v.tags, ...v.files.map(f => f.name)].join(' ').toLowerCase();
const safeUrl = u => { try { const x = new URL(/^[a-z][a-z\d+.-]*:/i.test(u) ? u : 'https://' + u); return u && /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const plain = s => s.replace(/^#{1,3} |^> /gm, '').replace(/^\s*[-*] (\[[ xX]\] )?/gm, '• ').replace(/\*\*|\[\[|\]\]|`/g, '');
const card = v => { const img = v.files.find(f => /^image\/(png|jpe?g|gif|webp)$/.test(f.type)); return `<a class="p item-card ${v.pinned ? 'pin' : ''}" href="#vault/${v.id}">${img ? `<img src="${furl(img)}" alt="">` : ''}<h3>${esc(v.title || 'Untitled')}</h3>${v.body ? `<p>${esc(plain(v.body).slice(0, 280))}</p>` : v.url ? `<p>${esc(v.url)}</p>` : ''}<small>${v.kind}${v.tags.map(t => ' #' + esc(t)).join('')}</small></a>`; };

function md(src, id) {
  let out = '', list = false;
  const inline = s => esc(s).split(/(`[^`]+`)/).map(p => /^`.+`$/.test(p) ? `<code>${p.slice(1, -1)}</code>` : p
    .replace(/\[\[(.+?)\]\]/g, (m, t) => { const o = S.vault.find(v => esc(v.title).toLowerCase() === t.toLowerCase()); return o ? `<a href="#vault/${o.id}">${t}</a>` : `<span class="muted">${t}</span>`; })
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\s)\*(\S.*?)\*(?=\W|$)/g, '$1<em>$2</em>')).join('');
  (src || '').split('\n').forEach((l, i) => {
    let m; const li = (m = l.match(/^\s*[-*] (.*)/));
    if (!!li !== list) { out += li ? '<ul>' : '</ul>'; list = !!li; }
    if (li) { const c = m[1].match(/^\[([ xX])\] (.*)/); out += c ? `<li class="ck">${go('check', id, lamp(c[1] === ' ' ? 0 : 1), 'hit', `data-line-no="${i}" role="checkbox" aria-checked="${c[1] !== ' '}" aria-label="${esc(c[2])}"`)}<span>${inline(c[2])}</span></li>` : `<li>${inline(m[1])}</li>`; }
    else if (m = l.match(/^(#{1,3}) (.*)/)) out += `<h${m[1].length > 1 ? 3 : 2}>${inline(m[2])}</h${m[1].length > 1 ? 3 : 2}>`;
    else if (m = l.match(/^> (.*)/)) out += `<blockquote>${inline(m[1])}</blockquote>`;
    else if (l.trim()) out += `<p>${inline(l)}</p>`;
  });
  return out + (list ? '</ul>' : '');
}

function lines() {
  $$('[data-line]').forEach(el => {
    const { pts, lo, hi, unit = '', names } = JSON.parse(el.dataset.line), w = el.clientWidth, h = 150, L = names ? 52 : 46, vals = pts.map(p => p[1]);
    let a = lo ?? Math.min(...vals), b = hi ?? Math.max(...vals); if (a === b) { a -= 1; b += 1; }
    const span = gap(pts[0][0], pts[pts.length - 1][0]) || 1, X = d => L + gap(pts[0][0], d) / span * (w - L - 14), Y = v => 12 + (1 - (v - a) / (b - a)) * (h - 44), nm = v => names ? names[Math.round(v) - 1] : num(v);
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="From ${nm(vals[0])} to ${nm(vals[vals.length - 1])} ${esc(unit)}">${[a, b].map(v => `<path d="M${L} ${Y(v)}H${w}" stroke="#123f4c"/><text x="0" y="${Y(v) + 4}">${nm(v)}</text>`).join('')}
      <path d="M${pts.map(p => `${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('L')}" fill="none" stroke="#5fe3ff" stroke-width="2" stroke-linejoin="round"/>
      ${pts.map(p => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4" fill="#5fe3ff" stroke="#051a21" stroke-width="2"/><circle cx="${X(p[0])}" cy="${Y(p[1])}" r="13" fill="transparent" data-tip="${near(p[0])}: ${nm(p[1])} ${esc(unit)}"/>`).join('')}
      <text x="${L}" y="${h - 4}">${fmt(pts[0][0])}</text><text x="${w - 8}" y="${h - 4}" text-anchor="end">${near(pts[pts.length - 1][0])}</text></svg>`;
  });
}

/* Rain over the city, at half frame rate; stops when switched off or when the system asks for less motion */
let raining = false;
function rain() {
  const c = $('#scene canvas'), x = c.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!S.rain) return x.clearRect(0, 0, 1440, 900);
  if (raining) return; raining = true;
  const drops = [...Array(170)].map(() => [Math.random() * 1540, Math.random() * 900, .4 + Math.random()]); let skip = false;
  (function draw() {
    if (!S.rain) { raining = false; return x.clearRect(0, 0, 1440, 900); }
    if (skip = !skip) {
      x.clearRect(0, 0, 1440, 900);
      for (const p of drops) { x.strokeStyle = `rgba(190,225,235,${p[2] * .16})`; x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(p[0] - 4 * p[2], p[1] + 26 * p[2]); x.stroke(); p[1] += 26 * p[2]; p[0] -= 4 * p[2]; if (p[1] > 900) { p[1] = -30; p[0] = Math.random() * 1540; } }
    }
    if (calm) raining = false; else requestAnimationFrame(draw);
  })();
}

/* ---------- Drawing ---------- */
let route = '', shownDay = today();
function render() {
  if (!ready) return;
  const [name, arg] = (location.hash.slice(1) || 'today').split('/'), pg = VIEW[name] && (PAGES[name] || name === 'settings') ? name : 'today', here = pg + '/' + (arg || '');
  if (ui.edit && ui.edit !== arg) { const v = byId(S.vault, ui.edit); ui.edit = null; if (v && !v.title && !v.body && !v.url && !v.files.length) { S.vault = S.vault.filter(x => x !== v); save(); } }
  const key = e => e.id || [e.dataset.act, e.dataset.id, e.dataset.day, e.dataset.lineNo, e.className.includes('hit')].join('|');
  const act = document.activeElement, fk = act && $('#main').contains(act) && here === route ? key(act) : null, open = $$('#main details').map(d => d.open), sel = fk && act.selectionStart;
  shownDay = today();
  nav(S.setup ? pg : 'today');
  document.body.classList.toggle('first', !S.setup);
  $('#main').innerHTML = S.setup ? VIEW[pg](arg) : VIEW.setup();
  $('#tip').hidden = true;
  document.body.classList.toggle('dim', S.setup && pg !== 'today'); rain();
  document.title = PAGES[pg] && pg !== 'today' ? `${PAGES[pg]} | The Cave` : 'The Cave';
  const hero = $('.hero[data-p]');
  if (hero) { const p = +hero.dataset.p; hero.offsetWidth; hero.style.setProperty('--p', p); if (p === 1 && lastP < 1 && S.setup) hero.classList.add('lit'); lastP = p; }
  lines(); tickFocus(); setWatch(); if ($('#phone')) phoneBox(); syncBox();
  if (here !== route) { if (route) { scrollTo(0, 0); if (!$('dialog[open]')) $('#main').focus({ preventScroll: true }); } route = here; }
  else {
    $$('#main details').forEach((d, i) => d.open = !!open[i]);
    if (fk) { const e = $$('#main button,#main input,#main textarea,#main a').find(e => key(e) === fk); e?.focus({ preventScroll: true }); if (e && sel != null && /^(text|search|textarea)$/.test(e.type)) e.setSelectionRange(sel, sel); }
  }
}
let toastTimer, toastEnd;
function toast(msg, undo, end) {
  clearTimeout(toastTimer); toastEnd?.(); toastEnd = end;
  $('#toast').innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
  const close = run => { clearTimeout(toastTimer); $('#toast').innerHTML = ''; if (run) toastEnd?.(); toastEnd = null; };
  if (undo) $('#toast button').onclick = () => { close(false); undo(); commit(); };
  toastTimer = setTimeout(() => close(true), undo ? 8000 : 4500);
}
function dialog(html, submit) {
  const d = $('#dlg'); d.innerHTML = `<form>${html}</form>`;
  $('form', d).onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); if (submit?.(f, e) !== false) { d.close(); } };
  if (!d.open) d.showModal();
  $('[autofocus]', d)?.focus();
}
const foot = (label, del) => `<div class="foot">${del || ''}<button type="button" class="btn quiet" data-act="close" ${del ? '' : 'style="margin-left:auto"'}>Cancel</button><button class="btn go">${label}</button></div>`;
const goalSelect = id => activeGoals().length || id ? `<label class="f">Supports a goal<select name="goalId"><option value="">None</option>${S.goals.filter(g => !g.achieved || g.id === id).map(g => `<option value="${g.id}" ${g.id === id ? 'selected' : ''}>${esc(g.title)}</option>`).join('')}</select></label>` : '';
const newTask = (text, due, x = {}) => { const k = { id: uid(), text, due: due || null, done: false, created: Date.now(), ...x }; S.tasks.push(k); return k; };
const newItem = x => { const v = { id: uid(), kind: 'Note', title: '', body: '', url: '', tags: [], files: [], created: Date.now(), updated: Date.now(), ...x }; S.vault.push(v); return v; };
const newHabit = x => { const h = { id: uid(), name: '', days: [0, 1, 2, 3, 4, 5, 6], target: 1, unit: '', goalId: null, created: today(), ...x }; S.habits.push(h); return h; };
const newGoal = x => { const g = { id: uid(), title: '', why: '', deadline: null, type: 'steps', steps: [], start: 0, current: 0, target: 0, unit: '', history: [], created: today(), ...x }; S.goals.push(g); return g; };
function remove(list, id, msg, after) { const i = S[list].findIndex(x => x.id === id); if (i < 0) return; const [x] = S[list].splice(i, 1); commit(); toast(msg, () => S[list].splice(i, 0, x), () => after?.(x)); }
function wasLit() { const s = stats(today()); return s.total > 0 && s.left === 0; }
function moved(change) { const b = wasLit(); change(); commit(); if (!b && wasLit() && S.setup) toast('Everything done. The night is yours.'); }
function setStep(g, s, done) { s.done = done; s.doneOn = done ? today() : null; S.tasks.filter(k => k.stepId === s.id).forEach(k => { k.done = done; k.doneOn = s.doneOn; }); }

/* ---------- Actions ---------- */
const ACT = {
  close: () => $('#dlg').close(),
  task: id => moved(() => { const k = byId(S.tasks, id), done = !k.done; k.done = done; k.doneOn = done ? today() : null; const g = byId(S.goals, k.goalId), s = g?.steps.find(s => s.id === k.stepId); if (s) setStep(g, s, done); }),
  star: id => { const k = byId(S.tasks, id); k.star = !k.star; commit(); },
  habit: (id, el) => moved(() => { const h = byId(S.habits, id), d = el.dataset.day, c = count(h, d), n = c >= h.target ? 0 : h.target > 10 ? null : c + 1; if (n == null) return askCount(h, d); setCount(h, d, n); }),
  mood: (v, el) => { const j = S.journal[el.dataset.day] ||= {}; j.mood = j.mood === +v ? null : +v; commit(); },
  editTask: id => { const k = byId(S.tasks, id); dialog(`<h2>Edit task</h2><label class="f">Task<input name="text" required value="${esc(k.text)}" autofocus autocomplete="off"></label><label class="f">When<input name="due" type="date" value="${k.due || ''}"></label><p class="muted small" style="margin:-8px 0 16px">Clear the date to keep it for someday.</p>${k.stepId ? '' : goalSelect(k.goalId)}${foot('Save task', go('dropTask', id, 'Delete', 'btn danger'))}`, f => { if (!f.get('text').trim()) return false; k.text = f.get('text').trim(); k.due = f.get('due') || null; if (!k.stepId) k.goalId = f.get('goalId') || null; commit(); }); },
  dropTask: id => { ACT.close(); remove('tasks', id, 'Task deleted'); },
  editHabit: id => { const h = byId(S.habits, id); dialog(`<h2>${h ? 'Edit habit' : 'Add a habit'}</h2><label class="f">Habit<input name="name" required value="${esc(h?.name)}" autofocus autocomplete="off" placeholder="Read"></label>
    <fieldset><legend>On these days</legend><div class="chips">${WEEK.map(d => `<label class="chip"><input type="checkbox" name="days" value="${d}" ${!h || h.days.includes(d) ? 'checked' : ''}>${DAYS[d]}</label>`).join('')}</div></fieldset>
    <div class="two"><label class="f">How many a day<input name="target" type="number" min="1" step="any" required value="${h?.target || 1}"></label><label class="f">Counted in<input name="unit" value="${esc(h?.unit)}" placeholder="pages, glasses, minutes" autocomplete="off"></label></div>${goalSelect(h?.goalId)}${foot(h ? 'Save habit' : 'Add habit', h && go('pauseHabit', id, 'Pause', 'btn danger'))}`,
    f => { const days = f.getAll('days').map(Number), x = { name: f.get('name').trim(), days, target: +f.get('target'), unit: f.get('unit').trim(), goalId: f.get('goalId') || null }; if (!x.name) return false; if (!days.length) { toast('Pick at least one day'); $('#dlg [name=days]').focus(); return false; } h ? Object.assign(h, x) : newHabit(x); commit(); }); },
  pauseHabit: id => { ACT.close(); const h = byId(S.habits, id); h.archived = today(); commit(); toast('Habit paused. Its history is kept.', () => delete h.archived); },
  resumeHabit: id => { const h = byId(S.habits, id); delete h.archived; h.created = today(); commit(); },
  dropHabit: id => remove('habits', id, 'Habit deleted', () => { for (const d in S.log) delete S.log[d][id]; save(); }),
  editVow: id => { const v = byId(S.vows, id); dialog(`<h2>${v ? 'Edit vow' : 'Make a vow'}</h2><label class="f">I’m giving up<input name="name" required value="${esc(v?.name)}" autofocus autocomplete="off" placeholder="Smoking"></label><div class="two"><label class="f">For how many days<input name="days" type="number" min="2" max="365" required value="${v?.days || 21}"></label><label class="f">Clean since<input name="start" type="date" required max="${today()}" value="${v?.start || today()}"></label></div><label class="f">One free day a week<select name="free"><option value="">None</option>${WEEK.map(d => `<option value="${d}" ${v?.free === d ? 'selected' : ''}>${DAYS[d]}</option>`).join('')}</select></label>${foot(v ? 'Save vow' : 'Make this vow', v && go('dropVow', id, 'Delete', 'btn danger'))}`, f => {
    const x = { name: f.get('name').trim(), days: Math.round(+f.get('days')), start: f.get('start'), free: f.get('free') === '' ? null : +f.get('free') }; if (!x.name || !validDate(x.start)) return false; v ? Object.assign(v, x) : S.vows.push({ id: uid(), slips: [], ...x }); commit(); }); },
  slip: id => { const v = byId(S.vows, id), old = v.start; v.slips.push({ d: today(), kept: kept(v) }); v.start = today(); commit(); toast('Back to day 1. The days you kept still count.', () => { v.slips.pop(); v.start = old; }); },
  longerVow: id => { const v = byId(S.vows, id); v.days *= 2; commit(); },
  dropVow: id => { ACT.close(); remove('vows', id, 'Vow deleted'); },
  dreamTab: n => { ui.dream = +n; render(); },
  editDream: id => { const x = byId(S.dreams, id); dialog(`<h2>${x ? 'Edit dream' : 'Add a dream'}</h2><label class="f">What do you want?<input name="title" required value="${esc(x?.title)}" autocomplete="off" placeholder="A road trip to Ladakh" ${x ? '' : 'autofocus'}></label>
    <label class="shot" data-shot>${x?.cover ? `<img src="${furl(x.cover)}" alt="">` : ''}<span>Choose a picture, or paste a screenshot</span><input name="cover" type="file" accept="image/png,image/jpeg,image/gif,image/webp"></label>
    <fieldset><legend>How much does it matter?</legend><div class="chips">${PRIO.map((l, i) => `<label class="chip"><input type="radio" name="prio" value="${i}" ${i === (x?.prio ?? 2) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset><fieldset><legend>Where is it now?</legend><div class="chips">${DSTAGE.map((l, i) => `<label class="chip"><input type="radio" name="stage" value="${i}" ${i === (x?.stage ?? 0) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
    <div class="two"><label class="f">Price<input name="price" type="number" min="0" step="any" value="${x?.price || ''}" placeholder="₹"></label><label class="f">Saved so far<input name="saved" type="number" min="0" step="any" value="${x?.saved || ''}" placeholder="₹"></label><label class="f">By when<input name="by" type="date" value="${x?.by || ''}"></label><label class="f">Link<input name="url" value="${esc(x?.url)}" placeholder="https://" autocomplete="off"></label></div><label class="f">Notes<textarea name="note">${esc(x?.note)}</textarea></label>${foot(x ? 'Save dream' : 'Add dream', x && go('dropDream', id, 'Delete', 'btn danger'))}`, f => {
      const title = f.get('title').trim(); if (!title) return false; const o = x || { id: uid(), created: Date.now(), cover: null, stage: 0, doneOn: null }; Object.assign(o, { title, prio: +f.get('prio'), price: +f.get('price') || null, saved: +f.get('saved') || 0, by: f.get('by') || null, url: f.get('url').trim(), note: f.get('note') }); setDream(o, +f.get('stage')); if (!x) { S.dreams.push(o); ui.dream = -1; } commit(); const img = f.get('cover'); if (img?.size) setCover(o.id, img); }); },
  saveUp: id => { const x = byId(S.dreams, id); dialog(`<h2>${esc(x.title)}</h2><p class="muted" style="margin-bottom:16px">${cash(x.price - (x.saved || 0))} to go.</p><label class="f">Add to savings<input name="n" type="number" min="0.01" step="any" required placeholder="₹" autofocus></label>${foot('Add savings')}`, f => { x.saved = num((x.saved || 0) + +f.get('n')); if (x.stage === 0) x.stage = 1; commit(); toast(x.saved >= x.price ? `${x.title} is fully saved for` : `${pct(x.saved / x.price)}% of the way to ${x.title}`); }); },
  winDream: id => { const x = byId(S.dreams, id), was = x.stage; setDream(x, 2); commit(); toast(`Achieved: ${x.title}`, () => setDream(x, was)); },
  dropDream: id => { ACT.close(); remove('dreams', id, 'Dream deleted', dropCover); },
  budget: () => dialog(`<h2>Monthly budget</h2><label class="f">Spend no more than<input name="n" type="number" min="0" step="any" value="${S.budget || ''}" placeholder="₹" autofocus></label><p class="muted small">Leave it empty to remove the budget.</p>${foot('Save budget')}`, f => { S.budget = +f.get('n') || null; commit(); }),
  earnTarget: () => { const y = today().slice(0, 4); dialog(`<h2>Earning target for ${y}</h2><label class="f">I want to earn<input name="n" type="number" min="0" step="any" value="${S.earnTarget[y] || ''}" placeholder="₹" autofocus></label>${foot('Save target')}`, f => { S.earnTarget[y] = +f.get('n') || null; commit(); }); },
  earn: () => dialog(`<h2>Add a payment</h2><label class="f">Amount<input name="amt" type="number" min="0.01" step="any" required placeholder="₹" autofocus></label><label class="f">From<input name="what" autocomplete="off"></label><label class="f">Received on<input name="d" type="date" required value="${today()}" max="${today()}"></label>${foot('Add payment')}`, f => { S.earnings.push({ id: uid(), d: f.get('d'), amt: +f.get('amt'), what: f.get('what').trim() }); commit(); toast(`${cash(+f.get('amt'))} added`); }),
  editMoney: (id, el) => { const k = el.dataset.list, x = byId(S[k], id); dialog(`<h2>Edit ${k === 'spends' ? 'spending' : 'payment'}</h2><label class="f">Amount<input name="amt" type="number" min="0.01" step="any" required value="${x.amt}"></label><label class="f">${k === 'spends' ? 'What was it for?' : 'From'}<input name="what" value="${esc(x.what)}" autocomplete="off"></label>${k === 'spends' ? `<label class="f">Category<input name="cat" list="cats" value="${esc(x.cat)}" autocomplete="off"></label>` : ''}<label class="f">Date<input name="d" type="date" required value="${x.d}" max="${today()}"></label>${k === 'spends' ? `<fieldset><legend>Tags</legend>${tagPick(tagsOf(x))}</fieldset><fieldset><legend>Screenshots</legend>${(x.shots || []).map(f => `<div class="snap"><a href="${furl(f)}" target="_blank"><img src="${furl(f)}" alt="Screenshot, opens full size"></a>${go('dropShot', f.id, 'Remove', 'link small', `data-item="${id}"`)}</div>`).join('')}${shotPick('Add a screenshot')}</fieldset>` : ''}${foot('Save', go('dropMoney', id, 'Delete', 'btn danger', `data-list="${k}"`))}`, f => { Object.assign(x, { amt: +f.get('amt'), what: f.get('what').trim(), d: f.get('d') }); if (k === 'spends') { x.cat = f.get('cat').trim() || 'Other'; x.tags = addTags(f); } commit(); if (k === 'spends') addShots(id, f.getAll('shots')); }); },
  dropMoney: (id, el) => { ACT.close(); remove(el.dataset.list, id, 'Entry deleted', x => (x.shots || []).forEach(f => api(`/api/files/${f.id}`, { method: 'DELETE' }))); },
  dropShot: (id, el) => { const x = byId(S.spends, el.dataset.item); x.shots = x.shots.filter(f => f.id !== id); commit(); el.closest('.snap').remove(); api(`/api/files/${id}`, { method: 'DELETE' }); },
  moneyTag: k => { ui.mtag = ui.mtag === k ? '' : k; render(); },
  editTags: () => dialog(`<h2>Edit tags</h2><p class="muted" style="margin-bottom:16px">Rename a tag, or clear it to delete it. Your spending stays.</p>${S.spendTags.map(t => `<label class="f">${esc(t)}<input name="t" value="${esc(t)}" autocomplete="off"></label>`).join('')}<label class="f">New tag<input name="new" autocomplete="off"></label>${foot('Save tags')}`, f => {
    const now = f.getAll('t').map(t => t.trim().replace(/^#/, '')), map = Object.fromEntries(S.spendTags.map((t, i) => [t, now[i]])); S.spends.forEach(x => { x.tags = [...new Set(tagsOf(x).map(t => t in map ? map[t] : t).filter(Boolean))]; }); S.spendTags = [...new Set([...now, f.get('new').trim().replace(/^#/, '')].filter(Boolean))]; commit(); }),
  goalTab: v => { ui.goal = v; render(); },
  editGoal: id => { const g = byId(S.goals, id), type = g?.type || 'steps'; dialog(`<h2>${g ? 'Edit goal' : 'Set a goal'}</h2><label class="f">Goal<input name="title" required value="${esc(g?.title)}" autofocus autocomplete="off"></label><label class="f">Why it matters<input name="why" value="${esc(g?.why)}" autocomplete="off" placeholder="You’ll read this on the hard days"></label><label class="f">By when<input name="deadline" type="date" value="${g?.deadline || ''}"></label>
    ${g ? '' : `<fieldset><legend>Measure it by</legend><div class="chips"><label class="chip"><input type="radio" name="type" value="steps" checked>Steps to finish</label><label class="chip"><input type="radio" name="type" value="number">A number to reach</label></div></fieldset><div data-for="steps"><label class="f">First steps, one per line<textarea name="steps"></textarea></label></div>`}
    <div data-for="number" ${type === 'number' ? '' : 'hidden'}><div class="two"><label class="f">Starting at<input name="start" type="number" step="any" value="${g?.start ?? 0}"></label><label class="f">Reach<input name="target" type="number" step="any" value="${g?.type === 'number' ? g.target : ''}"></label></div><label class="f">Unit<input name="unit" value="${esc(g?.unit)}" placeholder="km, books, kg" autocomplete="off"></label></div>
    ${foot(g ? 'Save goal' : 'Set goal', g && go('dropGoal', id, 'Delete', 'btn danger'))}`, f => {
      const ty = g ? type : f.get('type'), x = { title: f.get('title').trim(), why: f.get('why').trim(), deadline: f.get('deadline') || null };
      if (!x.title) return false;
      if (ty === 'number') { if (f.get('target') === '' || f.get('start') === '' || +f.get('target') === +f.get('start')) { toast('Give a number to reach that differs from the start'); $('#dlg [name=target]').focus(); return false; } Object.assign(x, { start: +f.get('start'), target: +f.get('target'), unit: f.get('unit').trim() }); if (!g) x.current = x.start; else if (!g.history.length) x.current = x.start; }
      if (g) Object.assign(g, x); else { newGoal({ ...x, type: ty, steps: ty === 'steps' ? f.get('steps').split('\n').map(s => s.trim()).filter(Boolean).map(text => ({ id: uid(), text, done: false })) : [] }); ui.goal = 'active'; }
      commit();
    }); },
  dropGoal: id => { ACT.close(); remove('goals', id, 'Goal deleted'); },
  newCollection: () => dialog(`<h2>New collection</h2><fieldset><legend>Start from</legend><div class="chips">${[...TEMPLATES, ['My own', 'box']].map(([n], i) => `<label class="chip"><input type="radio" name="tpl" value="${i}" ${i ? '' : 'checked'}>${n}</label>`).join('')}</div></fieldset><div data-own hidden><label class="f">Name<input name="name" autocomplete="off" placeholder="Albums"></label><label class="f">Stages, in order<input name="stages" value="To do, Doing, Done" autocomplete="off"></label></div>${foot('Create collection')}`, f => {
    const t = TEMPLATES[+f.get('tpl')], name = t ? t[0] : f.get('name').trim(), stages = t ? t[2] : f.get('stages').split(',').map(x => x.trim()).filter(Boolean);
    if (!name || stages.length < 2) { toast('Give it a name and at least two stages'); return false; }
    const c = { id: uid(), name, icon: t ? t[1] : 'box', stages: [...stages] }; S.collections.push(c); commit(); location.hash = `vault/c-${c.id}`;
  }),
  editCollection: id => { const c = byId(S.collections, id); dialog(`<h2>Edit collection</h2><label class="f">Name<input name="name" required value="${esc(c.name)}" autofocus autocomplete="off"></label>${c.stages.map((x, i) => `<label class="f">Stage ${i + 1}<input name="stage" required value="${esc(x)}" autocomplete="off"></label>`).join('')}${foot('Save collection', go('dropCollection', id, 'Delete', 'btn danger'))}`, f => { const st = f.getAll('stage').map(x => x.trim()); if (!f.get('name').trim() || st.some(x => !x)) return false; c.name = f.get('name').trim(); c.stages = st; commit(); }); },
  dropCollection: id => { ACT.close(); location.hash = 'vault'; remove('collections', id, 'Collection deleted', () => { const gone = inCol(id); S.entries = S.entries.filter(e => e.col !== id); save(); gone.forEach(dropCover); }); },
  stage: (n, el) => { ui.stage = { id: el.dataset.col, n: +n }; render(); },
  advance: id => { const e = byId(S.entries, id), c = byId(S.collections, e.col); setStage(e, c, e.stage + 1); commit(); toast(`${e.title}: ${c.stages[e.stage].toLowerCase()}`); },
  editEntry: id => { const e = byId(S.entries, id), c = byId(S.collections, e.col); dialog(`<h2>${esc(e.title)}</h2><label class="f">Title<input name="title" required value="${esc(e.title)}" autocomplete="off"></label><fieldset><legend>Stage</legend><div class="chips">${c.stages.map((x, i) => `<label class="chip"><input type="radio" name="stage" value="${i}" ${i === e.stage ? 'checked' : ''}>${esc(x)}</label>`).join('')}</div></fieldset>
    <fieldset><legend>Rating</legend><div class="rate">${[5, 4, 3, 2, 1].map(n => `<label><input type="radio" name="rating" value="${n}" aria-label="${n} of 5" ${n === e.rating ? 'checked' : ''}>★</label>`).join('')}</div></fieldset><label class="f">Notes<textarea name="note">${esc(e.note)}</textarea></label><label class="f">${e.cover ? 'Change the cover' : 'Cover image'}<input name="cover" type="file" accept="image/png,image/jpeg,image/gif,image/webp"></label>${foot('Save', go('dropEntry', id, 'Delete', 'btn danger'))}`, f => {
      if (!f.get('title').trim()) return false; e.title = f.get('title').trim(); e.note = f.get('note'); e.rating = +f.get('rating') || null; setStage(e, c, +f.get('stage')); commit(); const img = f.get('cover'); if (img?.size) setCover(id, img); }); },
  dropEntry: id => { ACT.close(); remove('entries', id, 'Deleted', dropCover); },
  achieve: id => { const g = byId(S.goals, id); g.achieved = today(); commit(); toast(`Achieved: ${g.title}`, () => delete g.achieved); },
  reopenGoal: id => { delete byId(S.goals, id).achieved; ui.goal = 'active'; commit(); },
  step: (id, el) => moved(() => { const g = byId(S.goals, el.dataset.goal), s = byId(g.steps, id); setStep(g, s, !s.done); }),
  stepToday: (id, el) => { const g = byId(S.goals, el.dataset.goal), s = byId(g.steps, id); newTask(s.text, today(), { goalId: g.id, stepId: s.id }); commit(); toast('Added to today’s tasks'); },
  closeDay: d => {
    const j = S.journal[d] ||= {}, tm = add(d, 1); j.closed = Date.now();
    if (d === today()) (j.plan || []).forEach((p, i) => { const k = S.tasks.find(k => k.planKey === `${d}:${i}`), text = (p || '').trim(); if (k && !k.done) { if (text) k.text = text; else S.tasks = S.tasks.filter(x => x !== k); } else if (!k && text) newTask(text, tm, { planKey: `${d}:${i}`, star: i === 0 }); });
    commit(); const s = stats(d).score; toast(`Day closed${s == null ? '' : ` at ${pct(s)}%`}. ${d === today() ? 'Rest well.' : ''}`);
  },
  newItem: kind => { const v = newItem({ kind }); ui.edit = v.id; save(); location.hash = `vault/${v.id}`; setTimeout(() => $('#v-title')?.focus(), 60); },
  editItem: id => { ui.edit = ui.edit === id ? null : id; render(); },
  pin: id => { const v = byId(S.vault, id); v.pinned = !v.pinned; commit(); },
  dropItem: id => { ui.edit = null; location.hash = 'vault'; remove('vault', id, 'Deleted from the vault', v => v.files.forEach(f => api(`/api/files/${f.id}`, { method: 'DELETE' }))); },
  dropFile: (id, el) => { const v = byId(S.vault, el.dataset.item), i = v.files.findIndex(f => f.id === id), [f] = v.files.splice(i, 1); commit(); toast('File removed', () => v.files.splice(i, 0, f), () => api(`/api/files/${id}`, { method: 'DELETE' })); },
  check: (id, el) => { const v = byId(S.vault, id), l = v.body.split('\n'), i = +el.dataset.lineNo; l[i] = l[i].replace(/\[([ xX])\]/, (m, c) => c === ' ' ? '[x]' : '[ ]'); v.body = l.join('\n'); v.updated = Date.now(); commit(); },
  kind: k => { ui.kind = ui.kind === k ? '' : k; render(); }, tag: k => { ui.tag = ui.tag === k ? '' : k; render(); },
  year: n => { ui.year += +n; render(); },
  editTracker: id => { const k = byId(S.trackers, id), r = Object.keys(S.readings[id] || {}).sort().reverse(); dialog(`<h2>${k ? 'Edit' : 'Track a number'}</h2><label class="f">What<input name="name" required value="${esc(k?.name)}" placeholder="Sleep" autofocus autocomplete="off"></label><label class="f">Unit<input name="unit" value="${esc(k?.unit)}" placeholder="hours" autocomplete="off"></label>${r.length ? `<fieldset><legend>Entries</legend><ul class="list" style="max-height:220px;overflow:auto">${r.map(d => `<li><span class="t">${near(d)}</span><span class="count">${num(S.readings[id][d])}</span>${go('dropReading', id, 'Remove', 'link small', `data-day="${d}"`)}</li>`).join('')}</ul></fieldset>` : ''}${foot('Save', k && go('dropTracker', id, 'Delete', 'btn danger'))}`, f => { const x = { name: f.get('name').trim(), unit: f.get('unit').trim() }; if (!x.name) return false; k ? Object.assign(k, x) : S.trackers.push({ id: uid(), ...x }); commit(); }); },
  dropReading: (id, el) => { delete S.readings[id][el.dataset.day]; commit(); el.closest('li').remove(); },
  dropTracker: id => { ACT.close(); remove('trackers', id, 'Tracker deleted', () => { delete S.readings[id]; save(); }); },
  capture: () => dialog(`<h2>Add something</h2><fieldset><div class="chips">${['Task', 'Note', 'Idea', 'Link', 'Journal'].map((k, i) => `<label class="chip"><input type="radio" name="kind" value="${k}" ${i ? '' : 'checked'}>${k}</label>`).join('')}</div></fieldset><label class="f">What’s on your mind?<textarea name="text" required autofocus></textarea></label><div data-cap="Task"><label class="f">When<input name="due" type="date" value="${today()}"></label></div>${foot('Add')}`, f => {
    const text = f.get('text').trim(), kind = f.get('kind'), [first, ...rest] = text.split('\n'); if (!text) return false;
    if (kind === 'Task') { text.split('\n').map(s => s.trim()).filter(Boolean).forEach(s => newTask(s, f.get('due'))); toast(f.get('due') ? `Added for ${near(f.get('due')).toLowerCase() === 'today' ? 'today' : near(f.get('due'))}` : 'Added for someday'); }
    else if (kind === 'Journal') { const j = S.journal[today()] ||= {}; j.note = [j.note, text].filter(Boolean).join('\n\n'); toast('Added to today’s journal'); }
    else { newItem({ kind, title: first.slice(0, 120), url: kind === 'Link' ? first : '', body: (first.length > 120 ? text : rest.join('\n')).trim() }); toast('Added to the vault'); }
    commit();
  }),
  search: () => { dialog(`<h2>Search everything</h2><input id="sq" type="search" aria-label="Search everything" autofocus autocomplete="off" placeholder="Notes, tasks, goals, journal"><div class="results"></div>`, () => { ($('.results .sel') || $('.results a'))?.click(); return false; }); results(''); },
  focusStart: m => { const label = $('#focusLabel')?.value.trim() || ''; local.set('cave-focus', { start: Date.now(), mins: +m, label }); $('#focus').innerHTML = focusBox(); tickFocus(); },
  focusStop: () => { const f = local.get('cave-focus'); if (f) endFocus(f, Math.min(f.mins, Math.floor((Date.now() - f.start) / 6e4))); },
  fromSanctum: () => sanctum(new Blob([localStorage.getItem('sanctum.v1')])),
  connect: () => dialog(`<h2>Sync between devices</h2><p class="muted" style="margin-bottom:14px">Your data goes to a private GitHub repository that only you can open. Do steps 1 and 2 once. Do step 3 on every device, with the same token.</p>
    <p style="margin-bottom:10px">1. <a href="https://github.com/new?name=cave-data&visibility=private" target="_blank" rel="noopener noreferrer">Create the repository</a>. The name and Private are filled in, so scroll down and press “Create repository”.</p><p style="margin-bottom:16px">2. <a href="https://github.com/settings/personal-access-tokens/new?name=The+Cave&expires_in=365&contents=write" target="_blank" rel="noopener noreferrer">Make a token</a>. GitHub may email you a code first. Choose “Only select repositories” and pick cave-data. Check that Contents says “Read and write”, then generate the token and copy it.</p>
    <label class="f">3. Repository<input name="repo" required value="${esc(sync?.repo || (/\.github\.io$/.test(location.hostname) ? location.hostname.split('.')[0] + '/cave-data' : ''))}" placeholder="your-username/cave-data" autocomplete="off" autocapitalize="off" spellcheck="false"></label><label class="f">Token<input name="token" type="password" required placeholder="github_pat_…" autocomplete="off"></label><p class="muted small">The token stays in this browser.</p><p class="alarm" id="connectMsg" role="alert"></p>${foot('Connect')}`, f => { connectSync(f.get('repo').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$|\.git$/, ''), f.get('token').trim()); return false; }),
  syncNow: () => syncNow(true),
  disconnect: () => { sync = null; local.set('cave-sync', null); syncBox(); toast('Sync is off on this device. Your data is still here.'); },
  phone: async what => { try { const r = await api('/api/phone', { method: 'POST', body: JSON.stringify({ do: what }) }); if (!r.ok) throw new Error((await r.json()).error); if (what === 'forget') toast('All phones have been signed out'); } catch (e) { toast(e.message); } phoneBox(); },
  export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' })); a.download = `the-cave-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); },
  quit: async () => { await flush(); if (dirty || saving) return toast('Still saving. Try again in a moment.'); try { await api('/api/quit', { method: 'POST' }); } catch { } ready = false; $('#nav').innerHTML = ''; $('#main').innerHTML = '<div class="page"><h1>Lights out</h1><p class="muted" style="margin-top:12px">Everything is saved. Double-click “Open The Cave” when you’re back.</p></div>'; }
};
const dropCover = e => e.cover && api(`/api/files/${e.cover.id}`, { method: 'DELETE' });
async function setCover(id, f) {
  toast('Uploading the picture');
  try { const r = await api('/api/files', { method: 'POST', body: f }), j = await r.json(); if (!r.ok) throw 0; const e = byId(S.entries, id) || byId(S.dreams, id); if (!e) return; dropCover(e); e.cover = { id: j.id, name: f.name, size: f.size, type: f.type }; commit(); toast('Picture added'); } catch { toast('The picture didn’t upload. Try again.'); }
}
async function addShots(id, files) {
  files = files.filter(f => f?.size); if (!files.length) return; let ok = 0;
  toast(`Uploading ${pl(files.length, 'screenshot')}`);
  for (const f of files) try { const r = await api('/api/files', { method: 'POST', body: f }), j = await r.json(); if (!r.ok) throw 0; const x = byId(S.spends, id); if (!x) return; (x.shots ||= []).push({ id: j.id, name: f.name, size: f.size, type: f.type }); save(); ok++; } catch { }
  if (!$('#dlg').open && !filling()) render(); toast(ok === files.length ? `${pl(ok, 'screenshot')} saved with the spending` : `${pl(files.length - ok, 'screenshot')} didn’t upload. Open the entry to try again.`);
}
function setCount(h, d, n) { const l = S.log[d] ||= {}; if (n > 0) l[h.id] = n; else delete l[h.id]; }
function askCount(h, d) { setTimeout(() => dialog(`<h2>${esc(h.name)}</h2><label class="f">${esc(h.unit || 'Amount')} ${near(d).toLowerCase() === 'today' ? 'today' : `on ${fmt(d)}`}<input name="n" type="number" min="0" step="any" required value="${count(h, d) || h.target}" autofocus></label>${foot('Save')}`, f => moved(() => setCount(h, d, +f.get('n'))))); }

const FORM = {
  addTask(f, el) { const text = f.get('text').trim(); if (!text) return; newTask(text, el.dataset.due || f.get('due')); commit(); $('#addTask').focus(); },
  spend(f) { const id = uid(), tags = addTags(f), c = f.get('cat').trim(), cat = cats().find(x => x.toLowerCase() === c.toLowerCase()) || c || 'Other'; S.spends.push({ id, d: f.get('d'), amt: +f.get('amt'), what: f.get('what').trim(), cat, tags, shots: [] }); commit(); $('.spend').reset(); if (innerWidth > 760) $('#spendAmt').focus(); toast(`${cash(+f.get('amt'))} logged under ${cat}`); addShots(id, f.getAll('shots')); },
  addEntry(f, el) { const title = f.get('text').trim(); if (!title) return; S.entries.push({ id: uid(), col: el.dataset.id, title, stage: 0, rating: null, note: '', cover: null, created: Date.now() }); if (ui.stage) ui.stage.n = -1; commit(); $('#addEntry').focus(); },
  addStep(f, el) { const text = f.get('text').trim(); if (!text) return; byId(S.goals, el.dataset.id).steps.push({ id: uid(), text, done: false }); commit(); $(`#step-${el.dataset.id}`)?.focus(); },
  goalNum(f, el) { const g = byId(S.goals, el.dataset.id); g.current = +f.get('v'); g.history = g.history.filter(h => h.d !== today()).concat({ d: today(), v: g.current }); commit(); toast(`${g.title} is now ${pct(progress(g))}% there`); },
  reading(f, el) { (S.readings[el.dataset.id] ||= {})[f.get('d')] = +f.get('v'); commit(); toast('Logged'); },
  setup(f) { S.name = f.get('name').trim(); const g = f.get('goal').trim() ? newGoal({ title: f.get('goal').trim(), deadline: f.get('deadline') || null }) : null; f.getAll('habit').forEach(name => newHabit(name === 'Drink water' ? { name, target: 8, unit: 'glasses' } : { name })); S.setup = true; lastP = 0; location.hash = 'today'; commit(); scrollTo(0, 0); },
  settings(f) { S.name = f.get('name').trim(); S.reportTime = f.get('reportTime'); S.rain = !!f.get('rain'); commit(); toast('Changes saved'); }
};

function results(q) {
  q = q.trim().toLowerCase(); const out = [], has = s => (s || '').toLowerCase().includes(q), push = (t, k, h) => out.push([t, k, h]);
  if (q) {
    S.vault.filter(v => hay(v).includes(q)).forEach(v => push(v.title || 'Untitled', v.kind, `#vault/${v.id}`));
    S.entries.filter(e => has(e.title) || has(e.note)).forEach(e => { const c = byId(S.collections, e.col); if (c) push(e.title, esc(c.name), `#vault/c-${c.id}`); });
    S.goals.filter(g => has(g.title) || has(g.why) || g.steps.some(s => has(s.text))).forEach(g => push(g.title, 'Goal', '#goals'));
    S.tasks.filter(k => has(k.text)).forEach(k => push(k.text, k.done ? 'Done task' : 'Task', '#tasks'));
    S.dreams.filter(x => has(x.title) || has(x.note)).forEach(x => push(x.title, 'Dream', '#dreams'));
    S.vows.filter(v => has(v.name)).forEach(v => push(v.name, 'Vow', '#habits'));
    S.spends.filter(x => has(x.what) || has(x.cat) || tagsOf(x).some(has)).forEach(x => push(`${x.what || x.cat}, ${cash(x.amt)}`, 'Spending', '#money'));
    S.habits.filter(h => has(h.name)).forEach(h => push(h.name, 'Habit', '#habits'));
    Object.entries(S.journal).filter(([, j]) => has([j.win, j.lesson, j.note].join(' '))).forEach(([d]) => push(long(d), 'Journal', `#journal/${d}`));
  }
  Object.entries({ ...PAGES, settings: 'Settings' }).filter(([, v]) => has(v)).forEach(([k, v]) => push(v, 'Page', `#${k}`));
  $('.results').innerHTML = out.slice(0, 12).map(([t, k, h], i) => `<a href="${h}" class="${i ? '' : 'sel'}"><span>${esc(t)}</span><small>${k}</small></a>`).join('') || '<p class="empty">Nothing found.</p>';
}

/* ---------- Sync ----------
   Each device keeps a full copy. A sync compares three versions: what this device had
   after its last sync, what it has now, and what the private repository has. Changes from
   both sides are kept. State and files go up in one commit, which GitHub refuses if
   another device got there first; then we merge again. */
let sync = local.get('cave-sync'), syncing = null, syncTimer, syncNote = '';
const isObj = x => x && typeof x === 'object' && !Array.isArray(x), copy = x => JSON.parse(JSON.stringify(x));
function same(a, b) {
  if (a === b) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return a == null && b == null;
  const ks = new Set([...Object.keys(a), ...Object.keys(b)]); for (const k of ks) if (!same(a[k], b[k])) return false; return true;
}
function merge(b, l, r, key = '', top = '') {
  if (same(l, r) || same(r, b)) return l; if (same(l, b)) return r;
  if (l == null || r == null) return l ?? r;                      // deleted on one side, changed on the other: keep the change
  if (isObj(l) && isObj(r)) { const o = {}, B = isObj(b) ? b : {}; for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) { const v = merge(B[k], l[k], r[k], k, top || k); if (v !== undefined) o[k] = v; } return o; }
  if (Array.isArray(l) && Array.isArray(r)) {
    const B = Array.isArray(b) ? b : [], all = [...l, ...r];
    if (all.every(x => isObj(x) && x.id)) { const seen = new Set(), out = []; for (const { id } of all) { if (seen.has(id)) continue; seen.add(id); const v = merge(byId(B, id), byId(l, id), byId(r, id), '', top); if (v != null) out.push(v); } return out; }
    if (key === 'tags' || key === 'spendTags') return [...new Set(all)].filter(x => !B.includes(x) || (l.includes(x) && r.includes(x)));
    return l;
  }
  if (top === 'focus' && typeof l === 'number' && typeof r === 'number') return l + r - (b || 0);
  if (typeof l === 'string' && typeof r === 'string' && ['note', 'body', 'win', 'lesson'].includes(key)) return l.includes(r) ? l : r.includes(l) ? r : `${l}\n\n${r}`;
  return l;
}
const kv = (mode, run) => new Promise((ok, no) => { const o = indexedDB.open('cave-sync', 1); o.onupgradeneeded = () => o.result.createObjectStore('kv'); o.onerror = () => no(o.error); o.onsuccess = () => { const t = o.result.transaction('kv', mode), q = run(t.objectStore('kv')); t.oncomplete = () => { o.result.close(); ok(q.result); }; t.onabort = () => no(t.error); }; });
const getBase = () => kv('readonly', s => s.get('base')), setBase = v => kv('readwrite', s => { s.delete('sent'); return s.put(v, 'base'); }), getSent = () => kv('readonly', s => s.get('sent')), setSent = v => kv('readwrite', s => s.put(v, 'sent'));
const filesOf = d => [...d.entries.map(e => e.cover), ...d.dreams.map(e => e.cover), ...d.vault.flatMap(v => v.files), ...d.spends.flatMap(x => x.shots || [])].filter(f => /^[0-9a-f]{32}$/.test(f?.id || ''));
const BIG = 40 * 2 ** 20;
async function gh(path, opt = {}, who = sync) {
  let r; try { r = await fetch(`https://api.github.com/repos/${who.repo}${path}`, { ...opt, cache: 'no-store', headers: { Authorization: `Bearer ${who.token}`, Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } }); } catch { throw Object.assign(new Error('Offline. It will sync when you’re back.'), { status: 0 }); }
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'GitHub didn’t accept the token. It may have expired.' : r.status === 404 ? 'That repository wasn’t found, or the token can’t open it.' : r.status === 403 || r.status === 429 ? 'The token can’t save to that repository. Give it Contents “Read and write” in step 2.' : `GitHub had a problem (${r.status}). It will try again.`), { status: r.status });
  return opt.raw === 'text' ? r.text() : opt.raw ? r.blob() : r.json();
}
const post = (path, body, method = 'POST') => gh(path, { method, body: JSON.stringify(body) });
const b64 = blob => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.slice(f.result.indexOf(',') + 1)); f.onerror = no; f.readAsDataURL(blob); });
async function connectSync(repo, token) {
  const say = m => { if ($('#connectMsg')) $('#connectMsg').textContent = m; };
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return say('Write the repository as your-username/cave-data.');
  say('Connecting…');
  try {
    const who = { repo, token }, info = await gh('', {}, who).catch(e => { throw e.status === 404 ? new Error(`GitHub can’t find ${repo} with this token. Check that you created it in step 1, and picked it for the token in step 2.`) : e; });
    if (!info.private) return say('That repository is public, so anyone could read your data. Make it private first.');
    if (sync?.repo !== repo) await setBase(null);
    sync = { ...who, branch: info.default_branch || 'main' }; local.set('cave-sync', sync);
    say('Connected. Copying your data…'); navigator.storage?.persist?.(); await syncing; await syncNow();
    if (syncNote) { const m = syncNote; sync = null; local.set('cave-sync', null); syncBox(); return say(m); }
    $('#dlg').close(); await syncNow(); toast('Sync is on');
  } catch (e) { say(e.message); }
}
const soonSync = () => { if (sync) { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 6000); } };
const canApply = () => !busy() && !ui.edit && !$('#toast button');
function syncNow(loud) {
  if (!sync || !ready) return; if (syncing) return syncing;
  const mine = sync; syncNote = 'Syncing…'; syncBox();
  return syncing = (async () => {
    try { let n = 0; while (await syncOnce(mine) === 'again') if (++n > 4) throw new Error('Another device is syncing. It will try again.'); if (sync === mine) { sync.last = Date.now(); local.set('cave-sync', sync); } syncNote = ''; if (loud === true) toast('Everything is synced'); }
    catch (e) { syncNote = e.message; if (loud === true) toast(e.message); }
    syncing = null; syncBox();
  })();
}
async function syncOnce(who) {
  const g = (p, o) => gh(p, o, who), send = (p, b, m = 'POST') => g(p, { method: m, body: JSON.stringify(b) });
  let head; try { head = (await g(`/git/ref/heads/${who.branch}`)).object.sha; }
  catch (e) { if (e.status !== 409 && e.status !== 404) throw e; await send('/contents/README.md', { message: 'Start', content: btoa('Private data for The Cave. Do not edit by hand.\n') }, 'PUT'); head = (await g(`/git/ref/heads/${who.branch}`)).object.sha; }
  // An upload that landed but was cut off before we noted it: what we sent is the shared starting point now
  const sent = await getSent();
  if (sent?.repo === who.repo && (sent.sha === head || await g(`/compare/${sent.sha}...${head}`).then(c => c.status === 'ahead', e => { if (e.status === 404) return false; throw e; }))) await setBase(sent.data); else if (sent) await setSent(null);
  const blank = copy(BLANK()), mine = Object.assign(copy(blank), copy(S)), base0 = (await getBase()) || blank;
  if (who.head === head && same(mine, base0)) return;
  const tree = await g(`/git/trees/${(await g(`/git/commits/${head}`)).tree.sha}?recursive=1`), there = new Map(tree.tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
  const base = there.has('cave.json') ? base0 : blank;             // an emptied repository means "start again", never "delete everything"
  let theirs = blank; if (there.has('cave.json')) { theirs = Object.assign(copy(blank), JSON.parse(await g(`/git/blobs/${there.get('cave.json')}`, { raw: 'text' }))); if (theirs.version !== 1 || !Array.isArray(theirs.tasks)) throw new Error('The synced copy can’t be read, so nothing was changed.'); }
  const all = merge(base, mine, theirs), want = new Map(filesOf(all).map(f => [f.id, f])), have = new Set(await (await api('/api/files')).json()), put = [];
  for (const f of want.values()) if (!there.has('files/' + f.id) && have.has(f.id) && f.size <= BIG) {
    const r = await api('/' + furl(f)); if (!r.ok) continue; put.push({ path: 'files/' + f.id, mode: '100644', type: 'blob', sha: (await send('/git/blobs', { content: await b64(await r.blob()), encoding: 'base64' })).sha });
  }
  for (const path of there.keys()) if (/^files\/[0-9a-f]{32}$/.test(path) && !want.has(path.slice(6))) put.push({ path, mode: '100644', type: 'blob', sha: null });
  if (!there.has('cave.json') || !same(all, theirs)) put.push({ path: 'cave.json', mode: '100644', type: 'blob', content: JSON.stringify(all) });
  if (put.length) {
    const t = await send('/git/trees', { base_tree: tree.sha, tree: put }), c = await send('/git/commits', { message: 'Sync', tree: t.sha, parents: [head] });
    await setSent({ repo: who.repo, sha: c.sha, data: mine });
    try { await send(`/git/refs/heads/${who.branch}`, { sha: c.sha, force: false }, 'PATCH'); } catch (e) { if (e.status === 422 || e.status === 409) return 'again'; throw e; }
    head = c.sha;
  }
  if (sync !== who) return;
  for (const f of want.values()) if (!have.has(f.id) && there.has('files/' + f.id)) await api(`/api/files/${f.id}`, { method: 'PUT', body: await g(`/git/blobs/${there.get('files/' + f.id)}`, { raw: true }) });
  if (same(mine, all)) { await setBase(all); who.head = head; }
  else if (canApply()) { const was = rev; S = merge(mine, Object.assign(BLANK(), S), all); const now = S; commit(); await flush(); if (rev === was || S !== now) throw new Error('Couldn’t save the synced copy here. It will try again.'); await setBase(all); who.head = head; }
  else { await setBase(mine); who.head = null; soonSync(); }      // someone is typing: the repository has our changes, bring theirs in next time
}
function syncBox() {
  const box = $('#sync'); if (!box) return;
  box.innerHTML = !sync ? `<p class="muted" style="margin-bottom:16px">Keep your phone and Mac the same, through a private GitHub repository only you can open.</p>${go('connect', '', 'Set up sync', 'btn go')}` : `<p style="overflow-wrap:anywhere">${esc(sync.repo)}</p><p class="${syncNote && !syncing ? 'alarm' : 'muted'} small" style="margin:4px 0 16px">${esc(syncNote || (sync.last ? `Last synced ${near(iso(new Date(sync.last))).toLowerCase()} at ${new Date(sync.last).toTimeString().slice(0, 5)}` : 'Not synced yet'))}</p><div class="row">${go('syncNow', '', 'Sync now', 'btn go')}${go('disconnect', '', 'Disconnect', 'btn quiet')}</div>`;
}
setInterval(() => { if (!document.hidden) syncNow(); }, 45000);

/* ---------- Phone access ---------- */
async function phoneBox() {
  let j = null; try { const r = await api('/api/phone'); if (r.ok) j = await r.json(); else if (r.status === 403) j = { away: true }; } catch { }
  const box = $('#phone'); if (!box) return;
  const b = (what, label, cls = 'btn') => go('phone', what, label, cls);
  box.innerHTML = !j ? '<p class="empty">Couldn’t check. Restart The Cave, then open Settings again.</p>' : j.away ? '<p class="muted">This device is paired. Manage phones from Settings on your Mac.</p>' : !j.on ? `<p class="muted" style="margin-bottom:16px">Opens The Cave to phones on your Wi-Fi that you pair with a code. Your Mac has to be awake. Use it on Wi-Fi you trust, because the connection isn’t encrypted.</p>${b('on', 'Turn on phone access', 'btn go')}` :
    `<p>1. On your phone, join the same Wi-Fi and open<br><b style="overflow-wrap:anywhere;user-select:all">${esc(j.url || j.ip)}</b>${j.url && j.ip ? `<br><span class="muted small">If that doesn’t open, try ${esc(j.ip)}</span>` : ''}</p><p style="margin:12px 0">2. Enter ${j.code ? `this code:<br><b class="sumup" style="display:block;letter-spacing:.08em;margin:6px 0 0">${j.code.slice(0, 4)} ${j.code.slice(4)}</b><span class="muted small">Works for ${pl(j.minutes, 'more minute')}</span>` : 'a code from here.'}</p><p style="margin-bottom:16px">3. In the phone’s Share or browser menu, choose Add to Home Screen.</p><div class="row">${b('code', j.code ? 'Show a new code' : 'Show a code', 'btn go')}${j.phones ? b('forget', 'Sign out all phones') : ''}${b('off', 'Turn off', 'btn quiet')}</div>${j.phones ? `<p class="muted small" style="margin-top:12px">${pl(j.phones, 'device')} paired</p>` : ''}`;
}

/* ---------- Bringing in The Sanctum ---------- */
const SCAT = { personal: 'Personal', diet: 'Food', eatout: 'Eating out', shopping: 'Shopping', grocery: 'Groceries', home: 'Home', fuel: 'Fuel', learning: 'Learning', emi: 'EMI', sutta: 'Sutta', business: 'Business', misc: 'Other' };
const isSanctum = d => d && !d.version && ['tasks', 'habits', 'goals'].every(k => Array.isArray(d[k])) && ['dreams', 'expenses', 'vows', 'library'].some(k => Array.isArray(d[k]));
const richText = n => {
  if (!n.rich) return String(n.body || '');
  const doc = new DOMParser().parseFromString(n.body || '', 'text/html');
  doc.querySelectorAll('script,style').forEach(e => e.remove()); doc.querySelectorAll('li').forEach(e => e.prepend('- ')); doc.querySelectorAll('br').forEach(e => e.replaceWith('\n'));
  doc.querySelectorAll('p,div,li,h1,h2,h3,h4,blockquote,ul,ol').forEach(e => { e.prepend('\n'); e.append('\n'); }); return doc.body.textContent.replace(/\n{3,}/g, '\n\n').replace(/(^|\n)(- [^\n]*)\n+(?=- )/g, '$1$2\n').trim();
};
async function sanctum(file) {
  let d; try { d = JSON.parse(await file.text()); if (!isSanctum(d)) throw 0; } catch { return toast('That file isn’t an export from The Sanctum'); }
  const L = k => Array.isArray(d[k]) ? d[k].filter(x => x && typeof x === 'object') : [], O = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {}, str = x => typeof x === 'string' ? x.trim() : '', okd = x => validDate(x) ? x : null, n0 = x => Number.isFinite(+x) ? Math.max(0, +x) : 0, arr = x => (Array.isArray(x) ? x : [x]).map(str).filter(Boolean);
  const t = today(), y = t.slice(0, 4), plan = [], count = {}, note = (id, title, body, x = {}) => body && put('vault', 'Vault items', { id, kind: 'Note', title, body, url: '', tags: ['sanctum'], files: [], created: Date.now(), updated: Date.now(), ...x });
  const put = (list, label, x) => { if (byId(S[list], x.id) || plan.some(p => p.list === list && p.x.id === x.id)) return; plan.push({ list, x }); count[label] = (count[label] || 0) + 1; };
  L('tasks').forEach((k, i) => str(k.text) && put('tasks', 'Tasks', { id: 's-' + k.id, text: str(k.text), due: okd(k.due), done: !!k.done, doneOn: k.done ? okd(k.doneOn) || t : null, star: k.prio === 'high', created: Date.now() - i }));
  L('inbox').forEach((k, i) => str(k.text) && put('tasks', 'Tasks', { id: 's-' + k.id, text: str(k.text), due: null, done: false, created: Date.now() - 1e4 - i }));
  const logs = []; L('habits').forEach(h => { const hits = (Array.isArray(h.hits) ? h.hits : []).filter(validDate).sort(), id = 's-' + h.id; if (!str(h.name)) return; if (!byId(S.habits, id)) hits.forEach(k => logs.push([k, id])); put('habits', 'Habits', { id, name: str(h.name), days: [0, 1, 2, 3, 4, 5, 6], target: 1, unit: '', goalId: null, created: hits[0] || t }); });
  L('goals').forEach(g => str(g.name) && put('goals', 'Goals', { id: 's-' + g.id, title: str(g.name), why: '', deadline: null, type: 'number', steps: [], start: 0, current: Math.min(100, n0(g.pct)), target: 100, unit: '%', history: [], created: t }));
  L('vows').forEach(v => okd(v.start) && str(v.name) && put('vows', 'Vows', { id: 's-' + (v.key || v.id || v.name), name: str(v.name), days: 21, start: v.start > t ? t : v.start, free: Number.isInteger(v.freeDay) ? v.freeDay : null, slips: [...Array(Math.min(999, Math.round(n0(v.falls)) || (n0(v.best) ? 1 : 0)))].map((_, i) => ({ d: null, kept: i ? 0 : Math.round(n0(v.best)) })) }));
  L('expenses').forEach(x => n0(x.amt) && put('spends', 'Spending entries', { id: 's-' + x.id, d: okd(x.date) || t, amt: n0(x.amt), what: str(x.note), cat: SCAT[x.cat] || str(x.cat) || 'Other', tags: [], shots: [] }));
  if (n0(O(d.year).earned)) put('earnings', 'Earnings', { id: 's-year-' + y, d: t, amt: n0(d.year.earned), what: 'Earned so far, from The Sanctum' });
  const pics = {}; L('dreams').forEach((x, i) => { if (!str(x.title)) return; const id = 's-' + x.id, st = { planned: 0, underway: 1, achieved: 2 }[x.status] ?? 0; if (/^data:image\/(png|jpeg|gif|webp);base64,/.test(x.img || '')) pics[id] = x.img; put('dreams', 'Dreams', { id, title: str(x.title), prio: { vital: 0, high: 1, medium: 2, low: 3 }[x.prio] ?? 2, stage: st, doneOn: null, price: n0(x.price) || null, saved: n0(x.saved), by: okd(x.date), url: str(x.link), note: str(x.notes), cover: null, created: Date.now() - i }); });
  L('library').forEach(x => (str(x.title) || str(x.url)) && put('vault', 'Vault items', { id: 's-' + x.id, kind: 'Link', title: str(x.title) || str(x.url), body: '', url: str(x.url), tags: [str(x.kind) || 'link', ...(x.done ? ['finished'] : [])], files: [], created: Date.now(), updated: okd(x.added) ? +day(x.added) : Date.now() }));
  L('notes').forEach(n => note('s-' + n.id, str(n.title) || 'Untitled', richText(n) || ' '));
  L('people').forEach((x, i) => str(x.name) && note('s-p-' + (x.id || i), str(x.name), Object.entries(x).filter(([k, v]) => !/^(id|name)$/.test(k) && str(v)).map(([k, v]) => `${k}: ${v}`).join('\n') || ' ', { kind: 'Person' }));
  note('s-credits', 'Money I’ve lent', L('credits').map(c => `- [${c.settled ? 'x' : ' '}] ${str(c.who)}, ${cash(n0(c.amt))}${okd(c.date) ? `, ${fmt(c.date, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}${str(c.note) ? `: ${str(c.note)}` : ''}`).join('\n'));
  const lines = (e, q) => q.map(([k, l]) => arr(O(e)[k]).length ? `## ${l}\n${arr(O(e)[k]).map(x => '- ' + x).join('\n')}` : '').filter(Boolean).join('\n\n');
  Object.entries(O(O(d.reviews).week)).forEach(([k, e]) => validDate(k) && note('s-w-' + k, `Weekly review, ${fmt(k, { day: 'numeric', month: 'long', year: 'numeric' })}`, lines(e, [['wins', 'Wins'], ['stuck', 'What got in the way'], ['lesson', 'Lesson'], ['next', 'Next week']])));
  Object.entries(O(O(d.reviews).month)).forEach(([k, e]) => validDate(k + '-01') && note('s-m-' + k, `Monthly review, ${fmt(k + '-01', { month: 'long', year: 'numeric' })}`, lines(e, [['wins', 'Biggest wins'], ['short', 'Where I fell short'], ['lessons', 'What it taught me'], ['next', 'Next month'], ['word', 'In one word']])));
  Object.entries(O(d.monthGoals)).forEach(([k, a]) => validDate(k + '-01') && Array.isArray(a) && note('s-g-' + k, `Goals for ${fmt(k + '-01', { month: 'long', year: 'numeric' })}`, a.filter(g => str(g?.text)).map(g => `- [${g.done ? 'x' : ' '}] ${str(g.text)}`).join('\n')));
  const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  note('s-blocks', 'Planned hours from The Sanctum', Object.entries(O(d.blocks)).filter(([k, a]) => validDate(k) && Array.isArray(a) && a.length).sort().reverse().map(([k, a]) => `## ${fmt(k, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}\n${a.map(b => `- ${hm(n0(b.start))} to ${hm(n0(b.end))}: ${str(b.title)}`).join('\n')}`).join('\n\n'));
  const had = O(S.sanctum), jr = []; Object.entries(O(d.journal)).forEach(([k, e]) => {
    if (!validDate(k) || !e || O(had.journal)[k]) return; const x = O(e), win = arr([...arr(x.highlights), ...arr(x.dusk)]).join('\n'), lesson = arr(x.learned).join('\n');
    const rest = [['grateful', 'Grateful for'], ['great', 'What would make today great'], ['dawn', 'What would make today great'], ['affirm', 'Affirmation']].map(([q, l]) => arr(x[q]).length ? `${l}: ${arr(x[q]).join('; ')}` : '').concat(arr(x.dump)).filter(Boolean).join('\n\n');
    if (win || lesson || rest) jr.push([k, { win, lesson, note: rest }]);
  });
  if (jr.length) count['Journal days'] = jr.length;
  const foc = {}; L('pomo').forEach(p => { if (validDate(p.date)) foc[p.date] = (foc[p.date] || 0) + n0(p.mins); }); const extra = Object.entries(foc).map(([k, m]) => [k, m - (O(had.focus)[k] || 0)]).filter(x => x[1] > 0); if (extra.length) count['Days of focus time'] = extra.length;
  if (!Object.keys(count).length) return toast('Everything in that file is already here');
  const np = plan.filter(p => p.list === 'dreams' && pics[p.x.id]).length;
  dialog(`<h2>Bring in your Sanctum?</h2><p class="muted" style="margin-bottom:14px">This adds to what’s here. Nothing gets replaced.</p><ul class="list">${Object.entries(count).map(([k, n]) => `<li><span class="t">${k}${k === 'Dreams' && np ? `<small>${np} with pictures</small>` : ''}</span><span class="count">${n}</span></li>`).join('')}</ul>${foot('Bring it in')}`, () => { (async () => {
    let lost = 0, i = 0; const snap = JSON.stringify(S), ids = [];
    for (const { list, x } of plan) if (list === 'dreams' && pics[x.id]) {
      toast(`Copying pictures, ${++i} of ${np}`);
      try { const [head, b64] = pics[x.id].split(','), type = head.slice(5, head.indexOf(';')), bin = atob(b64), u = new Uint8Array(bin.length); for (let q = 0; q < bin.length; q++) u[q] = bin.charCodeAt(q); const r = await api('/api/files', { method: 'POST', body: new Blob([u], { type }) }), j = await r.json(); if (!r.ok) throw 0; x.cover = { id: j.id, name: `dream.${type.split('/')[1]}`, size: u.length, type }; ids.push(j.id); } catch { lost++; }
    }
    plan.forEach(({ list, x }) => { if (!byId(S[list], x.id)) S[list].push(x); }); logs.forEach(([k, id]) => (S.log[k] ||= {})[id] = 1);
    jr.forEach(([k, x]) => { const j = S.journal[k] ||= {}; for (const q in x) if (x[q]) j[q] = [j[q], x[q]].filter(Boolean).join('\n\n'); });
    extra.forEach(([k, m]) => S.focus[k] = focusOn(k) + m); if (n0(O(d.year).target) && !S.earnTarget[y]) S.earnTarget[y] = n0(d.year.target);
    S.sanctum = { focus: { ...O(had.focus), ...foc }, journal: { ...O(had.journal), ...Object.fromEntries(jr.map(x => [x[0], 1])) } };
    commit(); toast(lost ? `Your Sanctum is in, but ${pl(lost, 'picture')} couldn’t be copied` : 'Your Sanctum is in The Cave', () => { S = Object.assign(BLANK(), JSON.parse(snap)); ids.forEach(q => api(`/api/files/${q}`, { method: 'DELETE' })); });
  })(); });
}

/* ---------- Focus timer ---------- */
function focusBox() {
  const f = local.get('cave-focus'), n = focusOn(today());
  return f ? `<div class="timer" id="clock"></div><div class="row">${go('focusStop', '', 'Stop')}<span class="muted">${esc(f.label)}</span></div>` : `<input id="focusLabel" aria-label="What are you focusing on?" placeholder="What are you focusing on?" autocomplete="off" style="margin-bottom:10px"><div class="row">${[15, 25, 50].map(m => go('focusStart', m, `${m} min`)).join('')}${n ? `<span class="muted">${mins(n)} today</span>` : ''}</div>`;
}
function endFocus(f, m) { local.set('cave-focus', null); if (m > 0) { const d = iso(new Date(f.start)); S.focus[d] = focusOn(d) + m; commit(); toast(`${mins(m)} of focus logged`); } else { render(); toast('Stopped before a full minute, so nothing was logged'); } document.title = 'The Cave'; }
function tickFocus() {
  const f = local.get('cave-focus'); if (!f) return;
  const left = Math.ceil((f.start + f.mins * 6e4 - Date.now()) / 1e3);
  if (left <= 0) return endFocus(f, f.mins);
  const s = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; if ($('#clock')) $('#clock').textContent = s; document.title = `${s} | The Cave`;
}

/* ---------- Files ---------- */
async function upload(files, id) {
  for (const f of files) {
    toast(`Uploading ${f.name}`);
    try {
      const r = await api('/api/files', { method: 'POST', body: f }), j = await r.json(); if (!r.ok) throw new Error(j.error);
      const rec = { id: j.id, name: f.name, size: f.size, type: f.type }, v = id && byId(S.vault, id);
      if (v) { v.files.push(rec); v.updated = Date.now(); } else newItem({ kind: 'File', title: f.name, files: [rec] });
      commit(); toast(`${f.name} saved to the vault`);
    } catch (e) { return toast(`${f.name} didn’t upload. ${e instanceof TypeError ? 'It may be over 500 MB, or The Cave has stopped.' : e.message}`); }
  }
}
async function restore(file) {
  let d; try { d = JSON.parse(await file.text()); if (isSanctum(d)) return sanctum(file); if (d.data) d = d.data; if (d.version !== 1 || ['habits', 'tasks', 'goals', 'vault'].some(k => !Array.isArray(d[k]))) throw 0; } catch { return toast('That file isn’t a copy from The Cave'); }
  dialog(`<h2>Replace everything?</h2><p>This swaps what’s here now for the copy: ${pl(d.tasks.length, 'task')}, ${pl(d.habits.length, 'habit')}, ${pl(d.goals.length, 'goal')} and ${pl(d.vault.length, 'vault item')}.</p>${foot('Replace')}`, () => { const old = S; S = Object.assign(BLANK(), d); commit(); toast('Copy restored', () => { S = old; }); });
}

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  const w = e.target.closest('.win'); if (w) { if (w.dataset.day <= today() && S.setup) location.hash = `journal/${w.dataset.day}`; return; }
  const b = e.target.closest('[data-act]'); if (b) { e.preventDefault(); return ACT[b.dataset.act](b.dataset.id, b); }
  const a = e.target.closest('a[href^="files/"]');
  if (a && $('img', a)) { e.preventDefault(); const v = document.createElement('dialog'); v.className = 'full'; v.innerHTML = `<img src="${a.getAttribute('href')}" alt=""><button class="btn">Close</button>`; v.onclick = () => v.close(); v.onclose = () => v.remove(); document.body.append(v); return v.showModal(); }
  if (a && WEB) { e.preventDefault(); return fetch(a.href).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => { const d = document.createElement('a'); d.href = URL.createObjectURL(b); d.download = a.textContent; d.click(); setTimeout(() => URL.revokeObjectURL(d.href), 6e4); }).catch(() => toast('That file isn’t on this device yet')); }
  if (e.target.closest('.results a')) $('#dlg').close();
  if (e.target === $('#dlg')) { const r = e.target.getBoundingClientRect(); if ((e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) && !$$('#dlg input,#dlg textarea').some(i => i.value !== i.defaultValue && !/radio|checkbox/.test(i.type))) $('#dlg').close(); }
});
document.addEventListener('submit', e => { const n = e.target.dataset.form; if (n) { e.preventDefault(); FORM[n](new FormData(e.target), e.target); } });
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  if (d.j) { (S.journal[d.day] ||= {})[d.j] = t.value; save(); }
  else if (d.plan) { const j = S.journal[d.day] ||= {}; (j.plan ||= ['', '', ''])[+d.plan] = t.value; save(); }
  else if (d.v) { const v = byId(S.vault, d.id); v[d.v] = d.v === 'tags' ? [...new Set(t.value.split(',').map(s => s.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))] : t.value; v.updated = Date.now(); save(); }
  else if ('mq' in d) { ui.mq = t.value; render(); }
  else if ('vq' in d) { ui.q = t.value; render(); }
  else if (t.id === 'sq') results(t.value);
  else if (t.name === 'type' && t.closest('dialog')) $$('#dlg [data-for]').forEach(x => x.hidden = x.dataset.for !== t.value);
  else if (t.name === 'tpl') $('[data-own]').hidden = +t.value !== TEMPLATES.length;
  else if (t.name === 'kind' && t.closest('dialog')) $('[data-cap]').hidden = t.value !== 'Task';
});
const shot = i => { const box = i.closest('[data-shot]'); $$('img', box).forEach(m => m.remove()); [...i.files].reverse().forEach(f => { const r = new FileReader(); r.onload = () => { const m = new Image(); m.alt = ''; m.src = r.result; box.prepend(m); }; r.readAsDataURL(f); }); };
document.addEventListener('paste', e => { const i = $('#dlg').open ? $('#dlg [data-shot] input') : $('.spend [data-shot] input'), f = [...(e.clipboardData?.files || [])].find(f => /^image\/(png|jpeg|gif|webp)$/.test(f.type)); if (!i || !f) return; e.preventDefault(); const dt = new DataTransfer(); dt.items.add(f); i.files = dt.files; shot(i); });
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (t.closest('[data-shot]')) shot(t);
  if ('pick' in d && validDate(t.value)) location.hash = `journal/${t.value}`;
  if ('upload' in d) { upload([...t.files], d.upload); t.value = ''; }
  if ('sanctum' in d && t.files[0]) { sanctum(t.files[0]); t.value = ''; }
  if ('import' in d && t.files[0]) { restore(t.files[0]); t.value = ''; }
});
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (e.target.id === 'sq' && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const a = $$('.results a'), i = a.findIndex(x => x.classList.contains('sel')); if (!a.length) return; a[i]?.classList.remove('sel'); a[(i + (e.key === 'ArrowDown' ? 1 : -1) + a.length) % a.length].classList.add('sel'); return; }
  if (!S.setup || !ready || $('#dlg').open) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); ACT.search(); }
  else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) { if (e.key === '/') { e.preventDefault(); ACT.search(); } else if (e.key.toLowerCase() === 'n') { e.preventDefault(); ACT.capture(); } }
});
const tipOn = e => { const el = e.target.closest?.('[data-tip]'), tip = $('#tip'); tip.hidden = !el; if (!el) return; tip.textContent = el.dataset.tip; const r = el.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = (r.top > 44 ? r.top - 38 : r.bottom + 8) + 'px'; };
document.addEventListener('mouseover', tipOn); document.addEventListener('focusin', tipOn);
addEventListener('scroll', () => $('#tip').hidden = true, { passive: true });
const isVault = () => location.hash.startsWith('#vault') && S.setup, hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); if (isVault()) $('#main').classList.add('drop'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('#main').classList.remove('drop'); });
addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); $('#main').classList.remove('drop'); if (isVault()) upload([...e.dataTransfer.files], location.hash.split('/')[1]); });
addEventListener('hashchange', render);
let rw = innerWidth, rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (rw !== innerWidth) { rw = innerWidth; render(); } }, 150); });
document.addEventListener('visibilitychange', async () => { if (document.hidden) { await flush(); syncNow(); return; } syncNow(); if (document.visibilityState === 'visible') fresh(); });
async function fresh() { if (dirty || saving || !ready || busy() || ui.edit) return; try { const j = await (await api('/api/rev')).json(); if (j.rev > rev && !dirty && !busy()) await pull(); } catch { } }

/* New day, and the evening call */
const filling = () => { const f = $('.spend'); return !!f && (f.amt.value || f.what.value || f.newtag.value || f.shots.files.length > 0); };
const busy = () => $('#dlg').open || filling() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
setInterval(() => { if (ready) tickFocus(); }, 1000);
(function beat() { setWatch(); setTimeout(beat, 1000 - Date.now() % 1000 + 5); })();
setInterval(() => {
  if (!ready || !S.setup || busy()) return;
  if (shownDay !== today()) { lastP = 0; render(); }
  if (!document.hidden) fresh();
  evening();
}, 15000);
function evening() {
  const t = today(), s = stats(t);
  if (new Date().toTimeString().slice(0, 5) < S.reportTime || S.journal[t]?.closed || local.get('cave-asked') === t || location.hash.startsWith('#journal')) return;
  local.set('cave-asked', t); if (location.hash.slice(1) in { '': 1, today: 1 }) render();
  dialog(`<h2>Time to look back</h2><p>${s.total ? `You finished ${s.done} of ${s.total} today.` : 'Nothing was planned today, and that’s worth a note too.'} Two minutes now sets up tomorrow.</p><div class="foot"><button type="button" class="btn quiet" data-act="close" style="margin-left:auto">Later</button><button class="btn go" autofocus>Review today</button></div>`, () => { location.hash = `journal/${t}`; });
}

(async () => {
  try {
    document.body.classList.add('boot'); setTimeout(() => document.body.classList.remove('boot'), 1500);
    if (WEB) {
      if (!navigator.serviceWorker) throw new Error('This browser can’t keep your data. Open this page in Safari or Chrome, outside private browsing');
      await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 2500))]);
      if (!navigator.serviceWorker.controller) { if (!sessionStorage.again) { sessionStorage.again = 1; return location.reload(); } throw new Error('Reload the page to finish opening The Cave'); }
      delete sessionStorage.again;
    }
    await pull();
    const u = local.get('cave-unsaved');
    if (u && u.rev === rev && u.data) { S = Object.assign(BLANK(), u.data); commit(); toast('Recovered changes that hadn’t been saved'); } else local.set('cave-unsaved', null);
    if (S.setup) evening();
  } catch (e) { alertBar(`Could not open your data. ${e.message}`); }
})();
