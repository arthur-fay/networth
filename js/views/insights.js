import { h, clear, money, money2, signed, pct, fmtShortDay, fmtDay, monthKey, monthLabel, addMonths, sum, toneOf, daysInMonth, todayStr } from '../util.js';
import { card, tile, chip, empty, select } from '../ui.js';
import { monthly, dailySeries, monthDetail, averages, alerts } from '../model.js';
import { makeChart, palette, lineOpts, color, moneyTick } from '../charts.js';
import { alertRow } from './home.js';

const ui = { month: null };

export function insightsView(app, focus) {
  const m = app.model;
  const months = monthly(m);
  const keys = months.map((x) => x.key);
  if (!ui.month || !keys.includes(ui.month)) ui.month = keys[keys.length - 1] || monthKey(m.asOf);
  const avg = averages(m, 1000);
  const cur = months.find((x) => x.key === ui.month) || { income: 0, spending: 0, debtPayments: 0, interest: 0, cash: 0, nw: 0 };
  const savingsRate = cur.income ? (cur.income - cur.spending) / cur.income : null;
  const monthsOfCash = avg.livingCapped ? m.summary.cash / avg.livingCapped : null;

  const nwCanvas = h('canvas', { role: 'img', 'aria-label': 'Net worth, assets and debt by day' });
  const flowCanvas = h('canvas', { role: 'img', 'aria-label': 'Income, spending and debt payments by month' });
  const typeCanvas = h('canvas', { role: 'img', 'aria-label': 'Spending by type for the selected month' });
  const acctCanvas = h('canvas', { role: 'img', 'aria-label': 'Spending by account for the selected month' });
  const dayCanvas = h('canvas', { role: 'img', 'aria-label': 'Spending by day, with running total compared with the month before' });
  const wkCanvas = h('canvas', { role: 'img', 'aria-label': 'Spending by weekday for the selected month' });
  const intCanvas = h('canvas', { role: 'img', 'aria-label': 'Estimated interest per day' });
  const savCanvas = h('canvas', { role: 'img', 'aria-label': 'Savings balance and interest earned' });

  const detail = monthDetail(m, ui.month);
  const prevKey = addMonths(ui.month, -1);
  const prev = keys.includes(prevKey) ? monthDetail(m, prevKey) : null;
  const list = alerts(m, app.prefs);

  const view = h('div.view-col',
    h('div.toolbar', h('span.muted', 'Month'), select(keys.slice().reverse().map((k) => [k, monthLabel(k, true)]), ui.month, (v) => { ui.month = v; app.rerender(); }, { 'aria-label': 'Month' })),
    h('div.tiles',
      tile('Saved from income', savingsRate == null ? '—' : pct(savingsRate, 0), `${money(cur.income - cur.spending)} in ${monthLabel(ui.month)}`, { tone: toneOf(savingsRate) }),
      tile('Debt to assets', m.summary.assets ? (m.summary.debt / m.summary.assets).toFixed(1) + '×' : '—', `${money(m.summary.debt)} owed · ${money(m.summary.assets)} held`),
      tile('Cash covers', monthsOfCash == null ? '—' : monthsOfCash.toFixed(1) + ' months', 'Of typical living costs'),
      tile('Interest vs income', cur.income ? pct(cur.interest / cur.income, 1) : '—', `${money2(cur.interest)} interest posted in ${monthLabel(ui.month)}`)),
    card('Net worth by day', { id: 'ins-networth', sub: `Since ${fmtDay(m.startDate)}, from your logged changes` }, h('div.chart.tall', nwCanvas)),
    card('Money in and out by month', { id: 'ins-flow' }, h('div.chart', flowCanvas)),
    h('div.two-col',
      card('Spending by type', { id: 'ins-type', sub: monthLabel(ui.month, true) }, detail.byType.size ? h('div.chart', typeCanvas) : empty('No spending logged.')),
      card('Spending by account', { id: 'ins-account', sub: monthLabel(ui.month, true) }, detail.byAccount.size ? h('div.chart', acctCanvas) : empty('No spending logged.'))),
    card('Spending by day', { id: 'ins-daily', sub: prev ? `Bars: each day. Lines: running total vs ${monthLabel(prevKey, true)}.` : 'Bars: each day. Line: running total.' }, h('div.chart', dayCanvas)),
    h('div.two-col',
      card('By weekday', { id: 'ins-weekday', sub: monthLabel(ui.month, true) }, h('div.chart.short', wkCanvas)),
      card('Biggest purchases', { id: 'ins-top', sub: monthLabel(ui.month, true) },
        detail.top.length ? h('div.list', detail.top.map((r) => h('button.list-row.click', { type: 'button', onclick: () => app.openEntry(r.row) },
          h('div', h('div.strong', r.type), h('div.muted.small', `${fmtShortDay(r.date)} · ${r.account}`)),
          h('div.mono', money2(r.spend))))) : empty('No spending logged.'))),
    m.daily.length ? card('Interest cost per day', { id: 'ins-interest', sub: 'Your sheet’s daily interest estimate across all debts' }, h('div.chart', intCanvas)) : null,
    m.daily.some((d) => d.sBalance) ? card(`${m.live.savings.name}`, { id: 'ins-savings', sub: `${pct(m.live.savings.apy)} APY · about ${money(m.live.savings.nextYear)} over the next year` }, h('div.chart', savCanvas)) : null,
    card('Data checks', { id: 'checks', sub: 'From your sheet’s row checks and a scan for likely mistakes' },
      list.length ? h('div.alerts', list.map((a) => alertRow(a, app))) : empty('Nothing needs attention.'),
      (app.prefs.dismissed || []).length ? h('button.link', { type: 'button', onclick: () => app.undismissAll() }, `Show ${app.prefs.dismissed.length} dismissed`) : null));

  requestAnimationFrame(() => {
    const pal = palette();
    const ds = dailySeries(m);
    makeChart(nwCanvas, {
      type: 'line',
      data: {
        labels: ds.map((p) => fmtShortDay(p.day)),
        datasets: [
          { label: 'Net worth', data: ds.map((p) => p.nw), borderColor: pal[0], backgroundColor: pal[0] + '22', fill: 'origin', stepped: true },
          { label: 'Assets', data: ds.map((p) => p.assets), borderColor: pal[2], stepped: true },
          { label: 'Debt', data: ds.map((p) => -p.debt), borderColor: pal[3], stepped: true }
        ]
      },
      options: lineOpts({})
    });
    makeChart(flowCanvas, {
      type: 'bar',
      data: {
        labels: months.map((x) => monthLabel(x.key)),
        datasets: [
          { label: 'Income', data: months.map((x) => x.income), backgroundColor: pal[2] },
          { label: 'Spending', data: months.map((x) => x.spending), backgroundColor: pal[3] },
          { label: 'Debt payments', data: months.map((x) => x.debtPayments), backgroundColor: pal[1] }
        ]
      },
      options: barOpts()
    });
    if (detail.byType.size) {
      const t = [...detail.byType].sort((a, b) => b[1] - a[1]);
      makeChart(typeCanvas, {
        type: 'doughnut',
        data: { labels: t.map((x) => x[0]), datasets: [{ data: t.map((x) => x[1]), backgroundColor: t.map((_, i) => pal[i % pal.length]), borderColor: color('--panel'), borderWidth: 2 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${money2(c.parsed)}` } } } }
      });
    }
    if (detail.byAccount.size) {
      const a = [...detail.byAccount].sort((x, y) => y[1] - x[1]);
      makeChart(acctCanvas, {
        type: 'bar',
        data: { labels: a.map((x) => x[0]), datasets: [{ label: 'Spending', data: a.map((x) => x[1]), backgroundColor: pal[0] }] },
        options: Object.assign(barOpts(false), { indexAxis: 'y', scales: { x: { ticks: { callback: moneyTick } }, y: { grid: { display: false } } } })
      });
    }
    const n = daysInMonth(ui.month);
    const run = (arr) => { let s = 0; return arr.map((v) => (s += v)); };
    const isCur = ui.month === monthKey(todayStr());
    const today = Number(todayStr().slice(8, 10));
    const curRun = run(detail.daily).map((v, i) => (isCur && i + 1 > today ? null : v));
    const datasets = [
      { type: 'bar', label: 'That day', data: detail.daily, backgroundColor: pal[0] + 'aa', yAxisID: 'y' },
      { type: 'line', label: 'Running total', data: curRun, borderColor: pal[3], yAxisID: 'y1', pointRadius: 0 }
    ];
    if (prev) datasets.push({ type: 'line', label: monthLabel(prevKey) + ' running total', data: run(prev.daily).slice(0, n), borderColor: color('--muted'), borderDash: [5, 4], yAxisID: 'y1', pointRadius: 0 });
    makeChart(dayCanvas, {
      data: { labels: Array.from({ length: n }, (_, i) => String(i + 1)), datasets },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money2(c.parsed.y)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } },
          y: { position: 'left', ticks: { callback: moneyTick, maxTicksLimit: 5 } },
          y1: { position: 'right', grid: { display: false }, ticks: { callback: moneyTick, maxTicksLimit: 5 } }
        }
      }
    });
    makeChart(wkCanvas, {
      type: 'bar',
      data: { labels: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], datasets: [{ label: 'Spending', data: detail.weekday, backgroundColor: pal[1] }] },
      options: barOpts(false)
    });
    if (m.daily.length) {
      const full = m.daily.filter((d) => (d.part == null ? 1 : d.part) >= 0.999);
      makeChart(intCanvas, {
        type: 'line',
        data: { labels: full.map((d) => fmtShortDay(d.day)), datasets: [{ label: 'Interest per day', data: full.map((d) => d.est), borderColor: pal[3], backgroundColor: pal[3] + '22', fill: 'origin' }] },
        options: Object.assign(lineOpts({ legend: false, beginAtZero: true }), {})
      });
    }
    if (m.daily.some((d) => d.sBalance)) {
      const s = m.daily.filter((d) => d.sBalance);
      makeChart(savCanvas, {
        type: 'line',
        data: {
          labels: s.map((d) => fmtShortDay(d.day)),
          datasets: [
            { label: 'Balance', data: s.map((d) => d.sBalance), borderColor: pal[2], stepped: true, yAxisID: 'y' },
            { label: 'Interest earned (est.)', data: s.map((d) => d.sOverall), borderColor: pal[4], yAxisID: 'y1' }
          ]
        },
        options: Object.assign(lineOpts({}), { scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } }, y: { ticks: { callback: moneyTick } }, y1: { position: 'right', grid: { display: false }, ticks: { callback: (v) => '$' + v } } } })
      });
    }
    if (focus) { const el = document.getElementById(focus); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  return view;
}

function barOpts(legend = true) {
  return {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: legend, position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money2(c.parsed.y != null && c.chart.options.indexAxis !== 'y' ? c.parsed.y : c.parsed.x)}` } } },
    scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: moneyTick, maxTicksLimit: 6 } } }
  };
}
