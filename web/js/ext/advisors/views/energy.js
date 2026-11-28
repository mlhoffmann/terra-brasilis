// Energy & Resources advisor: the mapped power sites, mining municípios (CFEM) and oil & gas fields.
import { esc, fin } from "../core/util.js";
import { fmtValue, mw, int, count3, money } from "../core/fmt.js";
import { barList, shareBar, stackedBars, sizeLegend } from "../core/charts.js";
import { createTable } from "../core/table.js";
import { section, tiles, chips, sourcesHtml } from "../core/view.js";
import { frameBox, focusPoint } from "../core/frame.js";
import { glyph } from "../../../ui/icon.js";

const GROUPS = [
  { id: "thermal", label: "Térmicas e nuclear", types: ["nuclear", "coal_plant", "gas_plant", "biomass"] },
  { id: "water", label: "Hidrelétricas", types: ["hydro"] },
  { id: "renew", label: "Eólica e solar", types: ["wind", "solar"] },
  { id: "mines", label: "Minérios", types: ["iron", "gold", "copper", "bauxite", "niobium", "other_ore", "coal_mine"] },
  { id: "plays", label: "Petróleo e gás", types: ["oil", "gas"] },
];

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const res = app.data.resources;
  if (!res) {
    el.innerHTML = `<p class="adv-empty pad">O arquivo resources.json não foi gerado, então não há o que mostrar aqui.</p>`;
    return {};
  }
  const types = res.types;
  const typeById = new Map(types.map((t) => [t.id, t]));
  const items = res.items.map((it, i) => ({ ...it, idx: i, key: String(i) }));
  const nat = res.summary?.national || {};
  const isMW = (t) => typeById.get(t)?.unit === "MW";
  // Each type has its own unit (MW, R$ de CFEM/ano, boe/dia): a value is always written in its type's unit.
  const valText = (t, v) => {
    if (!fin(v)) return "–";
    const u = t?.unit || "";
    if (u === "MW") return mw(v);
    if (u.startsWith("R$")) return money(v);
    return `${Math.abs(v) >= 1e4 ? count3(v) : fmtValue("float", v)}${u ? ` ${u}` : ""}`;
  };
  const groupTotal = (id) => {
    const ts = GROUPS.find((g) => g.id === id).types.filter((t) => typeById.has(t));
    return { count: ts.reduce((a, t) => a + (nat[t]?.count || 0), 0), value: ts.reduce((a, t) => a + (nat[t]?.value || 0), 0), type: typeById.get(ts[0]), ts };
  };
  const mwTypes = types.filter((t) => t.unit === "MW");
  const states = app.data.states || [];
  const stateIdx = new Map(states.map((s, i) => [s.abbr, i]));
  // Draw groups in GROUPS order, plus any type the groups do not list.
  const listed = new Set(GROUPS.flatMap((g) => g.types));
  const groups = GROUPS.map((g) => ({ ...g, types: g.types.filter((t) => typeById.has(t)) })).filter((g) => g.types.length);
  const extra = types.filter((t) => !listed.has(t.id)).map((t) => t.id);
  if (extra.length) groups.push({ id: "other", label: "Outros", types: extra });

  const st = { on: new Set(types.map((t) => t.id)), min: 0, state: null };
  ctx.setShowResources(true);

  // --- headline -------------------------------------------------------------------------------------------------
  const totalMW = mwTypes.reduce((a, t) => a + (nat[t.id]?.value || 0), 0);
  const sites = mwTypes.reduce((a, t) => a + (nat[t.id]?.count || 0), 0);
  // Minerals are all in R$ of CFEM per year and oil and gas both in boe per day, so each group adds up on its own.
  const mines = groupTotal("mines"), plays = groupTotal("plays");
  const owner = app.w.raw.owner;
  const offshore = items.filter((it) => plays.ts.includes(it.type) && !(owner[it.cell] >= 0)).length;
  const top = el.appendChild(document.createElement("div"));
  top.innerHTML = tiles([
    { label: "Potência mapeada", value: mw(totalMW), sub: `${int(sites)} sítios` },
    { label: "Minérios", value: money(mines.value), sub: `de CFEM/ano · ${int(mines.count)} municípios` },
    { label: "Petróleo e gás", value: count3(plays.value), sub: `boe/dia · ${int(plays.count)} hexágonos, ${int(offshore)} no mar` },
  ]) + `<p class="adv-callout">${esc(res.summary?.note || "Totais só dos sítios desenhados no mapa.")}</p>`;

  // --- national mix ---------------------------------------------------------------------------------------------
  const mixBody = section(el, { title: "A matriz elétrica no mapa", kicker: "Usinas acima do corte de cada tipo", note: "Potência das usinas desenhadas no mapa, por tipo. As usinas pequenas não entram, então esta <b>não</b> é a capacidade instalada do país: mostra onde ficam as grandes usinas e o que as move." });
  const mixParts = mwTypes.map((t) => ({ key: t.id, label: t.name, value: nat[t.id]?.value || 0, color: t.color, text: mw(nat[t.id]?.value), icon: glyph(t, 14) })).sort((a, b) => b.value - a.value);
  const mixHover = (p) => {
    if (!p) { link.hover(null); bubbles.setSelected(null); return; }
    const set = new Set(visible().filter((it) => it.type === p.key).map((it) => it.idx));
    link.hover({ resources: set, dimOthers: true });
    bubbles.setSelected(new Set(visible().filter((it) => it.type === p.key).map((it) => it.key)));
  };
  const solo = (typeId) => {
    const only = st.on.size === 1 && st.on.has(typeId);
    st.on = only ? new Set(types.map((t) => t.id)) : new Set([typeId]);
    typeChips.set(st.on);
    apply();
  };
  shareBar(mixBody, { parts: mixParts, legend: false, onHover: mixHover, onClick: (p) => solo(p.key) });
  const mixBars = barList(mixBody, {
    rows: mixParts.map((p) => ({ ...p, sub: `${int(nat[p.key]?.count || 0)} sítios` })),
    onHover: mixHover, onClick: (p) => solo(p.key), ariaLabel: "Potência mapeada por tipo",
  });

  // --- filters --------------------------------------------------------------------------------------------------
  const fBody = section(el, { title: "Filtrar o mapa", note: "Ligue e desligue os tipos (Alt+clique mostra só um). O mapa escurece o terreno e desenha cada usina como um círculo do tamanho da sua potência." });
  const typeChips = chips(fBody, {
    label: "Tipos de recurso",
    items: groups.flatMap((g) => g.types.map((t) => {
      const ty = typeById.get(t);
      return { key: t, label: ty.name, color: ty.color, icon: glyph(ty, 13), count: nat[t]?.count ?? null };
    })),
    onChange: (on) => { st.on = on; apply(); },
  });
  const quick = document.createElement("div");
  quick.className = "adv-row";
  quick.innerHTML = groups.map((g) => `<button type="button" class="adv-mini" data-g="${g.id}">${esc(g.label)}</button>`).join("") +
    `<button type="button" class="adv-mini" data-g="all">Todos</button><button type="button" class="adv-mini" data-g="none">Nenhum</button>`;
  fBody.appendChild(quick);
  quick.addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]")?.dataset.g;
    if (!g) return;
    st.on = g === "all" ? new Set(types.map((t) => t.id)) : g === "none" ? new Set() : new Set(groups.find((x) => x.id === g).types);
    typeChips.set(st.on);
    apply();
  });
  const slider = document.createElement("div");
  slider.className = "adv-slider";
  slider.innerHTML = `<label><span>Potência mínima</span><input type="range" min="0" max="3000" step="100" value="0" aria-label="Potência mínima das usinas, em MW"><b>Qualquer</b></label>
    <p class="adv-note adv-min-note" hidden>Os minérios e os campos de petróleo e gás ficam ocultos enquanto houver um mínimo: não são medidos em MW.</p>`;
  fBody.appendChild(slider);
  const range = slider.querySelector("input");
  range.addEventListener("input", () => {
    st.min = +range.value;
    slider.querySelector("b").textContent = st.min ? `≥ ${int(st.min)} MW` : "Qualquer";
    slider.querySelector(".adv-min-note").hidden = !st.min;
    apply();
  });
  const stateChip = document.createElement("div");
  stateChip.className = "adv-row adv-filterbar";
  fBody.appendChild(stateChip);
  stateChip.addEventListener("click", (e) => { if (e.target.closest("[data-clear-state]")) setState(null); });
  const legendBox = document.createElement("div");
  fBody.appendChild(legendBox);

  // --- top sites ------------------------------------------------------------------------------------------------
  const tBody = section(el, { title: "Sítios", note: "Todos os sítios do mapa que passam pelos filtros. Passe o mouse para achar um no mapa; clique para ir até ele." });
  const sizeSort = (r) => (isMW(r.type) && fin(r.value) ? r.value : null);
  const table = createTable(tBody, {
    caption: "Sítios de recursos no mapa",
    search: "Buscar sítios, UFs, municípios",
    searchText: (r) => `${r.name} ${r.state || ""} ${r.detail || ""} ${typeById.get(r.type)?.name || ""}`,
    rank: true,
    columns: [
      { key: "name", label: "Sítio", align: "l", width: "minmax(0,1.7fr)", value: (r) => r.name, html: (r) => `<span class="ic">${glyph(typeById.get(r.type), 13)}</span>${esc(r.name)}` },
      { key: "type", label: "Tipo", align: "l", width: "minmax(0,1fr)", value: (r) => typeById.get(r.type)?.name, text: (r) => typeById.get(r.type)?.name || r.type },
      { key: "state", label: "UF", align: "l", width: "40px", value: (r) => r.state, text: (r) => r.state || "–" },
      { key: "value", label: "Tamanho", width: "minmax(0,1.05fr)", value: sizeSort, text: (r) => sizeText(r), title: "Ordenar pela potência (MW; as outras unidades ficam no fim)" },
    ],
    rows: [],
    sort: { key: "value", dir: "desc" },
    maxHeight: 300,
    onHover: (r) => {
      link.hover(r ? { resources: new Set([r.idx]), dimOthers: true, label: r.name } : null);
      bubbles.setHot(r ? r.key : null);
    },
    onClick: (r) => flyTo(r),
  });
  function sizeText(r) {
    return valText(typeById.get(r.type), r.value);
  }
  function flyTo(r) {
    focusPoint(app, r.x, r.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3.2)));
  }

  // --- per state ------------------------------------------------------------------------------------------------
  const sBody = section(el, { title: "Potência por estado", note: "Potência mapeada em cada estado, por tipo. Clique em um estado para filtrar tudo por ele; clique de novo para limpar." });
  const stateRows = states
    .map((s, i) => ({ key: s.abbr, label: s.name, idx: i, parts: s.energy?.by_type || {}, total: s.energy?.total || 0, text: mw(s.energy?.total) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const stacks = stackedBars(sBody, {
    rows: stateRows, keys: mwTypes.map((t) => ({ key: t.id, label: t.name, color: t.color })), fmt: (v) => mw(v),
    ariaLabel: "Potência mapeada por estado",
    onHover: (x) => {
      if (!x) return link.hover(null);
      const sIdx = x.row.idx;
      const set = x.part ? new Set(items.filter((it) => it.state === x.row.key && it.type === x.part).map((it) => it.idx)) : undefined;
      link.hover({ states: new Set([sIdx]), resources: set, dimOthers: true, label: x.part ? `${x.row.label}: ${typeById.get(x.part)?.name || x.part}` : x.row.label });
    },
    onClick: (x) => setState(st.state === x.row.key ? null : x.row.key, true),
  });
  const noPower = states.filter((s) => !(s.energy?.total > 0)).map((s) => s.abbr);
  if (noPower.length) sBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Sem usina no mapa: ${esc(noPower.join(", "))}.</p>`);

  // --- explainer ------------------------------------------------------------------------------------------------
  const eBody = section(el, { title: "O que os símbolos significam", note: "Cada tipo de recurso, o corte que um sítio precisa passar para entrar no mapa e de onde vêm os dados." });
  eBody.innerHTML = groups.map((g) => `<h4 class="adv-h4">${esc(g.label)}</h4>${g.types.map((t) => {
    const ty = typeById.get(t);
    const s = nat[t] || {};
    const src = data.source(ty.source);
    const total = fin(s.value) ? valText(ty, s.value) : "";
    return `<div class="adv-explain" style="--cc:${esc(ty.color)}"><span class="ic">${glyph(ty, 22)}</span><div>
      <b>${esc(ty.name)}</b> <span class="sub">${int(s.count || 0)} no mapa${total ? ` · ${esc(total)}` : ""} · medido em ${esc(ty.unit)}</span>
      <p>${esc(ty.description)}</p><span class="src">Fonte: ${esc(src ? `${src.title} (${src.vintage || src.publisher})` : ty.source)}</span></div></div>`;
  }).join("")}`).join("");

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["aneel_siga", "anm_cfem", "anp_producao"], [
    "Só entram os sítios acima do corte de cada tipo (hidrelétricas de 250 MW ou mais, eólicas somadas por hexágono a partir de 300 MW, e assim por diante), então os totais <b>não</b> são a capacidade do estado nem do país.",
    "A potência é a outorgada pela ANEEL (MW), não a energia gerada: uma usina solar de 1.000 MW gera bem menos em um ano do que uma nuclear de 1.000 MW.",
    "Os minérios mostram a CFEM (o royalty da mineração) que o município recolheu em um ano, em reais; o ícone fica na sede do município, não na mina, e só aparece a produção declarada.",
    "Petróleo e gás são a produção dos campos da ANP em barris de óleo equivalente por dia, somada por hexágono. A maior parte vem de campos no mar, em hexágonos que não pertencem a nenhum estado do mapa; a UF mostrada é a do registro do campo.",
    "MW, reais de CFEM e boe/dia são unidades diferentes: nunca são somadas entre si.",
  ]));

  // --- map ------------------------------------------------------------------------------------------------------
  const bubbles = ctx.bubbles("sites", {
    rMax: 24,
    tip: (b) => {
      const it = b.it, t = typeById.get(it.type);
      return `<b>${esc(it.name)}</b><br>${esc(t.name)} · <b>${esc(valText(t, it.value))}</b>${it.state ? ` · ${esc(it.state)}` : ""}${it.detail ? `<br><span class="sub">${esc(it.detail)}</span>` : ""}`;
    },
    onHover: (b) => table.setHot(b ? b.key : null),
    onClick: (b) => { table.setHot(b.key); flyTo(b.it); },
  });

  function visible() {
    return items.filter((it) => st.on.has(it.type) && (!st.min || (isMW(it.type) && fin(it.value) && it.value >= st.min)) && (!st.state || it.state === st.state));
  }

  function setState(abbr, fly = false) {
    st.state = abbr;
    stacks.setSelected(abbr);
    apply();
    if (abbr && fly) {
      const b = app.highlightBounds({ states: new Set([stateIdx.get(abbr)]) });
      if (b) frameBox(app, b, { pad: 30, maxScale: 2.6 });
    }
  }

  function apply() {
    const typesOn = st.min ? new Set([...st.on].filter(isMW)) : st.on;
    const all = typesOn.size === types.length && !st.min;
    ctx.setResourceFilter(all ? null : { types: new Set(typesOn), minValue: st.min || undefined });
    const vis = visible();
    table.setRows(vis);
    const mwVis = vis.filter((it) => isMW(it.type) && fin(it.value));
    const vMax = Math.max(1, ...items.filter((it) => isMW(it.type) && fin(it.value)).map((it) => it.value));
    bubbles.set(mwVis.map((it) => ({ key: it.key, x: it.x, y: it.y, value: it.value, color: typeById.get(it.type).color, it })), { vMax });
    const sIdx = st.state ? stateIdx.get(st.state) : null;
    link.base({ dimOthers: true, states: sIdx != null ? new Set([sIdx]) : undefined });
    stateChip.innerHTML = st.state
      ? `<span class="adv-fchip">Estado: <b>${esc(states[sIdx]?.name || st.state)}</b> · ${int(vis.length)} sítios<button type="button" data-clear-state aria-label="Limpar o filtro de estado">✕</button></span>`
      : "";
    const r = (v) => 24 * Math.sqrt(v / vMax);
    legendBox.innerHTML = sizeLegend([250, 1000, 4000].filter((v) => v <= vMax * 1.2), r, (v) => `${int(v)} MW`, "Área do círculo = potência");
    mixBars.setSelected(st.on.size === 1 ? [...st.on][0] : null);
  }
  apply();

  return {
    onMapHover(h) {
      if (h.resource) {
        const it = items[res.items.indexOf(h.resource)];
        if (it) table.setHot(it.key);
      }
    },
    onEscape() {
      if (st.state) { setState(null); return true; }
      return false;
    },
    destroy() {},
  };
}
