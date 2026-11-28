// Economy advisor: GDP by industry, metro GDP on the map, leaders, specialisation and growth vs output.
import { esc, fin, ratio, colorScale, robustDomain, RAMPS } from "../core/util.js";
import { money, dollars, pct, int, signedPct, count3, fmtShort, fmtValue } from "../core/fmt.js";
import { barList, rampLegend, sizeLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, selectBox, sourcesHtml, frameBtn } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";
import { icon } from "../../../ui/icon.js";
import { hasIcon } from "../../../icons.js";

export const METRO_MIN = 250000;
const short = (s) => String(s || "").replace(/\s*\(.*\)\s*$/, "");
// The five GDP sectors (PIB dos Municípios): a short name, an icon and the CEMPRE activity that stands for each.
const GDP_SHORT = { government: "Setor público", taxes: "Impostos sobre produtos" };
const GDP_ICON = { industry: "manufacturing", services: "retail", government: "public_admin", taxes: "finance" };
const GDP_JOB = { agriculture: "agriculture", industry: "manufacturing", government: "public_admin" };
const gdpShort = (nation, k) => GDP_SHORT[k] || short(nation.gdp_industries?.[k] || k);
const indIcon = (k) => (hasIcon(`i-${GDP_ICON[k] || k}`) ? icon(`i-${GDP_ICON[k] || k}`, "•", { size: 14 }) : "");
const lqText = (v) => (fin(v) ? fmtValue("lq", v) : "–");

export function mount(ctx) {
  const { app, data, el, link, params } = ctx;
  const nation = app.data.nation;
  const n = nation.nation || {};
  const metros = data.levels.metros;
  const rows = metros.rows;
  const gdpInd = n.gdp_by_industry || {};
  const jobInd = Object.keys(nation.industries || {});

  // --- headline -------------------------------------------------------------------------------------------------
  const topInd = Object.entries(gdpInd).filter(([, v]) => fin(v)).sort((a, b) => b[1] - a[1])[0];
  el.insertAdjacentHTML("beforeend", tiles([
    { label: `PIB ${n.gdp_year || ""}`, value: money(n.gdp), sub: "a preços correntes" },
    { label: "Per capita", value: money(ratio(n.gdp, n.population)), sub: "PIB ÷ habitantes" },
    { label: "Maior setor", value: topInd ? gdpShort(nation, topInd[0]) : "–", sub: topInd ? `${pct(topInd[1] / n.gdp)} do PIB` : "" },
  ]));

  // --- GDP by industry ------------------------------------------------------------------------------------------
  const stRows = data.levels.states.rows;
  const indBody = section(el, { title: "PIB por setor", kicker: "Brasil", note: `Valor adicionado de cada setor, contado onde a produção acontece, mais os impostos sobre produtos. Passe o mouse sobre um setor para acender os estados onde ele pesa mais na economia; clique na agropecuária, na indústria ou no setor público para ver as cidades especializadas nessas atividades.${nation.notes?.gdp_by_industry ? ` ${esc(nation.notes.gdp_by_industry)}` : ""}` });
  const indRows = Object.entries(gdpInd).filter(([, v]) => fin(v)).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
    key: k, label: gdpShort(nation, k), full: nation.gdp_industries?.[k], value: v, text: money(v), sub: pct(v / n.gdp), icon: indIcon(k),
  }));
  const states = app.data.states || [];
  const indBars = barList(indBody, {
    rows: indRows, ariaLabel: "PIB por setor",
    onHover: (r) => {
      if (!r) return link.hover(null);
      const top = states.map((s, i) => ({ i, v: ratio(s.gdp_by_industry?.[r.key], s.gdp) })).filter((x) => fin(x.v)).sort((a, b) => b.v - a.v).slice(0, 8);
      link.hover({ states: new Set(top.map((x) => x.i)), dimOthers: true });
    },
    onClick: (r) => { if (!jobInd.includes(GDP_JOB[r.key])) return; setIndustry(GDP_JOB[r.key]); specBody.scrollIntoView({ behavior: "smooth", block: "start" }); },
  });

  // --- map: metro GDP circles -----------------------------------------------------------------------------------
  const mapBody = section(el, { title: "A economia das cidades no mapa", note: "Cada círculo é uma cidade: a área é o PIB, a cor o PIB per capita. Passe o mouse sobre um círculo para ver os números; clique para abrir a cidade." });
  const ppDomain = robustDomain(rows.filter((r) => r.v.population >= 100000).map((r) => r.v.gdp_pc), 0.03, true) || [15000, 90000];
  const ppColor = colorScale({ type: "seq", domain: ppDomain, ramp: RAMPS.gold });
  const gMax = Math.max(...rows.map((r) => r.v.gdp || 0));
  const bubbles = ctx.bubbles("gdp", {
    rMax: 30, minR: 1.5, alpha: 0.6,
    tip: (b) => `<b>${esc(b.row.name)}</b> <span class="sub">${esc(b.row.sub)}</span><br>PIB <b>${money(b.row.v.gdp)}</b> · per capita <b>${money(b.row.v.gdp_pc)}</b><br>${count3(b.row.v.population)} habitantes`,
    onHover: (b) => { table.setHot(b ? b.key : null); scatter.setHot(b ? b.key : null); link.hover(b ? rowsHighlight(metros, [b.row]) : null); },
    onClick: (b) => app.selectCity(b.row.ref),
  });
  const bubbleItems = rows.filter((r) => fin(r.v.gdp)).map((r) => ({ key: r.key, x: app.w.grid.cx(r.ref.cell), y: app.w.grid.cy(r.ref.cell), value: r.v.gdp, color: ppColor(r.v.gdp_pc), row: r }));
  bubbles.set(bubbleItems, { vMax: gMax });
  const showBubbles = document.createElement("label");
  showBubbles.className = "adv-check";
  showBubbles.innerHTML = `<input type="checkbox" checked> Mostrar os círculos do PIB`;
  showBubbles.querySelector("input").addEventListener("change", (e) => bubbles.set(e.target.checked ? bubbleItems : [], { vMax: gMax }));
  mapBody.appendChild(showBubbles);
  mapBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.gold, domain: ppDomain, fmt: money, label: "PIB per capita" })
    + sizeLegend([1e10, 1e11, 1e12].filter((v) => v <= gMax), (v) => 30 * Math.sqrt(v / gMax) , money, "Área do círculo = PIB (no zoom inicial)"));

  // --- leaders --------------------------------------------------------------------------------------------------
  const lBody = section(el, { title: "As cidades que lideram", note: `O PIB per capita e o crescimento só classificam cidades com ${count3(METRO_MIN)} habitantes ou mais (áreas pequenas com uma grande usina, mina ou refinaria oscilam muito).` });
  const big = rows.filter((r) => (r.v.population || 0) >= METRO_MIN);
  segmented(lBody, {
    label: "Ordenar por", value: "gdp",
    options: [{ value: "gdp", label: "Maior PIB" }, { value: "gdp_pc", label: "PIB per capita" }, { value: "growth", label: "Mais crescimento" }],
    onChange: (v) => { table.setRows(v === "gdp" ? rows : big); table.setColumns(cols, { key: v, dir: "desc" }); },
  });
  const cols = [
    { key: "name", label: "Cidade", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
    { key: "gdp", label: "PIB", value: (r) => r.v.gdp, text: (r) => money(r.v.gdp), bar: { max: gMax, color: "rgba(224,181,76,.35)" } },
    { key: "gdp_pc", label: "Per capita", value: (r) => r.v.gdp_pc, text: (r) => money(r.v.gdp_pc) },
    { key: "growth", label: "Crescimento", short: "Cresci&shy;mento", value: (r) => r.v.growth, text: (r) => signedPct(r.v.growth) },
  ];
  const table = createTable(lBody, {
    caption: "Cidades por PIB", columns: cols, rows, sort: { key: "gdp", dir: "desc" }, rank: true, maxHeight: 280,
    search: "Buscar cidades",
    onHover: (r) => { link.hover(r ? rowsHighlight(metros, [r]) : null); bubbles.setHot(r ? r.key : null); scatter.setHot(r ? r.key : null); },
    onClick: (r) => app.selectCity(r.ref),
  });

  // --- specialisation -------------------------------------------------------------------------------------------
  const specBody = section(el, { title: "Quem se especializa em quê", note: `Quociente locacional (QL): a parcela do pessoal ocupado da cidade na atividade ÷ a parcela no Brasil. 2× quer dizer duas vezes a parcela nacional. Cidades com ${count3(METRO_MIN)} habitantes ou mais; as 15 mais especializadas ficam contornadas no mapa.` });
  let industry = params.industry && jobInd.includes(params.industry) ? params.industry : "manufacturing";
  const indSel = selectBox(specBody, {
    label: "Atividade", value: industry,
    options: jobInd.map((k) => ({ value: k, label: short(nation.industries[k]) })),
    onChange: (v) => setIndustry(v),
  });
  const specInfo = document.createElement("p");
  specInfo.className = "adv-note";
  specBody.appendChild(specInfo);
  const lq = (r, k = industry) => {
    const o = r.ref;
    const us = ratio(n.jobs?.[k], n.employed);
    return us ? ratio(ratio(o.jobs?.[k], o.employed), us) : null;
  };
  const specTable = createTable(specBody, {
    caption: "Cidades mais especializadas", rank: true, maxHeight: 260, rows: [],
    columns: [
      { key: "name", label: "Cidade", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
      { key: "share", label: "Parcela dos ocupados", short: "Parcela", value: (r) => ratio(r.ref.jobs?.[industry], r.ref.employed), text: (r) => pct(ratio(r.ref.jobs?.[industry], r.ref.employed)) },
      { key: "lq", label: "QL", value: (r) => lq(r), text: (r) => lqText(lq(r)), bar: { max: 1, color: "rgba(74,134,214,.4)" } },
      { key: "workers", label: "Ocupados", value: (r) => r.ref.jobs?.[industry], text: (r) => count3(r.ref.jobs?.[industry]) },
    ],
    sort: { key: "lq", dir: "desc" },
    onHover: (r) => { link.hover(r ? rowsHighlight(metros, [r]) : null); scatter.setHot(r ? r.key : null); bubbles.setHot(r ? r.key : null); },
    onClick: (r) => app.selectCity(r.ref),
  });

  // --- scatter --------------------------------------------------------------------------------------------------
  const scBody = section(el, { title: "Crescimento × produção", note: "Cada ponto é uma cidade: PIB per capita na horizontal, crescimento da população na vertical, tamanho = população. Arraste um retângulo para selecionar cidades e contorná-las no mapa." });
  const scCtl = document.createElement("div");
  scCtl.className = "adv-row";
  scBody.appendChild(scCtl);
  let colorBy = "lq", allMetros = false;
  selectBox(scCtl, {
    label: "Cor", value: colorBy,
    options: [{ value: "lq", label: "Especialização (atividade escolhida)" }, { value: "idhm", label: "IDHM" }, { value: "median_income", label: "Renda per capita" }, { value: "none", label: "Nenhuma" }],
    onChange: (v) => { colorBy = v; drawScatter(); },
  });
  segmented(scCtl, { label: "Cidades", value: "big", options: [{ value: "big", label: `${count3(METRO_MIN)}+` }, { value: "all", label: "Todas" }], onChange: (v) => { allMetros = v === "all"; drawScatter(); } });
  const legendEl = document.createElement("div");
  const scatter = createScatter(scBody, {
    points: [], height: 300,
    x: { label: "PIB per capita", fmt: (v) => money(v), log: true },
    y: { label: "Crescimento da população", fmt: (v) => fmtShort("signed", v) },
    size: { label: "População", fmt: count3, max: 15, min: 2 },
    refY: [{ v: n.growth ?? 0, label: `Brasil ${signedPct(n.growth)}` }],
    onHover: (p) => { link.hover(p ? rowsHighlight(metros, [p.row]) : null); bubbles.setHot(p ? p.key : null); table.setHot(p ? p.key : null, false); },
    onClick: (p) => app.selectCity(p.row.ref),
    onBrush: (set) => {
      const sel = set ? rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(metros, sel, { dim: true }) : specHighlight(), { frame: sel.length > 1 });
      bubbles.setSelected(set);
      brushInfo.innerHTML = sel.length ? brushSummary(sel) : "";
    },
  });
  scBody.appendChild(legendEl);
  const brushInfo = document.createElement("div");
  brushInfo.className = "adv-brushinfo";
  scBody.appendChild(brushInfo);
  function brushSummary(sel) {
    const pop = sel.reduce((a, r) => a + (r.v.population || 0), 0);
    const gdp = sel.reduce((a, r) => a + (r.v.gdp || 0), 0);
    return `<b>${sel.length}</b> cidades selecionadas · ${count3(pop)} habitantes · PIB de ${money(gdp)} (${pct(gdp / n.gdp)} do Brasil) ${frameBtn()}<button type="button" class="adv-mini" data-clear>Limpar</button>`;
  }
  brushInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { scatter.setSelected(null); link.base(specHighlight()); bubbles.setSelected(null); brushInfo.innerHTML = ""; } });

  function drawScatter() {
    const list = rows.filter((r) => allMetros || (r.v.population || 0) >= METRO_MIN);
    const cv = (r) => (colorBy === "lq" ? lq(r) : colorBy === "none" ? null : r.v[colorBy]);
    let color = null, legend = "";
    if (colorBy !== "none") {
      const dom = robustDomain(list.map(cv), 0.03, colorBy === "lq") || [0, 1];
      const spec = colorBy === "lq" ? { type: "seq", domain: [Math.max(0.2, dom[0]), Math.max(1.5, dom[1])], log: true, ramp: RAMPS.seq } : { type: "seq", domain: dom, ramp: colorBy === "idhm" ? RAMPS.seq : RAMPS.gold };
      const cs = colorScale(spec);
      color = (c) => cs(c);
      const f = colorBy === "lq" ? (v) => fmtShort("lq", v) : colorBy === "idhm" ? (v) => fmtValue("index", v) : dollars;
      legend = rampLegend({ ramp: spec.ramp, domain: spec.domain, fmt: f, log: spec.log, label: colorBy === "lq" ? `Especialização em ${short(nation.industries[industry]).toLowerCase()}` : colorBy === "idhm" ? "IDHM 2010" : "Renda per capita (R$ por mês)" });
    }
    const labels = [...list].sort((a, b) => (b.v.population || 0) - (a.v.population || 0)).slice(0, 8).map((r) => r.key);
    scatter.update({
      points: list.filter((r) => fin(r.v.gdp_pc) && fin(r.v.growth)).map((r) => ({ key: r.key, x: r.v.gdp_pc, y: r.v.growth, s: r.v.population, c: cv(r), label: r.name, sub: r.sub, row: r })),
      color, labels, colorLabel: colorBy === "none" ? null : colorBy === "lq" ? "QL" : colorBy === "idhm" ? "IDHM" : "Renda per capita",
      colorFmt: colorBy === "lq" ? (v) => lqText(+v) : colorBy === "idhm" ? (v) => fmtValue("index", v) : dollars,
    });
    legendEl.innerHTML = legend;
  }

  let specTop = [];
  const specHighlight = () => (specTop.length ? rowsHighlight(metros, specTop, { ringMax: 15 }) : null);
  function setIndustry(k) {
    industry = k;
    indSel.set(k);
    const list = big.filter((r) => fin(lq(r))).sort((a, b) => lq(b) - lq(a));
    specTop = list.slice(0, 15);
    const maxLq = Math.max(1, ...list.slice(0, 40).map((r) => lq(r)));
    specTable.setColumns([
      { key: "name", label: "Cidade", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
      { key: "share", label: "Parcela dos ocupados", short: "Parcela", value: (r) => ratio(r.ref.jobs?.[industry], r.ref.employed), text: (r) => pct(ratio(r.ref.jobs?.[industry], r.ref.employed)) },
      { key: "lq", label: "QL", value: (r) => lq(r), text: (r) => lqText(lq(r)), bar: { max: maxLq, color: "rgba(74,134,214,.45)" } },
      { key: "workers", label: "Ocupados", value: (r) => r.ref.jobs?.[industry], text: (r) => count3(r.ref.jobs?.[industry]) },
    ], { key: "lq", dir: "desc" });
    specTable.setRows(list);
    const us = ratio(n.jobs?.[k], n.employed);
    specInfo.innerHTML = `Brasil: <b>${pct(us)}</b> do pessoal ocupado (${count3(n.jobs?.[k])} pessoas) está em ${esc(short(nation.industries[k]).toLowerCase())}.`;
    if (!scatter.selected) link.base(specHighlight());
    indBars.setSelected(Object.keys(GDP_JOB).find((g) => GDP_JOB[g] === k) || null);
    drawScatter();
  }
  setIndustry(industry);

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["pib_municipios", "cempre", "censo_2022", "ibge_regioes"], [
    "O PIB é contado onde a produção acontece (IBGE, PIB dos Municípios). O pessoal ocupado e a especialização vêm do CEMPRE, que conta as pessoas onde fica o empregador, não onde elas moram, e só em empresas e órgãos com CNPJ: a agropecuária fica muito subestimada e as células sigilosas ficam de fora.",
    `O PIB (${esc(nation.gdp_vintage || "IBGE, PIB dos Municípios")}) e a população (Censo 2022) são de anos diferentes: os valores per capita dividem um pelo outro.`,
    `O PIB por setor tem só cinco partes (agropecuária, indústria, serviços, setor público e impostos sobre produtos). ${esc(nation.notes?.gdp_by_industry || "")}`,
    `${esc(nation.notes?.cities || "Cidade = Região Geográfica Imediata (IBGE, 2017).")} O PIB de uma cidade é a soma do PIB dos seus municípios.`,
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? metros.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      specTable.setHot(r ? r.key : null);
    },
    onEscape() {
      if (scatter.selected) { scatter.setSelected(null); link.base(specHighlight()); bubbles.setSelected(null); brushInfo.innerHTML = ""; return true; }
      return false;
    },
  };
}
