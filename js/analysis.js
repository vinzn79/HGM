// Builds per-test series, trends, category status and suggestions.
import { TESTS, TEST_BY_KEY, CATEGORIES, CAT_BY_KEY } from './catalog.js';
import { enrich, sameLab, fmt } from './normalize.js';

const DAY = 86400000;

// Group a profile's results into series keyed by test (catalogue key, or "other:<name>").
export function buildSeries(results, sex) {
  const map = new Map();
  for (const raw of results) {
    if (raw.excluded) continue;
    const r = enrich(raw, sex);
    const key = r.testKey || 'other:' + (r.name || '').toLowerCase().trim();
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  const out = [];
  for (const [key, pts] of map) {
    pts.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    // mark points where the lab or method changed from the previous report
    pts.forEach((p, i) => {
      const prev = pts[i - 1];
      p.labChanged = !!prev && (!sameLab(prev.lab, p.lab) || ((prev.method || '') !== (p.method || '') && prev.method && p.method));
    });
    const t = TEST_BY_KEY[key];
    out.push({ key, test: t, cat: t ? t.cat : 'other', name: t ? t.name : pts[pts.length - 1].name, points: pts, trend: trend(pts, t) });
  }
  return out;
}

const SEVERITY = { normal: 0, 'borderline-low': 1, 'borderline-high': 1, low: 2, high: 2 };

export function pointStatus(p) {
  // Standard range wins when we can convert; otherwise fall back to the lab's own range.
  if (p.stdClass) return p.stdClass.status;
  if (p.labStatus) return p.labStatus;
  return 'unknown';
}

// Distance from the middle of the normal range (for 'range' tests) — smaller is better.
function badness(p, t) {
  if (p.std == null) return null;
  const n = Array.isArray(t.normal) ? t.normal : [Math.min(t.normal.m[0] ?? Infinity, t.normal.f[0] ?? Infinity), Math.max(t.normal.m[1] ?? -Infinity, t.normal.f[1] ?? -Infinity)];
  const [lo, hi] = n.map(x => (isFinite(x) ? x : null));
  if (t.better === 'lower') return p.std;
  if (t.better === 'higher') return -p.std;
  if (lo != null && hi != null) return Math.max(0, lo - p.std, p.std - hi);
  if (hi != null) return Math.max(0, p.std - hi);
  if (lo != null) return Math.max(0, lo - p.std);
  return null;
}

export function trend(pts, t) {
  if (pts.length < 2) return null;
  const a = pts[pts.length - 2], b = pts[pts.length - 1];
  const useStd = a.std != null && b.std != null;
  const va = useStd ? a.std : a.value, vb = useStd ? b.std : b.value;
  if (va == null || vb == null) return null;
  const pct = va !== 0 ? ((vb - va) / Math.abs(va)) * 100 : 0;
  const dir = Math.abs(pct) < 2 ? 'flat' : vb > va ? 'up' : 'down';
  let verdict = 'neutral';
  if (t && useStd && dir !== 'flat') {
    const ba = badness(a, t), bb = badness(b, t);
    if (ba != null && bb != null && ba !== bb) verdict = bb < ba ? 'better' : 'worse';
  } else if (!useStd && dir !== 'flat') {
    // fall back to lab range
    const sa = SEVERITY[a.labStatus] ?? null, sb = SEVERITY[b.labStatus] ?? null;
    if (sa != null && sb != null && sa !== sb) verdict = sb < sa ? 'better' : 'worse';
  }
  // three readings in a row moving the wrong way
  let streak = false;
  if (t && pts.length >= 3 && useStd) {
    const last3 = pts.slice(-3).map(p => badness(p, t));
    if (last3.every(x => x != null) && last3[0] < last3[1] && last3[1] < last3[2]) streak = true;
  }
  return { dir, pct, verdict, streak, from: va, to: vb, labChanged: b.labChanged };
}

export function categorySummary(series) {
  const counts = { normal: 0, borderline: 0, out: 0, unknown: 0 };
  let critical = false, latestDate = null, worse = 0, better = 0;
  for (const s of series) {
    const p = s.points[s.points.length - 1];
    const st = pointStatus(p);
    if (st === 'normal') counts.normal++;
    else if (st.startsWith('borderline')) counts.borderline++;
    else if (st === 'unknown') counts.unknown++;
    else counts.out++;
    if (p.stdClass?.critical) critical = true;
    if (!latestDate || p.date > latestDate) latestDate = p.date;
    if (s.trend?.verdict === 'worse') worse++;
    if (s.trend?.verdict === 'better') better++;
  }
  const level = critical ? 'critical' : counts.out ? 'out' : counts.borderline ? 'borderline' : counts.normal ? 'normal' : 'unknown';
  return { counts, level, critical, latestDate, worse, better };
}

// Suggestions for one category. General guidance only — not a diagnosis.
export function suggestions(catKey, series, summary) {
  const cat = CAT_BY_KEY[catKey];
  const items = [];
  const latestAll = series.map(s => ({ s, p: s.points[s.points.length - 1] }));

  for (const { s, p } of latestAll) {
    const st = pointStatus(p);
    const t = s.test;
    const val = p.std != null ? `${fmt(p.std, t?.dec)} ${t.std}` : `${fmt(p.value)} ${p.unit || ''}`;
    if (p.stdClass?.critical) {
      items.push({ level: 'critical', title: `${s.name}: ${val}`, text: 'This value is far outside the usual range. Please contact a doctor promptly. If you feel unwell, seek care today.' });
      continue;
    }
    if (st === 'normal' || st === 'unknown') continue;
    const g = t?.guide || {};
    const text = st.startsWith('borderline') ? (g.borderline || g[st.endsWith('high') ? 'high' : 'low'])
      : g[st] || (st === 'high' ? 'Above the normal range.' : 'Below the normal range.') + ' Discuss with a doctor.';
    items.push({ level: st.startsWith('borderline') ? 'borderline' : 'out', title: `${s.name}: ${val}`, text: text || 'Slightly outside the normal range; keep an eye on it.' });
  }

  for (const s of series) {
    const tr = s.trend;
    if (!tr) continue;
    const st = pointStatus(s.points[s.points.length - 1]);
    if (tr.streak && st === 'normal') items.push({ level: 'watch', title: `${s.name} is drifting`, text: 'Still within range, but it has moved the wrong way in the last three reports. Worth watching.' });
    if (tr.labChanged && s.test?.method && Math.abs(tr.pct) > 10)
      items.push({ level: 'info', title: `${s.name}: lab or method changed`, text: 'Part of the change since the last report may be due to a different lab or test method rather than a real change. A repeat test at the same lab will confirm.' });
  }

  // Retest / follow-up advice
  const lvl = summary.level;
  const follow = {
    critical: `Contact a doctor promptly — ideally ${cat.doctor}.`,
    out: `Book an appointment with ${cat.doctor} in the next few weeks, and recheck as they advise.`,
    borderline: 'Recheck in about 3–6 months, along with the lifestyle steps above.',
    normal: 'All in range. A routine recheck in about 12 months is usually enough (or as your doctor advises).',
    unknown: 'Some values could not be compared to a standard range — review them with your doctor.',
  }[lvl];
  if (follow) items.push({ level: 'follow', title: 'Next step', text: follow + ' Confirm with your doctor before starting any new routine based on this advice.' });

  if (summary.latestDate) {
    const ageDays = (Date.now() - new Date(summary.latestDate).getTime()) / DAY;
    if (ageDays > 400) items.push({ level: 'info', title: 'Due for a recheck', text: `The latest ${cat.name.toLowerCase()} test is over a year old.` });
  }
  return items;
}

export function seriesByCategory(series) {
  const by = Object.fromEntries(CATEGORIES.map(c => [c.key, []]));
  for (const s of series) (by[s.cat] || by.other).push(s);
  // keep catalogue order within a category
  const order = Object.fromEntries(TESTS.map((t, i) => [t.key, i]));
  for (const k in by) by[k].sort((a, b) => (order[a.key] ?? 999) - (order[b.key] ?? 999) || a.name.localeCompare(b.name));
  return by;
}
