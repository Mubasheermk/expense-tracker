import { useSplit } from "../hooks";
import { inRange, periodRange, type Period } from "../lib/dates";
import { fmt, sum } from "../lib/format";

const TILES: [Period, string, string, string][] = [
  ["day", "Today", "s1", "stToday"], ["week", "This Week", "s2", "stWeek"], ["month", "This Month", "s3", "stMonth"], ["year", "This Year", "s4", "stYear"]
];

export function Stats() {
  const { expenses, incomes } = useSplit();
  const now = new Date();
  return (
    <section className="stats">
      {TILES.map(([p, label, cls, id]) => {
        const r = periodRange(p, now), items = expenses.filter(e => inRange(e._date, r)), inc = sum(incomes.filter(e => inRange(e._date, r)));
        return (
          <div className={`stat ${cls}`} key={p}>
            <div className="label">{label}</div>
            <div className="value" id={id}>{fmt(sum(items))}</div>
            <div className="sub" id={id + "N"}>{items.length} expense{items.length === 1 ? "" : "s"}{inc ? ` · +${fmt(inc)} in` : ""}</div>
          </div>
        );
      })}
    </section>
  );
}
