// Unit normalisation, conversion to standard units, and classification against
// (a) the standard range and (b) the lab's own printed reference range.
import { TEST_BY_KEY } from './catalog.js';

export function normUnit(u) {
  if (u == null) return '';
  let s = String(u).trim().toLowerCase()
    .replace(/[µμ]/g, 'u').replace(/mcg/g, 'ug').replace(/\s+/g, '')
    .replace(/10³/g, '10^3').replace(/10⁶/g, '10^6').replace(/10⁹/g, '10^9').replace(/10¹²/g, '10^12')
    .replace(/³/g, '3').replace(/²/g, '2').replace(/⁶/g, '6').replace(/\*\*/g, '^').replace(/\*/g, '^')
    .replace(/cu\.?mm|mm\^?3|cmm/g, 'ul').replace(/microlitre|microliter/g, 'ul')
    .replace(/litre|liter/g, 'l').replace(/^gm/, 'g').replace(/\/hour$|\/1sthr$|\/1sthour$|\/hr\.?$/, '/hr');
  const map = {
    'mg%': 'mg/dl', 'g%': 'g/dl', 'gm%': 'g/dl', 'gms%': 'g/dl', 'gm/dl': 'g/dl', 'gms/dl': 'g/dl',
    'iu/l': 'u/l', 'u/l': 'u/l', 'units/l': 'u/l',
    'meq/l': 'mmol/l', 'mmol/l': 'mmol/l',
    'uiu/ml': 'uiu/ml', 'uu/ml': 'uiu/ml', 'miu/l': 'miu/l',
    'cells/ul': '/ul', 'cell/ul': '/ul', '/ul': '/ul', 'cells/cumm': '/ul', 'percumm': '/ul',
    '10^3/ul': 'k/ul', 'x10^3/ul': 'k/ul', '10e3/ul': 'k/ul', 'thou/ul': 'k/ul', 'k/ul': 'k/ul', 'thousand/ul': 'k/ul',
    '10^9/l': 'k/ul', 'x10^9/l': 'k/ul', '10e9/l': 'k/ul', '10^3/ul.': 'k/ul',
    'lakh/ul': 'lakh/ul', 'lakhs/ul': 'lakh/ul', 'lakhs': 'lakh/ul', 'lakh': 'lakh/ul', 'lacs/ul': 'lakh/ul', 'lac/ul': 'lakh/ul',
    '10^6/ul': 'm/ul', 'x10^6/ul': 'm/ul', 'million/ul': 'm/ul', 'mill/ul': 'm/ul', 'millions/ul': 'm/ul', '10^12/l': 'm/ul', 'x10^12/l': 'm/ul', 'm/ul': 'm/ul',
    'ml/min/1.73m2': 'ml/min/1.73m2', 'ml/min/1.73m^2': 'ml/min/1.73m2', 'ml/min/1.73sqm': 'ml/min/1.73m2', 'ml/min/1.73': 'ml/min/1.73m2',
    'mm/hr': 'mm/hr', 'mm': 'mm/hr', 'mm/h': 'mm/hr',
    'ratio': 'ratio', '%': '%', 'percent': '%',
  };
  return map[s] ?? s;
}

// Convert a raw value to the test's standard unit.
// Returns { value, ok, assumed, reason }
export function toStd(testKey, value, unit) {
  const t = TEST_BY_KEY[testKey];
  if (!t || value == null || isNaN(value)) return { value: null, ok: false, reason: 'not-in-catalogue' };
  let u = normUnit(unit);
  let assumed = false;
  if (!u) { u = normUnit(t.std); assumed = true; }
  // percent written as "%" for HbA1c, but labs sometimes write "% of total hb"
  if (u.startsWith('%')) u = '%';
  let conv = t.units[u];
  if (conv === undefined && normUnit(t.std) === u) conv = 1;
  if (conv === undefined) return { value: null, ok: false, reason: `unit "${unit}" can't be converted to ${t.std}` };
  const v = typeof conv === 'function' ? conv(Number(value)) : Number(value) * conv;
  const out = { value: v, ok: true, assumed };
  const bad = x => t.plaus && (x < t.plaus[0] || x > t.plaus[1]);
  if (bad(v)) {
    out.implausible = true;
    // Unit missing and value implausible: try the test's other units (e.g. WBC 7500 → /µL)
    if (assumed) {
      const fits = Object.entries(t.units).map(([k, c]) => [k, typeof c === 'function' ? c(+value) : +value * c]).filter(([, x]) => !bad(x));
      if (fits.length === 1) return { value: fits[0][1], ok: true, assumed: true, guessedUnit: fits[0][0] };
    }
  }
  return out;
}

export function normalRange(t, sex) {
  const n = t.normal;
  if (Array.isArray(n)) return n;
  if (sex === 'm' || sex === 'f') return n[sex];
  // unknown sex: use the wider of the two
  const lo = [n.m[0], n.f[0]].filter(x => x != null);
  const hi = [n.m[1], n.f[1]].filter(x => x != null);
  return [lo.length ? Math.min(...lo) : null, hi.length ? Math.max(...hi) : null];
}

// status: normal | borderline-high | borderline-low | high | low ; critical: bool
export function classifyStd(testKey, v, sex) {
  const t = TEST_BY_KEY[testKey];
  if (!t || v == null) return null;
  const [lo, hi] = normalRange(t, sex);
  // compare at the precision results are reported in (avoids 99.09 mg/dL counting as above 99)
  const d = t.dec ?? (Math.abs(v) >= 20 ? 0 : 2);
  v = Math.round(v * 10 ** d) / 10 ** d;
  const critical = (t.critLo != null && v < t.critLo) || (t.critHi != null && v > t.critHi);
  if (lo != null && v < lo) return { status: t.bLo != null && v >= t.bLo ? 'borderline-low' : 'low', critical };
  if (hi != null && v > hi) return { status: t.bHi != null && v <= t.bHi ? 'borderline-high' : 'high', critical };
  return { status: 'normal', critical };
}

// Parse a printed reference range like "70 - 110", "< 200", ">40", "0.4–4.0", "Up to 40"
export function parseRange(text) {
  if (!text) return { low: null, high: null };
  const s = String(text).replace(/,/g, '').replace(/[–—]/g, '-').toLowerCase();
  let m = s.match(/(-?\d*\.?\d+)\s*(?:-|to)\s*(-?\d*\.?\d+)/);
  if (m) return { low: +m[1], high: +m[2] };
  m = s.match(/(?:<|≤|<=|up\s*to|upto|less than|below)\s*(\d*\.?\d+)/);
  if (m) return { low: null, high: +m[1] };
  m = s.match(/(?:>|≥|>=|more than|above|greater than)\s*(\d*\.?\d+)/);
  if (m) return { low: +m[1], high: null };
  return { low: null, high: null };
}

// Position of the value within the lab's own range, as a percentage.
// Both limits: 0% = lab low, 100% = lab high. Upper only: value / high × 100.
// Lower only: value / low × 100 (≥100% is within range).
export function labPosition(value, low, high) {
  if (value == null) return null;
  if (low != null && high != null && high > low) return ((value - low) / (high - low)) * 100;
  if (high != null && high > 0) return (value / high) * 100;
  if (low != null && low > 0) return (value / low) * 100;
  return null;
}

export function classifyLab(value, low, high) {
  if (value == null || (low == null && high == null)) return null;
  if (low != null && value < low) return 'low';
  if (high != null && value > high) return 'high';
  return 'normal';
}

// Enrich a stored result with derived values for display.
export function enrich(r, sex) {
  const t = TEST_BY_KEY[r.testKey];
  const out = { ...r, test: t };
  if (t) {
    const c = toStd(r.testKey, r.value, r.unit);
    out.std = c.ok ? c.value : null;
    out.stdReason = c.reason;
    out.unitAssumed = c.assumed;
    out.implausible = c.implausible;
    out.stdClass = c.ok ? classifyStd(r.testKey, c.value, sex) : null;
  }
  out.labPos = labPosition(r.value, r.refLow, r.refHigh);
  out.labStatus = classifyLab(r.value, r.refLow, r.refHigh);
  return out;
}

export function fmt(v, dec = null) {
  if (v == null || isNaN(v)) return '–';
  const d = dec ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  return Number(v).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 });
}

export function sameLab(a, b) {
  const n = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return n(a) === n(b);
}
