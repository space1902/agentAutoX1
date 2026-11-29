// Typed money (es-CO) and the Bogota calendar day. Pure.

/**
 * Number typed in an amount field: dots group thousands ("15.000" = 15000), a comma is the decimal mark ("12,50" = 12.5).
 * With both marks the last one is the decimal ("1.234,56" and "1,234.56" are 1234.56). A lone dot that is not a
 * thousands group is a decimal point ("12.5"). Currency symbols and spaces are ignored. null when it is not a number.
 */
export function parseMoneyInput(input: string): number | null {
  let s = input.replace(/[\s$]|[A-Za-z]{3}/g, "");
  if (!s) return null;
  const negative = s.startsWith("-");
  if (negative) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let intPart: string;
  let frac = "";
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalAt = Math.max(lastDot, lastComma);
    const decimalMark = decimalAt === lastComma ? "," : ".";
    const groupMark = decimalMark === "," ? "." : ",";
    intPart = s.slice(0, decimalAt);
    frac = s.slice(decimalAt + 1);
    if (intPart.split(decimalMark).length > 1 || !isGrouped(intPart, groupMark)) return null;
    intPart = intPart.split(groupMark).join("");
  } else if (lastComma >= 0) {
    // One comma is a decimal mark; several commas can only be thousands groups.
    const parts = s.split(",");
    if (parts.length === 2) [intPart, frac] = parts;
    else if (isGrouped(s, ",")) intPart = parts.join("");
    else return null;
  } else if (lastDot >= 0) {
    if (isGrouped(s, ".")) intPart = s.split(".").join("");
    else if (s.split(".").length === 2) [intPart, frac] = s.split(".");
    else return null;
  } else {
    intPart = s;
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac) || (intPart === "" && frac === "")) return null;
  const n = Number(`${intPart || "0"}${frac ? `.${frac}` : ""}`);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

// "1.500" / "1.500.000": a first group of 1 to 3 digits and the rest of exactly 3 (at least one separator).
function isGrouped(s: string, mark: string): boolean {
  const parts = s.split(mark);
  return parts.length > 1 && /^\d{1,3}$/.test(parts[0]) && parts.slice(1).every((p) => /^\d{3}$/.test(p));
}

/** Calendar day (YYYY-MM-DD) in a timezone, like the engine's "today" (Bogota unless told otherwise). */
export function todayIn(ms: number = Date.now(), timeZone = "America/Bogota"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
