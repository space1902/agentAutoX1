import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { formatIn, type MoneyAccountStat, type MoneyReport } from "../../lib/adsMoney";
import { Pill, Skeleton } from "../ui";

const dmy = (iso: string) => iso.split("-").reverse().join("/");

/** "Cuentas" option of Rendimiento: income per money account, estimated balances and whether Meta is covered. */
export default function MoneyAccountsView({ report, onGoToSetup }: { report: MoneyReport | null; onGoToSetup: () => void }) {
  const [open, setOpen] = useState<number | "none" | null>(null);
  if (!report) return <Skeleton height={140} />;

  if (report.accountsTotal === 0) {
    return (
      <div className="money-empty">
        <p>Aún no tienes cuentas de dinero. Créalas para saber cuánto entró en cada una y si la cuenta que paga Meta alcanza.</p>
        <button className="btn" onClick={onGoToSetup}>Crear cuentas en la pestaña Anuncios</button>
        {report.noAccount.incomeRange.sales > 0 && (
          <p className="muted ads-note">En este rango hay {report.noAccount.incomeRange.sales} {report.noAccount.incomeRange.sales === 1 ? "pago" : "pagos"} por {formatIn("COP", report.noAccount.incomeRange.cop)} que no pertenecen a ninguna cuenta.</p>
        )}
      </div>
    );
  }

  const cov = report.coverage;
  const toggle = (key: number | "none") => setOpen((cur) => (cur === key ? null : key));
  const countryNote = report.country && report.country !== "-" ? ` Con el filtro de país solo ves las cuentas de ese país; la cobertura de Meta siempre usa todas.` : "";

  return (
    <div className="money-view">
      {report.warnings.map((w) => <p key={w.message} className="ads-warn" role="status"><AlertTriangle size={14} aria-hidden /> {w.message}</p>)}

      {cov ? (
        <div className={`money-coverage ${cov.covers ? "ok" : "short"}`} role="status">
          <div className="money-verdict">
            {cov.covers ? <CheckCircle2 size={18} aria-hidden /> : <AlertTriangle size={18} aria-hidden />}
            <strong>{cov.verdict}</strong>
          </div>
          <dl className="money-kpis">
            <div><dt>Gasto de Meta (con IVA)</dt><dd>{formatIn("COP", cov.spend)}</dd></div>
            <div><dt>Entró en {cov.name}</dt><dd>{formatIn("COP", cov.income)}</dd></div>
            <div><dt>Diferencia</dt><dd className={cov.difference < 0 ? "money-neg" : ""}>{formatIn("COP", cov.difference)}</dd></div>
          </dl>
          {cov.others.length > 0 && (
            <p className="muted ads-note" style={{ margin: 0 }}>
              En las otras cuentas entró (en pesos): {cov.others.map((o) => `${o.name} ${formatIn("COP", o.incomeCop)}${o.currency !== "COP" ? ` (${formatIn(o.currency, o.incomeNative)})` : ""}`).join(" · ")}
              {" "}= {formatIn("COP", cov.othersTotalCop)} que podrías transferir.
            </p>
          )}
        </div>
      ) : (
        <p className="muted ads-note" style={{ marginTop: 0 }}>Marca una cuenta como «Paga Meta» en la pestaña Anuncios para ver si cubre el gasto.</p>
      )}

      <table className="ads-table money-table">
        <thead>
          <tr>
            <th>Cuenta</th>
            <th className="num">Entró en el rango</th>
            <th className="num">Entró desde la apertura</th>
            <th className="num" title="Saldo inicial + entradas desde la fecha de apertura − gasto de Meta con IVA (solo la cuenta que paga Meta)">Saldo estimado</th>
          </tr>
        </thead>
        <tbody>
          {report.accounts.map((a) => (
            <Fragment key={a.id}>
              <AccountRow a={a} open={open === a.id} onToggle={() => toggle(a.id)} />
              {open === a.id && <DailyRows account={a} />}
            </Fragment>
          ))}
          <tr className="money-none">
            <td>
              <button className="ads-sort" onClick={() => toggle("none")} aria-expanded={open === "none"}>
                {open === "none" ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />} <strong>Sin cuenta</strong>
              </button>
              <div className="muted ads-sub">Pagos de anuncios sin cuenta asignada o sin anuncio. Asígnalos en la pestaña Anuncios.</div>
            </td>
            <td className="num">{formatIn("COP", report.noAccount.incomeRange.cop)}<div className="muted ads-sub">{report.noAccount.incomeRange.sales} {report.noAccount.incomeRange.sales === 1 ? "pago" : "pagos"}</div></td>
            <td className="num muted">—</td>
            <td className="num muted">—</td>
          </tr>
          {open === "none" && (
            <tr className="money-daily"><td colSpan={4}>
              <table className="ads-table">
                <thead><tr><th>Día</th><th className="num">Pagos</th><th className="num">Entró</th></tr></thead>
                <tbody>
                  {report.noAccount.daily.map((d) => <tr key={d.date}><td>{dmy(d.date)}</td><td className="num">{d.sales}</td><td className="num">{formatIn("COP", d.incomeCop)}</td></tr>)}
                </tbody>
              </table>
            </td></tr>
          )}
        </tbody>
      </table>
      <p className="muted ads-note">
        Rango {dmy(report.range.from)} – {dmy(report.range.to)}. Solo cuentan los pagos que cuentan como venta; el gasto es el de Meta con IVA ({report.spendVatPct} %) de toda la cuenta publicitaria. El saldo supone que cada pago entra el día del comprobante. Haz clic en una cuenta para ver cuánto entró cada día.{countryNote}
      </p>
    </div>
  );
}

function AccountRow({ a, open, onToggle }: { a: MoneyAccountStat; open: boolean; onToggle: () => void }) {
  const foreign = a.currency !== "COP";
  return (
    <tr>
      <td>
        <button className="ads-sort" onClick={onToggle} aria-expanded={open}>
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />} <strong>{a.name}</strong>
        </button>{" "}
        {a.paysMeta && <Pill tone="amber">Paga Meta</Pill>}
        <div className="muted ads-sub">{a.countryName} · {a.currency} · {a.adsCount} {a.adsCount === 1 ? "anuncio" : "anuncios"}</div>
        {a.rateMissing && <div className="ads-warn ads-sub">Falta la tasa {a.currency} → COP: configúrala para ver los pesos.</div>}
      </td>
      <td className="num">
        {formatIn(a.currency, a.incomeRange.native)}
        {foreign && <div className="muted ads-sub">{formatIn("COP", a.incomeRange.cop)}</div>}
        <div className="muted ads-sub">{a.incomeRange.sales} {a.incomeRange.sales === 1 ? "pago" : "pagos"}</div>
      </td>
      <td className="num">
        {formatIn(a.currency, a.incomeSinceOpening.native)}
        {foreign && <div className="muted ads-sub">{formatIn("COP", a.incomeSinceOpening.cop)}</div>}
        <div className="muted ads-sub">desde {dmy(a.openingDate)}</div>
      </td>
      <td className={`num ${a.negative ? "money-neg" : ""}`}>
        <strong>{formatIn(a.currency, a.balance)}</strong>
        {foreign && <div className="muted ads-sub">{formatIn("COP", a.balanceCop)}</div>}
        <div className="muted ads-sub">
          {formatIn(a.currency, a.openingBalance)} inicial{a.paysMeta ? ` − ${formatIn(a.currency, a.spendSinceOpening)} Meta` : ""}
        </div>
      </td>
    </tr>
  );
}

function DailyRows({ account: a }: { account: MoneyAccountStat }) {
  const foreign = a.currency !== "COP";
  return (
    <tr className="money-daily">
      <td colSpan={4}>
        <table className="ads-table">
          <thead>
            <tr>
              <th>Día</th><th className="num">Pagos</th><th className="num">Entró{foreign ? ` (${a.currency})` : ""}</th>
              {foreign && <th className="num">Entró (COP)</th>}
              {a.paysMeta && <th className="num">Gasto Meta (con IVA)</th>}
            </tr>
          </thead>
          <tbody>
            {a.daily.map((d) => (
              <tr key={d.date}>
                <td>{dmy(d.date)}</td>
                <td className="num">{d.sales}</td>
                <td className="num">{formatIn(a.currency, d.incomeNative)}</td>
                {foreign && <td className="num">{formatIn("COP", d.incomeCop)}</td>}
                {a.paysMeta && <td className="num">{formatIn("COP", d.spendCop)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}
