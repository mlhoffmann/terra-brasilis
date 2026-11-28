// Prosperity advisor: income per person against GDP per person, the IDHM, and sewer and water networks.
import { esc, fin, colorScale, RAMPS } from "../core/util.js";
import { compact, money, dollars, pct, int, dec } from "../../../format.js";
import { barList, histogram, rampLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, mapPicker, sourcesHtml, topBy, frameBtn } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";

const NOUN = { counties: "municípios", metros: "cidades", states: "estados" };
const LEVELS = [{ value: "counties", label: "Municípios" }, { value: "metros", label: "Cidades" }, { value: "states", label: "Estados" }];
const idx = (v) => (fin(v) ? dec(v, 3) : "–");
const times = (v) => (fin(v) ? `${dec(v, 1)}×` : "–");

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const n = data.nat;
  const { counties } = data.levels;
  const levelOpts = LEVELS.filter((o) => o.value !== "counties" || counties);
  // City and state rows carry these measures on the cities.json / states.json object; município rows in row.v.
  const obj = (r) => (r.level === "metros" ? r.ref : r.level === "states" ? app.data.states?.[r.ref] : null);
  const M = {
    income: { label: "Renda per capita", get: (r) => (r.level === "counties" ? r.v.income : r.v.median_income), fmt: dollars, nat: n.median_income },
    gdp_pc: { label: "PIB per capita", get: (r) => r.v.gdp_pc, fmt: money, nat: fin(n.gdp) && n.population > 0 ? n.gdp / n.population : null },
    idhm: { label: "IDHM", get: (r) => (r.level === "counties" ? r.v.idhm : obj(r)?.idhm), fmt: idx, nat: n.idhm },
    sewer: { label: "Esgoto por rede", get: (r) => (r.level === "counties" ? r.v.sewer : obj(r)?.sewer), fmt: (v) => pct(v), nat: n.sewer },
    water: { label: "Água por rede", get: (r) => (r.level === "counties" ? r.v.water : obj(r)?.water_supply), fmt: (v) => pct(v), nat: n.water_supply },
  };
  const val = (r, k) => { const v = M[k].get(r); return fin(v) ? v : null; };

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Renda per capita", value: dollars(n.median_income), sub: "por mês · Censo 2022" },
    { label: "IDHM", value: idx(n.idhm), sub: "Brasil, 2010" },
    { label: "Esgoto por rede", value: pct(n.sewer), sub: "dos moradores" },
  ]));

  // --- the map ----------------------------------------------------------------------------------------------------
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const lensOpt = (value, label, id) => (app.lensById?.get(id) ? [{ value, label, lens: () => id }] : []);
  const picker = mapPicker(ctx, mapRow, {
    value: app.lensById?.get("income") ? "income" : "terrain", label: "Mapa",
    options: [
      ...lensOpt("income", "Renda", "income"), ...lensOpt("gdp_pc", "PIB per capita", "gdp_pc"), ...lensOpt("idhm", "IDHM", "idhm"),
      ...lensOpt("sewer", "Esgoto", "sewer"), ...lensOpt("water", "Água", "water"),
      { value: "terrain", label: "Terreno", lens: () => null },
    ],
  });
  const mapBtn = (parent, value, label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "adv-mini";
    b.textContent = label;
    b.addEventListener("click", () => picker.set(typeof value === "function" ? value() : value));
    parent.appendChild(b);
    return b;
  };

  // --- income vs GDP per person ---------------------------------------------------------------------------------
  const aBody = section(el, { title: "Renda e PIB per capita", note: "Renda domiciliar per capita (R$ por mês, Censo 2022) contra PIB per capita (R$ por ano, 2023). O PIB conta onde se produz, não onde se mora: lugares com refinaria, mina, usina ou porto ficam bem acima das linhas tracejadas, que marcam um PIB per capita de 2, 5 e 10 vezes a renda anual. Arraste um retângulo para selecionar lugares; passe o mouse no mapa para achar um aqui." });
  const aCtl = document.createElement("div");
  aCtl.className = "adv-row";
  aBody.appendChild(aCtl);
  let level = counties ? "counties" : "metros";
  segmented(aCtl, { label: "Lugares", value: level, options: levelOpts, onChange: (v) => { level = v; drawGap(); } });
  mapBtn(aCtl, "income", "Renda no mapa");
  mapBtn(aCtl, "gdp_pc", "PIB per capita no mapa");
  const gapDomain = [1, 8];
  const gapColor = colorScale({ type: "seq", domain: gapDomain, ramp: RAMPS.heat });
  const lv = () => data.levels[level];
  const gapOf = (r) => { const i = val(r, "income"), g = val(r, "gdp_pc"); return fin(i) && fin(g) && i > 0 ? g / (i * 12) : null; };
  const scatter = createScatter(aBody, {
    height: 310, points: [],
    x: { label: "Renda per capita (R$ por mês)", fmt: dollars, log: true },
    y: { label: "PIB per capita (R$ por ano)", fmt: compact, log: true }, // no "R$" on the ticks: they would run into the axis title
    size: { label: "População", fmt: compact, max: 14, min: 1.4 },
    refLines: [{ k: 24, label: "2×" }, { k: 60, label: "5×" }, { k: 120, label: "10×" }],
    color: (c) => gapColor(c), colorLabel: "PIB ÷ renda anual", colorFmt: times,
    ariaLabel: "Dispersão: PIB per capita contra renda per capita",
    onHover: (p) => { link.hover(p ? rowsHighlight(lv(), [p.row]) : null); gapTable.setHot(p ? p.key : null, false); },
    onClick: (p) => lv().focus(p.row),
    onBrush: (set) => {
      const sel = set ? lv().rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(lv(), sel, { dim: true }) : null, { frame: sel.length > 1 });
      gapTable.setSelected(set);
      selInfo.innerHTML = sel.length ? `<b>${int(sel.length)}</b> ${NOUN[level]} · ${compact(sel.reduce((a, r) => a + (r.v.population || 0), 0))} pessoas ${frameBtn()}<button type="button" class="adv-mini" data-clear>Limpar</button>` : "";
    },
  });
  aBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.heat, domain: gapDomain, fmt: (v) => `${v}×`, label: "PIB per capita ÷ renda anual per capita" }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  aBody.appendChild(selInfo);
  const clearSel = () => { scatter.setSelected(null); gapTable.setSelected(null); link.base(null); selInfo.innerHTML = ""; };
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) clearSel(); });
  aBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Onde o PIB mais se afasta da renda</h4>`);
  const gapTable = createTable(aBody, {
    caption: "PIB per capita e renda per capita", rank: true, maxHeight: 260, rows: [], search: "Buscar lugares",
    columns: [
      { key: "name", label: "Lugar", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)}${r.level === "states" ? "" : ` <span class="sub">${esc(r.sub)}</span>`}` },
      { key: "inc", label: "Renda", value: (r) => val(r, "income"), text: (r) => dollars(val(r, "income")), title: "Renda domiciliar per capita, R$ por mês" },
      { key: "gdp", label: "PIB p.c.", value: (r) => val(r, "gdp_pc"), text: (r) => money(val(r, "gdp_pc")), title: "PIB per capita, R$ por ano" },
      { key: "gap", label: "Razão", value: gapOf, html: (r) => `<span class="dot" style="background:${gapColor(gapOf(r))}"></span>${times(gapOf(r))}`, title: "PIB per capita ÷ renda anual per capita" },
    ],
    sort: { key: "gap", dir: "desc" },
    onHover: (r) => { link.hover(r ? rowsHighlight(lv(), [r]) : null); scatter.setHot(r ? r.key : null); },
    onClick: (r) => lv().focus(r),
  });
  ctx.cleanup(() => gapTable.destroy());
  function drawGap() {
    clearSel();
    const rows = lv().rows.filter((r) => fin(gapOf(r)));
    scatter.update({
      points: rows.map((r) => ({ key: r.key, x: val(r, "income"), y: val(r, "gdp_pc"), s: r.v.population, c: gapOf(r), label: r.name, sub: r.sub, row: r })),
      labels: topBy(rows, (r) => r.v.population, { n: 6 }).map((x) => x.r.key),
    });
    gapTable.setRows(rows);
  }
  drawGap();

  // Best and worst places of one measure, at the chosen level. Returns a redraw function.
  function leaders(host, { key, level: getLevel, n: count = 8, hi = "Maiores", lo = "Menores", color = null }) {
    return () => {
      host.innerHTML = "";
      const l = data.levels[getLevel()], m = M[key];
      const high = topBy(l.rows, (r) => val(r, key), { n: count });
      const low = topBy(l.rows, (r) => val(r, key), { n: count, asc: true });
      const max = Math.max(1e-9, ...high.map((x) => x.v));
      const mk = (list) => list.map((x) => ({
        key: x.r.key, label: x.r.name, sub: l.id === "states" ? "" : x.r.sub, value: x.v, text: m.fmt(x.v), color,
        tone: fin(m.nat) ? (x.v > m.nat * 1.03 ? "good" : x.v < m.nat * 0.97 ? "bad" : null) : null, row: x.r,
      }));
      const o = { max, onHover: (r) => link.hover(r ? rowsHighlight(l, [r.row]) : null), onClick: (r) => l.focus(r.row) };
      host.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${esc(hi)}</h4>`);
      barList(host, { ...o, rows: mk(high), ariaLabel: `${m.label}: ${hi.toLowerCase()}` });
      host.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${esc(lo)}</h4>`);
      barList(host, { ...o, rows: mk(low), ariaLabel: `${m.label}: ${lo.toLowerCase()}` });
    };
  }

  // --- income ---------------------------------------------------------------------------------------------------
  const rBody = section(el, { title: "Renda per capita", note: `Rendimento domiciliar per capita médio, em reais por mês (Censo 2022). No Brasil: ${dollars(n.median_income)}. Verde está acima da média nacional; vermelho, abaixo.` });
  let rLevel = "states";
  const rHost = document.createElement("div");
  const drawR = leaders(rHost, { key: "income", level: () => rLevel, hi: "Maiores rendas", lo: "Menores rendas" });
  segmented(rBody, { label: "Áreas", value: rLevel, options: [...levelOpts].reverse(), onChange: (v) => { rLevel = v; drawR(); } });
  rBody.appendChild(rHost);
  drawR();

  // --- IDHM -----------------------------------------------------------------------------------------------------
  const lensIdhm = app.lensById?.get("idhm");
  const hBody = section(el, { title: "IDHM", kicker: "Atlas do Desenvolvimento Humano · 2010", note: `Índice de Desenvolvimento Humano Municipal, de 0 a 1: junta longevidade, educação e renda. ${esc(lensIdhm?.note || "O IDHM municipal mais recente é o de 2010.")}` });
  const hCtl = document.createElement("div");
  hCtl.className = "adv-row";
  hBody.appendChild(hCtl);
  let hLevel = "states";
  const hHost = document.createElement("div");
  const drawH = leaders(hHost, { key: "idhm", level: () => hLevel, hi: "Mais altos", lo: "Mais baixos" });
  let idhmHist = null;
  if (counties) {
    const hh = document.createElement("div");
    hBody.insertBefore(hh, hCtl);
    const hColor = colorScale({ type: "seq", domain: lensIdhm?.domain || [0.48, 0.77], ramp: lensIdhm?.ramp || RAMPS.seq });
    idhmHist = histogram(hh, {
      values: counties.rows.map((r) => ({ key: r.key, v: r.v.idhm, w: r.v.population })), bins: 30, domain: [0.4, 0.9], height: 120,
      fmt: (v) => dec(v, 1), unitLabel: "municípios", label: "Histograma do IDHM dos municípios",
      colorOf: (v) => hColor(v),
      markers: fin(n.idhm) ? [{ v: n.idhm, label: `Brasil ${idx(n.idhm)}` }] : [],
      onHover: (bin) => link.hover(bin ? rowsHighlight(counties, bin.keys.map((k) => counties.byKey.get(k)), { dim: true }) : null),
    });
    hh.insertAdjacentHTML("beforeend", `<p class="adv-note">Municípios por faixa de IDHM. Passe o mouse sobre uma barra para contorná-los no mapa.</p>`);
  }
  segmented(hCtl, { label: "Áreas", value: hLevel, options: [...levelOpts].reverse(), onChange: (v) => { hLevel = v; drawH(); } });
  mapBtn(hCtl, "idhm", "IDHM no mapa");
  hBody.appendChild(hHost);
  drawH();

  // --- sewer and water ------------------------------------------------------------------------------------------
  const sBody = section(el, { title: "Esgoto e água por rede", kicker: "Serviços básicos · Censo 2022", note: `Parcela dos moradores em domicílios ligados à rede de esgoto e à rede geral de água. No Brasil: esgoto ${pct(n.sewer)}, água ${pct(n.water_supply)}. Fossa, poço e carro-pipa não contam como rede.` });
  const sCtl = document.createElement("div");
  sCtl.className = "adv-row";
  sBody.appendChild(sCtl);
  let sKey = "sewer", sLevel = "states";
  const sHost = document.createElement("div");
  const SERVICE_COLOR = { sewer: "#c84f7c", water: "#a8a033" };
  const drawS = () => leaders(sHost, { key: sKey, level: () => sLevel, hi: "Melhor cobertura", lo: "Pior cobertura", color: SERVICE_COLOR[sKey] })();
  segmented(sCtl, { label: "Serviço", value: sKey, options: [{ value: "sewer", label: "Esgoto" }, { value: "water", label: "Água" }], onChange: (v) => { sKey = v; drawS(); sLens.textContent = `${M[sKey].label} no mapa`; } });
  segmented(sCtl, { label: "Áreas", value: sLevel, options: [...levelOpts].reverse(), onChange: (v) => { sLevel = v; drawS(); } });
  const sLens = mapBtn(sCtl, () => sKey, `${M[sKey].label} no mapa`);
  sBody.appendChild(sHost);
  drawS();
  let svcTable = null;
  if (counties) {
    sBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Todos os municípios</h4>`);
    svcTable = createTable(sBody, {
      caption: "Esgoto e água por rede nos municípios", rank: true, maxHeight: 240, rows: counties.rows.filter((r) => fin(r.v.sewer)), search: "Buscar municípios",
      columns: [
        { key: "name", label: "Município", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
        { key: "population", label: "Pessoas", value: (r) => r.v.population, text: (r) => compact(r.v.population) },
        { key: "sewer", label: "Esgoto", value: (r) => r.v.sewer, text: (r) => pct(r.v.sewer), bar: { max: 1, color: "rgba(200,79,124,.4)" } },
        { key: "water", label: "Água", value: (r) => r.v.water, text: (r) => pct(r.v.water), bar: { max: 1, color: "rgba(168,160,51,.4)" } },
        { key: "income", label: "Renda", value: (r) => r.v.income, text: (r) => dollars(r.v.income), hideBelow: 400 },
      ],
      sort: { key: "sewer", dir: "asc" },
      onHover: (r) => link.hover(r ? rowsHighlight(counties, [r]) : null),
      onClick: (r) => counties.focus(r),
    });
    ctx.cleanup(() => svcTable.destroy());
  }

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["censo_2022", "pib_municipios", "atlas_idhm", "ibge_regioes"], [
    "A renda é a média do rendimento domiciliar per capita em reais por mês (Censo 2022): não é mediana nem renda por domicílio, e poucos rendimentos muito altos puxam a média para cima.",
    "O PIB per capita divide o PIB de 2023 (IBGE, PIB dos Municípios) pela população do Censo 2022. PIB não é renda de quem mora no lugar: inclui lucros, impostos e a produção de empresas de fora.",
    "O IDHM é de 2010; o calculado com o Censo 2022 ainda não foi publicado. Alguns municípios não têm valor.",
    "Os valores de cidades e estados para renda, IDHM, esgoto e água são médias dos municípios ponderadas pela população.",
    "Esgoto e água medem a ligação do domicílio à rede, não a qualidade do serviço nem se o esgoto coletado é tratado.",
    ...(data.countiesOffMap ? [`${int(data.countiesOffMap)} dos menores municípios são menores que um hexágono; selecioná-los não contorna nada no mapa.`] : []),
  ]));

  return {
    onMapHover(h) {
      const l = lv();
      const r = h.cell >= 0 ? l.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      gapTable.setHot(r ? r.key : null);
      if (counties) {
        const c = h.cell >= 0 ? counties.rowAtCell(h.cell) : null;
        idhmHist?.setHot(c ? idhmHist.binOf(c.v.idhm)?.i ?? null : null);
        svcTable?.setHot(c ? c.key : null, false);
      }
    },
    onEscape() {
      if (scatter.selected) { clearSel(); return true; }
      return false;
    },
  };
}
