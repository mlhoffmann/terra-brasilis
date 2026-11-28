// Number formatting for the advisor kit, built on web/js/format.js.
// Formats follow lenses.json / counties.json: int | usd | pct (0..1 fraction) | float | minutes | years | km2 | text,
// plus a few of our own: money (compact R$), signed (signed %), lq (1,23×), mw, count, ratio (4,2×), index (0,789).
import { compact, dollars, int, money, pct, dec } from "../../../format.js";
import { fin } from "./util.js";

export { compact, dollars, int, money, pct };

const NBSP = " ";
/** Up to d decimals, trailing zeros dropped, decimal comma ("1,5", "12"). */
const num = (v, d) => String(+v.toFixed(d)).replace(".", ",");

export const signedPct = (g, d = 1) => (fin(g) ? `${g >= 0 ? "+" : "−"}${dec(Math.abs(g * 100), d)}%` : "–");

// Counts to three significant figures (1,12 mi vs 1,11 mi rather than 1,1 mi twice).
export function count3(n) {
  if (!fin(n)) return "–";
  const a = Math.abs(n);
  const sig = (d, unit) => dec(n / d, a / d >= 100 ? 0 : a / d >= 10 ? 1 : 2) + NBSP + unit;
  if (a >= 1e12) return sig(1e12, "tri");
  if (a >= 1e9) return sig(1e9, "bi");
  if (a >= 1e6) return sig(1e6, "mi");
  if (a >= 1e4) return sig(1e3, "mil");
  return int(n);
}

export const mw = (v) => (fin(v) ? (Math.abs(v) >= 10000 ? `${dec(v / 1000, v >= 1e5 ? 0 : 1)} GW` : `${int(v)} MW`) : "–");

/** Full-ish text for a value in a given format (tables, tooltips). */
export function fmtValue(format, v, unit) {
  if (format === "text") return v == null || v === "" ? "–" : String(v);
  if (!fin(v)) return "–";
  switch (format) {
    case "int": case "count": return Math.abs(v) >= 1e6 ? count3(v) : int(v);
    case "usd": return Math.abs(v) >= 1e6 ? money(v) : dollars(v);
    case "money": return money(v);
    case "pct": return pct(v);
    case "signed": return signedPct(v);
    case "lq": return `${dec(v, 2)}×`;
    case "ratio": return `${dec(v, 1)}×`;
    case "minutes": return `${dec(v, 1)} min`;
    case "years": return `${dec(v, 1)} anos`;
    case "km2": return `${int(v)} km²`;
    case "mw": return mw(v);
    case "index": return dec(v, 3);
    case "float": return Math.abs(v) >= 100 ? int(v) : Math.abs(v) >= 10 ? dec(v, 1) : dec(v, 2);
    default:
      if (unit === "MW") return mw(v);
      return Math.abs(v) >= 1e4 ? count3(v) : Math.abs(v) >= 100 ? int(v) : dec(v, 2);
  }
}

/**
 * Compact text for a table cell, so numbers fit narrow (~60 px) columns: 121 mil, 9,4 mi, +2,1%, 12,3%, 4.210 km².
 * Money goes without the "R$" (it does not fit: the Explorer writes it in the column header instead).
 */
export function fmtCell(format, v, unit) {
  if (format === "text") return v == null || v === "" ? "–" : String(v);
  if (!fin(v)) return "–";
  const a = Math.abs(v);
  switch (format) {
    case "int": case "count": return a >= 1e4 ? count3(v) : int(v);
    case "usd": return a >= 1e4 ? count3(v) : int(v);
    case "money": return count3(v);
    case "km2": return a >= 1e5 ? `${count3(v)} km²` : `${int(v)} km²`;
    case "float": return a >= 1e4 ? count3(v) : fmtValue(format, v, unit);
    default: return fmtValue(format, v, unit);
  }
}

/** Short text for axis ticks and chips. */
export function fmtShort(format, v) {
  if (!fin(v)) return "–";
  switch (format) {
    case "usd": case "money": return money(v);
    case "pct": return `${num(v * 100, Math.abs(v) < 0.1 && v !== 0 ? 1 : 0)}%`;
    case "signed": return `${v > 0 ? "+" : v < 0 ? "−" : ""}${num(Math.abs(v * 100), 1)}%`;
    case "lq": case "ratio": return `${num(v, 1)}×`;
    case "mw": return mw(v);
    case "minutes": case "years": return num(v, 0);
    case "index": return num(v, 3);
    default: return Math.abs(v) >= 1000 ? compact(v) : String(+v.toPrecision(3)).replace(".", ",");
  }
}

// Suffixes the value boxes accept: Portuguese, plus the original short forms (k, m, b, t).
const MULT = {
  "": 1, k: 1e3, mil: 1e3, m: 1e6, mi: 1e6, "milhão": 1e6, milhao: 1e6, "milhões": 1e6, milhoes: 1e6,
  b: 1e9, bi: 1e9, "bilhão": 1e9, bilhao: 1e9, "bilhões": 1e9, bilhoes: 1e9, t: 1e12, tri: 1e12,
};

/**
 * Parse "1,5 mi", "250 mil", "12%", "R$ 80 mil", "-3%", "1.500" (and still "1.5M", "250k", "$80K") into a number in
 * the field's units (pct → fraction). A lone comma is a decimal comma; dots in groups of three are thousands.
 */
export function parseNum(text, format) {
  if (text == null) return null;
  let s = String(text).trim().toLowerCase().replace(/r?\$/g, "").replace(/[\s ]/g, "").replace(/^[−–]/, "-");
  if (!s) return null;
  let isPct = false;
  if (s.endsWith("%")) { isPct = true; s = s.slice(0, -1); }
  const m = /^(-?[\d.,]*\d)([a-zãõ]*)$/.exec(s);
  if (!m || !Object.hasOwn(MULT, m[2])) return null;
  let d = m[1];
  const dots = d.split(".").length - 1, commas = d.split(",").length - 1;
  if (dots && commas) d = d.lastIndexOf(",") > d.lastIndexOf(".") ? d.replaceAll(".", "").replace(",", ".") : d.replaceAll(",", "");
  else if (commas) d = commas === 1 ? d.replace(",", ".") : d.replaceAll(",", "");
  else if (dots && /^-?\d{1,3}(\.\d{3})+$/.test(d)) d = d.replaceAll(".", "");
  if (!/^-?\d*\.?\d+$/.test(d)) return null;
  let v = parseFloat(d) * MULT[m[2]];
  if ((format === "pct" || format === "signed") && (isPct || Math.abs(v) > 1)) v /= 100;
  return v;
}
