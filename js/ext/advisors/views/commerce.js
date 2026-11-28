// Transport advisor (id "commerce"): the busiest airports and the road and rail network (infrastructure.json).
// This edition has no trade.json (freight flows) and no ports.
import { esc, fin, el as mk } from "../core/util.js";
import { compact, int, pct } from "../../../format.js";
import { barList, sizeLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { section, tiles, segmented, sourcesHtml } from "../core/view.js";
import { rowsHighlight } from "../core/data.js";
import { focusPoint } from "../core/frame.js";

const AIR_COLOR = "#e6cf86", INTL_COLOR = "#4f9ad6";
const HUB_ORDER = { L: 0, M: 1, S: 2, N: 3 };

export async function mount(ctx) {
  const { app, el, link, data } = ctx;
  const infra = await app.loadData("infrastructure").catch(() => null);
  if (!infra) {
    el.innerHTML = `<p class="adv-empty pad">O arquivo infrastructure.json não foi gerado, por isso este conselheiro não tem o que mostrar.</p>`;
    return {};
  }
  const stLevel = data.levels.states;
  const v = infra.vintage || {};
  const airports = (infra.airports || []).filter((a) => fin(a.enplanements)).map((a) => ({ ...a, key: `a${a.id}` })).sort((a, b) => b.enplanements - a.enplanements);
  const hubName = (a) => infra.hubs?.[a.hub] || "Aeroporto";
  const year = airports[0]?.year;
  const totalPax = airports.reduce((s, a) => s + a.enplanements, 0);
  const totalIntl = airports.reduce((s, a) => s + (a.international || 0), 0);
  const topAir = airports[0];

  // --- headline -------------------------------------------------------------------------------------------------
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Passageiros", value: airports.length ? compact(totalPax) : "–", sub: `${int(airports.length)} aeroportos${year ? `, ${year}` : ""}` },
    { label: "Mais movimentado", value: topAir ? compact(topAir.enplanements) : "–", sub: topAir ? `${topAir.id} · ${topAir.city || topAir.name}` : "" },
    { label: "Internacionais", value: airports.length ? compact(totalIntl) : "–", sub: totalPax > 0 ? `${pct(totalIntl / totalPax)} dos passageiros` : "" },
  ]) + `<p class="adv-callout">Passageiros são embarques mais desembarques no ano (ANAC): quem voa entre dois aeroportos brasileiros é contado nos dois. Portos e fluxos de carga não entram nesta edição.</p>`);

  // --- airports ---------------------------------------------------------------------------------------------------
  let airBars = null, airTable = null, stateBars = null, airBubbles = null;
  const airHover = (a) => {
    link.hover(a ? { cells: new Set(a.cell != null ? [a.cell] : []), label: `${a.id} · ${a.name}` } : null);
    airBubbles?.setHot(a ? a.key : null);
  };
  const byKey = new Map(airports.map((a) => [a.key, a]));
  const aBody = section(el, { title: "Aeroportos", kicker: esc(v.airports || "ANAC"), note: esc(infra.rules?.airports || "") });
  let aMode = "pax";
  const aHost = mk("div");
  segmented(aBody, { label: "Ordenar por", value: aMode, options: [{ value: "pax", label: "Passageiros" }, { value: "intl", label: "Internacionais" }], onChange: (x) => { aMode = x; drawAir(); } });
  aBody.appendChild(aHost);
  function drawAir() {
    aHost.innerHTML = "";
    const k = aMode === "pax" ? "enplanements" : "international";
    const list = airports.filter((a) => fin(a[k]) && a[k] > 0).sort((a, b) => b[k] - a[k]).slice(0, 15);
    airBars = barList(aHost, {
      rank: true, ariaLabel: aMode === "pax" ? "Aeroportos com mais passageiros" : "Aeroportos com mais passageiros internacionais",
      rows: list.map((a) => ({
        key: a.key, label: `${a.id} ${a.city || a.name}`, full: a.name, value: a[k], text: compact(a[k]),
        sub: aMode === "pax" ? a.state : `${pct(a.international / a.enplanements, 0)} do aeroporto`,
        color: aMode === "pax" ? AIR_COLOR : INTL_COLOR,
      })),
      onHover: (r) => airHover(r ? byKey.get(r.key) : null),
      onClick: (r) => flyTo(byKey.get(r.key)),
    });
    aHost.insertAdjacentHTML("beforeend", `<p class="adv-note">${aMode === "pax" ? `Passageiros embarcados e desembarcados${year ? ` em ${year}` : ""}, voos domésticos e internacionais.` : `Passageiros embarcados e desembarcados em voos internacionais${year ? ` em ${year}` : ""}.`} Passe o mouse para achar o aeroporto no mapa; clique para ir até ele.</p>`);
  }
  drawAir();

  aBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Todos os ${int(airports.length)} aeroportos</h4>`);
  airTable = createTable(aBody, {
    caption: "Aeroportos por passageiros", rank: true, maxHeight: 260, search: "Buscar aeroportos", rows: airports,
    searchText: (a) => `${a.id} ${a.name} ${a.city || ""} ${a.state || ""}`,
    columns: [
      { key: "name", label: "Aeroporto", align: "l", width: "minmax(0,1.7fr)", value: (a) => a.city || a.name, html: (a) => `<b>${esc(a.id)}</b> ${esc(a.city || a.name)} <span class="sub">${esc(a.state || "")}</span>`, tip: (a) => `${a.id} · ${a.name}` },
      { key: "hub", label: "Porte", align: "l", width: "62px", value: (a) => HUB_ORDER[a.hub] ?? 9, text: (a) => hubName(a).replace(/^Aeroporto\s+/i, ""), tip: (a) => hubName(a), hideBelow: 380 },
      { key: "pax", label: "Passageiros", short: "Passa&shy;geiros", value: (a) => a.enplanements, text: (a) => compact(a.enplanements), bar: { max: Math.max(1, topAir?.enplanements || 0), color: "rgba(230,207,134,.3)" } },
      { key: "intl", label: "Internacionais", short: "Interna&shy;cionais", value: (a) => a.international || 0, text: (a) => (a.international > 0 ? compact(a.international) : "0") },
    ],
    sort: { key: "pax", dir: "desc" },
    onHover: (a) => airHover(a),
    onClick: (a) => flyTo(a),
  });
  ctx.cleanup(() => airTable.destroy());

  // --- passengers by state ----------------------------------------------------------------------------------------
  const sBody = section(el, { title: "Passageiros por estado", note: "Soma dos aeroportos de cada estado. Passe o mouse para destacar o estado no mapa; clique para abri-lo." });
  const stAgg = new Map();
  for (const a of airports) {
    let s = stAgg.get(a.state);
    if (!s) stAgg.set(a.state, (s = { pax: 0, n: 0 }));
    s.pax += a.enplanements; s.n++;
  }
  const stRows = [...stAgg].map(([abbr, s]) => ({ abbr, row: stLevel.byKey.get(abbr), ...s })).sort((a, b) => b.pax - a.pax);
  stateBars = barList(sBody, {
    rank: true, compact: true, ariaLabel: "Passageiros por estado",
    rows: stRows.map((s) => ({ key: s.abbr, label: s.row?.name || s.abbr, sub: `${int(s.n)} ${s.n === 1 ? "aeroporto" : "aeroportos"}`, value: s.pax, text: compact(s.pax), color: AIR_COLOR, row: s.row })),
    onHover: (r) => link.hover(r?.row ? rowsHighlight(stLevel, [r.row], { dim: true }) : null),
    onClick: (r) => { if (r.row) stLevel.focus(r.row); },
  });

  // --- on the map: circles for airports -------------------------------------------------------------------------
  const mBody = section(el, { title: "No mapa" });
  let show = "all";
  segmented(mBody, {
    label: "Mostrar", value: show,
    options: [{ value: "all", label: "Todos" }, { value: "hubs", label: "Grandes e médios" }, { value: "intl", label: "Com voo internacional" }, { value: "none", label: "Nenhum" }],
    onChange: (x) => { show = x; drawSites(); },
  });
  const sizeBox = mk("div");
  mBody.appendChild(sizeBox);
  airBubbles = ctx.bubbles("airports", {
    rMax: 18, alpha: 0.5,
    tip: (b) => `<b>${esc(b.it.id)} · ${esc(b.it.name)}</b><br>${esc(hubName(b.it))} · <b>${compact(b.it.enplanements)}</b> passageiros${b.it.international > 0 ? `<br><span class="sub">${compact(b.it.international)} internacionais</span>` : ""}`,
    onHover: (b) => { airBars?.setHot(b ? b.key : null); airTable?.setHot(b ? b.key : null, false); },
    onClick: (b) => { airBars?.setHot(b.key); flyTo(b.it); },
  });
  function drawSites() {
    const aMax = Math.max(1, topAir?.enplanements || 0);
    const vis = show === "none" ? [] : airports.filter((a) => (show === "hubs" ? a.hub === "L" || a.hub === "M" : show === "intl" ? a.international > 0 : true));
    airBubbles.set(vis.map((a) => ({ key: a.key, x: a.x, y: a.y, value: a.enplanements, color: AIR_COLOR, it: a })), { vMax: aMax });
    sizeBox.innerHTML = vis.length ? sizeLegend([1e6, 20e6], (x) => 18 * Math.sqrt(x / aMax), (x) => `${int(x / 1e6)} mi`, `${int(vis.length)} aeroportos: passageiros no ano`) : "";
  }
  drawSites();

  // --- roads and rail: the counts and rules (the map-art layers draw them; switches live in the Map menu) -------
  const nRoad = [], nRail = [];
  for (const r of infra.roads || []) nRoad[r[2]] = (nRoad[r[2]] || 0) + 1;
  for (const r of infra.rail || []) nRail[r[2]] = (nRail[r[2]] || 0) + 1;
  if ((infra.roads || []).length || (infra.rail || []).length) {
    const nBody = section(el, { title: "Rodovias e ferrovias", open: false });
    const toggles = (() => { try { return app.ui.mapToggles?.() || []; } catch { return []; } })();
    const links = (list, counts) => (list || []).map((c, i) => `<b>${esc(c.name)}</b>: ${int(counts[i] || 0)} ligações entre hexágonos`).join(" · ");
    nBody.innerHTML = `<p class="adv-note">${links(infra.road_classes, nRoad)}<br>${links(infra.rail_tiers, nRail)}</p>
      <p class="adv-note">${esc(infra.rules?.roads || "")}</p><p class="adv-note">${esc(infra.rules?.rail || "")}</p>
      ${toggles.length ? `<p class="adv-note">Rodovias, ferrovias e aeroportos podem ser ligados ou desligados no menu <b>Mapa</b>.</p>` : ""}`;
  }
  function flyTo(p) {
    if (!p) return;
    focusPoint(app, p.x, p.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3)));
  }

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, infra.sources || [], [
    "Passageiros são embarques mais desembarques: a soma dos aeroportos conta duas vezes cada viagem doméstica, uma em cada ponta. Não é o número de viajantes.",
    "Só entram aeroportos com pelo menos 10 mil passageiros no ano. Não há dado de carga aérea nem a variação sobre o ano anterior.",
    "Portos e fluxos de carga entre regiões não entram nesta edição.",
    "As rodovias e ferrovias do Natural Earth são desenho de mapa, não estatística: um traçado simplificado, sem o nome das rodovias, e parte da malha ferroviária está desativada.",
  ]));

  return {
    onMapHover(h) {
      if (h.item?.kind === "airport") { airBars?.setHot(`a${h.item.data?.id}`); airTable?.setHot(`a${h.item.data?.id}`, false); }
      const owner = h.cell >= 0 ? app.w.raw.owner[h.cell] : -1;
      const sr = owner >= 0 ? stLevel.rows[owner] : null;
      stateBars?.setHot(sr ? sr.key : null);
    },
    onMapClick(ev) {
      if (ev.item?.kind === "airport") { flyTo(ev.item.data); return true; }
      return false;
    },
  };
}
