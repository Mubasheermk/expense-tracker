import { useState, type FormEvent } from "react";
import { Modal } from "./Modal";
import { useCategories, useSplit } from "../hooks";
import { carryOver, effectiveLimit, monthSpend } from "../lib/budgets";
import { MONTHS, monthKey } from "../lib/dates";
import { fmt } from "../lib/format";
import { useStore } from "../store";

function BudgetRow({ name, icon, spent, limit, color, total, carry }: { name: string; icon: string; spent: number; limit: number; color: string; total?: boolean; carry: number }) {
  const pct = limit > 0 ? spent / limit * 100 : spent > 0 ? 100 : 0;
  const cls = pct >= 100 ? "over" : pct >= 80 ? "warn" : "ok";
  const bar = cls === "over" ? "linear-gradient(90deg,#ff6b6b,#e74c3c)" : cls === "warn" ? "linear-gradient(90deg,#feca57,#ff9f43)" : `linear-gradient(90deg,${color}aa,${color})`;
  const left = limit - spent;
  const note = cls === "over" ? `${fmt(-left)} over budget` : cls === "warn" ? `${Math.round(pct)}% used · ${fmt(left)} left` : `${fmt(left)} left`;
  return (
    <div className={`bud ${total ? "total" : ""}`}>
      <div className="bud-top"><span className="nm">{icon} {name}</span><span className="vals"><b>{fmt(spent)}</b> of {fmt(limit)}</span></div>
      <div className="bar"><i style={{ width: `${Math.min(pct, 100)}%`, background: bar }}></i></div>
      <div className={`bud-note ${cls}-t`}>{note}
        {carry !== 0 && <span className={`ro-note ${carry > 0 ? "down-t" : "up-t"}`} title="Rolled over from earlier months"> ↪ {carry > 0 ? "+" : "−"}{fmt(Math.abs(carry))} rolled over</span>}</div>
    </div>
  );
}

export function Budgets() {
  const budgets = useStore(s => s.budgets);
  const { expenses } = useSplit();
  const cats = useCategories();
  const [editing, setEditing] = useState(false);
  const now = new Date();
  const limits = budgets.limits || {};
  const keys = Object.keys(limits).filter(k => limits[k] > 0);
  const { by, total } = monthSpend(expenses);

  return (
    <div className="card">
      <div className="card-head">
        <h2>🎯 Budgets <span className="sub-h" id="budgetMonth">· {MONTHS[now.getMonth()]} {now.getFullYear()}</span></h2>
        <button className="mini-btn" id="editBudgetsBtn" type="button" onClick={() => setEditing(true)}>✏️ Edit budgets</button>
      </div>
      <div id="budgetList">
        {!keys.length ? <div className="empty">No budgets yet.<br />Click <b>Edit budgets</b> to set monthly limits.</div> : <>
          {limits._total > 0 && <BudgetRow name="All spending" icon="💰" spent={total} limit={effectiveLimit(budgets, expenses, "_total")} color="#8854d0" total carry={carryOver(budgets, expenses, "_total")} />}
          {cats.expense.filter(c => limits[c.name] > 0)
            .map(c => ({ c, spent: by[c.name] || 0, lim: effectiveLimit(budgets, expenses, c.name) }))
            .sort((a, b) => (b.lim > 0 ? b.spent / b.lim : 9) - (a.lim > 0 ? a.spent / a.lim : 9))
            .map(({ c, spent, lim }) => <BudgetRow key={c.name} name={c.name} icon={c.icon} spent={spent} limit={lim} color={c.color} carry={carryOver(budgets, expenses, c.name)} />)}
        </>}
      </div>
      {editing && <BudgetDialog onClose={() => setEditing(false)} />}
    </div>
  );
}

function BudgetDialog({ onClose }: { onClose: () => void }) {
  const { budgets, backend, user, showToast } = useStore();
  const cats = useCategories();
  const keys = ["_total", ...cats.expense.map(c => c.name)];
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(keys.map(k => [k, budgets.limits?.[k]! > 0 ? String(budgets.limits![k]) : ""])));
  const [ro, setRo] = useState<Record<string, boolean>>(() => Object.fromEntries(keys.map(k => [k, !!budgets.rollover?.[k]])));

  function save(e: FormEvent) {
    e.preventDefault();
    if (!backend || !user) return;
    const limits: Record<string, number> = {}, rollover: Record<string, string> = {}, thisMonth = monthKey(new Date());
    for (const k of keys) { const v = Math.round(parseFloat(vals[k]) * 100) / 100; if (v > 0) limits[k] = v; }
    // Keep the original start month for budgets already rolling over; new ones start counting this month
    for (const k of keys) if (ro[k] && limits[k]) rollover[k] = budgets.rollover?.[k] || thisMonth;
    backend.set(`users/${user.uid}/settings/budgets`, { limits, rollover, updatedAt: backend.serverTime() }).catch(err => showToast("Error: " + err.message));
    showToast("🎯 Budgets saved"); onClose();
  }
  const field = (k: string, label: string, full = false) => (
    <div className={`row ${full ? "full" : ""}`} key={k}>
      <label htmlFor={`b_${k}`}>{label}</label>
      <input id={`b_${k}`} data-key={k} type="number" min="0" step="1" placeholder="No budget" value={vals[k]} onChange={e => setVals({ ...vals, [k]: e.target.value })} />
      <label className="ro-toggle" title="Unspent money carries into next month; overspending is taken out of it">
        <input type="checkbox" data-ro={k} checked={!!ro[k]} onChange={e => setRo({ ...ro, [k]: e.target.checked })} /> Roll over</label>
    </div>
  );
  return (
    <Modal id="budgetModal" onClose={onClose}>
      <form className="modal-card" id="budgetForm" autoComplete="off" onSubmit={save}>
        <div className="card-head">
          <h2>🎯 Monthly budgets</h2>
          <button type="button" className="x-btn" id="closeBudget" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <p className="modal-note">Set a monthly limit for any category. Leave a field blank for no budget. Tick <b>Roll over</b> to carry what's left (or what you overspent) into the next month.</p>
        <div className="budget-inputs" id="budgetInputs">
          {field("_total", "💰 Total monthly budget", true)}
          {cats.expense.map(c => field(c.name, `${c.icon} ${c.name}`))}
        </div>
        <div className="actions" style={{ marginTop: 14 }}>
          <button className="btn btn-ghost" type="button" id="cancelBudget" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" type="submit">Save budgets</button>
        </div>
      </form>
    </Modal>
  );
}
