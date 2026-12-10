import { useMemo } from "react";
import { useCategories } from "../hooks";
import { addDays, niceDate, startOfDay, toKey } from "../lib/dates";
import { fmt, noteWithoutTags, sum } from "../lib/format";
import type { Txn } from "../lib/types";
import { isIncome, NO_FILTERS, useStore, type DateRange, type Filters } from "../store";

/** Selected date range as [fromKey, toKey] (inclusive), or null for all dates */
export function dateFilter(f: Filters, now = new Date()): [string, string] | null {
  const y = now.getFullYear(), m = now.getMonth();
  switch (f.range) {
    case "this-month": return [toKey(new Date(y, m, 1)), toKey(new Date(y, m + 1, 0))];
    case "last-month": return [toKey(new Date(y, m - 1, 1)), toKey(new Date(y, m, 0))];
    case "last-30": return [toKey(addDays(startOfDay(now), -29)), toKey(now)];
    case "this-year": return [`${y}-01-01`, `${y}-12-31`];
    case "last-year": return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    case "custom": { const a = f.from || "0000-01-01", b = f.to || "9999-12-31"; return a <= b ? [a, b] : [b, a]; }
    default: return null;
  }
}
/** "#tag" searches tags; anything else searches title, note and tags */
export function matchesFilter(e: Txn, f: Filters): boolean {
  const dr = dateFilter(f); if (dr && (e.date < dr[0] || e.date > dr[1])) return false;
  if (f.cat === "__income" && !isIncome(e)) return false;
  if (f.cat === "__expense" && isIncome(e)) return false;
  if (f.cat && !f.cat.startsWith("__") && e.category !== f.cat) return false;
  const q = f.q.trim().toLowerCase(); if (!q) return true;
  if (q.startsWith("#") && q.length > 1) return (e.tags || []).some(t => t.startsWith(q.slice(1)));
  return (e.title || "").toLowerCase().includes(q) || (e.note || "").toLowerCase().includes(q) || (e.tags || []).some(t => t.includes(q));
}
const rangeText = (r: [string, string]) => {
  const nice = (k: string) => /^0000|^9999/.test(k) ? "…" : niceDate(k);
  return r[0] === r[1] ? nice(r[0]) : `${nice(r[0])} – ${nice(r[1])}`;
};

export function Transactions() {
  const { records, filters, setFilters, backend, user, startEdit, editing, showToast } = useStore();
  const cats = useCategories();
  const rows = useMemo(() => records.filter(e => matchesFilter(e, filters)), [records, filters]);
  const filtered = !!(filters.q.trim() || filters.cat || filters.range);
  const dr = dateFilter(filters);

  function del(e: Txn) {
    if (!backend || !user || !confirm(`Delete "${e.title}"?`)) return;
    backend.remove(`users/${user.uid}/expenses/${e.id}`).catch(err => showToast("Error: " + err.message));
    showToast("🗑️ Expense deleted");
    if (editing?.id === e.id) startEdit(null);
  }
  function setRange(range: DateRange) {
    if (range === "custom" && !filters.from) { const t = toKey(new Date()); setFilters({ range, from: t.slice(0, 8) + "01", to: t }); }
    else setFilters({ range });
  }

  return (
    <div className="card mt">
      <div className="list-head">
        <h2 style={{ margin: 0 }}>🧾 Transactions</h2>
        <div className="filters">
          <input id="search" placeholder="🔍 Search…" value={filters.q} onChange={e => setFilters({ q: e.target.value })} aria-label="Search transactions" />
          <select id="catFilter" value={filters.cat} onChange={e => setFilters({ cat: e.target.value })} aria-label="Category">
            <option value="">All categories</option>
            <option value="__expense">💸 All expenses</option>
            <option value="__income">💵 All income</option>
            <optgroup label="Expenses">{cats.expense.map(c => <option key={c.name} value={c.name}>{c.icon} {c.name}</option>)}</optgroup>
            <optgroup label="Income">{cats.income.map(c => <option key={c.name} value={c.name}>{c.icon} {c.name}</option>)}</optgroup>
          </select>
          <select id="dateRange" title="Date range" value={filters.range} onChange={e => setRange(e.target.value as DateRange)}>
            <option value="">📅 All dates</option>
            <option value="this-month">This month</option>
            <option value="last-month">Last month</option>
            <option value="last-30">Last 30 days</option>
            <option value="this-year">This year</option>
            <option value="last-year">Last year</option>
            <option value="custom">Custom range…</option>
          </select>
          {filters.range === "custom" && (
            <span className="date-custom" id="dateCustom">
              <input type="date" id="dFrom" aria-label="From date" value={filters.from} onChange={e => setFilters({ from: e.target.value })} /> <span>–</span>{" "}
              <input type="date" id="dTo" aria-label="To date" value={filters.to} onChange={e => setFilters({ to: e.target.value })} />
            </span>
          )}
        </div>
      </div>
      <div className="list-summary" id="listSummary">
        {filtered && <>Showing <b>{rows.length}</b> of {records.length}{dr ? ` · ${rangeText(dr)}` : ""} · <b>{fmt(sum(rows.filter(e => !isIncome(e))))}</b> spent
          {sum(rows.filter(isIncome)) > 0 && <> · <b className="down-t">+{fmt(sum(rows.filter(isIncome)))}</b> income</>}
          {" · "}<button type="button" className="link-btn" id="clearFilters" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button></>}
      </div>
      <div className="list" id="list">
        {!rows.length ? <div className="empty">{records.length ? "Nothing matches this search" : "No expenses yet — add your first one! 🎉"}</div>
          : rows.map(e => {
            const c = cats.get(e.category), inc = isIncome(e);
            return (
              <div key={e.id} className={`item ${inc ? "inc" : ""}`} style={{ borderLeftColor: c.color }}>
                <div className="ic" style={{ background: c.color + "22" }}>{c.icon}</div>
                <div className="info">
                  <div className="title">{e.title}</div>
                  <div className="meta">{e.category} · {niceDate(e.date)} · {e.payment || ""}{e.recurringId ? " · 🔁" : ""}</div>
                  {e.note && <div className="note" title={e.note}>{noteWithoutTags(e.note)}</div>}
                  {!!(e.tags || []).length && <div className="tags">{e.tags!.map(t =>
                    <button key={t} type="button" className="tag" data-tag={t} title={`Show #${t}`} onClick={() => setFilters({ q: "#" + t })}>#{t}</button>)}</div>}
                </div>
                <div className="amt" style={{ color: c.color }}>{inc ? "+" : ""}{fmt(e.amount)}</div>
                <div className="ops">
                  <button type="button" data-act="edit" title="Edit" aria-label={`Edit ${e.title}`} onClick={() => startEdit(e)}>✏️</button>
                  <button type="button" data-act="del" title="Delete" aria-label={`Delete ${e.title}`} onClick={() => del(e)}>🗑️</button>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
