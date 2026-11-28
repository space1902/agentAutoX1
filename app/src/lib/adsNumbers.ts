// WhatsApp numbers <-> ads: payload types and the small pure helpers of the Números and Anuncios screens.
import { formatPhone } from "./phone.ts";

function shiftDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export interface NumberAd {
  adId: string;
  name: string;
  campaignId: string;
  campaignName: string;
  status: string;
  active: boolean;
  firstSpendDate: string | null;
  /** Registry key of the number the ad points to (null = none). */
  phone: string | null;
  /** Conversations Meta attributes to the ad in the range (`mensajes`), not every WhatsApp message. */
  mensajes: number;
  /** Spend WITH IVA in the range (COP). */
  gasto: number;
}

export interface NumberTotals {
  key: string;
  adIds: string[];
  mensajes: number;
  gasto: number;
}

export interface NumberAdsData {
  range: { from: string; to: string };
  today: string;
  ads: NumberAd[];
  numbers: NumberTotals[];
  warnings: { code: string; message: string }[];
}

export type NumberRangeId = "hoy" | "7" | "30";
export const NUMBER_RANGES: { id: NumberRangeId; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "7", label: "7 días" },
  { id: "30", label: "30 días" },
];
export const NUMBER_RANGE_DEFAULT: NumberRangeId = "7";

export function numberRange(id: NumberRangeId, today: string): { from: string; to: string } {
  return { from: id === "hoy" ? today : shiftDays(today, id === "7" ? -6 : -29), to: today };
}

/** Warning text when assigning `adIds` would take ads away from another number (null when nothing moves). */
export function moveNote(adIds: string[], ads: NumberAd[], target: string): string | null {
  const leaving = ads.filter((a) => adIds.includes(a.adId) && a.phone && a.phone !== target);
  if (leaving.length === 0) return null;
  const list = leaving.map((a) => `«${a.name}» (hoy en ${formatPhone(a.phone)})`).join(", ");
  return `${leaving.length === 1 ? "Este anuncio ya está" : `${leaving.length} anuncios ya están`} en otro número: ${list}. Un anuncio solo puede tener un número, así que se moverá a este.`;
}

export interface NumberOption {
  key: string;
  registered: boolean;
  label: string;
}

/** Numbers to offer in a select: the registered ones plus any used by an ad but missing from the registry. */
export function numberOptions(registry: { key: string; phone: string }[], used: string[]): NumberOption[] {
  const out: NumberOption[] = registry.map((r) => ({ key: r.key, registered: true, label: formatPhone(r.phone) }));
  for (const key of new Set(used)) {
    if (!out.some((o) => o.key === key)) out.push({ key, registered: false, label: `${formatPhone(key)} (número no registrado)` });
  }
  return out;
}
