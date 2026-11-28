// City View "Citizens" rows: the metro's people as rows of small figures (citizens.json, ACS 1-year).
//
//   citizensHtml(m, data) → HTML      the rows (placeholders for the figure canvases)
//   mountCitizens(host, m, data)       paints the figures and wires the hover / focus read-out
//
// Each row: N figures (workforce 20, ages 10, commute 10 from the file; education and origins 10, rounded here with
// the same largest-remainder method), a caption ("each figure ≈ 72K workers"), a read-out line that a hovered or
// focused figure fills ("1 in 7 workers in San Jose is an engineer, coder or scientist (US: 1 in 14)"), and a thin
// U.S. bar for comparison. A row Census left out is said so, never drawn as zeros.
import { esc, int, pct, dec } from "../../format.js";
import { compact } from "./fmt.js";
import { CATEGORY_COLOR, figureCanvas, loadPainter } from "./figures.js";

const ROWS = [
  { id: "workforce", title: "Trabalho", sub: "por ocupação", noun: ["trabalhador", "trabalhadores"], n: null },
  { id: "age", title: "Gerações", sub: "por idade", noun: ["morador", "moradores"], n: null },
  { id: "commute", title: "Deslocamento", sub: "como os trabalhadores vão ao trabalho", noun: ["trabalhador", "trabalhadores"], n: null },
  { id: "education", title: "Instrução", sub: "adultos de 25 anos ou mais", noun: ["adulto", "adultos de 25+"], n: 10 },
  { id: "nativity", title: "Origens", sub: "onde os moradores nasceram", noun: ["morador", "moradores"], n: 10 },
];

// [singular verb phrase, plural verb phrase] per category, for "1 em cada 7 trabalhadores de X é …" / "7 em cada 10 … são …".
const PHRASE = {
  workforce: {
    executive: ["é dirigente ou gerente", "são dirigentes ou gerentes"],
    engineer: ["é engenheiro, programador ou cientista", "são engenheiros, programadores ou cientistas"],
    scholar: ["é professor, advogado, artista ou profissional de mídia", "são professores, advogados, artistas ou profissionais de mídia"],
    healer: ["trabalha na saúde", "trabalham na saúde"],
    service: ["trabalha em alimentação, limpeza, cuidados ou segurança", "trabalham em alimentação, limpeza, cuidados ou segurança"],
    clerk: ["trabalha em vendas ou escritório", "trabalham em vendas ou escritório"],
    farmer: ["trabalha na lavoura, na pesca ou na floresta", "trabalham na lavoura, na pesca ou na floresta"],
    builder: ["constrói, instala ou conserta", "constroem, instalam ou consertam"],
    maker: ["trabalha em fábrica, transporte ou armazém", "trabalham em fábricas, transporte ou armazéns"],
  },
  age: {
    child: ["é criança ou adolescente (menos de 18)", "são crianças ou adolescentes (menos de 18)"],
    young: ["é jovem adulto (18–34)", "são jovens adultos (18–34)"],
    midlife: ["tem de 35 a 64 anos", "têm de 35 a 64 anos"],
    elder: ["tem 65 anos ou mais", "têm 65 anos ou mais"],
  },
  commute: {
    drove_alone: ["vai ao trabalho de carro, sozinho", "vão ao trabalho de carro, sozinhos"],
    carpool: ["vai ao trabalho de carona", "vão ao trabalho de carona"],
    transit: ["vai ao trabalho de transporte público", "vão ao trabalho de transporte público"],
    walk: ["vai ao trabalho a pé", "vão ao trabalho a pé"],
    other: ["vai ao trabalho de bicicleta, táxi, moto ou outro meio", "vão ao trabalho de bicicleta, táxi, moto ou outro meio"],
    home: ["trabalha em casa", "trabalham em casa"],
  },
  education: {
    less_than_hs: ["não concluiu o ensino médio", "não concluíram o ensino médio"],
    high_school: ["concluiu o ensino médio, sem faculdade", "concluíram o ensino médio, sem faculdade"],
    some_college: ["tem superior incompleto ou curso técnico", "têm superior incompleto ou curso técnico"],
    bachelors: ["tem ensino superior completo (sem pós-graduação)", "têm ensino superior completo (sem pós-graduação)"],
    graduate: ["tem mestrado, doutorado ou especialização", "têm mestrado, doutorado ou especialização"],
  },
  nativity: {
    born_in_state: ["nasceu no estado em que mora", "nasceram no estado em que moram"],
    other_state: ["nasceu em outro estado", "nasceram em outro estado"],
    native_abroad: ["nasceu brasileiro no exterior", "nasceram brasileiros no exterior"],
    foreign_born: ["nasceu em outro país", "nasceram em outro país"],
  },
};

// Short legend labels (the file's labels are long).
const SHORT = {
  workforce: { executive: "Dirigentes", engineer: "Engenheiros", scholar: "Ensino e artes", healer: "Saúde", service: "Serviços",
    clerk: "Vendas e escritório", farmer: "Campo", builder: "Construtores", maker: "Fábrica e transporte" },
  age: { child: "Menos de 18", young: "18–34", midlife: "35–64", elder: "65+" },
  commute: { drove_alone: "Carro, sozinho", carpool: "Carona", transit: "Transporte público", walk: "A pé", other: "Bicicleta e outros", home: "Em casa" },
  education: { less_than_hs: "Sem ensino médio", high_school: "Ensino médio", some_college: "Superior incompleto", bachelors: "Superior", graduate: "Pós-graduação" },
  nativity: { born_in_state: "Este estado", other_state: "Outro estado", native_abroad: "Brasileiro no exterior", foreign_born: "Outro país" },
};

/** Largest-remainder rounding of counts into n figures (the pipeline's method, for rows without figures). */
export function largestRemainder(counts, keys, n) {
  const tot = keys.reduce((a, k) => a + (counts[k] || 0), 0);
  if (!(tot > 0)) return null;
  const raw = keys.map((k) => ((counts[k] || 0) / tot) * n);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((a, v) => a + v, 0);
  const order = raw.map((v, j) => [v - Math.floor(v), j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < left; k++) out[order[k][1]]++;
  return Object.fromEntries(keys.map((k, j) => [k, out[j]]));
}

/** "1 em cada 7", "3 em cada 10", "menos de 1 em cada 1.000". */
export function oneIn(share) {
  if (share == null || !Number.isFinite(share)) return null;
  if (share <= 0) return { text: "nenhum", plural: false };
  if (share < 0.001) return { text: "menos de 1 em cada 1.000", plural: false };
  if (share >= 0.3) {
    const k = Math.round(share * 10);
    return k >= 10 ? { text: "quase todos", plural: true, all: true } : { text: `${k} em cada 10`, plural: k !== 1 };
  }
  const n = Math.round(1 / share);
  return { text: `1 em cada ${int(n)}`, plural: false };
}

function sentence(rowId, key, share, natShare, cityName, noun) {
  const a = oneIn(share);
  if (!a) return "";
  const ph = PHRASE[rowId]?.[key] || ["está neste grupo", "estão neste grupo"];
  const us = oneIn(natShare);
  const lead = a.text.charAt(0).toUpperCase() + a.text.slice(1);
  // "Quase todos os moradores de X …", "Nenhum morador de X …", "1 em cada 7 moradores de X …"
  const who = a.all ? `os ${noun[1]}` : share <= 0 ? noun[0] : noun[1];
  return `${lead} ${who} de ${cityName} ${a.plural ? ph[1] : ph[0]}${us ? ` (BR: ${us.text})` : ""}`;
}

function rowModel(rowDef, row, nat, groups, figuresN) {
  const keys = (groups[rowDef.id] || []).map((g) => g.key);
  const n = figuresN[rowDef.id] ?? rowDef.n ?? 10;
  const figs = row.figures || largestRemainder(row.counts || {}, keys, n);
  const natFigs = nat?.figures || (nat ? largestRemainder(nat.counts || {}, keys, n) : null);
  return { keys, n, figs, natFigs };
}

// Specialists by row/key from the file (ratios from unrounded shares).
function specMap(city) {
  const m = new Map();
  for (const s of city?.specialists || []) m.set(`${s.row}|${s.key}`, s);
  return m;
}

/** The Citizens rows. data = citizens.json (or null / undefined while loading). */
export function citizensHtml(m, data) {
  const c = m.city;
  // No citizens.json (this edition): nothing here; the section is then a plain "População" section (screen.js).
  if (data === undefined || !data || !data.cities) return "";
  const row0 = data.cities[c.id];
  if (!row0) {
    return `<p class="muted cv-note">Não há tabelas de cidadãos para ${esc(c.name)}${data.vintage ? ` em ${esc(data.vintage)}` : ""}, por isso não há figuras aqui.</p>`;
  }
  const nat = data.national || {};
  const groups = data.groups || {};
  const specs = specMap(row0);
  const label = Object.fromEntries(Object.entries(groups).map(([r, gs]) => [r, Object.fromEntries(gs.map((g) => [g.key, g.label]))]));

  // Headline: median age, degrees, foreign-born, and the "great person" call-out (the strongest specialist).
  const med = row0.age?.median, usMed = nat.age?.median;
  const ba = row0.education?.bachelors_plus, usBa = nat.education?.bachelors_plus;
  const fb = row0.nativity?.foreign_born ?? row0.nativity?.shares?.foreign_born;
  const usFb = nat.nativity?.foreign_born ?? nat.nativity?.shares?.foreign_born;
  const chip = (v, us, fmt, lbl, tip) => (v == null ? "" : `<div class="cv-cz-chip" title="${esc(tip)}"><b>${fmt(v)}</b><span>${esc(lbl)}</span>${us != null ? `<small>BR ${fmt(us)}</small>` : ""}</div>`);
  const top = (row0.specialists || []).find((s) => s.ratio >= (data.rule?.specialist_high ?? 1.5));
  const topRow = ROWS.find((r) => r.id === top?.row);
  const great = top && topRow ? `<div class="cv-great" style="--fc:${esc(CATEGORY_COLOR[top.row]?.[top.key] || "#c9a45c")}">
      <span class="cv-great-fig" data-great="${esc(top.row)}|${esc(top.key)}" aria-hidden="true"></span>
      <div><small>Cidadãos de destaque</small><b>${esc(label[top.row]?.[top.key] || top.key)}</b>
      <span>${pct(top.share, 1)} dos ${esc(topRow.noun[1])} daqui, ${pct(top.national, 1)} no país: ${dec(top.ratio, 1)}× a parcela nacional.</span></div></div>` : "";

  const rows = ROWS.map((rd) => {
    const row = row0[rd.id];
    const head = `<div class="cv-cz-h"><b>${esc(rd.title)}</b><span>${esc(rd.sub)}</span></div>`;
    if (!row) {
      return `<div class="cv-cz-row missing" data-row="${rd.id}">${head}
        <p class="muted cv-note">Esta tabela não foi publicada para ${esc(c.name)}${data.vintage ? ` em ${esc(data.vintage)}` : ""}, por isso a linha fica de fora.</p></div>`;
    }
    const { keys, n, figs, natFigs } = rowModel(rd, row, nat[rd.id], groups, data.figures || {});
    if (!figs) return `<div class="cv-cz-row missing" data-row="${rd.id}">${head}<p class="muted cv-note">Sem contagens para esta linha.</p></div>`;
    const per = row.total / n;
    const cells = [];
    for (const k of keys) {
      for (let j = 0; j < (figs[k] || 0); j++) {
        const sp = specs.get(`${rd.id}|${k}`);
        const mark = sp ? (sp.ratio >= 1 ? "up" : "down") : "";
        // One tab stop per category (its first figure), not one per figure.
        cells.push(`<span class="cv-fig${mark ? ` ${mark}` : ""}" tabindex="${j ? -1 : 0}" role="img" data-k="${esc(k)}" aria-label="${esc(label[rd.id]?.[k] || k)}"></span>`);
      }
    }
    // Legend: every category, with its share, the U.S. share and a chevron for specialists. Categories that
    // round to no figure are still listed (greyed), so nothing silently disappears.
    const legend = keys.map((k) => {
      const sh = row.shares?.[k], us = nat[rd.id]?.shares?.[k];
      const sp = specs.get(`${rd.id}|${k}`);
      const chev = sp ? `<em class="${sp.ratio >= 1 ? "up" : "down"}" title="${dec(sp.ratio, 1)}× a parcela nacional">${sp.ratio >= 1 ? "▲" : "▼"}</em>` : "";
      return `<span class="cv-cz-k${figs[k] ? "" : " zero"}" data-k="${esc(k)}" title="${esc(label[rd.id]?.[k] || k)}: ${sh != null ? pct(sh, 1) : "–"}${us != null ? ` (BR ${pct(us, 1)})` : ""}${figs[k] ? "" : ". Arredonda para nenhuma figura."}"><i style="background:${esc(CATEGORY_COLOR[rd.id]?.[k] || "#888")}"></i>${esc(SHORT[rd.id]?.[k] || k)} <small>${sh != null ? pct(sh, 0) : "–"}</small>${chev}</span>`;
    }).join("");
    // U.S. comparison bar (shares), aligned with the figures' order.
    const usBar = nat[rd.id]?.shares ? `<div class="cv-cz-us" title="Composição do Brasil, na mesma ordem"><span>BR</span><div>${keys.map((k) => {
      const s = nat[rd.id].shares[k] || 0;
      return s > 0 ? `<i style="flex:${s};background:${esc(CATEGORY_COLOR[rd.id]?.[k] || "#888")}" title="${esc(SHORT[rd.id]?.[k] || k)}: ${pct(s, 1)} no Brasil"></i>` : "";
    }).join("")}</div></div>` : "";
    const cap = `Cada figura ≈ ${compact(per)} ${rd.noun[1]} · ${compact(row.total)} no total${rd.n && !row.figures ? " · arredondado aqui" : ""}`;
    const extra = rd.id === "age" && med != null ? ` · idade mediana ${dec(med, 1)}${usMed != null ? ` (BR ${dec(usMed, 1)})` : ""}` : "";
    return `<div class="cv-cz-row" data-row="${rd.id}" style="--n:${n}">${head}
      <div class="cv-figs" role="group" aria-label="${esc(rd.title)}: ${keys.filter((k) => figs[k]).map((k) => `${figs[k]} de ${n} ${SHORT[rd.id]?.[k] || k}`).join(", ")}">${cells.join("")}</div>
      ${usBar}
      <div class="cv-cz-out" aria-live="polite" data-default="${esc(cap + extra)}">${esc(cap + extra)}</div>
      <div class="cv-cz-legend">${legend}</div>
    </div>`;
  }).join("");

  const unreliable = row0.reliable === false
    ? `<p class="cv-warn">Cidade pequena: as margens de erro da pesquisa são grandes aqui, então leia estas figuras como aproximadas.</p>` : "";
  return `
    <div class="cv-cz-top">
      ${chip(med, usMed, (v) => dec(v, 1), "idade mediana", "Idade mediana")}
      ${chip(ba, usBa, (v) => pct(v, 0), "têm ensino superior", "Adultos de 25 anos ou mais com ensino superior completo")}
      ${chip(fb, usFb, (v) => pct(v, 0), "nascidos no exterior", "Moradores nascidos em outro país")}
    </div>
    ${great}
    ${unreliable}
    <div class="cv-cz${row0.reliable === false ? " unreliable" : ""}">${rows}</div>
    <p class="cv-note">${data.vintage ? `${esc(data.vintage)}. ` : ""}As figuras são arredondadas (maiores restos) para que cada linha feche; passe o mouse ou toque em uma figura para ver a parcela. ▲▼ = pelo menos 1,5× ou no máximo 0,67× a parcela nacional. O deslocamento conta trabalhadores, não todos os moradores.</p>`;
}

/** Paint the figure canvases and wire the read-outs. */
export function mountCitizens(host, m, data) {
  if (!host || !data?.cities?.[m.city.id]) return;
  const row0 = data.cities[m.city.id];
  const nat = data.national || {};
  const dpr = Math.min(3, Math.max(1, Math.round((devicePixelRatio || 1) * 2) / 2));
  const paintAll = () => {
    host.querySelectorAll(".cv-cz-row[data-row]").forEach((rowEl) => {
      const rid = rowEl.dataset.row;
      rowEl.querySelectorAll(".cv-fig").forEach((el) => {
        const src = figureCanvas(rid, el.dataset.k, 36, dpr);
        const cv = document.createElement("canvas");
        cv.width = src.width;
        cv.height = src.height;
        cv.getContext("2d").drawImage(src, 0, 0);
        el.replaceChildren(cv);
      });
    });
    const g = host.querySelector("[data-great]");
    if (g) {
      const [rid, k] = g.dataset.great.split("|");
      const src = figureCanvas(rid, k, 36, dpr);
      const cv = document.createElement("canvas");
      cv.width = src.width;
      cv.height = src.height;
      cv.getContext("2d").drawImage(src, 0, 0);
      g.replaceChildren(cv);
    }
  };
  paintAll();
  // Once the citizen painter (render/art/people.js) loads, repaint the figures.
  loadPainter().then(() => { if (host.isConnected) paintAll(); });

  host.querySelectorAll(".cv-cz-row[data-row]").forEach((rowEl) => {
    const rid = rowEl.dataset.row;
    const rd = ROWS.find((r) => r.id === rid);
    const row = row0[rid];
    const out = rowEl.querySelector(".cv-cz-out");
    if (!row || !out) return;
    const show = (k) => {
      rowEl.querySelectorAll("[data-k]").forEach((el) => el.classList.toggle("lit", el.dataset.k === k));
      rowEl.classList.toggle("focus", !!k);
      if (!k) {
        out.textContent = out.dataset.default;
        out.classList.remove("on");
        return;
      }
      const sh = row.shares?.[k], us = nat[rid]?.shares?.[k];
      out.innerHTML = `${esc(sentence(rid, k, sh, us, m.city.name, rd.noun))}<small>${sh != null ? pct(sh, 1) : "–"} aqui${us != null ? ` · ${pct(us, 1)} no Brasil` : ""}${row.counts?.[k] != null ? ` · ≈${compact(row.counts[k])} pessoas` : ""}</small>`;
      out.classList.add("on");
    };
    let pinned = null;
    rowEl.addEventListener("pointerover", (e) => {
      const el = e.target.closest("[data-k]");
      if (el && rowEl.contains(el)) show(el.dataset.k);
    });
    rowEl.addEventListener("pointerleave", () => show(pinned));
    rowEl.addEventListener("focusin", (e) => {
      const el = e.target.closest("[data-k]");
      if (el) show(el.dataset.k);
    });
    rowEl.addEventListener("focusout", () => show(pinned));
    // A tap pins the category (phones have no hover); another tap on it lets go.
    rowEl.addEventListener("click", (e) => {
      const el = e.target.closest("[data-k]");
      if (!el) return;
      pinned = pinned === el.dataset.k ? null : el.dataset.k;
      show(pinned);
    });
  });
}
