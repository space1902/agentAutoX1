import { useCallback, useEffect, useMemo, useState } from "react";
import { adsApi } from "../../lib/adsApi";
import { moveNote, numberOptions, type NumberAdsData } from "../../lib/adsNumbers";
import { api, errorText, type RegistryRow } from "../../lib/api";
import { groupAdsByCampaign, type MoneyAccountsData } from "../../lib/adsMoney";
import MoneyAccountsEditor from "./MoneyAccountsEditor";
import { Card, Notice, Pill, Skeleton } from "../ui";

/** "Anuncios" tab: the money accounts (bank / wallet) and which one receives the payments of each ad. */
export default function MoneyAccountsPanel({ today, onChanged }: { today: string; onChanged: () => void }) {
  const [data, setData] = useState<MoneyAccountsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  // WhatsApp number of each ad (from the ads database) and the numbers the registry knows.
  const [nums, setNums] = useState<NumberAdsData | null>(null);
  const [registry, setRegistry] = useState<RegistryRow[]>([]);

  const load = useCallback(async () => {
    try {
      setData(await adsApi.moneyAccounts());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  const loadNumbers = useCallback(async () => {
    try {
      setNums(await adsApi.numberAds(today, today));
    } catch (e) {
      setError(errorText(e));
    }
  }, [today]);
  useEffect(() => {
    void load();
    void loadNumbers();
    // The registry is read-only here; if it cannot be read the select still lists the numbers already assigned.
    api.registryOverview().then((o) => setRegistry(o.data.rows)).catch(() => setRegistry([]));
  }, [load, loadNumbers]);

  const phoneOf = (adId: string) => nums?.ads.find((a) => a.adId === adId)?.phone ?? null;
  const numberChoices = useMemo(() => numberOptions(registry, (nums?.ads ?? []).flatMap((a) => (a.phone ? [a.phone] : []))), [registry, nums]);
  const setNumber = async (adId: string, key: string) => {
    if (key && nums) {
      const note = moveNote([adId], nums.ads, key);
      if (note && !window.confirm(`${note}

¿Continuar?`)) return;
    }
    try {
      if (key) await adsApi.numberAssign([adId], key);
      else await adsApi.numberClear([adId]);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
    await loadNumbers();
  };

  const accounts = data?.accounts ?? [];
  const groups = useMemo(() => groupAdsByCampaign(data?.ads ?? [], { showArchived, query }), [data, showArchived, query]);
  const archivedHidden = (data?.ads ?? []).filter((a) => !a.active).length;

  const assign = async (adIds: string[], accountId: number | null) => {
    // Optimistic: the select answers at once; a failure reloads the real state.
    setData((d) => (d ? { ...d, ads: d.ads.map((ad) => (adIds.includes(ad.adId) ? { ...ad, moneyAccountId: accountId } : ad)) } : d));
    try {
      await adsApi.moneyAssign(adIds, accountId);
      onChanged();
    } catch (e) {
      setError(errorText(e));
      await load();
    }
  };

  if (!data) return error ? <Notice>{error}</Notice> : <Skeleton height={160} />;
  return (
    <div className="dec-panel">
      {error && <Notice>{error}</Notice>}
      <MoneyAccountsEditor accounts={accounts} countries={data.countries} adsCountOf={(id) => data.ads.filter((a) => a.moneyAccountId === id).length} today={today} onChanged={async () => { await load(); onChanged(); }} />

      <Card>
        <div className="card-head">
          <h2 className="card-title">Qué cuenta recibe los pagos de cada anuncio</h2>
        </div>
        {accounts.length === 0 ? (
          <p className="muted">Crea al menos una cuenta para poder asignarle anuncios.</p>
        ) : (
          <>
            <div className="money-filters">
              <input className="input" type="search" placeholder="Buscar anuncio o campaña" aria-label="Buscar anuncio o campaña" value={query} onChange={(e) => setQuery(e.target.value)} />
              <label className="ads-check">
                <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostrar archivados y apagados{archivedHidden > 0 ? ` (${archivedHidden})` : ""}
              </label>
            </div>
            <p className="muted ads-note" style={{ marginTop: 0 }}>Los anuncios sin cuenta se permiten: sus pagos aparecen como «Sin cuenta» en la vista Cuentas.</p>
            {groups.length === 0 && <p className="muted">No hay anuncios que mostrar con este filtro.</p>}
            {groups.map((g) => {
              // Only the ads shown: archived and paused ones stay out unless their toggle is on.
              const all = g.ads.map((a) => a.adId);
              return (
                <div key={g.campaignId} className="money-campaign">
                  <div className="money-campaign-head">
                    <strong>{g.campaignName || "(campaña sin nombre)"}</strong>
                    <span className="muted">{g.total} {g.total === 1 ? "anuncio" : "anuncios"}</span>
                    <label className="money-bulk">
                      <span className="muted">{g.archived > 0 ? "Asignar los anuncios visibles a" : "Asignar toda la campaña a"}</span>
                      <select
                        className="input"
                        value=""
                        aria-label={`Asignar toda la campaña ${g.campaignName}`}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v) void assign(all, v === "none" ? null : Number(v));
                        }}
                      >
                        <option value="">Elegir cuenta…</option>
                        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        <option value="none">Sin cuenta</option>
                      </select>
                    </label>
                  </div>
                  <table className="ads-table money-table">
                    <thead>
                      <tr><th>Anuncio</th><th>Estado</th><th>Número</th><th>Cuenta de dinero</th></tr>
                    </thead>
                    <tbody>
                      {g.ads.map((ad) => (
                        <tr key={ad.adId}>
                          <td>{ad.name}</td>
                          <td><Pill tone={ad.active ? "green" : "gray"}>{ad.active ? "Activo" : ad.status ? "Apagado" : "Sin estado"}</Pill></td>
                          <td className="money-select">
                            <select className="input" value={phoneOf(ad.adId) ?? ""} aria-label={`Número de ${ad.name}`} onChange={(e) => void setNumber(ad.adId, e.target.value)}>
                              <option value="">Sin número</option>
                              {numberChoices.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                            </select>
                          </td>
                          <td className="money-select">
                            <select className="input" value={ad.moneyAccountId ?? ""} aria-label={`Cuenta de ${ad.name}`} onChange={(e) => void assign([ad.adId], e.target.value ? Number(e.target.value) : null)}>
                              <option value="">Sin cuenta</option>
                              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {g.archived > 0 && <p className="muted ads-note" style={{ marginTop: 4 }}>{g.archived} {g.archived === 1 ? "anuncio archivado oculto" : "anuncios archivados ocultos"}.</p>}
                </div>
              );
            })}
          </>
        )}
      </Card>
    </div>
  );
}
