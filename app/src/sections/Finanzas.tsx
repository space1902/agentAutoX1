import { useCallback, useEffect, useRef, useState } from "react";
import DateRangeBar from "../components/ads/DateRangeBar";
import FinanceAccounts from "../components/finance/FinanceAccounts";
import FinanceExpenses from "../components/finance/FinanceExpenses";
import FinanceIncome from "../components/finance/FinanceIncome";
import FinanceSummary from "../components/finance/FinanceSummary";
import { Banner, Card, Notice, Skeleton } from "../components/ui";
import { adsApi, presetRange, type Preset } from "../lib/adsApi";
import { errorText } from "../lib/api";
import { todayIn } from "../lib/moneyInput";
import { PERIODS, type FinancePeriod, type FinanceReport } from "../lib/finance";

type Tab = "resumen" | "cuentas" | "ingresos" | "gastos";
const TABS: { id: Tab; label: string }[] = [
  { id: "resumen", label: "Resumen" },
  { id: "cuentas", label: "Cuentas" },
  { id: "ingresos", label: "Ingresos" },
  { id: "gastos", label: "Gastos" },
];

/** Finanzas: money accounts, income and expenses of the business. Everything is computed from the local ads database. */
export default function Finanzas() {
  const [today] = useState(() => todayIn());
  const [tab, setTab] = useState<Tab>("resumen");
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState({ from: today, to: today });
  const [period, setPeriod] = useState<FinancePeriod>("day");
  const [accountId, setAccountId] = useState("");
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const range = preset === "custom" ? custom : presetRange(preset, today);
  const valid = range.from !== "" && range.to !== "" && range.from <= range.to;

  const load = useCallback(async () => {
    if (!valid) return;
    const mine = ++seq.current;
    try {
      const data = await adsApi.financeReport(range.from, range.to, period, accountId);
      if (mine === seq.current) {
        setReport(data);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(errorText(e));
    }
  }, [range.from, range.to, period, accountId, valid]);
  useEffect(() => {
    void load();
  }, [load]);

  // A filter on an account that no longer exists would show nothing: go back to "todas".
  useEffect(() => {
    if (report && accountId && accountId !== "none" && !report.accountList.some((a) => String(a.id) === accountId)) setAccountId("");
  }, [report, accountId]);

  const countries = report?.countries ?? [];

  return (
    <div className="page">
      <Banner title="Finanzas" subtitle="Cuentas, ingresos y gastos del negocio: cuánto entra, cuánto sale y cuánto queda en cada cuenta." />
      {error && <Notice>{error}</Notice>}

      <div className="ia-tabs ads-tabs" role="tablist" aria-label="Secciones de Finanzas">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`ia-tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      <Card>
        <div className="fin-controls">
          <div className="ia-tabs ads-group" role="tablist" aria-label="Agrupar por">
            {PERIODS.map((p) => (
              <button key={p.id} role="tab" aria-selected={period === p.id} className={`ia-tab ${period === p.id ? "active" : ""}`} onClick={() => setPeriod(p.id)}>{p.label}</button>
            ))}
          </div>
          <label className="fin-account">
            <span className="muted">Cuenta</span>
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filtrar por cuenta">
              <option value="">Todas las cuentas</option>
              {report?.accountList.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              <option value="none">Sin cuenta</option>
            </select>
          </label>
        </div>
        <DateRangeBar
          preset={preset}
          range={range}
          today={today}
          minDate={null}
          onPreset={setPreset}
          onRange={(from, to) => {
            setCustom({ from, to });
            setPreset("custom");
          }}
        />
        {!valid && <p className="muted">Elige un rango válido: la fecha inicial no puede ser posterior a la final.</p>}
      </Card>

      {report?.warnings.filter((w) => w.code !== "fx_missing_expense").map((w) => <p key={w.message} className="ads-warn" role="status">{w.message}</p>)}

      {!report ? (
        <Skeleton height={200} />
      ) : (
        <>
          {tab === "resumen" && <FinanceSummary report={report} goTo={setTab} />}
          {tab === "cuentas" && <FinanceAccounts report={report} countries={countries} today={today} onChanged={load} />}
          {tab === "ingresos" && <FinanceIncome report={report} goTo={() => setTab("cuentas")} />}
          {tab === "gastos" && <FinanceExpenses report={report} today={today} onChanged={load} />}
        </>
      )}
    </div>
  );
}

