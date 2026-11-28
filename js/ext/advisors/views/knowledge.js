// Knowledge advisor: higher education, literacy, the Science yield and the research universities.
import { esc, fin, ratio, colorScale, robustDomain, RAMPS } from "../core/util.js";
import { compact, pct, int, dec } from "../../../format.js";
import { barList, histogram, rampLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { createScatter } from "../core/scatter.js";
import { section, tiles, segmented, mapPicker, frameBtn, sourcesHtml, topBy } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";
import { scienceLens } from "../core/lenses.js";
import { focusPoint } from "../core/frame.js";

const METRO_MIN = 250000;
const NOUN = { counties: "municípios", metros: "cidades", states: "estados" };
const pctShort = (v) => (fin(v) ? `${String(+(v * 100).toFixed(Math.abs(v) < 0.1 && v !== 0 ? 1 : 0)).replace(".", ",")}%` : "–");

export async function mount(ctx) {
  const { app, data, el, link } = ctx;
  const won = await app.loadData("wonders").catch(() => null);
  const n = data.nat;
  const nation = app.data.nation;
  const { metros, counties } = data.levels;
  const sci = nation.yields?.find((y) => y.key === "science");
  const brSci = n.yields?.science;
  const brShare = ratio(brSci, n.employed);
  // City and state rows carry these measures on the cities.json / states.json object; município rows in row.v.
  const obj = (r) => (r.level === "metros" ? r.ref : r.level === "states" ? app.data.states?.[r.ref] : null);
  const degree = (r) => { const v = r.level === "counties" ? r.v.bachelors : obj(r)?.higher_ed; return fin(v) ? v : null; };
  const literacy = (r) => { const v = r.level === "counties" ? r.v.literacy : obj(r)?.literacy; return fin(v) ? v : null; };
  const inc = (r) => (r.level === "counties" ? r.v.income : r.v.median_income);

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Ocupados em Ciência", value: compact(brSci), sub: `${pct(brShare)} do pessoal ocupado`, color: sci?.color },
    { label: "Ensino superior", value: pct(n.higher_ed), sub: "adultos de 25+ com diploma" },
    { label: "Alfabetização", value: pct(n.literacy), sub: "pessoas de 15 anos ou mais" },
  ]));

  // --- the map: higher education by default (the scatter's x axis), or the Science yield's share by city --------
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const picker = mapPicker(ctx, mapRow, {
    value: counties ? "bachelors" : "science", label: "Mapa",
    options: [
      ...(counties ? [{ value: "bachelors", label: "Ensino superior", lens: () => "bachelors" }] : []),
      { value: "science", label: "Ciência", lens: () => scienceLens(data) },
      ...(counties ? [{ value: "literacy", label: "Alfabetização", lens: () => "literacy" }] : []),
      { value: "terrain", label: "Terreno", lens: () => null },
    ],
  });

  // --- science yield --------------------------------------------------------------------------------------------
  const sBody = section(el, { title: "O rendimento Ciência", note: `${esc(sci?.description || "Pessoal ocupado em atividades profissionais, científicas e técnicas e em informação e comunicação (IBGE, CEMPRE 2024).")} O ranking pela parcela considera cidades de ${compact(METRO_MIN)} habitantes ou mais.` });
  const sHost = document.createElement("div");
  let mode = "share";
  segmented(sBody, { label: "Ordenar por", value: mode, options: [{ value: "share", label: "Parcela dos ocupados" }, { value: "abs", label: "Mais ocupados" }], onChange: (v) => { mode = v; drawSci(); } });
  const sMap = document.createElement("button");
  sMap.type = "button";
  sMap.className = "adv-mini";
  sMap.textContent = "Colorir o mapa pela Ciência";
  sMap.addEventListener("click", () => picker.set("science"));
  sBody.querySelector(".adv-seg")?.after(sMap);
  sBody.appendChild(sHost);
  const share = (r) => ratio(r.v.y_science, r.v.employed);
  function drawSci() {
    sHost.innerHTML = "";
    const list = mode === "abs" ? topBy(metros.rows, (r) => r.v.y_science, { n: 12 }) : topBy(metros.rows, share, { n: 12, min: METRO_MIN });
    barList(sHost, {
      rank: true, ariaLabel: "Cidades que lideram em Ciência",
      rows: list.map((x) => ({
        key: x.r.key, label: x.r.name, value: x.v, color: sci?.color, row: x.r,
        sub: mode === "abs" ? pct(share(x.r)) : fin(brShare) && brShare > 0 ? `${dec(share(x.r) / brShare, 1)}× a parcela nacional` : x.r.sub,
        text: mode === "abs" ? compact(x.v) : pct(x.v),
      })),
      onHover: (r) => link.hover(r ? rowsHighlight(metros, [r.row]) : null),
      onClick: (r) => metros.focus(r.row),
    });
  }
  drawSci();

  // --- research universities (wonders.json, rule research_university) -------------------------------------------
  const unis = (won?.wonders || []).filter((w) => w.rule === "research_university").map((w) => ({ ...w, key: w.id }));
  let uniTable = null;
  if (unis.length) {
    const rule = (won.rules || []).find((r) => r.id === "research_university");
    const uBody = section(el, { title: "Universidades de pesquisa", kicker: esc(won.vintage?.universities || "CAPES"), note: `${esc(rule?.text || "")} Passe o mouse sobre uma linha para achá-la no mapa; clique para ir até lá.` });
    const m = (w) => w.metrics || {};
    uniTable = createTable(uBody, {
      caption: "Universidades com mais programas nota 7 da CAPES", rank: true, maxHeight: 470, rows: unis,
      searchText: (w) => `${w.name} ${w.short || ""} ${w.state || ""}`,
      columns: [
        { key: "name", label: "Universidade", align: "l", width: "minmax(0,1.5fr)", value: (w) => w.short || w.name, html: (w) => `${esc(w.short || w.name)} <span class="sub">${esc(w.state || "")}</span>`, tip: (w) => `${titleCase(w.name)}${m(w).public === true ? " · pública" : m(w).public === false ? " · privada" : ""}` },
        { key: "p7", label: "Nota 7", value: (w) => m(w).programs7, text: (w) => (fin(m(w).programs7) ? int(m(w).programs7) : "–"), bar: { max: Math.max(1, ...unis.map((w) => m(w).programs7 || 0)), color: "rgba(74,134,214,.4)" }, title: "Programas de pós-graduação com nota 7 (a máxima) na avaliação da CAPES" },
        { key: "p6", label: "Nota 6", value: (w) => m(w).programs6, text: (w) => (fin(m(w).programs6) ? int(m(w).programs6) : "–"), title: "Programas de pós-graduação com nota 6" },
        { key: "programs", label: "Programas", short: "Pro&shy;gramas", value: (w) => m(w).programs, text: (w) => (fin(m(w).programs) ? int(m(w).programs) : "–"), title: "Todos os programas de pós-graduação avaliados", hideBelow: 400 },
        { key: "enrollment", label: "Matrículas", short: "Matrí&shy;culas", value: (w) => m(w).enrollment, text: (w) => (fin(m(w).enrollment) ? compact(m(w).enrollment) : "–"), title: "Matrículas de graduação (Censo da Educação Superior)" },
      ],
      sort: { key: "p7", dir: "desc" },
      onHover: (w) => link.hover(w ? { cells: new Set(w.cell != null ? [w.cell] : []), label: w.short || w.name } : null),
      onClick: (w) => { if (fin(w.x) && fin(w.y)) focusPoint(app, w.x, w.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3.2))); },
    });
    ctx.cleanup(() => uniTable.destroy());
    const yr = unis.find((w) => m(w).enrollment_year)?.metrics.enrollment_year;
    uBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Matrículas de graduação${yr ? ` em ${esc(yr)}` : ""}. Não há dado de gasto com pesquisa por universidade nesta edição.</p>`);
  }

  if (!counties) {
    el.insertAdjacentHTML("beforeend", `<p class="adv-empty pad">O arquivo counties.json não foi gerado, por isso faltam os gráficos por município.</p>`);
    el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["cempre", ...(unis.length ? ["inep_capes"] : [])], []));
    return {};
  }

  // --- higher education vs income -------------------------------------------------------------------------------
  const dBody = section(el, { title: "Diploma e renda", note: "Parcela dos adultos de 25 anos ou mais com ensino superior completo contra a renda domiciliar per capita; cor = alfabetização. Arraste para selecionar; passe o mouse no mapa para achar um lugar." });
  const dCtl = document.createElement("div");
  dCtl.className = "adv-row";
  dBody.appendChild(dCtl);
  let level = "counties";
  segmented(dCtl, { label: "Lugares", value: level, options: [{ value: "counties", label: "Municípios" }, { value: "metros", label: "Cidades" }, { value: "states", label: "Estados" }], onChange: (v) => { level = v; drawDeg(); } });
  const lv = () => data.levels[level];
  const litLens = app.lensById?.get("literacy");
  const litDom = robustDomain(counties.rows.map((r) => r.v.literacy), 0.02) || [0.74, 0.97];
  const litRamp = litLens?.ramp || RAMPS.seq;
  const litColor = colorScale({ type: "seq", domain: litDom, ramp: litRamp });
  const scatter = createScatter(dBody, {
    height: 300, points: [],
    x: { label: "Adultos com ensino superior", fmt: pctShort },
    y: { label: "Renda per capita (R$ por mês)", fmt: int, log: true }, // no "R$" on the ticks: they would run into the axis title
    size: { label: "População", fmt: compact, max: 14, min: 1.4 },
    color: (c) => litColor(c), colorLabel: "Alfabetização", colorFmt: (v) => pct(v),
    ariaLabel: "Dispersão: renda per capita contra adultos com ensino superior",
    onHover: (p) => link.hover(p ? rowsHighlight(lv(), [p.row]) : null),
    onClick: (p) => lv().focus(p.row),
    onBrush: (set) => {
      const sel = set ? lv().rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(lv(), sel, { dim: true }) : null, { frame: sel.length > 1 });
      selInfo.innerHTML = sel.length ? `<b>${int(sel.length)}</b> ${NOUN[level]} · ${compact(sel.reduce((a, r) => a + (r.v.population || 0), 0))} pessoas ${frameBtn()}<button type="button" class="adv-mini" data-clear>Limpar</button>` : "";
    },
  });
  dBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: litRamp, domain: litDom, fmt: pctShort, label: "Pessoas de 15+ que sabem ler e escrever" }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  dBody.appendChild(selInfo);
  const clearSel = () => { scatter.setSelected(null); link.base(null); selInfo.innerHTML = ""; };
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) clearSel(); });
  function drawDeg() {
    clearSel();
    const rows = lv().rows.filter((r) => fin(degree(r)) && fin(inc(r)));
    scatter.update({
      points: rows.map((r) => ({ key: r.key, x: degree(r), y: inc(r), s: r.v.population, c: literacy(r), label: r.name, sub: r.sub, row: r })),
      labels: topBy(rows, (r) => r.v.population, { n: 6 }).map((x) => x.r.key),
    });
  }
  drawDeg();

  // --- literacy -------------------------------------------------------------------------------------------------
  const bBody = section(el, { title: "Onde ainda falta ler e escrever", note: `Municípios pela taxa de alfabetização das pessoas de 15 anos ou mais (Censo 2022). No Brasil: ${pct(n.literacy)}. Passe o mouse sobre uma barra para contornar esses municípios.` });
  const bCtl = document.createElement("div");
  bCtl.className = "adv-row";
  bBody.appendChild(bCtl);
  bCtl.innerHTML = `<button type="button" class="adv-mini">Colorir o mapa pela alfabetização</button>`;
  bCtl.firstElementChild.addEventListener("click", () => picker.set("literacy"));
  const bHost = document.createElement("div");
  bBody.appendChild(bHost);
  const litHist = histogram(bHost, {
    values: counties.rows.map((r) => ({ key: r.key, v: r.v.literacy })), bins: 30, domain: [0.58, 1.02], height: 120,
    fmt: pctShort, unitLabel: "municípios", label: "Histograma da taxa de alfabetização dos municípios",
    colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp: litRamp })(t),
    markers: fin(n.literacy) ? [{ v: n.literacy, label: `Brasil ${pct(n.literacy)}` }] : [],
    onHover: (bin) => link.hover(bin ? rowsHighlight(counties, bin.keys.map((k) => counties.byKey.get(k)), { dim: true }) : null),
  });
  const litTable = createTable(bBody, {
    caption: "Alfabetização nos municípios", rank: true, maxHeight: 240, search: "Buscar municípios",
    rows: counties.rows.filter((r) => fin(r.v.literacy)),
    columns: [
      { key: "name", label: "Município", align: "l", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
      { key: "population", label: "Pessoas", value: (r) => r.v.population, text: (r) => compact(r.v.population) },
      { key: "literacy", label: "Alfabetização", short: "Alfabe&shy;tização", value: (r) => r.v.literacy, text: (r) => pct(r.v.literacy), bar: { max: 1, color: "rgba(154,114,201,.4)" } },
      { key: "bachelors", label: "Superior", value: (r) => r.v.bachelors, text: (r) => pct(r.v.bachelors), title: "Adultos de 25+ com ensino superior completo" },
    ],
    sort: { key: "literacy", dir: "asc" },
    onHover: (r) => link.hover(r ? rowsHighlight(counties, [r]) : null),
    onClick: (r) => counties.focus(r),
  });
  ctx.cleanup(() => litTable.destroy());

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["cempre", "censo_2022", ...(unis.length ? ["inep_capes"] : []), "ibge_regioes"], [
    "O pessoal ocupado em Ciência é contado onde fica a empresa (CEMPRE), não onde a pessoa mora, e cobre atividades inteiras: a recepcionista de um escritório de advocacia entra; a pesquisadora de um hospital, não. Só empresas e órgãos com CNPJ.",
    "O mapa de Ciência pinta cada cidade (Região Geográfica Imediata) pela parcela do seu pessoal ocupado.",
    "Ensino superior e alfabetização são do Censo 2022 por município; os valores de cidades e estados são médias dos municípios ponderadas pela população.",
    "As universidades são ordenadas pelos programas de pós-graduação com nota 7 da CAPES, não pelo tamanho nem pelo gasto com pesquisa.",
    ...(data.countiesOffMap ? [`${int(data.countiesOffMap)} dos menores municípios são menores que um hexágono; selecioná-los não contorna nada no mapa.`] : []),
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? lv().rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      const c = h.cell >= 0 ? counties.rowAtCell(h.cell) : null;
      litHist.setHot(c ? litHist.binOf(c.v.literacy)?.i ?? null : null);
      litTable.setHot(c ? c.key : null, false);
    },
    onEscape() {
      if (scatter.selected) { clearSel(); return true; }
      return false;
    },
  };
}

// "UNIVERSIDADE DE SÃO PAULO" → "Universidade de São Paulo" (names come in capitals from the source).
const SMALL = new Set(["de", "da", "do", "das", "dos", "e", "em"]);
const titleCase = (s) => String(s || "").toLocaleLowerCase("pt-BR").split(" ").map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toLocaleUpperCase("pt-BR") + w.slice(1))).join(" ");
