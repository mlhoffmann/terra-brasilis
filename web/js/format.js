// Formatação em português do Brasil: vírgula decimal, ponto de milhar, mil / mi / bi / tri e R$.
// No contrato de dados a chave de formato "usd" quer dizer "dinheiro"; nesta edição o dinheiro é em reais.
export const LOCALE = "pt-BR";
const NBSP = "\u00a0";

/** Número com d casas e vírgula decimal ("3,5"). */
export const dec = (n, d = 1) => Number(n).toFixed(d).replace(".", ",");

export function compact(n) {
  if (n == null || Number.isNaN(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return dec(n / 1e12, a >= 1e13 ? 1 : 2) + NBSP + "tri";
  if (a >= 1e9) return dec(n / 1e9, a >= 1e11 ? 0 : 1) + NBSP + "bi";
  if (a >= 1e6) return dec(n / 1e6, a >= 1e8 ? 0 : 1) + NBSP + "mi";
  if (a >= 1e3) return dec(n / 1e3, a >= 1e5 ? 0 : 1).replace(/,0$/, "") + NBSP + "mil";
  return String(Math.round(n));
}

export const money = (n) => (n == null ? "–" : "R$" + NBSP + compact(n));
/** Valor inteiro em reais ("R$ 2.307"). O nome vem do mapa original; `reais` é o mesmo. */
export const dollars = (n) => (n == null ? "–" : "R$" + NBSP + Math.round(n).toLocaleString(LOCALE));
export const reais = dollars;
export const int = (n) => (n == null ? "–" : Math.round(n).toLocaleString(LOCALE));
export const pct = (x, d = 1) => (x == null ? "–" : dec(x * 100, d) + "%");

export function yieldValue(y, v) {
  return y.unit === "usd" ? money(v) : compact(v);
}

export function popShort(n) {
  if (n >= 1e7) return Math.round(n / 1e6) + NBSP + "mi";
  if (n >= 1e6) return dec(n / 1e6, 1) + NBSP + "mi";
  return Math.round(n / 1e3) + NBSP + "mil";
}

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
