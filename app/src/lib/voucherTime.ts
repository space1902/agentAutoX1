/** Time shown next to a payment's day in the history. A payment logged on another day than its own date says so. */
export function registeredLabel(v: { registered: string; date: string; lateRegistered?: boolean }): string {
  const text = v.registered ?? "";
  const time = /\s(\d{1,2}:\d{2})/.exec(text)?.[1] ?? "";
  if (!time) return "";
  if (!v.lateRegistered) return time;
  const day = /^\s*(\d{1,2})\/(\d{1,2})\//.exec(text);
  const iso = /^\s*\d{4}-(\d{2})-(\d{2})/.exec(text);
  const dm = day ? `${day[1]}/${day[2]}` : iso ? `${Number(iso[2])}/${Number(iso[1])}` : "";
  return dm ? `registrado el ${dm} ${time}` : `registrado ${time}`;
}
