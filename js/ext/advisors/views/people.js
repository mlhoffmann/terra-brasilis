// People advisor: population, growth between censuses, density, age, and indigenous and quilombola people.
import { esc, fin, colorScale, robustDomain, RAMPS } from "../core/util.js";
import { compact, int, pct, dec } from "../../../format.js";
import { barList, histogram, rampLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, mapPicker, frameBtn, sourcesHtml, topBy } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";
import { growthLens, countyLens } from "../core/lenses.js";

const METRO_MIN = 250000;
const COUNTY_MIN = 100000;
const GROWTH_RAMP = ["#7a1f2b", "#c2463d", "#e8a07a", "#efe6d2", "#8fcbb8", "#2e9c8a", "#0f5e57"];

const signed = (g, d = 1) => (fin(g) ? `${g >= 0 ? "+" : "−"}${dec(Math.abs(g * 100), d)}%` : "–");
const num = (v) => (!fin(v) ? "–" : Math.abs(v) >= 1000 ? compact(v) : String(+v.toPrecision(3)).replace(".", ","));

export function mount(ctx) {
  const { data, el, link } = ctx;
  const n = data.nat;
  const { states, metros, counties } = data.levels;
  const yrs = n.growth_years || [];
  const span = yrs.join("–");

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Habitantes", value: compact(n.population), sub: "Censo 2022" },
    { label: `Crescimento ${span}`, value: signed(n.growth, 2), sub: "entre os dois Censos" },
    { label: "Cidades", value: int(metros.rows.length), sub: counties ? `${int(counties.rows.length)} municípios` : "" },
  ]));

  // --- the map: growth by default, so the map tells the same story as the first chart ---------------------------
  let gLevel = "metros";
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const lensOpt = (value, label, id) => ({ value, label, lens: () => id });
  const countyGrowth = () => countyLens(data, "growth", {
    name: "Crescimento por município", ramp: GROWTH_RAMP, domain: [-0.3, 0.3], format: "pct", unit: "variação da população", emoji: "📈", icon: "l-people",
    source: "censo_2022", description: `Variação da população ${span} por município, entre os Censos de 2010 e 2022 (IBGE).`,
  });
  const picker = mapPicker(ctx, mapRow, {
    value: "growth", label: "Mapa",
    options: [
      { value: "growth", label: "Crescimento", lens: () => (gLevel === "counties" && counties ? countyGrowth() : growthLens(data, gLevel)) },
      ...(counties ? [lensOpt("density", "Densidade", "density"), lensOpt("age", "Idade", "age"), lensOpt("indigenous", "Indígenas", "indigenous"), lensOpt("quilombola", "Quilombolas", "quilombola")] : []),
      { value: "terrain", label: "Terreno", lens: () => null },
    ],
  });

  // --- growth ---------------------------------------------------------------------------------------------------
  const gBody = section(el, { title: "Quem cresce, quem encolhe", note: `Variação da população entre os Censos de 2010 e 2022 (IBGE). Cidades de ${compact(METRO_MIN)} habitantes ou mais; municípios de ${compact(COUNTY_MIN)} ou mais.` });
  const gHost = document.createElement("div");
  segmented(gBody, {
    label: "Áreas", value: gLevel,
    options: [{ value: "metros", label: "Cidades" }, { value: "states", label: "Estados" }, ...(counties ? [{ value: "counties", label: "Municípios" }] : [])],
    onChange: (v) => { gLevel = v; drawGrowth(); if (picker.value === "growth") picker.refresh(); },
  });
  gBody.appendChild(gHost);
  function drawGrowth() {
    gHost.innerHTML = "";
    const lv = data.levels[gLevel];
    const min = gLevel === "metros" ? METRO_MIN : gLevel === "counties" ? COUNTY_MIN : 0;
    const fast = topBy(lv.rows, (r) => r.v.growth, { n: 8, min });
    const slow = topBy(lv.rows, (r) => r.v.growth, { n: 8, min, asc: true });
    const max = Math.max(...[...fast, ...slow].map((x) => Math.abs(x.v)));
    const mk = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: gLevel === "states" ? "" : x.r.sub, value: x.v, text: signed(x.v), tone: x.v >= 0 ? "good" : "bad", row: x.r }));
    const opts = {
      diverging: true, max,
      onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null),
      onClick: (r) => lv.focus(r.row),
    };
    gHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Os que mais cresceram</h4>`);
    barList(gHost, { ...opts, rows: mk(fast), ariaLabel: "Os que mais cresceram" });
    const shrinking = slow.every((x) => x.v < 0);
    gHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${shrinking ? "Os que encolheram" : "Os que menos cresceram"}</h4>`);
    barList(gHost, { ...opts, rows: mk(slow), ariaLabel: shrinking ? "Os que encolheram" : "Os que menos cresceram" });
  }
  drawGrowth();

  if (!counties) {
    el.insertAdjacentHTML("beforeend", `<p class="adv-empty pad">O arquivo counties.json não foi gerado, por isso faltam os gráficos por município.</p>`);
    el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["censo_2022", "ibge_regioes"], []));
    return {};
  }
  const cByKey = counties.byKey;

  // --- density --------------------------------------------------------------------------------------------------
  const dBody = section(el, { title: "Onde há mais gente", note: "Municípios por habitantes por km² (escala logarítmica). Troque para <i>pessoas</i> para pesar cada município pela sua população: a maior parte dos brasileiros vive na ponta densa. Passe o mouse sobre uma barra para ver esses municípios; clique para mantê-los contornados." });
  const dCtl = document.createElement("div");
  dCtl.className = "adv-row";
  dBody.appendChild(dCtl);
  let weighted = false, pinnedBin = null;
  segmented(dCtl, { label: "Contagem", value: "counties", options: [{ value: "counties", label: "Municípios" }, { value: "people", label: "Pessoas" }], onChange: (v) => { weighted = v === "people"; drawHist(); } });
  const dLens = document.createElement("button");
  dLens.type = "button";
  dLens.className = "adv-mini";
  dLens.textContent = "Colorir o mapa pela densidade";
  dLens.addEventListener("click", () => picker.set("density"));
  dCtl.appendChild(dLens);
  const histHost = document.createElement("div");
  dBody.appendChild(histHost);
  const binInfo = document.createElement("div");
  binInfo.className = "adv-brushinfo";
  dBody.appendChild(binInfo);
  let hist = null;
  const brDensity = counties.rows.reduce((a, r) => a + (r.v.population || 0), 0) / counties.rows.reduce((a, r) => a + (r.v.land_km2 || 0), 0);
  const densRamp = RAMPS.heat;
  function drawHist() {
    histHost.innerHTML = "";
    const vals = counties.rows.map((r) => ({ key: r.key, v: r.v.density, w: r.v.population }));
    const dom = [0.1, 15000];
    hist = histogram(histHost, {
      values: vals, log: true, bins: 30, domain: dom, weighted, height: 130,
      fmt: num, unitLabel: "municípios", weightFmt: (w) => `${compact(w)} pessoas`,
      label: "Histograma da densidade demográfica dos municípios",
      colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp: densRamp })(t),
      markers: [{ v: brDensity, label: "Média do Brasil" }],
      onHover: (bin) => link.hover(bin ? rowsHighlight(counties, bin.keys.map((k) => cByKey.get(k)), { dim: true }) : null),
      onClick: (bin) => {
        pinnedBin = pinnedBin === bin.i ? null : bin.i;
        const rows = pinnedBin != null ? bin.keys.map((k) => cByKey.get(k)) : [];
        link.base(rows.length ? rowsHighlight(counties, rows, { dim: true }) : null, { frame: rows.length > 1 });
        binInfo.innerHTML = rows.length ? `<b>${int(rows.length)}</b> municípios com ${num(bin.x0)}–${num(bin.x1)} hab./km² · ${compact(rows.reduce((a, r) => a + (r.v.population || 0), 0))} pessoas ${frameBtn()}<button type="button" class="adv-mini" data-clear>Limpar</button>` : "";
      },
    });
  }
  binInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { pinnedBin = null; link.base(null); binInfo.innerHTML = ""; } });
  drawHist();

  // --- age and growth -------------------------------------------------------------------------------------------
  const aBody = section(el, { title: "Idade", note: `Cada ponto é um município: idade mediana na horizontal, crescimento ${span} na vertical, tamanho = população, cor = densidade. Onde a população é mais velha, o município costuma encolher. Arraste um retângulo para selecionar municípios; eles se acendem no mapa. Passe o mouse no mapa para achar um município aqui.` });
  const aCtl = document.createElement("div");
  aCtl.className = "adv-row";
  aBody.appendChild(aCtl);
  aCtl.innerHTML = `<button type="button" class="adv-mini" data-map="age">Colorir o mapa pela idade mediana</button>`;
  aCtl.addEventListener("click", (e) => { const v = e.target.closest("[data-map]")?.dataset.map; if (v) picker.set(v); });
  const dDom = robustDomain(counties.rows.map((r) => r.v.density), 0.02, true) || [1, 2000];
  const dColor = colorScale({ type: "seq", domain: dDom, log: true, ramp: RAMPS.heat });
  const big = topBy(counties.rows, (r) => r.v.population, { n: 6 }).map((x) => x.r.key);
  const medAge = medianOf(counties.rows, "median_age");
  const scatter = createScatter(aBody, {
    height: 310,
    points: counties.rows.map((r) => ({ key: r.key, x: r.v.median_age, y: r.v.growth, s: r.v.population, c: r.v.density, label: r.name, sub: r.sub, row: r })),
    x: { label: "Idade mediana (anos)", fmt: (v) => String(+v.toFixed(0)) },
    y: { label: `Crescimento ${span}`, fmt: (v) => signed(v, 0), domain: [-0.4, 0.8] },
    size: { label: "População", fmt: compact, max: 14, min: 1.4 },
    color: (c) => dColor(c), colorLabel: "Densidade", colorFmt: (v) => `${num(v)} hab./km²`,
    labels: big,
    refX: fin(medAge) ? [{ v: medAge, label: "município mediano" }] : [],
    refY: [{ v: 0, label: "" }],
    ariaLabel: `Dispersão dos municípios: crescimento ${span} contra idade mediana`,
    onHover: (p) => link.hover(p ? rowsHighlight(counties, [p.row]) : null),
    onClick: (p) => counties.focus(p.row),
    onBrush: (set) => {
      const sel = set ? counties.rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(counties, sel, { dim: true }) : null, { frame: sel.length > 1 });
      selInfo.innerHTML = sel.length ? selSummary(sel) : "";
    },
  });
  aBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.heat, domain: dDom, log: true, fmt: num, label: "Habitantes por km²" }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  aBody.appendChild(selInfo);
  function selSummary(sel) {
    const pop = sel.reduce((a, r) => a + (r.v.population || 0), 0);
    const top = [...sel].sort((a, b) => (b.v.population || 0) - (a.v.population || 0)).slice(0, 5);
    return `<b>${int(sel.length)}</b> municípios · ${compact(pop)} pessoas (${pct(pop / n.population)} do Brasil)<br><span class="sub">Maiores: ${top.map((r) => `${esc(r.name)}, ${esc(r.sub)}`).join(" · ")}</span> ${frameBtn()}<button type="button" class="adv-mini" data-clear>Limpar</button>`;
  }
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { scatter.setSelected(null); link.base(null); selInfo.innerHTML = ""; } });

  // --- indigenous and quilombola people -------------------------------------------------------------------------
  // counties.json has the share of each município; people ≈ share × residents, summed for cities and states.
  const GROUPS = {
    indigenous: { label: "Indígenas", noun: "indígenas", color: "#3497a9" },
    quilombola: { label: "Quilombolas", noun: "quilombolas", color: "#8fa457" },
  };
  const peopleOf = (r, k) => (fin(r.v[k]) && fin(r.v.population) ? r.v[k] * r.v.population : null);
  const rollup = (k) => {
    const by = { states: new Map(), metros: new Map() };
    let total = 0;
    for (const r of counties.rows) {
      const p = peopleOf(r, k);
      if (!fin(p)) continue;
      total += p;
      by.states.set(r.v.state, (by.states.get(r.v.state) || 0) + p);
      if (r.v.cbsa) by.metros.set(r.v.cbsa, (by.metros.get(r.v.cbsa) || 0) + p);
    }
    return { by, total };
  };
  const roll = { indigenous: rollup("indigenous"), quilombola: rollup("quilombola") };
  const iBody = section(el, {
    title: "Indígenas e quilombolas",
    note: `No Censo 2022, cerca de ${compact(roll.indigenous.total)} pessoas se declararam indígenas (${pct(roll.indigenous.total / n.population, 2)} da população) e ${compact(roll.quilombola.total)}, quilombolas (${pct(roll.quilombola.total / n.population, 2)}). Passe o mouse sobre uma linha para achar o lugar no mapa; clique para ir até ele.`,
  });
  const iCtl = document.createElement("div");
  iCtl.className = "adv-row";
  iBody.appendChild(iCtl);
  let grp = "indigenous", iLevel = "counties";
  segmented(iCtl, { label: "Grupo", value: grp, options: Object.entries(GROUPS).map(([value, g]) => ({ value, label: g.label })), onChange: (v) => { grp = v; drawGroup(); } });
  segmented(iCtl, { label: "Lugares", value: iLevel, options: [{ value: "counties", label: "Municípios" }, { value: "metros", label: "Cidades" }, { value: "states", label: "Estados" }], onChange: (v) => { iLevel = v; drawGroup(); } });
  const iLens = document.createElement("button");
  iLens.type = "button";
  iLens.className = "adv-mini";
  iLens.addEventListener("click", () => picker.set(grp));
  iCtl.appendChild(iLens);
  const iHost = document.createElement("div");
  iBody.appendChild(iHost);
  const gPeople = (r) => (r.level === "counties" ? peopleOf(r, grp) : roll[grp].by[r.level].get(r.key) ?? 0);
  const gShare = (r) => (r.level === "counties" ? r.v[grp] : fin(r.v.population) && r.v.population > 0 ? gPeople(r) / r.v.population : null);
  const iLv = () => data.levels[iLevel];
  const iTable = createTable(iBody, {
    caption: "Indígenas e quilombolas por lugar", rank: true, maxHeight: 260, rows: [], search: "Buscar lugares",
    columns: [
      { key: "name", label: "Lugar", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)}${r.level === "states" ? "" : ` <span class="sub">${esc(r.sub)}</span>`}` },
      { key: "people", label: "Pessoas ≈", value: gPeople, text: (r) => (gPeople(r) >= 1e4 ? compact(gPeople(r)) : int(gPeople(r))), title: "Parcela × população do Censo 2022 (aproximação)" },
      { key: "share", label: "Parcela", value: gShare, text: (r) => pct(gShare(r), gShare(r) < 0.1 ? 2 : 1), bar: { max: 1, color: "rgba(52,151,169,.4)" } },
      { key: "population", label: "População", value: (r) => r.v.population, text: (r) => compact(r.v.population), hideBelow: 380 },
    ],
    sort: { key: "share", dir: "desc" },
    onHover: (r) => link.hover(r ? rowsHighlight(iLv(), [r]) : null),
    onClick: (r) => iLv().focus(r),
  });
  ctx.cleanup(() => iTable.destroy());
  function drawGroup() {
    const g = GROUPS[grp], lv = iLv();
    iLens.textContent = `Colorir o mapa por ${g.noun}`;
    iHost.innerHTML = `<h4 class="adv-h4">Onde vivem mais ${g.noun} (pessoas, aproximado)</h4>`;
    const list = topBy(lv.rows, gPeople, { n: 10 }).filter((x) => x.v > 0);
    barList(iHost, {
      rank: true, ariaLabel: `Lugares com mais ${g.noun}`,
      rows: list.map((x) => ({ key: x.r.key, label: x.r.name, sub: iLevel === "states" ? "" : x.r.sub, value: x.v, text: compact(x.v), color: g.color, row: x.r })),
      onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null),
      onClick: (r) => lv.focus(r.row),
    });
    iHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Todos os lugares com ${g.noun}, pela parcela da população</h4>`);
    iTable.setRows(lv.rows.filter((r) => fin(gShare(r)) && gPeople(r) >= 0.5));
  }
  drawGroup();

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["censo_2022", "ibge_areas", "ibge_regioes"], [
    "O mapa de crescimento pinta cada cidade pela sua própria variação. Troque o gráfico para Estados ou Municípios para colorir o mapa por eles.",
    "O crescimento compara dois Censos (2010 e 2022), doze anos de intervalo, em limites compatibilizados.",
    "Cidade é a Região Geográfica Imediata do IBGE (2017), que leva o nome do seu maior município e soma todos os municípios da região.",
    "A idade mediana só existe por município e vem em anos inteiros; a mediana de um grupo de municípios não é a média das medianas.",
    "Indígenas e quilombolas: o número de pessoas é a parcela publicada vezes a população do município, por isso é aproximado. Os dois grupos são autodeclarados e não se excluem.",
    ...(data.countiesOffMap ? [`${int(data.countiesOffMap)} dos menores municípios são menores que um hexágono; selecioná-los não contorna nada no mapa.`] : []),
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? counties.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      hist?.setHot(r ? hist.binOf(r.v.density)?.i ?? null : null);
      const ir = h.cell >= 0 ? iLv().rowAtCell(h.cell) : null;
      iTable.setHot(ir ? ir.key : null, false);
    },
    onEscape() {
      if (scatter.selected || pinnedBin != null) {
        scatter.setSelected(null); pinnedBin = null; link.base(null); selInfo.innerHTML = ""; binInfo.innerHTML = "";
        return true;
      }
      return false;
    },
  };
}

function medianOf(rows, k) {
  const s = rows.map((r) => r.v[k]).filter(fin).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}
