// Thin wrapper over Chart.js that follows the app's theme and cleans up old charts.
import { money, compact } from './util.js';

const live = new Set();
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export function palette() {
  return ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map(css);
}
export const color = (name) => css(name);

export function destroyCharts() { live.forEach((c) => c.destroy()); live.clear(); }

export function makeChart(canvas, cfg) {
  if (!window.Chart) return null;
  const Chart = window.Chart;
  Chart.defaults.color = css('--muted');
  Chart.defaults.borderColor = css('--grid');
  Chart.defaults.font.family = css('--font');
  Chart.defaults.font.size = 12;
  Chart.defaults.plugins.legend.labels.boxWidth = 10;
  Chart.defaults.plugins.legend.labels.boxHeight = 10;
  Chart.defaults.plugins.tooltip.backgroundColor = css('--tip');
  Chart.defaults.plugins.tooltip.titleColor = css('--text');
  Chart.defaults.plugins.tooltip.bodyColor = css('--text');
  Chart.defaults.plugins.tooltip.borderColor = css('--line');
  Chart.defaults.plugins.tooltip.borderWidth = 1;
  Chart.defaults.animation = false;
  const c = new Chart(canvas, cfg);
  live.add(c);
  return c;
}

export const moneyTick = (v) => compact(v);
export const moneyTip = (ctx) => `${ctx.dataset.label ? ctx.dataset.label + ': ' : ''}${money(ctx.parsed.y != null ? ctx.parsed.y : ctx.parsed)}`;

export function lineOpts({ stacked = false, legend = true, yMoney = true, beginAtZero = false } = {}) {
  return {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: legend, position: 'bottom' },
      tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${money(ctx.parsed.y)}` } }
    },
    scales: {
      x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 16, maxTicksLimit: 7 } },
      y: { stacked, beginAtZero, ticks: { callback: yMoney ? moneyTick : undefined, maxTicksLimit: 6 } }
    },
    elements: { point: { radius: 0, hitRadius: 8, hoverRadius: 4 }, line: { tension: 0, borderWidth: 2 } }
  };
}
