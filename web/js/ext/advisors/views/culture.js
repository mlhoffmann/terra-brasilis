// Culture advisor ("Keeper of Wonders"): wonders by published rule (wonders.json), declared religion and the federal
// disaster recognitions (counties.json columns; this edition has no disasters.json).
import { esc, fin, el as mk } from "../core/util.js";
import { compact, int, pct } from "../../../format.js";
import { barList, shareBar } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { section, tiles, segmented, mapPicker, sourcesHtml, topBy } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";
import { frameBox, focusPoint } from "../core/frame.js";

const KIND = {
  natural: { label: "Natureza", color: "#6aa84f" },
  university: { label: "Universidades", color: "#4a86d6" },
  landmark: { label: "Patrimônio", color: "#e0b54c" },
};
const RULE_TITLE = { national_park: "Unidades de conservação mais visitadas", research_university: "Universidades de pesquisa", world_heritage: "Patrimônio Mundial da Unesco" };
const DIS = [
  { id: "droughts", name: "Secas e estiagens", color: "#e0a04c" },
  { id: "floods", name: "Inundações e enxurradas", color: "#2fa4b8" },
  { id: "other", name: "Outros desastres", color: "#9a9aa8" },
];
const FAITH = [
  { id: "catholic", col: "catholic", name: "Católicos", color: "#e3b23c" },
  { id: "evangelical", col: "evangelical", name: "Evangélicos", color: "#4f7cc0" },
  { id: "none", col: "no_religion", name: "Sem religião", color: "#9a9aa8" },
];

export async function mount(ctx) {
  const { app, data, el, link } = ctx;
  const won = await app.loadData("wonders").catch(() => null);
  const { states: stLevel, metros, counties } = data.levels;
  const lensTrad = app.lensById?.get("faith_tradition"), lensEvan = app.lensById?.get("evangelical"), lensDis = app.lensById?.get("disasters");
  const otherOf = (r) => (fin(r.v.disasters) ? Math.max(0, r.v.disasters - (r.v.droughts || 0) - (r.v.floods || 0)) : null);
  const disOf = (r, id) => (id === "other" ? otherOf(r) : r.v[id]);

  // --- headline -------------------------------------------------------------------------------------------------
  const wonders = (won?.wonders || []).map((w) => ({ ...w, key: w.id }));
  const byKind = (k) => wonders.filter((w) => w.kind === k).length;
  const byRule = (id) => wonders.filter((w) => w.rule === id).length;
  const disTotal = counties ? counties.rows.reduce((a, r) => a + (r.v.disasters || 0), 0) : null;
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Maravilhas", value: int(wonders.length), sub: `${byRule("national_park")} áreas protegidas · ${byRule("research_university")} universidades · ${byRule("world_heritage")} sítios da Unesco` },
    { label: "Visitas a parques", value: fin(won?.national?.park_visits) ? compact(won.national.park_visits) : "–", sub: `unidades de conservação federais, ${won?.national?.park_visits_year || ""}` },
    { label: "Desastres reconhecidos", value: fin(disTotal) ? int(disTotal) : "–", sub: "atos federais, 2016–2025" },
  ]));

  // --- map colour -----------------------------------------------------------------------------------------------
  const mapRow = mk("div", "adv-sec adv-mapsec");
  el.appendChild(mapRow);
  const picker = mapPicker(ctx, mapRow, {
    value: "terrain", label: "Mapa",
    options: [
      { value: "terrain", label: "Terreno", lens: () => null },
      ...(lensTrad ? [{ value: "trad", label: "Maior religião", lens: () => "faith_tradition" }] : []),
      ...(lensEvan ? [{ value: "evan", label: "Evangélicos", lens: () => "evangelical" }] : []),
      ...(lensDis ? [{ value: "dis", label: "Desastres", lens: () => "disasters" }] : []),
    ],
  });

  // --- wonders --------------------------------------------------------------------------------------------------
  let wonderBars = [];
  const bubbles = ctx.bubbles("wonders", {
    rMax: 9, minR: 9, alpha: 0.28,
    tip: (b) => `<b>${esc(b.it.name)}</b><br>${esc(RULE_TITLE[b.it.rule] || b.it.kind)} nº ${b.it.rank} · ${esc(metricText(b.it))}${b.it.curated ? `<br><span class="sub">lista da Unesco, numerada pela ordem de inscrição</span>` : ""}`,
    onHover: (b) => { for (const w of wonderBars) w.setHot(b ? b.key : null); },
    onClick: (b) => flyTo(b.it),
  });
  if (won && wonders.length) {
    const wBody = section(el, { title: "Maravilhas", kicker: "Cada uma escolhida por uma regra publicada", note: "Passe o mouse sobre uma maravilha para achá-la no mapa; clique para ir até lá. As unidades de conservação são ordenadas pelas visitas e as universidades, pelos programas de pós-graduação nota 7 da CAPES; os sítios da Unesco seguem a ordem de inscrição." });
    let kind = "all";
    segmented(wBody, {
      label: "Tipo", value: kind,
      options: [{ value: "all", label: "Todas" }, ...Object.entries(KIND).filter(([k]) => byKind(k)).map(([k, v]) => ({ value: k, label: v.label }))],
      onChange: (v) => { kind = v; drawWonders(); },
    });
    const wHost = mk("div");
    wBody.appendChild(wHost);
    function drawWonders() {
      wHost.innerHTML = "";
      wonderBars = [];
      const vis = wonders.filter((w) => kind === "all" || w.kind === kind);
      for (const rule of won.rules || []) {
        const list = vis.filter((w) => w.rule === rule.id);
        if (!list.length) continue;
        wHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${esc(RULE_TITLE[rule.id] || rule.id)}</h4><p class="adv-note adv-rule">${esc(rule.text)}</p>`);
        const host = mk("div");
        wHost.appendChild(host);
        const val = (w) => (w.kind === "university" ? w.metrics?.programs7 : rule.curated ? null : w.metrics?.visits);
        wonderBars.push(barList(host, {
          rank: !rule.curated, compact: true, ariaLabel: RULE_TITLE[rule.id] || rule.id,
          rows: list.map((w) => ({ key: w.key, label: shortName(w), full: w.kind === "university" ? titleCase(w.name) : w.name, sub: w.state, value: val(w), text: metricText(w), color: KIND[w.kind]?.color })),
          onHover: (r) => {
            const w = r ? wonders.find((x) => x.key === r.key) : null;
            link.hover(w ? { cells: new Set(w.cells && w.cells.length ? w.cells : w.cell != null ? [w.cell] : []), label: shortName(w) } : null);
            bubbles.setHot(w ? w.key : null);
          },
          onClick: (r) => flyTo(wonders.find((x) => x.key === r.key)),
        }));
      }
      bubbles.set(vis.filter((w) => fin(w.x) && fin(w.y)).map((w) => ({ key: w.key, x: w.x, y: w.y, value: 1, color: KIND[w.kind]?.color || "#ccc", it: w })), { vMax: 1 });
    }
    drawWonders();
    wBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Marcas no mapa: <i class="dot" style="background:${KIND.natural.color}"></i>natureza · <i class="dot" style="background:${KIND.university.color}"></i>universidade · <i class="dot" style="background:${KIND.landmark.color}"></i>patrimônio cultural.</p>`);
  } else el.insertAdjacentHTML("beforeend", `<p class="adv-empty pad">O arquivo wonders.json não foi gerado.</p>`);
  function flyTo(w) {
    if (!w) return;
    if (w.cells && w.cells.length > 2) {
      const b = app.highlightBounds({ cells: new Set(w.cells) });
      if (b) return frameBox(app, b, { pad: 60, maxScale: 3 });
    }
    focusPoint(app, w.x, w.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3.2)));
  }

  // --- faith ----------------------------------------------------------------------------------------------------
  let faithBars = null, fLevel = "states";
  if (counties) {
    const fBody = section(el, { title: "Religião", kicker: "Censo 2022 (IBGE)", note: "Religião declarada pelas pessoas de 10 anos ou mais." });
    // Shares are of people aged 10+; residents weight the municípios, so sums over places are approximate.
    const agg = (rows) => {
      const a = { pop: 0, catholic: 0, evangelical: 0, none: 0 };
      for (const r of rows) {
        const p = r.v.population;
        if (!fin(p) || !fin(r.v.catholic)) continue;
        a.pop += p;
        for (const f of FAITH) a[f.id] += (r.v[f.col] || 0) * p;
      }
      return a;
    };
    const br = agg(counties.rows);
    const groupRows = (key) => { const m = new Map(); for (const r of counties.rows) { const k = r.v[key]; if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
    const byState = groupRows("state"), byCity = groupRows("cbsa");
    const aggCache = new Map();
    const shareOf = (r, id) => {
      if (r.level === "counties") return r.v[FAITH.find((f) => f.id === id).col];
      let a = aggCache.get(r);
      if (!a) aggCache.set(r, (a = agg((r.level === "states" ? byState : byCity).get(r.key) || [])));
      return a.pop > 0 ? a[id] / a.pop : null;
    };
    const tradCat = new Map((lensTrad?.categories || []).map((c) => [c.name, c.id]));
    const tradRows = (id) => counties.rows.filter((r) => (tradCat.get(r.v.faith_tradition) || r.v.faith_tradition) === id);
    const others = Math.max(0, br.pop - br.catholic - br.evangelical - br.none);
    fBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Como os brasileiros se declaram ≈</h4>`);
    shareBar(fBody, {
      parts: [
        ...FAITH.map((f) => ({ key: f.id, label: f.name, value: br[f.id], color: f.color, text: pct(br[f.id] / br.pop) })),
        { key: "others", label: "Outras religiões", value: others, color: "#8a5bb5", text: pct(others / br.pop) },
      ],
      onHover: (p) => {
        const rows = p && p.key !== "others" ? tradRows(p.key) : [];
        link.hover(rows.length ? rowsHighlight(counties, rows, { dim: true, label: `Municípios em que o maior grupo é: ${p.label.toLowerCase()}` }) : null);
      },
      onClick: () => picker.set("trad"),
    });
    const nTrad = FAITH.map((f) => `${int(tradRows(f.id).length)} ${f.name.toLowerCase()}`).join(" · ");
    fBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Maior grupo em cada município: ${nTrad}. "Maior" pode ser menos da metade dos moradores. Passe o mouse para ver esses municípios; clique para colorir o mapa pela maior religião.</p>`);
    let grp = "evangelical", order = "most";
    const sRow = mk("div", "adv-row");
    fBody.appendChild(sRow);
    segmented(sRow, { label: "Grupo", value: grp, options: FAITH.map((f) => ({ value: f.id, label: f.name })), onChange: (v) => { grp = v; drawFaith(); } });
    segmented(sRow, { label: "Áreas", value: fLevel, options: [{ value: "states", label: "Estados" }, { value: "metros", label: "Cidades" }, { value: "counties", label: "Municípios" }], onChange: (v) => { fLevel = v; drawFaith(); } });
    segmented(sRow, { label: "Ordem", value: order, options: [{ value: "most", label: "Mais" }, { value: "fewest", label: "Menos" }], onChange: (v) => { order = v; drawFaith(); } });
    const sHost = mk("div");
    fBody.appendChild(sHost);
    function drawFaith() {
      sHost.innerHTML = "";
      const lv = data.levels[fLevel], f = FAITH.find((x) => x.id === grp);
      const list = topBy(lv.rows, (r) => shareOf(r, grp), { n: 10, asc: order !== "most" });
      faithBars = barList(sHost, {
        rank: true, compact: true, max: 1, ariaLabel: `${f.name}: parcela das pessoas de 10 anos ou mais`,
        rows: list.map((x) => ({ key: x.r.key, label: x.r.name, sub: fLevel === "states" ? "" : x.r.sub, value: x.v, text: pct(x.v), color: f.color, row: x.r })),
        onHover: (x) => link.hover(x ? rowsHighlight(lv, [x.row], { dim: fLevel === "states" }) : null),
        onClick: (x) => lv.focus(x.row),
      });
    }
    drawFaith();
    fBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Os valores de estados e cidades são médias dos municípios ponderadas pela população (≈). "Outras religiões" reúne espíritas, umbanda e candomblé, outras e sem declaração.</p>`);
  }

  // --- disasters (counties.json columns) --------------------------------------------------------------------------
  let dState = null, dCounty = null;
  if (counties) {
    const dSec = section(el, { title: "Desastres", kicker: "Atlas Digital de Desastres (MIDR) · 2016–2025" });
    dSec.insertAdjacentHTML("beforeend", `<p class="adv-callout adv-caveat">${esc(lensDis?.note || "Um reconhecimento é um ato administrativo que depende de pedido da prefeitura, não uma medida do dano.")}</p>`);
    const hit = counties.rows.filter((r) => r.v.disasters > 0);
    const tot = Object.fromEntries(DIS.map((t) => [t.id, counties.rows.reduce((a, r) => a + (disOf(r, t.id) || 0), 0)]));
    dSec.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${int(disTotal)} reconhecimentos federais de emergência ou calamidade, por tipo</h4>`);
    shareBar(dSec, {
      parts: DIS.map((t) => ({ key: t.id, label: t.name, value: tot[t.id], color: t.color, text: int(tot[t.id]) })),
      onHover: (p) => link.hover(p ? rowsHighlight(counties, counties.rows.filter((r) => disOf(r, p.key) > 0), { dim: true, label: `Municípios com reconhecimento: ${p.label.toLowerCase()}` }) : null),
      onClick: () => picker.set("dis"),
    });
    dSec.insertAdjacentHTML("beforeend", `<p class="adv-note">${int(hit.length)} dos ${int(counties.rows.length)} municípios tiveram ao menos um reconhecimento no período. Clique na barra para colorir o mapa pelos desastres.</p>`);

    // States: sums over their municípios.
    const sAgg = new Map();
    for (const r of counties.rows) {
      if (!fin(r.v.disasters)) continue;
      let a = sAgg.get(r.v.state);
      if (!a) sAgg.set(r.v.state, (a = { total: 0, droughts: 0, floods: 0, n: 0, hit: 0 }));
      a.total += r.v.disasters; a.droughts += r.v.droughts || 0; a.floods += r.v.floods || 0; a.n++;
      if (r.v.disasters > 0) a.hit++;
    }
    const sRows = stLevel.rows.filter((r) => sAgg.has(r.key)).map((row) => ({ key: row.key, name: row.name, sub: row.key, row, ...sAgg.get(row.key) }));
    dSec.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Por estado</h4>`);
    dState = createTable(dSec, {
      caption: "Reconhecimentos de desastre por estado", rank: true, maxHeight: 240, search: "Buscar estados",
      rows: sRows,
      columns: [
        { key: "name", label: "Estado", align: "l", width: "minmax(0,2.2fr)", value: (r) => r.name, html: (r) => esc(r.name) },
        { key: "total", label: "Total", value: (r) => r.total, text: (r) => int(r.total), bar: { max: Math.max(...sRows.map((r) => r.total), 1), color: "rgba(207,106,74,.3)" }, title: "Reconhecimentos federais, 2016–2025, somados nos municípios do estado" },
        { key: "droughts", label: "Secas", value: (r) => r.droughts, text: (r) => int(r.droughts), title: "Reconhecimentos por seca ou estiagem" },
        { key: "floods", label: "Inundações", short: "Inun&shy;dações", value: (r) => r.floods, text: (r) => int(r.floods), title: "Reconhecimentos por inundação, enxurrada ou alagamento" },
        { key: "hit", label: "Municípios", short: "Muni&shy;cípios", value: (r) => r.hit / r.n, text: (r) => pct(r.hit / r.n, 0), title: "Parcela dos municípios do estado com ao menos um reconhecimento", hideBelow: 380 },
      ],
      sort: { key: "total", dir: "desc" },
      onHover: (r) => link.hover(r ? rowsHighlight(stLevel, [r.row], { dim: true }) : null),
      onClick: (r) => stLevel.focus(r.row),
    });
    ctx.cleanup(() => dState.destroy());

    // Municípios with the most recognitions.
    dSec.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Municípios com mais reconhecimentos</h4>`);
    dCounty = createTable(dSec, {
      caption: "Municípios por reconhecimentos de desastre", rank: true, maxHeight: 240, search: "Buscar municípios", rows: hit,
      columns: [
        { key: "name", label: "Município", align: "l", width: "minmax(0,1.6fr)", value: (r) => r.name, html: (r) => `${esc(r.name)} <span class="sub">${esc(r.sub)}</span>` },
        { key: "total", label: "Total", value: (r) => r.v.disasters, text: (r) => int(r.v.disasters), bar: { max: Math.max(...hit.map((r) => r.v.disasters), 1), color: "rgba(207,106,74,.3)" } },
        { key: "droughts", label: "Secas", value: (r) => r.v.droughts, text: (r) => int(r.v.droughts || 0) },
        { key: "floods", label: "Inundações", short: "Inun&shy;dações", value: (r) => r.v.floods, text: (r) => int(r.v.floods || 0) },
        { key: "population", label: "Pessoas", value: (r) => r.v.population, text: (r) => compact(r.v.population), hideBelow: 380 },
      ],
      sort: { key: "total", dir: "desc" },
      onHover: (r) => link.hover(r ? rowsHighlight(counties, [r]) : null),
      onClick: (r) => counties.focus(r),
    });
    ctx.cleanup(() => dCounty.destroy());
    dSec.insertAdjacentHTML("beforeend", `<p class="adv-note">Um mesmo município pode ser reconhecido mais de uma vez no ano.</p>`);
  }

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, [...(won?.sources || []), ...(counties ? ["censo_2022", "atlas_desastres"] : [])], [
    "Religião: o Censo pergunta a religião das pessoas de 10 anos ou mais; é declaração, não frequência a cultos. Somas por estado e cidade pesam os municípios pela população total e são aproximadas.",
    `Desastres: ${esc(lowerFirst(lensDis?.note || "um reconhecimento é um ato administrativo que depende de pedido da prefeitura, não uma medida do dano."))} Desastres sem pedido da prefeitura não aparecem.`,
    "As visitas são contadas de formas diferentes conforme a unidade de conservação, por isso áreas abertas, como as de proteção ambiental, não se comparam diretamente com parques de entrada controlada.",
    "As universidades são ordenadas pelos programas de pós-graduação com nota 7 da CAPES; não há dado de gasto com pesquisa. Os sítios da Unesco são todos os que cabem no mapa, sem ranking.",
  ]));

  const api = {
    onMapHover(h) {
      const owner = h.cell >= 0 ? app.w.raw.owner[h.cell] : -1;
      const sr = owner >= 0 ? stLevel.rows[owner] : null;
      dState?.setHot(sr ? sr.key : null, false);
      const c = h.cell >= 0 && counties ? counties.rowAtCell(h.cell) : null;
      dCounty?.setHot(c ? c.key : null, false);
      const fr = fLevel === "states" ? sr : h.cell >= 0 ? (fLevel === "metros" ? metros.rowAtCell(h.cell) : c) : null;
      faithBars?.setHot(fr ? fr.key : null);
      if (h.item?.kind === "wonder") for (const w of wonderBars) w.setHot(h.item.data?.id ?? null);
    },
    onMapClick(ev) {
      if (ev.item?.kind !== "wonder") return false;
      flyTo(wonders.find((w) => w.id === ev.item.data?.id));
      return true;
    },
  };
  return api;
}

function metricText(w) {
  const m = w.metrics || {};
  if (w.kind === "university") return fin(m.programs7) ? `${int(m.programs7)} programas nota 7` : "–";
  if (fin(m.visits)) return `${compact(m.visits)} visitas`;
  return fin(m.designated) ? `inscrito em ${m.designated}` : m.type === "natural" ? "patrimônio natural" : "patrimônio cultural";
}

const lowerFirst = (s) => s.charAt(0).toLocaleLowerCase("pt-BR") + s.slice(1);

// Shorter labels for the long official names of protected areas.
const shortName = (w) => String(w.short || w.name || "").replace(/^Área de Proteção Ambiental\b/, "APA").replace(/^Reserva Extrativista\b/, "Resex").replace(/^Monumento Natural\b/, "Mona");

// "UNIVERSIDADE DE SÃO PAULO" → "Universidade de São Paulo" (names come in capitals from the source).
const SMALL = new Set(["de", "da", "do", "das", "dos", "e", "em"]);
const titleCase = (s) => String(s || "").toLocaleLowerCase("pt-BR").split(" ").map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toLocaleUpperCase("pt-BR") + w.slice(1))).join(" ");
