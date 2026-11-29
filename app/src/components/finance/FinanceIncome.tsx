import { formatMoney } from "../../lib/adsApi";
import { formatIn } from "../../lib/adsMoney";
import { bucketLabel, type FinanceReport, type IncomeRow } from "../../lib/finance";
import { Card } from "../ui";
import FinanceChart from "./FinanceChart";

/** Ingresos: per account and period, in the account currency and in COP (from the ads assigned to each account). */
export default function FinanceIncome({ report, goTo }: { report: FinanceReport; goTo: () => void }) {
  const rows: IncomeRow[] = [...report.income.accounts, ...(report.income.noAccount ? [report.income.noAccount] : [])];
  if (report.accountsTotal === 0) {
    return (
      <Card>
        <p>Aún no tienes cuentas de dinero, así que los ingresos no se pueden repartir. Créalas y asigna los anuncios a cada una.</p>
        <button className="btn" onClick={goTo}>Crear cuentas</button>
      </Card>
    );
  }
  return (
    <Card>
      <div className="card-head"><h2 className="card-title">Ingresos por cuenta</h2></div>
      <FinanceChart buckets={report.buckets.map((b) => ({ ...b, metaCop: 0, expenseCop: 0 }))} period={report.period} />
      <div className="table-wrap">
        <table className="ads-table money-table">
          <thead>
            <tr>
              <th>Cuenta</th>
              {report.buckets.map((b) => <th key={b.key} className="num">{bucketLabel(b.key, report.period)}</th>)}
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const foreign = r.currency !== "COP";
              return (
                <tr key={r.id ?? "none"}>
                  <td>{r.name}<div className="muted ads-sub">{r.id === null ? "Pagos sin cuenta asignada" : r.currency}</div></td>
                  {r.buckets.map((b) => (
                    <td key={b.key} className="num">
                      {formatIn(r.currency, b.native)}
                      {foreign && <div className="muted ads-sub">{formatMoney(b.cop)}</div>}
                    </td>
                  ))}
                  <td className="num">
                    <strong>{formatIn(r.currency, r.totalNative)}</strong>
                    {foreign && <div className="muted ads-sub">{formatMoney(r.totalCop)}</div>}
                    <div className="muted ads-sub">{r.totalSales} {r.totalSales === 1 ? "pago" : "pagos"}</div>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td><strong>Total en pesos</strong></td>
              {report.buckets.map((b) => <td key={b.key} className="num">{formatMoney(b.incomeCop)}</td>)}
              <td className="num"><strong>{formatMoney(report.totals.incomeCop)}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted ads-note">Solo cuentan los pagos que cuentan como venta, ligados a su cuenta por el anuncio. Las semanas empiezan el lunes.</p>
    </Card>
  );
}
