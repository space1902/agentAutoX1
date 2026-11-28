import { AlertTriangle, Banknote, CheckCircle2, Receipt, TrendingDown, TrendingUp } from "lucide-react";
import { formatMoney } from "../../lib/adsApi";
import { formatIn } from "../../lib/adsMoney";
import { bucketLabel, categoryTotals, type FinanceReport } from "../../lib/finance";
import { Card, StatCard } from "../ui";
import FinanceChart from "./FinanceChart";

/** Resumen: totals, expenses by category (Meta apart), per-account result and the per-period table and chart. */
export default function FinanceSummary({ report, goTo }: { report: FinanceReport; goTo: (tab: "cuentas" | "gastos") => void }) {
  const t = report.totals;
  const cats = categoryTotals(report.expenses.filter((e) => e.kind !== "meta"));
  const empty = report.accountsTotal === 0 && report.services.length === 0 && report.manual.length === 0;
  return (
    <>
      {empty && (
        <Card>
          <p>Aquí verás cuánto entra y cuánto sale. Empieza creando tus cuentas de dinero y registrando los servicios que pagas.</p>
          <div className="money-form-actions">
            <button className="btn" onClick={() => goTo("cuentas")}>Crear cuentas</button>
            <button className="btn secondary" onClick={() => goTo("gastos")}>Registrar servicios y gastos</button>
          </div>
        </Card>
      )}
      <div className="stats">
        <StatCard icon={TrendingUp} label="Ingresos" value={formatMoney(t.incomeCop)} caption="Pagos que cuentan como venta" />
        <StatCard icon={Receipt} label="Publicidad Meta" value={formatMoney(t.metaCop)} caption={`Con IVA (${report.spendVatPct} %)`} />
        <StatCard icon={TrendingDown} label="Otros gastos" value={formatMoney(t.expenseCop)} caption="Servicios, herramientas y manuales" />
        <StatCard icon={Banknote} label="Resultado" value={formatMoney(t.netCop)} caption="Ingresos − Meta − otros gastos" />
      </div>

      {report.coverage && (
        <div className={`money-coverage ${report.coverage.covers ? "ok" : "short"}`} role="status">
          <div className="money-verdict">
            {report.coverage.covers ? <CheckCircle2 size={18} aria-hidden /> : <AlertTriangle size={18} aria-hidden />}
            <strong>{report.coverage.verdict}</strong>
          </div>
          <span className="muted ads-note" style={{ margin: 0 }}>
            Gasto de Meta {formatMoney(report.coverage.spend)} · entró en {report.coverage.name} {formatMoney(report.coverage.income)}.
          </span>
        </div>
      )}

      <Card>
        <div className="card-head"><h2 className="card-title">Ingresos contra gastos</h2></div>
        {report.buckets.length > 0 && <FinanceChart buckets={report.buckets} period={report.period} />}
        <table className="ads-table money-table">
          <thead><tr><th>Periodo</th><th className="num">Ingresos</th><th className="num">Meta</th><th className="num">Otros gastos</th><th className="num">Resultado</th></tr></thead>
          <tbody>
            {report.buckets.map((b) => (
              <tr key={b.key}>
                <td>{bucketLabel(b.key, report.period)}</td>
                <td className="num">{formatMoney(b.incomeCop)}</td>
                <td className="num">{formatMoney(b.metaCop)}</td>
                <td className="num">{formatMoney(b.expenseCop)}</td>
                <td className={`num ${b.netCop < 0 ? "money-neg" : ""}`}>{formatMoney(b.netCop)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <div className="card-head"><h2 className="card-title">Gastos por categoría</h2></div>
        <table className="ads-table money-table">
          <tbody>
            <tr><td>Publicidad Meta (automático)</td><td className="num">{formatMoney(t.metaCop)}</td></tr>
            {cats.map(([name, cop]) => <tr key={name}><td>{name}</td><td className="num">{formatMoney(cop)}</td></tr>)}
            <tr><td><strong>Total</strong></td><td className="num"><strong>{formatMoney(t.metaCop + t.expenseCop)}</strong></td></tr>
          </tbody>
        </table>
        {cats.length === 0 && <p className="muted ads-note">Todavía no hay servicios ni gastos manuales en este periodo.</p>}
      </Card>

      {report.accounts.length > 0 && (
        <Card>
          <div className="card-head"><h2 className="card-title">Por cuenta</h2></div>
          <table className="ads-table money-table">
            <thead><tr><th>Cuenta</th><th className="num">Ingresos</th><th className="num">Gastos</th><th className="num">Resultado</th><th className="num">Saldo estimado</th></tr></thead>
            <tbody>
              {report.accounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}<div className="muted ads-sub">{a.countryName} · {a.currency}{a.paysMeta ? " · paga Meta" : ""}</div></td>
                  <td className="num">{formatMoney(a.incomeRange.cop)}</td>
                  <td className="num">{formatMoney(a.expensesRange + (a.paysMeta ? a.spendRange : 0))}</td>
                  <td className={`num ${a.netRangeCop < 0 ? "money-neg" : ""}`}>{formatMoney(a.netRangeCop)}</td>
                  <td className={`num ${a.negative ? "money-neg" : ""}`}>{formatIn(a.currency, a.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
