import { useEffect } from "react";
import { AddForm } from "./components/AddForm";
import { Budgets } from "./components/Budgets";
import { Charts } from "./components/Charts";
import { Header } from "./components/Header";
import { Login } from "./components/Login";
import { Stats } from "./components/Stats";
import { Toast } from "./components/Toast";
import { Transactions } from "./components/Transactions";
import { useStore } from "./store";

export default function App() {
  const user = useStore(s => s.user), authReady = useStore(s => s.authReady), init = useStore(s => s.init), error = useStore(s => s.error);
  useEffect(() => { init(); }, [init]);
  useEffect(() => { document.body.classList.toggle("signed-out", authReady && !user); }, [authReady, user]);

  if (!authReady) return <div className="boot" aria-busy="true">Loading Spendly…</div>;
  if (!user) return <Login />;
  return (
    <>
      <div className="wrap">
        <Header />
        <AddForm />
        <Stats />
        <div className="two-col"><Budgets /></div>
        <Charts />
        {error && <div className="card mt"><div className="empty">⚠️ Could not load data: {error}</div></div>}
        <Transactions />
      </div>
      <Toast />
    </>
  );
}
