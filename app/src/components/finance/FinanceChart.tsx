import { useState } from "react";
import { formatMoney } from "../../lib/adsApi";
import { bucketLabel, type FinanceBucket, type FinancePeriod } from "../../lib/finance";
import { niceMax } from "../ads/AdsChart";

const W = 860;
const H = 240;
const PAD = { top: 18, right: 16, bottom: 30, left: 60 };
const TICKS = 4;
const shortMoney = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1).replace(".", ",")} M` : v >= 1000 ? `${Math.round(v / 1000)} k` : String(Math.round(v)));

/** Hand-rolled SVG like the ads chart: income against expenses (Meta included) per day, week or month. */
export default function FinanceChart({ buckets, period }: { buckets: FinanceBucket[]; period: FinancePeriod }) {
  const [hover, setHover] = useState<number | null>(null);
  if (buckets.length === 0) return null;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const out = (b: FinanceBucket) => b.metaCop + b.expenseCop;
  const max = niceMax(Math.max(...buckets.map((b) => Math.max(b.incomeCop, out(b)))) * 1.05);
  const slot = innerW / buckets.length;
  const barW = Math.max(2, Math.min(28, slot * 0.36));
  const y = (v: number) => PAD.top + innerH - (Math.min(Math.max(v, 0), max) / max) * innerH;
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  const base = PAD.top + innerH;
  const step = Math.max(1, Math.ceil(buckets.length / 10));
  const active = hover !== null ? buckets[hover] : null;
  const flip = hover !== null && hover >= buckets.length / 2;
  const leftPct = hover !== null ? (cx(hover) / W) * 100 : 0;
  return (
    <div className="ads-chart">
      <div className="ads-legend" aria-hidden>
        <span><i className="sw valor" /> Ingresos</span>
        <span><i className="sw gasto" /> Gastos (con Meta)</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ingresos contra gastos por periodo" preserveAspectRatio="xMidYMid meet" onMouseLeave={() => setHover(null)}>
        {Array.from({ length: TICKS + 1 }, (_, i) => i / TICKS).map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(max * t)} y2={y(max * t)} className="grid" />
            <text x={PAD.left - 8} y={y(max * t) + 4} textAnchor="end" className="axis">{shortMoney(max * t)}</text>
          </g>
        ))}
        {hover !== null && <rect x={PAD.left + slot * hover} y={PAD.top} width={slot} height={innerH} className="hover-band" />}
        {buckets.map((b, i) => (
          <g key={b.key} onMouseEnter={() => setHover(i)}>
            <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={innerH} fill="transparent" />
            <rect x={cx(i) - barW - 1} y={y(b.incomeCop)} width={barW} height={Math.max(0, base - y(b.incomeCop))} rx={2} className="bar valor" />
            <rect x={cx(i) + 1} y={y(out(b))} width={barW} height={Math.max(0, base - y(out(b)))} rx={2} className="bar gasto" />
            {i % step === 0 && <text x={cx(i)} y={H - 10} textAnchor="middle" className="axis">{bucketLabel(b.key, period)}</text>}
          </g>
        ))}
      </svg>
      {active && (
        <div className="ads-tooltip" style={flip ? { right: `${100 - leftPct + 2}%` } : { left: `${leftPct + 2}%` }} role="status">
          <strong>{bucketLabel(active.key, period)}</strong>
          <span>Ingresos: {formatMoney(active.incomeCop)}</span>
          <span>Meta: {formatMoney(active.metaCop)}</span>
          <span>Otros gastos: {formatMoney(active.expenseCop)}</span>
          <span>Resultado: {formatMoney(active.netCop)}</span>
        </div>
      )}
    </div>
  );
}
