import { ArcElement, BarElement, CategoryScale, Chart, Legend, LinearScale, Tooltip, type ChartData, type ChartOptions } from "chart.js";
import { useMemo, useState } from "react";
import { Bar, Doughnut } from "react-chartjs-2";
import { useCategories, useSplit } from "../hooks";
import { addDays, DOW, inRange, MONTHS, periodRange, startOfDay, toKey, type Period } from "../lib/dates";
import { fmt, sum } from "../lib/format";
import { useTheme } from "./Header";

Chart.register(BarElement, ArcElement, CategoryScale, LinearScale, Tooltip, Legend);

const PALETTE = ["#ff6b6b", "#ff9f43", "#feca57", "#1dd1a1", "#00c9a7", "#2e86de", "#8854d0", "#ff4d8d"];
const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function shift(p: Period, a: Date, dir: number) {
  const d = new Date(a);
  if (p === "day") d.setDate(d.getDate() + dir);
  if (p === "week") d.setDate(d.getDate() + 7 * dir);
  if (p === "month") { d.setDate(1); d.setMonth(d.getMonth() + dir); }
  if (p === "year") d.setFullYear(d.getFullYear() + dir);
  return d;
}
function rangeLabel(p: Period, a: Date) {
  const [s, t] = periodRange(p, a), e = addDays(t, -1);
  if (p === "day") return s.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  if (p === "week") return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${MONTHS[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`;
  if (p === "month") return `${MONTHS[s.getMonth()]} ${s.getFullYear()}`;
  return String(s.getFullYear());
}

export function Charts() {
  const { expenses, incomes } = useSplit();
  const cats = useCategories();
  const theme = useTheme();
  const [period, setPeriod] = useState<Period>("day");
  const [anchor, setAnchor] = useState(new Date());

  const b = useMemo(() => {
    const range = periodRange(period, anchor);
    if (period === "day") {
      // No time is stored per expense, so show the 7 days ending on the selected day for context
      const days: string[] = [], labels: string[] = [];
      for (let i = 6; i >= 0; i--) { const d = addDays(startOfDay(anchor), -i); days.push(toKey(d)); labels.push(i === 0 ? "Selected" : `${MONTHS[d.getMonth()]} ${d.getDate()}`); }
      return { labels, range, highlight: 6, divisor: 1,
        vals: days.map(k => sum(expenses.filter(e => e.date === k))), inc: days.map(k => sum(incomes.filter(e => e.date === k))) };
    }
    let labels: string[]; let keyOf: (d: Date) => number;
    if (period === "week") { labels = DOW; keyOf = d => (d.getDay() + 6) % 7; }
    else if (period === "month") { const n = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate(); labels = Array.from({ length: n }, (_, i) => String(i + 1)); keyOf = d => d.getDate() - 1; }
    else { labels = MONTHS; keyOf = d => d.getMonth(); }
    const vals = labels.map(() => 0), inc = labels.map(() => 0);
    expenses.forEach(e => { if (inRange(e._date, range)) vals[keyOf(e._date)] += e.amount; });
    incomes.forEach(e => { if (inRange(e._date, range)) inc[keyOf(e._date)] += e.amount; });
    return { labels, vals, inc, range, highlight: -1, divisor: period === "week" ? 7 : period === "month" ? labels.length : 12 };
  }, [period, anchor, expenses, incomes]);

  const items = expenses.filter(e => inRange(e._date, b.range));
  const byCat: Record<string, number> = {};
  items.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
  const catNames = Object.keys(byCat).sort((a, c) => byCat[c] - byCat[a]);
  const total = sum(items), periodIn = sum(incomes.filter(e => inRange(e._date, b.range)));
  const hasInc = b.inc.some(v => v > 0);

  // Theme-dependent colors (re-read when the theme changes)
  const muted = cssVar("--muted") || "#6b7090", soft = cssVar("--soft"), barMuted = cssVar("--bar-muted"), surface = cssVar("--surface"), border = cssVar("--border");
  void theme;

  const barData: ChartData<"bar"> = {
    labels: b.labels,
    datasets: [
      { label: "Spent", data: b.vals, borderRadius: 8, maxBarThickness: 42,
        backgroundColor: b.labels.map((_, i) => b.highlight === -1 ? PALETTE[i % PALETTE.length] : i === b.highlight ? "#8854d0" : barMuted) },
      ...(hasInc ? [{ label: "Income", data: b.inc, backgroundColor: "#1dd1a1", borderRadius: 8, maxBarThickness: 42 }] : [])
    ]
  };
  const barOpts: ChartOptions<"bar"> = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 600 },
    plugins: { legend: { display: hasInc, position: "top", align: "end", labels: { boxWidth: 10, usePointStyle: true, color: muted } },
      tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.parsed.y ?? 0)}` } } },
    scales: { y: { beginAtZero: true, ticks: { color: muted, callback: v => "$" + v }, grid: { color: soft } }, x: { ticks: { color: muted }, grid: { display: false } } }
  };
  const pieData: ChartData<"doughnut"> = {
    labels: catNames.length ? catNames : ["No data"],
    datasets: [{ data: catNames.length ? catNames.map(c => byCat[c]) : [1],
      backgroundColor: catNames.length ? catNames.map(c => cats.get(c).color) : [border], borderWidth: 3, borderColor: surface, hoverOffset: 10 }]
  };
  const pieOpts: ChartOptions<"doughnut"> = {
    responsive: true, maintainAspectRatio: false, cutout: "62%",
    plugins: { legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true, font: { size: 11 }, color: muted } },
      tooltip: { enabled: catNames.length > 0, callbacks: { label: c => ` ${c.label}: ${fmt(c.parsed)}` } } }
  };

  return (
    <div className="card">
      <div className="chart-head">
        <h2 style={{ margin: 0 }}>📊 Spending Charts</h2>
        <div className="tabs" id="tabs">
          {(["day", "week", "month", "year"] as Period[]).map(p =>
            <button key={p} type="button" className={`tab ${p === period ? "active" : ""}`} data-p={p} onClick={() => setPeriod(p)}>{p[0].toUpperCase() + p.slice(1)}</button>)}
        </div>
      </div>
      <div className="chart-head">
        <div className="nav">
          <button type="button" id="prev" aria-label="Previous" onClick={() => setAnchor(shift(period, anchor, -1))}>‹</button>
          <span id="rangeLabel">{rangeLabel(period, anchor)}</span>
          <button type="button" id="next" aria-label="Next" onClick={() => setAnchor(shift(period, anchor, 1))}>›</button>
          <button type="button" id="todayBtn" style={{ width: "auto", padding: "0 10px", fontSize: ".78rem" }} onClick={() => setAnchor(new Date())}>Now</button>
        </div>
      </div>
      <div className="charts">
        <div className="chart-box"><Bar data={barData} options={barOpts} aria-label="Spending over time" /></div>
        <div className="chart-box"><Doughnut data={pieData} options={pieOpts} aria-label="Spending by category" /></div>
      </div>
      <div className="period-total">Spent this period: <b id="periodTotal">{fmt(total)}</b> · Avg per <span id="avgUnit">{period === "year" ? "month" : "day"}</span>: <b id="periodAvg">{fmt(total / b.divisor)}</b>
        <span id="periodIncome">{periodIn ? ` · Income: ${fmt(periodIn)} · Net: ${periodIn - total >= 0 ? "+" : "−"}${fmt(Math.abs(periodIn - total))}` : ""}</span></div>
    </div>
  );
}
