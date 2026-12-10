import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCategories, useSplit } from "../hooks";
import { budgetWarning } from "../lib/budgets";
import { PAY_OPTIONS } from "../lib/categories";
import { parseKey, toKey } from "../lib/dates";
import { parseTags } from "../lib/format";
import { FREQ_LABEL } from "../lib/recurring";
import type { Frequency, TxnType } from "../lib/types";
import { useStore } from "../store";

const defaultCat = (t: TxnType) => (t === "income" ? "Salary" : "Food");

export function AddForm() {
  const { backend, user, formType, editing, setFormType, startEdit, showToast } = useStore();
  const { expenses } = useSplit();
  const cats = useCategories();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(toKey(new Date()));
  const [payment, setPayment] = useState("Card");
  const [repeat, setRepeat] = useState<"" | Frequency>("");
  const [note, setNote] = useState("");
  const [category, setCategory] = useState(defaultCat("expense"));
  const titleRef = useRef<HTMLInputElement>(null);
  const expensesRef = useRef(expenses); expensesRef.current = expenses;

  // Load a transaction into the form for editing
  useEffect(() => {
    if (!editing) return;
    setTitle(editing.title); setAmount(String(editing.amount)); setDate(editing.date); setNote(editing.note || "");
    setPayment(editing.payment || "Card"); setRepeat("");
    setCategory(editing.category in cats.map ? editing.category : editing.type === "income" ? "Other income" : "Other");
    window.scrollTo({ top: 0, behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  function switchType(t: TxnType) {
    if (t === formType) return;
    setFormType(t); setCategory(defaultCat(t));
    if (!PAY_OPTIONS[t].includes(payment)) setPayment(PAY_OPTIONS[t][0]);
  }
  function reset() {
    startEdit(null);
    setTitle(""); setAmount(""); setDate(toKey(new Date())); setNote(""); setRepeat(""); setCategory(defaultCat(formType));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!backend || !user) return;
    const amt = Math.round(parseFloat(amount) * 100) / 100;
    const t = title.trim();
    if (!t || !(amt > 0) || !date) return showToast("Please fill all fields");
    const data: Record<string, unknown> = { title: t.slice(0, 80), amount: amt, date, category, payment };
    if (formType === "income") data.type = "income";
    const n = note.trim().slice(0, 200), tags = parseTags(n);
    if (n) data.note = n;
    if (tags.length) data.tags = tags;
    const base = `users/${user.uid}`;
    const fail = (err: Error) => { console.error(err); showToast("Error: " + err.message); };
    // Writes apply locally right away and sync later when offline, so don't wait for the server
    if (editing) {
      const del = backend.deleteField();
      backend.update(`${base}/expenses/${editing.id}`, { note: del, tags: del, type: del, ...data, updatedAt: backend.serverTime() }).catch(fail);
      showToast(formType === "income" ? "✏️ Income updated" : "✏️ Expense updated");
    } else if (repeat) {
      // The rule's first occurrence (and future ones) are added when due by processRecurring()
      const { date: _first, ...rest } = data;
      const rule = { ...rest, frequency: repeat, anchorDay: parseKey(date).getDate(), startDate: date, nextDate: date, active: true, createdAt: backend.serverTime() };
      backend.add(`${base}/recurring`, rule).done.catch(fail);
      showToast(date <= toKey(new Date())
        ? `🔁 ${FREQ_LABEL[repeat]} ${formType} set up`
        : `🔁 ${FREQ_LABEL[repeat]} ${formType} starts ${parseKey(date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`);
    } else {
      backend.add(`${base}/expenses`, { ...data, createdAt: backend.serverTime() }).done.catch(fail);
      showToast(formType === "income" ? "💵 Income added" : "✅ Expense added");
    }
    if (formType === "expense") {
      // Check budgets once the new expense is in the local data, after the first toast
      setTimeout(() => { const w = budgetWarning(useStore.getState().budgets, expensesRef.current, category); if (w) showToast(w); }, 2300);
    }
    reset();
    titleRef.current?.focus();
  }

  const list = formType === "income" ? cats.income : cats.expense;
  const label = editing ? (formType === "income" ? "✏️ Edit Income" : "✏️ Edit Expense") : formType === "income" ? "➕ Add Income" : "➕ Add Expense";
  return (
    <div className="card quick">
      <div className="quick-head">
        <h2><span id="formTitle">{label}</span></h2>
        <div className="seg" id="typeSeg" role="tablist" aria-label="Record type">
          <button type="button" className={formType === "expense" ? "active" : ""} data-type="expense" onClick={() => switchType("expense")}>💸 Expense</button>
          <button type="button" className={formType === "income" ? "active" : ""} data-type="income" onClick={() => switchType("income")}>💵 Income</button>
        </div>
      </div>
      <form id="expForm" autoComplete="off" className={formType === "income" ? "is-income" : ""} onSubmit={submit}>
        <div className="qgrid">
          <div className="row q-desc">
            <label htmlFor="fTitle">Description</label>
            <input id="fTitle" ref={titleRef} value={title} onChange={e => setTitle(e.target.value)} required maxLength={80}
              placeholder={formType === "income" ? "e.g. Paycheck" : "e.g. Lunch with team"} />
          </div>
          <div className="row">
            <label htmlFor="fAmount">Amount ($)</label>
            <input id="fAmount" type="number" step="0.01" min="0.01" placeholder="0.00" required value={amount} onChange={e => setAmount(e.target.value)} />
          </div>
          <div className="row">
            <label htmlFor="fDate">Date</label>
            <input id="fDate" type="date" required value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="row">
            <label htmlFor="fPay">Payment</label>
            <select id="fPay" value={payment} onChange={e => setPayment(e.target.value)}>
              {PAY_OPTIONS[formType].map(o => <option key={o}>{o}</option>)}
            </select>
          </div>
          {!editing && (
            <div className="row" id="repeatRow">
              <label htmlFor="fRepeat">Repeat</label>
              <select id="fRepeat" value={repeat} onChange={e => setRepeat(e.target.value as "" | Frequency)}>
                <option value="">Never</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
              </select>
            </div>
          )}
        </div>
        <div className="row q-note">
          <label htmlFor="fNote">Note <span style={{ fontWeight: 400 }}>(optional · add #tags like #vacation or #work)</span></label>
          <input id="fNote" maxLength={200} placeholder="e.g. Team lunch for Q4 kickoff #work" value={note} onChange={e => setNote(e.target.value)} />
        </div>
        <div className="q-bottom">
          <div className="row q-cats">
            <label>Category</label>
            <div className="cats" id="catChips">
              {list.map(c => {
                const on = c.name === category;
                return <span key={c.name} className={`chip ${on ? "active" : ""}`} data-c={c.name} role="button" tabIndex={0}
                  onClick={() => setCategory(c.name)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setCategory(c.name); } }}
                  style={on ? { background: c.color, borderColor: c.color } : { borderColor: c.color + "33" }}>{c.icon} {c.name}</span>;
              })}
            </div>
          </div>
          <div className="actions q-btn">
            {editing && <button className="btn btn-ghost" type="button" id="cancelEdit" onClick={reset}>Cancel</button>}
            <button className="btn btn-primary" type="submit" id="submitBtn">
              {editing ? "Save Changes" : formType === "income" ? "Add Income" : "Add Expense"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
