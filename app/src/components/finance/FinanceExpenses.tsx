import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { adsApi, formatMoney } from "../../lib/adsApi";
import { formatIn } from "../../lib/adsMoney";
import { errorText } from "../../lib/api";
import {
  FREQUENCIES,
  categoryTotals,
  filterExpenses,
  frequencyLabel,
  type ExpenseItem,
  type FinanceReport,
  type FinanceService,
  type Frequency,
  type ManualExpense,
} from "../../lib/finance";
import { parseMoneyInput } from "../../lib/moneyInput";
import { Card, Notice, Pill } from "../ui";

interface ServiceDraft {
  id?: number;
  name: string;
  category: string;
  amount: string;
  currency: string;
  frequency: Frequency;
  startDate: string;
  endDate: string;
  billingDay: string;
  accountId: string;
  active: boolean;
  notes: string;
}

interface ExpenseDraft {
  id?: number;
  date: string;
  concept: string;
  category: string;
  amount: string;
  currency: string;
  accountId: string;
  notes: string;
}

// Amount typed in es-CO style; NaN when it is not a number (the engine then answers with its Spanish error).
const num = (s: string) => parseMoneyInput(s) ?? NaN;
const accountName = (report: FinanceReport, id: number | null) => (id === null ? "Sin cuenta" : (report.accountList.find((a) => a.id === id)?.name ?? "Cuenta eliminada"));

/** Gastos: services and tools (recurring charges are computed), manual expenses and the read-only Meta line. */
export default function FinanceExpenses({ report, today, onChanged, onError: onErrorProp }: {
  report: FinanceReport;
  today: string;
  onChanged: () => Promise<void> | void;
  onError?: (message: string | null) => void;
}) {
  const [service, setService] = useState<ServiceDraft | null>(null);
  const [expense, setExpense] = useState<ExpenseDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ category: "", account: "" });
  const [rateDraft, setRateDraft] = useState<Record<string, string>>({});
  // Errors show next to the forms (and are also reported upwards when asked).
  const [error, setLocalError] = useState<string | null>(null);
  const onError = (message: string | null) => {
    setLocalError(message);
    onErrorProp?.(message);
  };

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      onError(null);
      after?.();
      await onChanged();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const newService = () => setService({ name: "", category: report.categories[1] ?? report.categories[0], amount: "", currency: "COP", frequency: "monthly", startDate: today, endDate: "", billingDay: "", accountId: "", active: true, notes: "" });
  const editService = (s: FinanceService) => setService({ id: s.id, name: s.name, category: s.category, amount: String(s.amount), currency: s.currency, frequency: s.frequency, startDate: s.startDate, endDate: s.endDate, billingDay: String(s.billingDay), accountId: s.accountId === null ? "" : String(s.accountId), active: s.active, notes: s.notes });
  const saveService = () =>
    service &&
    void run(
      () => adsApi.financeServiceSave({ id: service.id, name: service.name, category: service.category, amount: num(service.amount), currency: service.currency, frequency: service.frequency, startDate: service.startDate, endDate: service.endDate, billingDay: service.billingDay ? Number(service.billingDay) : (undefined as unknown as number), accountId: service.accountId ? Number(service.accountId) : null, active: service.active, notes: service.notes }),
      () => setService(null),
    );
  const removeService = (s: FinanceService) => {
    if (window.confirm(`¿Eliminar el servicio «${s.name}»? Dejará de generar cobros, también en los periodos pasados.`)) void run(() => adsApi.financeServiceDelete(s.id));
  };

  const newExpense = () => setExpense({ date: today, concept: "", category: report.categories[report.categories.length - 1], amount: "", currency: "COP", accountId: "", notes: "" });
  const editExpense = (m: ManualExpense) => setExpense({ id: m.id, date: m.date, concept: m.concept, category: m.category, amount: String(m.amount), currency: m.currency, accountId: m.accountId === null ? "" : String(m.accountId), notes: m.notes });
  const saveExpense = () =>
    expense &&
    void run(
      () => adsApi.financeExpenseSave({ id: expense.id, date: expense.date, concept: expense.concept, category: expense.category, amount: num(expense.amount), currency: expense.currency, accountId: expense.accountId ? Number(expense.accountId) : null, notes: expense.notes }),
      () => setExpense(null),
    );
  const removeExpense = (m: ManualExpense) => {
    if (window.confirm(`¿Eliminar el gasto «${m.concept}» del ${m.date}?`)) void run(() => adsApi.financeExpenseDelete(m.id));
  };

  // Non-COP currencies in use: each one may need a manual rate when there is no live one.
  const currencies = useMemo(() => [...new Set([...report.services.map((s) => s.currency), ...report.manual.map((m) => m.currency)])].filter((c) => c !== "COP").sort(), [report]);
  const missing = new Set(report.warnings.filter((w) => w.code === "fx_missing_expense").map((w) => (w as { currency?: string }).currency));
  // Only the rates the user touched are sent; the engine merges them with the saved ones (empty removes one).
  const saveRates = () => {
    const rates: Record<string, number | string> = {};
    for (const [cur, text] of Object.entries(rateDraft)) {
      if (text.trim() === "") rates[cur] = "";
      else {
        const n = parseMoneyInput(text);
        if (n === null || n < 0) return onError(`La tasa de ${cur} no es un número válido.`);
        rates[cur] = n;
      }
    }
    if (Object.keys(rates).length === 0) return;
    void run(() => adsApi.configSet({ financeRates: rates as unknown as Record<string, number> }), () => setRateDraft({}));
  };

  const shown = filterExpenses(report.expenses, filters);
  const shownTotal = shown.reduce((n, i) => n + (i.rateMissing ? 0 : i.cop), 0);
  const accountOptions = report.accountList.map((a) => <option key={a.id} value={a.id}>{a.name}</option>);
  const categoryOptions = report.categories.map((c) => <option key={c} value={c}>{c}</option>);

  return (
    <>
      <Card>
        <div className="card-head">
          <h2 className="card-title">Servicios y herramientas</h2>
          {!service && <button className="btn sm" onClick={newService}><Plus size={14} aria-hidden /> Nuevo servicio</button>}
        </div>
        {error && <Notice>{error}</Notice>}
        <p className="muted ads-note" style={{ marginTop: 0 }}>Lo que pagas por herramientas y servicios (por ejemplo IA, WhatsApp y automatización, dominios, comisiones). Los cobros recurrentes se calculan solos para cada periodo; no tienes que registrarlos mes a mes.</p>
        {report.services.length === 0 && !service && <p className="muted">Aún no registras servicios. Crea el primero con «Nuevo servicio».</p>}
        {report.services.length > 0 && (
          <table className="ads-table money-table">
            <thead><tr><th>Servicio</th><th>Categoría</th><th className="num">Monto</th><th>Frecuencia</th><th>Cuenta</th><th /></tr></thead>
            <tbody>
              {report.services.map((s) => (
                <tr key={s.id}>
                  <td>{s.name} {!s.active && <Pill tone="gray">Inactivo</Pill>}<div className="muted ads-sub">desde {s.startDate}{s.endDate ? ` hasta ${s.endDate}` : ""}{s.frequency !== "once" ? ` · cobro el ${s.billingDay}` : ""}</div></td>
                  <td>{s.category}</td>
                  <td className="num">{formatIn(s.currency, s.amount)}</td>
                  <td>{frequencyLabel(s.frequency)}</td>
                  <td>{accountName(report, s.accountId)}</td>
                  <td className="money-actions">
                    <button className="btn ghost sm" onClick={() => editService(s)} aria-label={`Editar ${s.name}`}><Pencil size={14} aria-hidden /> Editar</button>
                    <button className="btn ghost sm" onClick={() => removeService(s)} aria-label={`Eliminar ${s.name}`}><Trash2 size={14} aria-hidden /> Eliminar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {service && (
          <form className="money-form" onSubmit={(e) => { e.preventDefault(); saveService(); }}>
            <h3 className="money-form-title">{service.id ? "Editar servicio" : "Nuevo servicio"}</h3>
            <label><span className="muted">Nombre</span><input className="input" value={service.name} maxLength={80} placeholder="Ej.: nombre de la herramienta" onChange={(e) => setService({ ...service, name: e.target.value })} autoFocus /></label>
            <label><span className="muted">Categoría</span><select className="input" value={service.category} onChange={(e) => setService({ ...service, category: e.target.value })}>{categoryOptions}</select></label>
            <label><span className="muted">Monto</span><input className="input" inputMode="decimal" value={service.amount} onChange={(e) => setService({ ...service, amount: e.target.value })} /></label>
            <label><span className="muted">Moneda</span><input className="input" value={service.currency} maxLength={3} placeholder="COP, USD, MXN…" onChange={(e) => setService({ ...service, currency: e.target.value.toUpperCase() })} /></label>
            <label><span className="muted">Frecuencia</span><select className="input" value={service.frequency} onChange={(e) => setService({ ...service, frequency: e.target.value as Frequency })}>{FREQUENCIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
            <label><span className="muted">{service.frequency === "once" ? "Fecha del cobro" : "Inicio"}</span><input className="input" type="date" value={service.startDate} onChange={(e) => setService({ ...service, startDate: e.target.value })} /></label>
            {service.frequency !== "once" && (
              <>
                <label><span className="muted">Fin (opcional)</span><input className="input" type="date" value={service.endDate} onChange={(e) => setService({ ...service, endDate: e.target.value })} /></label>
                <label><span className="muted">Día de cobro (1 a 31)</span><input className="input" inputMode="numeric" value={service.billingDay} placeholder="El del inicio" onChange={(e) => setService({ ...service, billingDay: e.target.value })} /></label>
              </>
            )}
            <label><span className="muted">Cuenta que lo paga</span><select className="input" value={service.accountId} onChange={(e) => setService({ ...service, accountId: e.target.value })}><option value="">Sin cuenta</option>{accountOptions}</select></label>
            <label className="ads-check money-check"><input type="checkbox" checked={service.active} onChange={(e) => setService({ ...service, active: e.target.checked })} /> Activo (si lo apagas deja de generar cobros)</label>
            <label style={{ gridColumn: "1 / -1" }}><span className="muted">Notas</span><input className="input" value={service.notes} maxLength={500} onChange={(e) => setService({ ...service, notes: e.target.value })} /></label>
            <p className="muted ads-note" style={{ margin: 0 }}>Si el día de cobro no existe en un mes corto (por ejemplo el 31), se cobra el último día de ese mes.</p>
            <div className="money-form-actions">
              <button type="submit" className="btn" disabled={busy || !service.name.trim()}>{busy ? "Guardando…" : "Guardar"}</button>
              <button type="button" className="btn ghost" onClick={() => setService(null)} disabled={busy}>Cancelar</button>
            </div>
          </form>
        )}
        {currencies.length > 0 && (
          <div className="fin-rates">
            <h3 className="money-form-title">Tasa a pesos de otras monedas</h3>
            <p className="muted ads-note" style={{ margin: 0 }}>La app usa la tasa automática del día cuando existe. Si no hay una, usa la que escribas aquí (pesos por cada 1 de la moneda). Déjala vacía para no usar ninguna.</p>
            {report.warnings.filter((w) => w.code === "fx_missing_expense").map((w) => <p key={w.message} className="ads-warn" role="status">{w.message}</p>)}
            <div className="fin-rate-row">
              {currencies.map((c) => (
                <label key={c}>
                  <span className="muted">1 {c} = $ COP</span>
                  <input className="input" inputMode="decimal" value={rateDraft[c] ?? String(report.rates[c] ?? "")} aria-invalid={missing.has(c)} onChange={(e) => setRateDraft({ ...rateDraft, [c]: e.target.value })} />
                </label>
              ))}
              <button className="btn secondary" onClick={saveRates} disabled={busy}>Guardar tasas</button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <div className="card-head">
          <h2 className="card-title">Gastos manuales</h2>
          {!expense && <button className="btn sm" onClick={newExpense}><Plus size={14} aria-hidden /> Nuevo gasto</button>}
        </div>
        {error && <Notice>{error}</Notice>}
        <p className="muted ads-note" style={{ marginTop: 0 }}>Cualquier otro gasto de una sola vez, por ejemplo una comisión por transferencia.</p>
        {report.manual.length === 0 && !expense && <p className="muted">No hay gastos manuales en este periodo.</p>}
        {report.manual.length > 0 && (
          <table className="ads-table money-table">
            <thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th className="num">Monto</th><th>Cuenta</th><th /></tr></thead>
            <tbody>
              {report.manual.map((m) => (
                <tr key={m.id}>
                  <td>{m.date}</td>
                  <td>{m.concept}{m.notes && <div className="muted ads-sub">{m.notes}</div>}</td>
                  <td>{m.category}</td>
                  <td className="num">{formatIn(m.currency, m.amount)}</td>
                  <td>{accountName(report, m.accountId)}</td>
                  <td className="money-actions">
                    <button className="btn ghost sm" onClick={() => editExpense(m)} aria-label={`Editar ${m.concept}`}><Pencil size={14} aria-hidden /> Editar</button>
                    <button className="btn ghost sm" onClick={() => removeExpense(m)} aria-label={`Eliminar ${m.concept}`}><Trash2 size={14} aria-hidden /> Eliminar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {expense && (
          <form className="money-form" onSubmit={(e) => { e.preventDefault(); saveExpense(); }}>
            <h3 className="money-form-title">{expense.id ? "Editar gasto" : "Nuevo gasto"}</h3>
            <label><span className="muted">Fecha</span><input className="input" type="date" value={expense.date} onChange={(e) => setExpense({ ...expense, date: e.target.value })} /></label>
            <label><span className="muted">Concepto</span><input className="input" value={expense.concept} maxLength={120} autoFocus onChange={(e) => setExpense({ ...expense, concept: e.target.value })} /></label>
            <label><span className="muted">Categoría</span><select className="input" value={expense.category} onChange={(e) => setExpense({ ...expense, category: e.target.value })}>{categoryOptions}</select></label>
            <label><span className="muted">Monto</span><input className="input" inputMode="decimal" value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} /></label>
            <label><span className="muted">Moneda</span><input className="input" value={expense.currency} maxLength={3} placeholder="COP, USD, MXN…" onChange={(e) => setExpense({ ...expense, currency: e.target.value.toUpperCase() })} /></label>
            <label><span className="muted">Cuenta que lo paga</span><select className="input" value={expense.accountId} onChange={(e) => setExpense({ ...expense, accountId: e.target.value })}><option value="">Sin cuenta</option>{accountOptions}</select></label>
            <label style={{ gridColumn: "1 / -1" }}><span className="muted">Notas</span><input className="input" value={expense.notes} maxLength={500} onChange={(e) => setExpense({ ...expense, notes: e.target.value })} /></label>
            <div className="money-form-actions">
              <button type="submit" className="btn" disabled={busy || !expense.concept.trim()}>{busy ? "Guardando…" : "Guardar"}</button>
              <button type="button" className="btn ghost" onClick={() => setExpense(null)} disabled={busy}>Cancelar</button>
            </div>
          </form>
        )}
      </Card>

      <Card>
        <div className="card-head">
          <h2 className="card-title">Todos los gastos del periodo</h2>
          <span className="muted">{shown.length} {shown.length === 1 ? "línea" : "líneas"} · {formatMoney(shownTotal)}</span>
        </div>
        <div className="money-filters">
          <select className="input" aria-label="Categoría" value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
            <option value="">Todas las categorías</option>
            {categoryOptions}
          </select>
          <select className="input" aria-label="Cuenta" value={filters.account} onChange={(e) => setFilters({ ...filters, account: e.target.value })}>
            <option value="">Todas las cuentas</option>
            <option value="none">Sin cuenta</option>
            {accountOptions}
          </select>
        </div>
        {shown.length === 0 ? (
          <p className="muted">No hay gastos con estos filtros en el periodo.</p>
        ) : (
          <div className="ads-vouchers">
            <table className="ads-table money-table">
              <thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Cuenta</th><th className="num">Monto</th><th className="num">En pesos</th></tr></thead>
              <tbody>
                {shown.map((i) => <ExpenseRow key={i.id} item={i} account={accountName(report, i.accountId)} />)}
              </tbody>
            </table>
          </div>
        )}
        <CategoryNote items={shown} />
      </Card>
    </>
  );
}

function ExpenseRow({ item: i, account }: { item: ExpenseItem; account: string }) {
  const tag = i.kind === "meta" ? "Automático" : i.kind === "service" ? "Servicio" : "Manual";
  return (
    <tr>
      <td>{i.date}</td>
      <td>{i.name} <Pill tone={i.kind === "meta" ? "amber" : "gray"}>{tag}</Pill></td>
      <td>{i.category}</td>
      <td>{account}</td>
      <td className="num">{formatIn(i.currency, i.amount)}</td>
      <td className="num">{i.rateMissing ? <span className="ads-warn">sin tasa</span> : formatMoney(i.cop)}</td>
    </tr>
  );
}

function CategoryNote({ items }: { items: ExpenseItem[] }) {
  const cats = categoryTotals(items);
  if (cats.length === 0) return null;
  return <p className="muted ads-note">{cats.map(([c, v]) => `${c}: ${formatMoney(v)}`).join(" · ")}. La publicidad de Meta es automática: sale del gasto con IVA y se carga a la cuenta que paga Meta; no se edita aquí.</p>;
}
