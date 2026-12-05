import { CATEGORIES, CAT_BY_KEY, TESTS, TEST_BY_KEY, matchTest } from './catalog.js';
import { enrich, parseRange, fmt } from './normalize.js';
import { buildSeries, seriesByCategory, categorySummary, suggestions, pointStatus } from './analysis.js';
import { db, uid } from './db.js';
import { exportBackup, importBackup } from './backup.js';
import { prepareForAI, kindOf, isPdfPasswordError } from './files.js';
import { APP_NAME, SUPABASE_URL } from './config.js';

const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = d => { if (!d) return ''; const x = new Date(d); return `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`; };
const niceTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const niceDT = (d, t) => niceDate(d) + (t ? ', ' + niceTime(t) : '');
const niceStamp = iso => { if (!iso) return ''; const x = new Date(iso); return niceDate(iso) + ', ' + niceTime(`${x.getHours()}:${x.getMinutes()}`); };

const S = {
  user: null, access: null, profiles: [], profileId: localStorage.getItem('ht.profile'),
  view: localStorage.getItem('ht.view') || 'std', charts: [], add: null, pendingCount: 0, installEvt: null,
};
let api = null; // loaded lazily so the app still opens if the config is missing

// ---------- helpers ----------
function toast(msg, kind = '') {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3500);
}
const profile = () => S.profiles.find(p => p.id === S.profileId) || S.profiles[0];
const STATUS_LABEL = { normal: 'Normal', 'borderline-high': 'Borderline high', 'borderline-low': 'Borderline low', high: 'High', low: 'Low', unknown: 'No range' };
const statusClass = st => (st === 'normal' ? 'ok' : st?.startsWith('borderline') ? 'warn' : st === 'unknown' ? 'muted' : 'bad');
const pill = st => `<span class="pill ${statusClass(st)}">${STATUS_LABEL[st] || st}</span>`;
function destroyCharts() { S.charts.forEach(c => c.destroy()); S.charts = []; }

async function loadProfileData() {
  const p = profile();
  if (!p) return { results: [], series: [], byCat: {} };
  const results = await db.byIndex('results', 'profileId', p.id);
  const series = buildSeries(results, p.sex);
  return { results, series, byCat: seriesByCategory(series) };
}

// ---------- shell ----------
function header(title, back) {
  const opts = S.profiles.map(p => `<option value="${p.id}" ${p.id === profile()?.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  return `<header class="top">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Back">‹</a>` : `<span class="logo">❤︎</span>`}
    <h1>${esc(title)}</h1>
    <select id="profileSel" class="profile-sel" aria-label="Whose reports">${opts}<option value="__new">+ Add person…</option></select>
  </header>`;
}
function nav(active) {
  const badge = `<b class="pend-badge" ${S.pendingCount ? '' : 'hidden'}>${S.pendingCount || ''}</b>`;
  const i = (k, ic, l) => `<a href="#${k}" class="${active === k ? 'on' : ''}"><span>${ic}</span>${l}</a>`;
  return `<nav class="bottom">${i('home', '▦', 'Dashboard')}${i('add', '＋', 'Add reports')}${i('reports', '🗂' + badge, 'Reports')}${i('settings', '⚙', 'Settings')}</nav>`;
}
function bindShell() {
  const sel = document.getElementById('profileSel');
  if (sel) sel.onchange = () => {
    if (sel.value === '__new') { location.hash = 'settings'; setTimeout(() => editProfile(), 50); return; }
    S.profileId = sel.value; localStorage.setItem('ht.profile', sel.value); route();
  };
}
const DISCLAIMER = `<p class="disclaimer">This app helps you track and understand your reports. It is not a medical diagnosis. Always discuss results and treatment with a qualified doctor.</p>`;

// ---------- screens ----------
function screenLoading(msg = 'Loading…') { $app.innerHTML = `<div class="center"><div class="spinner"></div><p>${esc(msg)}</p></div>`; }

function screenSignIn(err) {
  $app.innerHTML = `<div class="center signin">
    <div class="big-logo">❤︎</div>
    <h1>${esc(APP_NAME)}</h1>
    <p>Upload your lab reports and see how each health measure changes over the years.</p>
    <button class="btn primary big" id="gbtn"><span class="g">G</span> Sign in with Google</button>
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <p class="small muted">Your reports stay on your own phone or laptop. <a href="privacy.html">Privacy policy</a></p>
  </div>`;
  document.getElementById('gbtn').onclick = () => api.signIn().catch(e => screenSignIn(e.message));
}

function screenDenied() {
  $app.innerHTML = `<div class="center signin">
    <div class="big-logo">🔒</div><h1>Not on the family list yet</h1>
    <p>You're signed in as <b>${esc(S.user.email)}</b>, but this account hasn't been added.</p>
    <p>Ask the person who shared this app with you to add this email address, then sign in again.</p>
    <button class="btn" id="out">Use a different account</button>
  </div>`;
  document.getElementById('out').onclick = async () => { await api.signOut(); location.reload(); };
}

function screenSetupNeeded() {
  $app.innerHTML = `<div class="center signin"><div class="big-logo">🛠</div><h1>Almost ready</h1>
    <p>The app isn't connected to its server yet. Add the Supabase URL and publishable key to <code>js/config.js</code>.</p></div>`;
}

async function screenHome() {
  const p = profile();
  const { series, byCat } = await loadProfileData();
  const attention = [];
  const cards = CATEGORIES.map(c => {
    const ss = byCat[c.key];
    if (!ss.length) return `<div class="cat-card empty"><div class="cat-ic">${c.icon}</div><div><h3>${c.name}</h3><p class="muted small">No results yet</p></div></div>`;
    const sum = categorySummary(ss);
    ss.forEach(s => {
      const last = s.points[s.points.length - 1]; const st = pointStatus(last);
      if (st !== 'normal' && st !== 'unknown') attention.push({ s, last, st, cat: c });
    });
    const lv = { critical: 'bad', out: 'bad', borderline: 'warn', normal: 'ok', unknown: 'muted' }[sum.level];
    const tr = [sum.better ? `<span class="t-better">▲ ${sum.better} better</span>` : '', sum.worse ? `<span class="t-worse">▼ ${sum.worse} worse</span>` : ''].join(' ');
    return `<a class="cat-card lv-${lv}" href="#cat=${c.key}">
      <div class="cat-ic">${c.icon}</div>
      <div class="cat-body"><h3>${c.name}</h3>
        <div class="counts"><span class="c ok">${sum.counts.normal} normal</span>${sum.counts.borderline ? `<span class="c warn">${sum.counts.borderline} borderline</span>` : ''}${sum.counts.out ? `<span class="c bad">${sum.counts.out} out of range</span>` : ''}</div>
        <p class="muted small">Last test ${niceDate(sum.latestDate)} ${tr}</p></div>
      <span class="chev">›</span></a>`;
  }).join('');

  attention.sort((a, b) => (statusClass(a.st) === 'bad' ? 0 : 1) - (statusClass(b.st) === 'bad' ? 0 : 1));
  const att = attention.length ? `<section class="card"><h2>Needs attention</h2><ul class="att">${attention.slice(0, 8).map(a => {
    const v = a.last.std != null ? `${fmt(a.last.std, a.s.test?.dec)} ${a.s.test.std}` : `${fmt(a.last.value)} ${esc(a.last.unit || '')}`;
    return `<li><a href="#cat=${a.cat.key}">${a.cat.icon} <b>${esc(a.s.name)}</b> ${v} ${pill(a.st)}</a></li>`;
  }).join('')}</ul></section>` : series.length ? `<section class="card ok-card"><h2>All latest results are in range 👍</h2></section>` : '';

  const empty = !series.length ? `<section class="card hero"><h2>Welcome${p ? ', ' + esc(p.name) : ''}</h2>
    <p>Add your first lab report: a PDF, photo, Word or Excel file. The app reads the values and builds a dashboard for each test category.</p>
    <a class="btn primary" href="#add">＋ Add a report</a></section>` : '';

  const pend = S.pendingCount ? `<a class="card pend-card" href="#queue"><b>📥 ${S.pendingCount} upload${S.pendingCount > 1 ? 's' : ''} not yet in your dashboards</b><span class="small muted">Tap to save them and update the charts</span></a>` : '';
  $app.innerHTML = header(APP_NAME) + `<main>${pend}${installBanner()}${empty}${att}<div class="cat-grid">${cards}</div>${DISCLAIMER}</main>` + nav('home');
  bindShell(); bindInstall();
}

async function screenCategory(catKey) {
  const c = CAT_BY_KEY[catKey]; if (!c) return (location.hash = 'home');
  const p = profile();
  const { byCat } = await loadProfileData();
  const ss = byCat[catKey];
  if (!ss.length) {
    $app.innerHTML = header(c.name, '#home') + `<main><section class="card"><p>No ${c.name.toLowerCase()} results yet for ${esc(p?.name)}.</p><a class="btn primary" href="#add">＋ Add a report</a></section></main>` + nav('home');
    return bindShell();
  }
  const sum = categorySummary(ss);
  const sugg = suggestions(catKey, ss, sum);
  const lvText = { critical: 'Needs prompt attention', out: 'Some results out of range', borderline: 'Some results borderline', normal: 'All results in range', unknown: 'Review with doctor' }[sum.level];
  const lv = { critical: 'bad', out: 'bad', borderline: 'warn', normal: 'ok', unknown: 'muted' }[sum.level];

  const testCards = ss.map((s, i) => {
    const last = s.points[s.points.length - 1];
    const st = pointStatus(last);
    const t = s.test;
    const val = last.std != null ? `${fmt(last.std, t?.dec)}<small> ${esc(t.std)}</small>` : `${fmt(last.value)}<small> ${esc(last.unit || '')}</small>`;
    const tr = s.trend;
    const arrow = tr ? `<span class="trend ${tr.verdict}">${tr.dir === 'up' ? '▲' : tr.dir === 'down' ? '▼' : '▬'} ${tr.dir === 'flat' ? 'steady' : Math.abs(tr.pct).toFixed(0) + '%'}${tr.verdict === 'better' ? ' · better' : tr.verdict === 'worse' ? ' · worse' : ''}</span>` : '<span class="muted small">First reading</span>';
    const rng = t ? (() => { const n = Array.isArray(t.normal) ? t.normal : t.normal[p?.sex] || null; if (!n) return ''; return `Standard range: ${n[0] == null ? '< ' + n[1] : n[1] == null ? '≥ ' + n[0] : n[0] + '–' + n[1]} ${t.std}`; })() : 'Not in catalogue — compared with each lab\'s own range';
    const rows = s.points.slice().reverse().map(pt => `<tr><td>${niceDT(pt.date, pt.time)}</td><td>${fmt(pt.value)} ${esc(pt.unit || '')}${pt.std != null && t && (pt.unit || '') !== t.std ? `<br><span class="muted small">= ${fmt(pt.std, t.dec)} ${t.std}</span>` : ''}</td><td>${pt.refLow ?? ''}${pt.refLow != null || pt.refHigh != null ? '–' : ''}${pt.refHigh ?? ''}</td><td>${esc(pt.lab || '')}${pt.labChanged ? ' <span title="Different lab/method">▲</span>' : ''}</td><td>${pill(pointStatus(pt))}</td></tr>`).join('');
    return `<section class="card test">
      <div class="test-head"><div><h3>${esc(s.name)}</h3><p class="muted small">${rng}</p></div>
        <div class="latest"><div class="val">${val}</div>${pill(st)}</div></div>
      <div class="test-sub">${arrow}<span class="muted small">${s.points.length} reading${s.points.length > 1 ? 's' : ''} · latest ${niceDate(last.date)}</span></div>
      ${last.implausible ? '<p class="warn-note">⚠ This value looks unusual for this test — check the unit on the report.</p>' : ''}
      <div class="chart-wrap"><canvas id="ch${i}"></canvas></div>
      <p class="muted small hidden-note" id="hn${i}"></p>
      <details><summary>All readings</summary><div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Value</th><th>Lab range</th><th>Lab</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></details>
    </section>`;
  }).join('');

  const sugHtml = sugg.map(x => `<li class="sg ${x.level}"><b>${esc(x.title)}</b><span>${esc(x.text)}</span></li>`).join('');

  $app.innerHTML = header(c.name, '#home') + `<main>
    <section class="card status lv-${lv}">
      <div class="status-top"><span class="cat-ic">${c.icon}</span><div><h2>${lvText}</h2>
      <p class="small">${sum.counts.normal} normal · ${sum.counts.borderline} borderline · ${sum.counts.out} out of range${sum.counts.unknown ? ` · ${sum.counts.unknown} no range` : ''}</p>
      <p class="small muted">Since previous report: ${sum.better} better, ${sum.worse} worse · Latest ${niceDate(sum.latestDate)}</p></div></div>
    </section>
    <div class="seg" role="tablist">
      <button data-v="std" class="${S.view === 'std' ? 'on' : ''}">Standard range</button>
      <button data-v="lab" class="${S.view === 'lab' ? 'on' : ''}">Each lab's own range</button>
    </div>
    <p class="muted small legend">${S.view === 'std' ? 'All values converted to one standard unit. <span class="sw g"></span> normal <span class="sw a"></span> borderline.' : '0% = lab\'s lower limit, 100% = upper limit, so readings from different labs are comparable.'} ▲ = lab or method changed (dashed line).</p>
    ${testCards}
    <section class="card"><h2>What to do</h2>
      <p class="doc-note">⚕️ <b>Check with your doctor first.</b> This is general guidance, not medical advice. Please confirm with your doctor before starting any new diet, exercise, supplement or medicine routine based on it.</p>
      <ul class="sugg">${sugHtml}</ul>${DISCLAIMER}</section>
  </main>` + nav('home');
  bindShell();
  document.querySelectorAll('.seg button').forEach(b => b.onclick = () => { S.view = b.dataset.v; localStorage.setItem('ht.view', S.view); route(); });
  const { drawSeries } = await import('./charts.js');
  ss.forEach((s, i) => {
    const cv = document.getElementById('ch' + i); if (!cv) return;
    const r = drawSeries(cv, s, S.view, p?.sex);
    S.charts.push(r.chart);
    const hn = document.getElementById('hn' + i);
    if (r.mode !== S.view && S.view === 'std') hn.textContent = 'Reports use different units that can\'t be converted for this test, so this chart uses each lab\'s own range.';
    else if (r.hidden) hn.textContent = S.view === 'std' ? `${r.hidden} reading(s) not shown: their unit can't be converted. See "Each lab's own range" view.` : `${r.hidden} reading(s) not shown: the report had no reference range.`;
  });
}

// ---------- add report ----------
// Every upload is saved on this device straight away (store "pending"), then read one by one.
// Each pending item becomes one saved report once its values are checked.
const FILE_ICON = { pdf: '📄', image: '🖼', docx: '📝', sheet: '📊' };
let processing = false;
const pdfPasswords = []; // in memory only, for this session — never saved

async function pendingList() { return (await db.all('pending')).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
async function refreshPendingCount() {
  S.pendingCount = (await db.all('pending')).length;
  document.querySelectorAll('.pend-badge').forEach(b => { b.textContent = S.pendingCount || ''; b.hidden = !S.pendingCount; });
}

async function processQueue() {
  if (processing || !api) return;
  processing = true;
  try {
    for (;;) {
      const next = (await pendingList()).find(x => x.status === 'new');
      if (!next) break;
      next.status = 'reading'; next.error = '';
      await db.put('pending', next); onQueueChange();
      let stop = false;
      try {
        const files = next.files.map(f => new File([f.blob], f.name, { type: f.type }));
        const res = await api.extractReport(await prepareForAI(files, pdfPasswords));
        next.ai = res;
        next.rows = (res.results || []).map(aiRowToRow);
        if (!next.date && res.report_date) next.date = res.report_date;
        if (!next.time && res.report_time) next.time = res.report_time;
        if (!next.lab && res.lab_name) next.lab = res.lab_name;
        next.status = next.rows.length ? 'ready' : 'error';
        if (!next.rows.length) next.error = 'No test values were found in this file.';
      } catch (e) {
        if (isPdfPasswordError(e)) { next.status = 'locked'; next.error = e.message; await db.put('pending', next); onQueueChange(); continue; }
        next.status = 'error'; next.error = e.message || 'Could not read this report.';
        // Stop the queue for problems that will affect every file (limit reached, offline, key problems).
        stop = /limit|sign in|key|credit|busy|Failed to fetch|network/i.test(next.error);
      }
      await db.put('pending', next); onQueueChange();
      if (stop) break;
    }
  } finally { processing = false; onQueueChange(); }
}
function onQueueChange() {
  refreshPendingCount();
  if (location.hash === '#queue') screenQueue();
}

function screenAdd() {
  const d = S.add || (S.add = { files: [], date: '', lab: '', profileId: profile()?.id, separate: true });
  const n = d.files.length;
  const reportsCount = n === 0 ? 0 : d.separate ? n : 1;
  const fl = d.files.map((f, i) => `<li>${FILE_ICON[kindOf(f)] || '📎'} ${esc(f.name)} <span class="muted small">${(f.size / 1024 / 1024).toFixed(1)} MB</span> <button class="link" data-rm="${i}">Remove</button></li>`).join('');
  const people = S.profiles.map(p => `<option value="${p.id}" ${p.id === d.profileId ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  $app.innerHTML = header('Add reports') + `<main><section class="card">
    <h2>1. Report files</h2>
    <p class="muted small">PDF, Word (.docx), Excel or photos. Add one report or many at once — you can keep adding more.</p>
    <label class="drop"><input type="file" id="file" multiple accept=".pdf,.docx,.xlsx,.xls,.csv,image/*">
      <span>📎 Choose files or take a photo</span></label>
    <ul class="files">${fl}</ul>
    ${n > 1 ? `<div class="choice">
      <label class="chk"><input type="radio" name="sep" value="1" ${d.separate ? 'checked' : ''}> Each file is a <b>separate report</b> (${n} reports)</label>
      <label class="chk"><input type="radio" name="sep" value="0" ${d.separate ? '' : 'checked'}> These files are <b>pages of one report</b></label></div>` : ''}
    <div class="tip"><b>📷 For accurate results, upload clear reports</b>
      <ul><li>The original PDF from the lab works best.</li>
      <li>For photos: good light, page flat, whole page in frame, no blur, glare or shadows.</li>
      <li>Blurry, cropped or handwritten reports may be misread. Always check each value before saving.</li></ul></div>
    <h2>2. Report details</h2>
    <label>Whose report${reportsCount > 1 ? 's' : ''}<select id="who">${people}</select></label>
    <label>Date of report<input type="date" id="date" max="${today()}" value="${esc(d.date)}"></label>
    <label>Hospital or lab name<input type="text" id="lab" list="labs" placeholder="e.g. Apollo Diagnostics, Thyrocare" value="${esc(d.lab)}"></label>
    <p class="muted small">${reportsCount > 1 ? 'Leave date and lab blank to read them from each report — every report keeps its own date and lab.' : 'Leave blank to read them from the report. You can correct them before saving.'}</p>
    <datalist id="labs">${(JSON.parse(localStorage.getItem('ht.labs') || '[]')).map(l => `<option value="${esc(l)}">`).join('')}</datalist>
    <button class="btn primary big" id="read" ${n ? '' : 'disabled'}>⬆ Upload & read ${reportsCount > 1 ? reportsCount + ' reports' : 'report'}</button>
    <button class="btn ghost" id="manual">Enter values by hand instead</button>
    <p class="muted small">Files are saved on this device as soon as you upload them. Each one is sent securely to the AI only to read the values; nothing is stored on the server.</p>
  </section></main>` + nav('add');
  bindShell();
  const sync = () => { d.date = document.getElementById('date').value; d.lab = document.getElementById('lab').value.trim(); d.profileId = document.getElementById('who').value; };
  document.getElementById('file').onchange = e => { sync(); d.files.push(...e.target.files); screenAdd(); };
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { sync(); d.files.splice(+b.dataset.rm, 1); screenAdd(); });
  document.querySelectorAll('input[name=sep]').forEach(r => r.onchange = () => { sync(); d.separate = r.value === '1'; screenAdd(); });
  document.getElementById('manual').onclick = async () => {
    sync();
    const item = { id: uid(), profileId: d.profileId, files: [], date: d.date, time: '', lab: d.lab, status: 'ready', rows: [blankRow()], createdAt: new Date().toISOString(), manual: true };
    await db.put('pending', item); S.add = null; location.hash = 'review=' + item.id;
  };
  document.getElementById('read').onclick = async () => {
    sync();
    const asFile = f => ({ name: f.name, type: f.type || 'application/octet-stream', blob: f });
    const groups = d.separate ? d.files.map(f => [f]) : [d.files];
    const now = Date.now();
    const items = groups.map((g, i) => ({ id: uid(), profileId: d.profileId, files: g.map(asFile), date: d.date, time: '', lab: d.lab,
      status: 'new', rows: [], createdAt: new Date(now + i).toISOString() }));
    await db.putMany('pending', items);
    S.add = null;
    toast(`${items.length} report${items.length > 1 ? 's' : ''} saved on this device — reading now`, 'ok');
    location.hash = 'queue';
    processQueue();
  };
}

async function screenQueue() {
  const items = await pendingList();
  const who = id => S.profiles.find(p => p.id === id)?.name || '';
  const ready = items.filter(x => x.status === 'ready');
  const readyOk = ready.filter(x => x.date && x.lab && x.rows.some(r => r.include));
  const busy = items.some(x => x.status === 'new' || x.status === 'reading');
  const statusTxt = { new: '⏳ Waiting to be read', reading: '🔄 Reading…', ready: '✅ Read — ready to save', error: '⚠️ Could not read', locked: '🔒 PDF is password-protected' };
  const locked = items.filter(x => x.status === 'locked');
  const cards = items.map(x => {
    const n = x.rows.filter(r => r.include).length;
    return `<li class="q-item st-${x.status}">
      <div class="q-main"><b>${statusTxt[x.status] || x.status}</b>${x.reportId ? ' <span class="pill muted">Editing saved report</span>' : ''}
        <div class="small">👤 ${esc(who(x.profileId))} · 🏥 ${x.lab ? esc(x.lab) : '<span class="err">lab not found</span>'} · 📅 ${x.date ? niceDT(x.date, x.time) : '<span class="err">date not found</span>'}</div>
        <div class="muted small">${x.files.length ? x.files.map(f => (FILE_ICON[kindOf(f)] || '📎') + ' ' + esc(f.name)).join(', ') : 'Entered by hand'}${x.status === 'ready' ? ` · ${n} values` : ''}</div>
        ${x.error ? `<div class="err small">${esc(x.error)}</div>` : ''}</div>
      <div class="rep-act">
        ${x.status === 'ready' ? `<a class="btn primary small-btn" href="#review=${x.id}">Check & save</a>` : ''}
        ${x.status === 'error' || x.status === 'locked' ? `<button class="link" data-retry="${x.id}">Try again</button><button class="link" data-hand="${x.id}">Enter by hand</button>` : ''}
        ${x.status !== 'reading' ? `<button class="link danger" data-discard="${x.id}">Discard</button>` : ''}
      </div></li>`;
  }).join('');
  $app.innerHTML = header('Uploads') + `<main>
    <section class="card"><h2>Uploaded reports</h2>
      ${locked.length ? `<div class="unlock"><b>🔒 ${locked.length} PDF${locked.length > 1 ? 's are' : ' is'} locked with a password</b>
        <p class="small">Labs often use the patient's <b>date of birth</b> (e.g. 15081979 or 15-08-1979), <b>registered mobile number</b>, or the first letters of the name with the birth year. Check the lab's email or SMS.</p>
        <div class="row"><input type="password" id="pdfpw" placeholder="PDF password" autocomplete="off"><button class="btn primary" id="unlock">Unlock</button></div>
        <p class="muted small">The password is used only on this device to open the file. It isn't saved or sent anywhere. One password is tried on all locked reports.</p></div>` : ''}
      ${items.length ? `<p class="muted small">Every upload is kept on this device until you save or discard it. Reports are read one at a time${busy ? ' — you can leave this screen, reading continues while the app is open' : ''}.</p>
      <ul class="queue">${cards}</ul>` : '<p class="muted">Nothing waiting. All your uploads have been saved.</p>'}
      ${readyOk.length ? `<button class="btn primary big" id="saveAll">💾 Save ${readyOk.length > 1 ? 'all ' + readyOk.length + ' reports' : 'report'} & update dashboards</button>
        <p class="muted small">Saves the values as read and adds them to your charts. Prefer to check first? Tap "Check & save" on a report. You can also edit any report later from Reports.</p>` : ''}
      <a class="btn ghost" href="#add">＋ Upload more reports</a>
    </section></main>` + nav('reports');
  bindShell();
  const get = id => items.find(x => x.id === id);
  document.querySelectorAll('[data-retry]').forEach(b => b.onclick = async () => { const x = get(b.dataset.retry); x.status = 'new'; x.error = ''; await db.put('pending', x); onQueueChange(); processQueue(); });
  document.querySelectorAll('[data-hand]').forEach(b => b.onclick = async () => { const x = get(b.dataset.hand); x.status = 'ready'; x.error = ''; if (!x.rows.length) x.rows = [blankRow()]; await db.put('pending', x); location.hash = 'review=' + x.id; });
  document.querySelectorAll('[data-discard]').forEach(b => b.onclick = async () => {
    if (!confirm('Discard this upload? The file will be removed from this device.')) return;
    await db.del('pending', b.dataset.discard); onQueueChange();
  });
  const sa = document.getElementById('saveAll');
  if (sa) sa.onclick = async () => {
    let n = 0; for (const x of readyOk) { if (await saveItem(x)) n++; }
    toast(`Saved ${n} report${n === 1 ? '' : 's'} — dashboards updated`, 'ok');
    await refreshPendingCount();
    location.hash = S.pendingCount ? 'queue' : 'home';
    if (S.pendingCount) screenQueue();
  };
  const ub = document.getElementById('unlock');
  if (ub) ub.onclick = async () => {
    const pw = document.getElementById('pdfpw').value;
    if (!pw) return toast('Enter the PDF password', 'bad');
    if (!pdfPasswords.includes(pw)) pdfPasswords.push(pw);
    for (const x of locked) { x.status = 'new'; x.error = ''; await db.put('pending', x); }
    onQueueChange(); processQueue();
  };
}

function blankRow() { return { include: true, testKey: '', name: '', value: '', unit: '', refLow: '', refHigh: '', method: '' }; }
function aiRowToRow(r) {
  let key = r.test_key && TEST_BY_KEY[r.test_key] ? r.test_key : matchTest(r.name_on_report);
  let low = r.ref_low, high = r.ref_high;
  if (low == null && high == null && r.ref_text) ({ low, high } = parseRange(r.ref_text));
  const numeric = typeof r.value === 'number' && isFinite(r.value);
  return { include: numeric, testKey: key || '', name: r.name_on_report || '', value: numeric ? r.value : '', valueText: r.value_text || '',
    unit: r.unit || '', refLow: low ?? '', refHigh: high ?? '', method: r.method || '' };
}

function testOptions(sel) {
  return `<option value="">Other (keep name from report)</option>` + CATEGORIES.map(c =>
    `<optgroup label="${c.name}">${TESTS.filter(t => t.cat === c.key).map(t => `<option value="${t.key}" ${t.key === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('');
}

function rowCheck(r, sex) {
  const num = v => (v === '' || v == null ? null : Number(v));
  const value = num(r.value);
  if (value == null || isNaN(value)) return r.valueText ? `<span class="muted">Text result "${esc(r.valueText)}" — not charted</span>` : '<span class="muted">Enter a number</span>';
  const e = enrich({ testKey: r.testKey || null, name: r.name, value, unit: r.unit, refLow: num(r.refLow), refHigh: num(r.refHigh) }, sex);
  const bits = [];
  if (e.test) {
    if (e.std == null) bits.push(`<span class="warn-t">⚠ ${esc(e.stdReason)}. It will only appear in the lab-range view.</span>`);
    else {
      bits.push(`= <b>${fmt(e.std, e.test.dec)} ${e.test.std}</b> ${pill(e.stdClass.status)}`);
      if (e.implausible) bits.push('<span class="warn-t">⚠ Unusual value for this test — check the number and unit.</span>');
      else if (e.unitAssumed) bits.push(`<span class="muted">(unit assumed ${e.test.std})</span>`);
    }
  } else bits.push(e.labStatus ? `Lab range: ${pill(e.labStatus)}` : '<span class="muted">No range — add the lab range if printed</span>');
  return bits.join(' ');
}

// Turn a checked pending item into a saved report + results. Returns false if something required is missing.
async function saveItem(x) {
  if (!x.date || !x.lab) return false;
  const keep = x.rows.filter(r => r.include && r.value !== '' && !isNaN(Number(r.value)) && (r.testKey || String(r.name).trim()));
  if (!keep.length) return false;
  const reportId = x.reportId || uid();
  const report = { id: reportId, profileId: x.profileId, date: x.date, time: x.time || '', lab: x.lab, files: x.files,
    createdAt: x.reportCreatedAt || x.createdAt, updatedAt: x.reportId ? new Date().toISOString() : undefined };
  const num = v => (v === '' || v == null ? null : Number(v));
  const results = keep.map(r => ({ id: uid(), reportId, profileId: x.profileId, date: x.date, time: x.time || '', lab: x.lab, testKey: r.testKey || null,
    name: r.testKey ? TEST_BY_KEY[r.testKey].name : String(r.name).trim(), nameOnReport: r.name, value: Number(r.value), unit: String(r.unit || '').trim(),
    refLow: num(r.refLow), refHigh: num(r.refHigh), method: r.method || '' }));
  if (x.reportId) { const old = await db.byIndex('results', 'reportId', x.reportId); await Promise.all(old.map(o => db.del('results', o.id))); }
  await db.saveReport(report, results);
  await db.del('pending', x.id);
  const labs = new Set(JSON.parse(localStorage.getItem('ht.labs') || '[]')); labs.add(x.lab);
  localStorage.setItem('ht.labs', JSON.stringify([...labs].slice(-30)));
  return results.length;
}

async function screenReview(id) {
  const d = await db.get('pending', id);
  if (!d) return (location.hash = 'queue');
  const p = S.profiles.find(x => x.id === d.profileId) || profile();
  const ready = (await pendingList()).filter(x => x.status === 'ready');
  const pos = ready.findIndex(x => x.id === id) + 1;
  const ai = d.ai;
  const persist = () => db.put('pending', d);
  const notes = [];
  if (ai?.patient_name) notes.push(`Name on report: <b>${esc(ai.patient_name)}</b>. Saving to <b>${esc(p.name)}</b>'s records.`);
  if (ai?.report_date && d.date && ai.report_date !== d.date) notes.push(`The report seems to be dated <b>${niceDate(ai.report_date)}</b>, but ${niceDate(d.date)} was entered. <button class="link" id="useAiDate">Use report date</button>`);
  if (ai?.notes) notes.push(esc(ai.notes));
  const rows = d.rows.map((r, i) => `<div class="rv ${r.include ? '' : 'off'}" data-i="${i}">
    <div class="rv-top"><label class="chk"><input type="checkbox" data-f="include" ${r.include ? 'checked' : ''}> Save</label>
      <span class="muted small">${esc(r.name)}</span><button class="link danger" data-del="${i}">Delete</button></div>
    <select data-f="testKey">${testOptions(r.testKey)}</select>
    ${r.testKey ? '' : `<input data-f="name" placeholder="Test name" value="${esc(r.name)}">`}
    <div class="rv-grid">
      <label>Value<input data-f="value" inputmode="decimal" value="${esc(r.value)}"></label>
      <label>Unit<input data-f="unit" value="${esc(r.unit)}" list="u-${i}"><datalist id="u-${i}">${r.testKey ? Object.keys(TEST_BY_KEY[r.testKey].units).map(u => `<option value="${esc(u)}">`).join('') : ''}</datalist></label>
      <label>Lab range low<input data-f="refLow" inputmode="decimal" value="${esc(r.refLow)}"></label>
      <label>Lab range high<input data-f="refHigh" inputmode="decimal" value="${esc(r.refHigh)}"></label>
    </div>
    <div class="rv-check" id="rc${i}">${rowCheck(r, p.sex)}</div>
  </div>`).join('');
  $app.innerHTML = header(ready.length > 1 && pos ? `Check report ${pos} of ${ready.length}` : 'Check values', '#queue') + `<main>
    <section class="card"><h2>${esc(p.name)} · ${d.date ? niceDT(d.date, d.time) : '<span class="err">date missing</span>'} · ${esc(d.lab) || '<span class="err">lab missing</span>'}</h2>
    ${d.files.length ? `<p class="small">${d.files.map((f, i) => `<button class="link" data-file="${i}">${FILE_ICON[kindOf(f)] || '📎'} ${esc(f.name)}</button>`).join(' ')}</p>` : ''}
    ${notes.map(n => `<p class="note">${n}</p>`).join('')}
    <p class="muted small">Compare each value with the report. Fix anything misread, untick lines you don't want, then save.</p></section>
    ${rows}
    <button class="btn ghost" id="addRow">＋ Add another value</button>
    <section class="card sticky-save">
      <label>Date of report<input type="date" id="rdate" max="${today()}" value="${esc(d.date)}"></label>
      <label>Hospital or lab<input id="rlab" list="labs" value="${esc(d.lab)}"></label>
      <datalist id="labs">${(JSON.parse(localStorage.getItem('ht.labs') || '[]')).map(l => `<option value="${esc(l)}">`).join('')}</datalist>
      <button class="btn primary big" id="save">Save ${d.rows.filter(r => r.include).length} values${ready.length > pos && pos ? ' & check next' : ''}</button>
    </section></main>` + nav('reports');
  bindShell();
  document.querySelectorAll('[data-file]').forEach(b => b.onclick = () => { const f = d.files[+b.dataset.file]; window.open(URL.createObjectURL(f.blob), '_blank'); });
  const keepDates = () => { d.date = document.getElementById('rdate').value; d.lab = document.getElementById('rlab').value.trim(); };
  document.getElementById('rdate').onchange = () => { keepDates(); persist(); };
  document.getElementById('rlab').onchange = () => { keepDates(); persist(); };
  document.querySelectorAll('.rv').forEach(el => {
    const i = +el.dataset.i;
    el.querySelectorAll('[data-f]').forEach(inp => {
      const f = inp.dataset.f;
      const ev = inp.type === 'checkbox' || inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => {
        d.rows[i][f] = inp.type === 'checkbox' ? inp.checked : inp.value;
        if (f === 'testKey' || f === 'include') { keepDates(); persist().then(() => screenReview(id)); return; }
        document.getElementById('rc' + i).innerHTML = rowCheck(d.rows[i], p.sex);
      });
      if (ev === 'input') inp.addEventListener('change', persist);
    });
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { keepDates(); d.rows.splice(+b.dataset.del, 1); await persist(); screenReview(id); });
  document.getElementById('addRow').onclick = async () => { keepDates(); d.rows.push(blankRow()); await persist(); screenReview(id); };
  const ua = document.getElementById('useAiDate'); if (ua) ua.onclick = async () => { d.date = ai.report_date; await persist(); screenReview(id); };
  document.getElementById('save').onclick = async () => {
    keepDates();
    if (!d.date) return toast('Please enter the date of the report', 'bad');
    if (!d.lab) return toast('Please enter the hospital or lab name', 'bad');
    const n = await saveItem(d);
    if (!n) return toast('No values to save', 'bad');
    S.profileId = d.profileId; localStorage.setItem('ht.profile', d.profileId);
    toast(`Saved ${n} values · ${d.lab} · ${niceDate(d.date)}`, 'ok');
    await refreshPendingCount();
    const next = (await pendingList()).find(x => x.status === 'ready');
    location.hash = next ? 'review=' + next.id : (S.pendingCount ? 'queue' : 'home');
  };
}

// ---------- reports list ----------
async function screenReports() {
  const p = profile();
  const reps = p ? (await db.byIndex('reports', 'profileId', p.id)).sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))) : [];
  const res = p ? await db.byIndex('results', 'profileId', p.id) : [];
  const pending = await pendingList();
  const count = id => res.filter(r => r.reportId === id).length;
  const list = reps.map(r => `<li class="rep"><div class="rep-main"><b>🏥 ${esc(r.lab)}</b>
      <div class="small">📅 Report date: ${niceDT(r.date, r.time)}</div>
      <div class="muted small">⬆ Uploaded: ${niceStamp(r.createdAt)}${r.updatedAt ? ` · Edited: ${niceStamp(r.updatedAt)}` : ''}</div>
      <div class="muted small">${count(r.id)} value${count(r.id) === 1 ? '' : 's'} · ${r.files?.length ? r.files.map(f => (FILE_ICON[kindOf(f)] || '📎') + ' ' + esc(f.name)).join(', ') : 'Entered by hand (no file)'}</div></div>
    <div class="rep-act">${r.files?.length ? `<button class="link" data-open="${r.id}">View original</button>` : ''}<button class="link" data-edit="${r.id}">Edit</button><button class="link danger" data-delr="${r.id}">Delete</button></div></li>`).join('');
  $app.innerHTML = header('Reports') + `<main>
    ${pending.length ? `<a class="card pend-card" href="#queue"><b>📥 ${pending.length} upload${pending.length > 1 ? 's' : ''} waiting</b><span class="small muted">${pending.filter(x => x.status === 'ready').length} ready to check · tap to open</span></a>` : ''}
    <section class="card"><h2>${esc(p?.name || '')}'s saved reports (${reps.length})</h2>
    ${reps.length ? `<ul class="reps">${list}</ul>` : '<p class="muted">No reports yet.</p>'}<a class="btn primary" href="#add">＋ Add reports</a></section></main>` + nav('reports');
  bindShell();
  document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
    const r = reps.find(x => x.id === b.dataset.open);
    r.files.forEach(f => window.open(URL.createObjectURL(f.blob), '_blank'));
  });
  document.querySelectorAll('[data-delr]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this report and all its values from this device?')) return;
    await db.deleteReport(b.dataset.delr); toast('Report deleted'); screenReports();
  });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
    const r = reps.find(x => x.id === b.dataset.edit);
    const rows = res.filter(x => x.reportId === r.id).map(x => ({ include: true, testKey: x.testKey || '', name: x.nameOnReport || x.name, value: x.value, unit: x.unit, refLow: x.refLow ?? '', refHigh: x.refHigh ?? '', method: x.method }));
    const item = { id: uid(), reportId: r.id, reportCreatedAt: r.createdAt, profileId: r.profileId, files: r.files || [], date: r.date, time: r.time || '', lab: r.lab,
      status: 'ready', rows, createdAt: new Date().toISOString() };
    await db.put('pending', item); location.hash = 'review=' + item.id;
  });
}

// ---------- settings ----------
function editProfile(id) {
  const p = S.profiles.find(x => x.id === id) || { id: uid(), name: '', sex: '' };
  const dlg = document.createElement('div'); dlg.className = 'modal';
  dlg.innerHTML = `<div class="sheet"><h2>${id ? 'Edit person' : 'Add a person'}</h2>
    <p class="muted small">Add family members whose reports you keep on this device (for example a parent).</p>
    <label>Name<input id="pn" value="${esc(p.name)}" placeholder="e.g. Amma"></label>
    <label>Sex (some normal ranges differ for men and women)<select id="ps"><option value="">Prefer not to say</option><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Male</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Female</option></select></label>
    <div class="row"><button class="btn" id="pc">Cancel</button><button class="btn primary" id="pok">Save</button></div>
    ${id && S.profiles.length > 1 ? '<button class="link danger" id="pdel">Delete this person and all their reports</button>' : ''}</div>`;
  document.body.appendChild(dlg);
  dlg.querySelector('#pc').onclick = () => dlg.remove();
  dlg.querySelector('#pok').onclick = async () => {
    const name = dlg.querySelector('#pn').value.trim(); if (!name) return toast('Enter a name', 'bad');
    Object.assign(p, { name, sex: dlg.querySelector('#ps').value });
    await db.put('profiles', p); dlg.remove();
    S.profiles = await db.all('profiles');
    if (!id) { S.profileId = p.id; localStorage.setItem('ht.profile', p.id); }
    route();
  };
  const del = dlg.querySelector('#pdel');
  if (del) del.onclick = async () => {
    if (!confirm(`Delete ${p.name} and all their reports from this device?`)) return;
    await db.deleteProfile(p.id); dlg.remove(); S.profiles = await db.all('profiles'); S.profileId = S.profiles[0]?.id; route();
  };
}

function screenSettings() {
  const people = S.profiles.map(p => `<li><span>${esc(p.name)} <span class="muted small">${p.sex === 'm' ? 'Male' : p.sex === 'f' ? 'Female' : ''}</span></span><button class="link" data-ep="${p.id}">Edit</button></li>`).join('');
  $app.innerHTML = header('Settings') + `<main>
    <section class="card"><h2>People on this device</h2><ul class="plist">${people}</ul><button class="btn" id="addP">＋ Add a person</button></section>
    <section class="card"><h2>Backup</h2>
      <p class="small">Your reports are stored only on this device. Make an encrypted backup to keep them safe or move them to a new phone or laptop. Keep the passphrase safe: without it the backup can't be opened.</p>
      <label>Passphrase<input type="password" id="bp" autocomplete="new-password" placeholder="At least 8 characters"></label>
      <div class="row"><button class="btn primary" id="bexp">Download backup</button>
      <label class="btn">Restore backup<input type="file" id="bimp" accept=".json,.htbk,application/json" hidden></label></div>
    </section>
    ${S.access?.admin ? `<section class="card"><h2>Family access</h2><p class="small">Choose which Google accounts can use the app.</p><a class="btn" href="#access">Manage access</a></section>` : ''}
    ${installBanner(true)}
    <section class="card"><h2>Account</h2><p class="small">Signed in as <b>${esc(S.user?.email)}</b></p><button class="btn" id="so">Sign out</button></section>
    <section class="card"><h2>About</h2>
      <p class="small">Values are converted to standard units and compared with widely used adult reference ranges (e.g. American Diabetes Association for sugar, NCEP for cholesterol, WHO for haemoglobin, Endocrine Society for Vitamin D). Each lab's own printed range is also kept and shown. Ranges for children and pregnancy differ and are not covered.</p><p class="small"><a href="privacy.html">Privacy policy</a></p>${DISCLAIMER}</section>
  </main>` + nav('settings');
  bindShell(); bindInstall();
  document.getElementById('addP').onclick = () => editProfile();
  document.querySelectorAll('[data-ep]').forEach(b => b.onclick = () => editProfile(b.dataset.ep));
  document.getElementById('so').onclick = async () => { await api.signOut(); location.reload(); };
  const pass = () => { const v = document.getElementById('bp').value; if (v.length < 8) { toast('Passphrase must be at least 8 characters', 'bad'); return null; } return v; };
  document.getElementById('bexp').onclick = async () => {
    const pw = pass(); if (!pw) return;
    const blob = await exportBackup(pw);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `health-backup-${today()}.json`; a.click();
    toast('Backup downloaded. Keep it and your passphrase safe.', 'ok');
  };
  document.getElementById('bimp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const pw = pass(); if (!pw) return;
    try { const r = await importBackup(f, pw); S.profiles = await db.all('profiles'); toast(`Restored ${r.reports} reports for ${r.profiles} people`, 'ok'); route(); }
    catch (err) { toast(err.message, 'bad'); }
  };
}

async function screenAccess() {
  if (!S.access?.admin) return (location.hash = 'settings');
  $app.innerHTML = header('Family access', '#settings') + `<main><section class="card"><h2>Who can use the app</h2><div id="al">Loading…</div></section>
    <section class="card"><h2>Add someone</h2>
      <label>Their Google (Gmail) address<input id="ae" type="email" placeholder="name@gmail.com"></label>
      <label>Name (optional)<input id="an" placeholder="e.g. Ravi"></label>
      <label class="chk"><input type="checkbox" id="aa"> Can also manage access</label>
      <button class="btn primary" id="aadd">Add</button>
      <p class="muted small">Then send them the app link. They sign in with that Google account.</p></section></main>` + nav('settings');
  bindShell();
  const load = async () => {
    const [{ data, error }, usage] = await Promise.all([api.access.list(), api.access.usage()]);
    if (error) { document.getElementById('al').textContent = error.message; return; }
    const used = {}; (usage.data || []).forEach(u => { used[u.email] = (used[u.email] || 0) + 1; });
    document.getElementById('al').innerHTML = `<ul class="plist">${data.map(a => `<li><span><b>${esc(a.display_name || a.email)}</b><br><span class="muted small">${esc(a.email)}${a.is_admin ? ' · admin' : ''} · ${used[a.email] || 0} reports read in 30 days</span></span>${a.email !== S.user.email.toLowerCase() ? `<button class="link danger" data-ra="${esc(a.email)}">Remove</button>` : ''}</li>`).join('')}</ul>`;
    document.querySelectorAll('[data-ra]').forEach(b => b.onclick = async () => {
      if (!confirm(`Remove ${b.dataset.ra}?`)) return;
      const { error: e } = await api.access.remove(b.dataset.ra); if (e) toast(e.message, 'bad'); load();
    });
  };
  load();
  document.getElementById('aadd').onclick = async () => {
    const email = document.getElementById('ae').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Enter a valid email', 'bad');
    const { error } = await api.access.add(email, document.getElementById('an').value.trim() || null, document.getElementById('aa').checked);
    if (error) return toast(error.code === '23505' ? 'Already on the list' : error.message, 'bad');
    toast('Added', 'ok'); document.getElementById('ae').value = ''; document.getElementById('an').value = ''; load();
  };
}

// ---------- install prompt ----------
function installBanner(inSettings) {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return '';
  if (!inSettings && localStorage.getItem('ht.installDismissed')) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const how = ios ? 'On iPhone: tap the Share button in Safari, then "Add to Home Screen".' : S.installEvt ? '' : 'Use your browser menu → "Install app" or "Add to Home screen".';
  return `<section class="card install"><h2>📲 Install the app</h2><p class="small">Add it to your home screen to open it like any other app.</p>
    ${S.installEvt ? '<button class="btn primary" id="inst">Install</button>' : `<p class="small muted">${how}</p>`}
    ${inSettings ? '' : '<button class="link" id="instX">Not now</button>'}</section>`;
}
function bindInstall() {
  const b = document.getElementById('inst'); if (b) b.onclick = async () => { S.installEvt.prompt(); await S.installEvt.userChoice; S.installEvt = null; route(); };
  const x = document.getElementById('instX'); if (x) x.onclick = () => { localStorage.setItem('ht.installDismissed', '1'); route(); };
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; });

// ---------- router ----------
async function route() {
  destroyCharts();
  S.pendingCount = (await db.all('pending')).length;
  if (!S.profiles.length) return firstProfile();
  const h = location.hash.replace('#', '') || 'home';
  window.scrollTo(0, 0);
  if (h.startsWith('cat=')) return screenCategory(h.slice(4));
  if (h === 'add') return screenAdd();
  if (h.startsWith('review=')) return screenReview(h.slice(7));
  if (h === 'review') return (location.hash = 'queue');
  if (h === 'queue') return screenQueue();
  if (h === 'reports') return screenReports();
  if (h === 'settings') return screenSettings();
  if (h === 'access') return screenAccess();
  return screenHome();
}

function firstProfile() {
  const guess = S.user?.user_metadata?.full_name?.split(' ')[0] || '';
  $app.innerHTML = `<div class="center signin"><div class="big-logo">👋</div><h1>Welcome</h1>
    <p>Let's set up your profile. You can add family members later.</p>
    <div class="card left"><label>Your name<input id="pn" value="${esc(guess)}"></label>
    <label>Sex (some normal ranges differ for men and women)<select id="ps"><option value="">Prefer not to say</option><option value="m">Male</option><option value="f">Female</option></select></label>
    <button class="btn primary big" id="go">Continue</button></div>${DISCLAIMER}</div>`;
  document.getElementById('go').onclick = async () => {
    const name = document.getElementById('pn').value.trim(); if (!name) return toast('Enter your name', 'bad');
    const p = { id: uid(), name, sex: document.getElementById('ps').value, owner: true };
    await db.put('profiles', p); S.profiles = [p]; S.profileId = p.id; localStorage.setItem('ht.profile', p.id);
    location.hash = 'home'; route();
  };
}

window.addEventListener('hashchange', () => { if (S.user && S.access?.allowed) route(); });

async function start() {
  if (SUPABASE_URL.startsWith('REPLACE')) return screenSetupNeeded();
  screenLoading();
  try { api = await import('./api.js'); } catch (e) { return screenSignIn('Could not load. Check your internet connection and reload.'); }
  const { data: { session } } = await api.supa.auth.getSession();
  if (!session) return screenSignIn();
  S.user = session.user;
  try { S.access = await api.checkAccess(S.user.email); } catch (e) { return screenSignIn('Could not check access: ' + e.message); }
  if (!S.access.allowed) return screenDenied();
  S.profiles = await db.all('profiles');
  if (S.profiles.length && !S.profiles.find(p => p.id === S.profileId)) S.profileId = S.profiles[0].id;
  // remove the ?code=… left by the Google sign-in redirect
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  for (const x of await db.all('pending')) if (x.status === 'reading') { x.status = 'new'; await db.put('pending', x); }
  await refreshPendingCount();
  route();
  processQueue();
  api.supa.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.reload(); });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
