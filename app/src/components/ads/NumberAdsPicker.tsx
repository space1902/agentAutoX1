import { useMemo, useState } from "react";
import { adsApi } from "../../lib/adsApi";
import { groupAdsByCampaign } from "../../lib/adsMoney";
import { moveNote, type NumberAd } from "../../lib/adsNumbers";
import { errorText } from "../../lib/api";
import { formatPhone } from "../../lib/phone";
import { Notice, Pill } from "../ui";

/** Picks the Meta ads of ONE WhatsApp number. Every change is saved at once; taking an ad from another number asks first. */
export default function NumberAdsPicker({ phoneKey, ads, onChanged }: { phoneKey: string; ads: NumberAd[]; onChanged: () => Promise<void> | void }) {
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const groups = useMemo(
    () => groupAdsByCampaign(ads.map((a) => ({ ...a, moneyAccountId: null })), { showArchived, query }),
    [ads, showArchived, query],
  );
  const mine = ads.filter((a) => a.phone === phoneKey).length;

  const apply = async (adIds: string[], on: boolean) => {
    if (adIds.length === 0) return;
    if (on) {
      const note = moveNote(adIds, ads, phoneKey);
      if (note && !window.confirm(`${note}\n\n¿Continuar?`)) return;
    }
    setBusy(true);
    try {
      if (on) await adsApi.numberAssign(adIds, phoneKey);
      else await adsApi.numberClear(adIds);
      setError(null);
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="num-picker">
      {error && <Notice>{error}</Notice>}
      <p className="muted ads-note" style={{ marginTop: 0 }}>
        Número {formatPhone(phoneKey)} · {mine} {mine === 1 ? "anuncio" : "anuncios"}. Un anuncio solo puede tener un número (en Meta apunta a un solo WhatsApp).
      </p>
      <div className="money-filters">
        <input className="input" type="search" placeholder="Buscar anuncio o campaña" aria-label="Buscar anuncio o campaña" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="ads-check">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostrar archivados y apagados
        </label>
      </div>
      {groups.length === 0 && <p className="muted">No hay anuncios que mostrar con este filtro.</p>}
      {groups.map((g) => {
        // Only the ads shown (archived and paused ones stay out unless their toggle is on).
        const all = g.ads.map((a) => a.adId);
        return (
          <div key={g.campaignId} className="money-campaign">
            <div className="money-campaign-head">
              <strong>{g.campaignName || "(campaña sin nombre)"}</strong>
              <span className="muted">{g.total} {g.total === 1 ? "anuncio" : "anuncios"}</span>
              <button className="btn ghost sm money-bulk" disabled={busy} onClick={() => void apply(all, true)}>{g.archived > 0 ? "Agregar los anuncios visibles" : "Agregar toda la campaña"}</button>
            </div>
            {g.ads.map((a) => {
              const full = ads.find((x) => x.adId === a.adId)!;
              return (
                <label key={a.adId} className="num-ad">
                  <input type="checkbox" disabled={busy} checked={full.phone === phoneKey} onChange={(e) => void apply([a.adId], e.target.checked)} />
                  <span>{a.name}</span>
                  <Pill tone={a.active ? "green" : "gray"}>{a.active ? "Activo" : "Apagado"}</Pill>
                  {full.phone && full.phone !== phoneKey && <span className="muted">· en {formatPhone(full.phone)}</span>}
                </label>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
