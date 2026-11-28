import { formatIn } from "../../lib/adsMoney";
import type { FinanceReport } from "../../lib/finance";
import MoneyAccountsEditor from "../ads/MoneyAccountsEditor";
import { Card, Pill } from "../ui";

/** Cuentas: estimated balances and the same editor as the Anuncios tab (one set of accounts). */
export default function FinanceAccounts({ report, countries, today, onChanged }: {
  report: FinanceReport;
  countries: { country: string; name: string; currency: string }[];
  today: string;
  onChanged: () => Promise<void> | void;
}) {
  return (
    <>
      {report.accounts.length > 0 && (
        <Card>
          <div className="card-head"><h2 className="card-title">Saldo estimado</h2></div>
          <table className="ads-table money-table">
            <thead><tr><th>Cuenta</th><th className="num">Saldo inicial</th><th className="num">Ingresos desde la apertura</th><th className="num">Gastos desde la apertura</th><th className="num">Saldo estimado</th></tr></thead>
            <tbody>
              {report.accounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name} {a.paysMeta && <Pill tone="amber">Paga Meta</Pill>}<div className="muted ads-sub">{a.countryName} · {a.currency} · desde {a.openingDate}</div></td>
                  <td className="num">{formatIn(a.currency, a.openingBalance)}</td>
                  <td className="num">{formatIn(a.currency, a.incomeSinceOpening.native)}</td>
                  <td className="num">{formatIn(a.currency, a.expensesSinceOpening === null || a.spendSinceOpening === null ? null : a.expensesSinceOpening + (a.paysMeta ? a.spendSinceOpening : 0))}</td>
                  <td className={`num ${a.negative ? "money-neg" : ""}`}><strong>{formatIn(a.currency, a.balance)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted ads-note">Saldo estimado = saldo inicial + ingresos − gasto de Meta con IVA (cuenta que paga Meta) − gastos asignados a la cuenta, todo desde la fecha de apertura.</p>
        </Card>
      )}
      <MoneyAccountsEditor
        accounts={report.accountList}
        countries={countries}
        adsCountOf={(id) => report.accounts.find((a) => a.id === id)?.adsCount ?? 0}
        today={today}
        onChanged={onChanged}
      />
    </>
  );
}
