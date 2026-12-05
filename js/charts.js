import Chart from './vendor/chart.js';
import { normalRange, fmt } from './normalize.js';
import { pointStatus } from './analysis.js';

const COLORS = {
  normal: '#1f9d6b', 'borderline-low': '#d9930d', 'borderline-high': '#d9930d', low: '#d64545', high: '#d64545', unknown: '#8a94a6',
};
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = ms => { const d = new Date(ms); return `${MONTHS[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`; };
const fmtDay = ms => { const d = new Date(ms); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

// Shades the normal (green) and borderline (amber) zones behind the line.
const bandPlugin = {
  id: 'bands',
  beforeDatasetsDraw(chart, _args, opts) {
    const { ctx, chartArea: a, scales: { y } } = chart;
    if (!opts?.zones) return;
    ctx.save();
    for (const z of opts.zones) {
      const top = z.to == null ? a.top : Math.max(a.top, y.getPixelForValue(z.to));
      const bottom = z.from == null ? a.bottom : Math.min(a.bottom, y.getPixelForValue(z.from));
      if (bottom <= top) continue;
      ctx.fillStyle = z.color;
      ctx.fillRect(a.left, top, a.right - a.left, bottom - top);
    }
    ctx.restore();
  },
};
Chart.register(bandPlugin);

function stdZones(t, sex) {
  const [lo, hi] = normalRange(t, sex);
  const green = 'rgba(31,157,107,0.13)', amber = 'rgba(217,147,13,0.13)';
  const z = [{ from: lo, to: hi, color: green }];
  if (t.bHi != null && hi != null) z.push({ from: hi, to: t.bHi, color: amber });
  if (t.bLo != null && lo != null) z.push({ from: t.bLo, to: lo, color: amber });
  return z;
}

// mode: 'std' | 'lab'. Returns { chart, hidden } where hidden = points that couldn't be shown.
export function drawSeries(canvas, series, mode, sex) {
  const t = series.test;
  let pts, yLabel, zones, valueOf;
  if (mode === 'std' && t) {
    pts = series.points.filter(p => p.std != null);
    valueOf = p => p.std; yLabel = t.std; zones = stdZones(t, sex);
  } else if (mode === 'std' && !t) {
    // Uncatalogued test: plot raw values if all reports use the same unit
    const units = new Set(series.points.map(p => (p.unit || '').toLowerCase()));
    if (units.size === 1) {
      pts = series.points; valueOf = p => p.value; yLabel = series.points[0].unit || '';
      const last = pts[pts.length - 1];
      zones = [{ from: last.refLow, to: last.refHigh, color: 'rgba(31,157,107,0.13)' }];
    } else { mode = 'lab'; }
  }
  if (mode === 'lab') {
    pts = series.points.filter(p => p.labPos != null);
    valueOf = p => p.labPos; yLabel = '% of lab range';
    const lowerOnly = pts.length && pts.every(p => p.refLow != null && p.refHigh == null);
    zones = [lowerOnly ? { from: 100, to: null, color: 'rgba(31,157,107,0.13)' } : { from: 0, to: 100, color: 'rgba(31,157,107,0.13)' }];
  }
  const hidden = series.points.length - pts.length;
  const status = p => (mode === 'lab' ? (p.labStatus || 'unknown') : pointStatus(p));
  const data = pts.map(p => ({ x: new Date(p.date + 'T' + (p.time || '12:00')).getTime(), y: valueOf(p), p }));
  const xs = data.map(d => d.x);
  const span = xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : 0;
  const pad = Math.max(span * 0.06, 20 * 86400000);
  const ys = data.map(d => d.y).concat(zones.flatMap(z => [z.from, z.to]).filter(v => v != null && isFinite(v)));
  const ymin = Math.min(...ys), ymax = Math.max(...ys), ypad = (ymax - ymin || Math.abs(ymax) || 1) * 0.12;

  const grid = css('--grid') || '#e6e9ef', txt = css('--muted') || '#667085';
  const chart = new Chart(canvas, {
    type: 'line',
    data: {
      datasets: [{
        data,
        borderColor: css('--line') || '#3b5bdb', borderWidth: 2, tension: 0.25,
        pointRadius: data.map(d => (d.p.labChanged ? 7 : 5)), pointHoverRadius: 8,
        pointStyle: data.map(d => (d.p.labChanged ? 'triangle' : 'circle')),
        pointBackgroundColor: data.map(d => COLORS[status(d.p)] || COLORS.unknown),
        pointBorderColor: '#fff', pointBorderWidth: 1.5,
        segment: { borderDash: ctx => (data[ctx.p1DataIndex]?.p.labChanged ? [5, 4] : undefined) },
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {
        legend: { display: false },
        bands: { zones },
        tooltip: {
          displayColors: false,
          callbacks: {
            title: items => fmtDay(items[0].raw.x) + (items[0].raw.p.time ? ', ' + items[0].raw.p.time : ''),
            label: item => {
              const p = item.raw.p; const lines = [];
              lines.push(`${fmt(p.value)} ${p.unit || ''}`.trim() + (p.std != null && t && p.unit && p.unit !== t.std ? `  (= ${fmt(p.std, t.dec)} ${t.std})` : ''));
              if (p.refLow != null || p.refHigh != null) lines.push(`Lab range: ${p.refLow ?? ''}${p.refLow != null && p.refHigh != null ? '–' : p.refHigh != null ? '< ' : '> '}${p.refHigh ?? ''}`);
              lines.push(p.lab || 'Lab not recorded');
              if (p.labChanged) lines.push('▲ Different lab/method from previous report');
              return lines;
            },
          },
        },
      },
      scales: {
        x: { type: 'linear', min: Math.min(...xs) - pad, max: Math.max(...xs) + pad, grid: { color: grid },
          ticks: { color: txt, maxTicksLimit: 6, callback: v => fmtDate(v) } },
        y: { suggestedMin: ymin - ypad, suggestedMax: ymax + ypad, grid: { color: grid },
          title: { display: true, text: yLabel, color: txt, font: { size: 11 } }, ticks: { color: txt, maxTicksLimit: 6 } },
      },
    },
  });
  return { chart, hidden, mode };
}
