import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { adsApi } from "../../lib/adsApi";
import { formatIn, type MoneyAccount, type MoneyCountry } from "../../lib/adsMoney";
import { errorText } from "../../lib/api";
import { parseMoneyInput } from "../../lib/moneyInput";
import { Card, Notice, Pill } from "../ui";

interface Draft {
  id?: number;
  name: string;
  country: string;
  openingBalance: string;
  openingDate: string;
  paysMeta: boolean;
}

/** Create, edit and delete money accounts. Shared by the Anuncios tab and Finanzas → Cuentas (same data). */
export default function MoneyAccountsEditor({ accounts, countries, adsCountOf, today, onChanged, onError: onErrorProp, title = "Cuentas de dinero" }: {
  accounts: MoneyAccount[];
  countries: MoneyCountry[];
  adsCountOf: (accountId: number) => number;
  today: string;
  onChanged: () => Promise<void> | void;
  /** Also told about errors (the error is always shown next to the form too). */
  onError?: (message: string | null) => void;
  title?: string;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setLocalError] = useState<string | null>(null);
  const onError = (message: string | null) => {
    setLocalError(message);
    onErrorProp?.(message);
  };
  const startNew = () => setDraft({ name: "", country: countries[0]?.country ?? "CO", openingBalance: "0", openingDate: today, paysMeta: accounts.every((a) => !a.paysMeta) });
  const startEdit = (a: MoneyAccount) => setDraft({ id: a.id, name: a.name, country: a.country, openingBalance: String(a.openingBalance), openingDate: a.openingDate, paysMeta: a.paysMeta });

  const save = async () => {
    if (!draft) return;
    const balance = draft.openingBalance.trim() === "" ? 0 : parseMoneyInput(draft.openingBalance);
    if (balance === null) {
      onError("El saldo inicial debe ser un número.");
      return;
    }
    setSaving(true);
    try {
      await adsApi.moneyAccountSave({ id: draft.id, name: draft.name, country: draft.country, openingBalance: balance, openingDate: draft.openingDate, paysMeta: draft.paysMeta });
      setDraft(null);
      onError(null);
      await onChanged();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (a: MoneyAccount) => {
    const n = adsCountOf(a.id);
    const ok = window.confirm(`¿Eliminar la cuenta «${a.name}»?${n > 0 ? ` Sus ${n} ${n === 1 ? "anuncio quedará" : "anuncios quedarán"} sin cuenta.` : ""} Esto no borra ningún pago.`);
    if (!ok) return;
    try {
      await adsApi.moneyAccountDelete(a.id);
      onError(null);
      await onChanged();
    } catch (e) {
      onError(errorText(e));
    }
  };

  const field = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const currencyOf = (code: string) => countries.find((c) => c.country === code)?.currency ?? "COP";

  return (
    <Card>
      {error && <Notice>{error}</Notice>}
        <div className="card-head">
          <h2 className="card-title">{title}</h2>
          {!draft && <button className="btn sm" onClick={startNew}><Plus size={14} aria-hidden /> Nueva cuenta</button>}
        </div>
        <p className="muted ads-note" style={{ marginTop: 0 }}>
          Registra dónde cae el dinero de tus ventas (Bancolombia, Nequi, Xpag…). Marca «Paga Meta» en la cuenta cuya tarjeta paga los anuncios: sus entradas se comparan con el gasto de Meta. Esto se guarda solo en la app, nunca en la hoja.
        </p>
        {accounts.length === 0 && !draft && <p className="muted">Todavía no tienes cuentas. Crea la primera con «Nueva cuenta».</p>}
        {accounts.length > 0 && (
          <table className="ads-table money-table">
            <thead>
              <tr><th>Cuenta</th><th>País</th><th>Saldo inicial</th><th>Desde</th><th>Anuncios</th><th /></tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name} {a.paysMeta && <Pill tone="amber">Paga Meta</Pill>}</td>
                  <td>{a.countryName} · {a.currency}</td>
                  <td>{formatIn(a.currency, a.openingBalance)}</td>
                  <td>{a.openingDate}</td>
                  <td>{adsCountOf(a.id)}</td>
                  <td className="money-actions">
                    <button className="btn ghost sm" onClick={() => startEdit(a)} aria-label={`Editar ${a.name}`}><Pencil size={14} aria-hidden /> Editar</button>
                    <button className="btn ghost sm" onClick={() => void remove(a)} aria-label={`Eliminar ${a.name}`}><Trash2 size={14} aria-hidden /> Eliminar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {draft && (
          <form
            className="money-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h3 className="money-form-title">{draft.id ? "Editar cuenta" : "Nueva cuenta"}</h3>
            <label>
              <span className="muted">Nombre</span>
              <input className="input" value={draft.name} maxLength={60} placeholder="Bancolombia, Nequi, Xpag…" onChange={(e) => field({ name: e.target.value })} autoFocus />
            </label>
            <label>
              <span className="muted">País (moneda {currencyOf(draft.country)})</span>
              <select className="input" value={draft.country} onChange={(e) => field({ country: e.target.value })}>
                {countries.map((c) => <option key={c.country} value={c.country}>{c.name} · {c.currency}</option>)}
              </select>
            </label>
            <label>
              <span className="muted">Saldo inicial ({currencyOf(draft.country)})</span>
              <input className="input" inputMode="decimal" value={draft.openingBalance} onChange={(e) => field({ openingBalance: e.target.value })} />
            </label>
            <label>
              <span className="muted">Fecha de ese saldo</span>
              <input className="input" type="date" value={draft.openingDate} max={today} onChange={(e) => field({ openingDate: e.target.value })} />
            </label>
            <label className="ads-check money-check">
              <input type="checkbox" checked={draft.paysMeta} onChange={(e) => field({ paysMeta: e.target.checked })} /> Paga Meta (la tarjeta de esta cuenta paga los anuncios)
            </label>
            {draft.paysMeta && accounts.some((a) => a.paysMeta && a.id !== draft.id) && (
              <p className="ads-warn" role="status">Solo una cuenta puede pagar Meta: la que lo hacía dejará de marcarse.</p>
            )}
            <p className="muted ads-note" style={{ margin: 0 }}>El saldo es lo que la cuenta tenía al empezar ese día; desde esa fecha se suman las entradas y, en la cuenta que paga Meta, se restan los gastos de anuncios con IVA.</p>
            <div className="money-form-actions">
              <button type="submit" className="btn" disabled={saving || !draft.name.trim()}>{saving ? "Guardando…" : "Guardar"}</button>
              <button type="button" className="btn ghost" onClick={() => setDraft(null)} disabled={saving}>Cancelar</button>
            </div>
          </form>
        )}
      </Card>

  );
}
