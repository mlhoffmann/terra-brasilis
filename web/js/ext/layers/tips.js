// Hover tooltips for the map-art layers (HTML strings; every data value is escaped). Each says where the number comes
// from and the caveat that matters for it (airports: ANAC passengers; wonders: the rule text of wonders.json; the
// trade arc is a drawing aid). Ports, forts, ranges and trade routes have no data in the Brazilian edition.
import { esc, compact, int, dec } from "../../format.js";
import { FORT_KINDS, fortKind, WONDER_KINDS } from "../../render/art/sites.js";
import { MODE_STYLE } from "../../render/art/improvements.js";

const muted = (s) => `<span class="muted">${s}</span>`;
const num = (n, d = 1) => (n == null || !Number.isFinite(n) ? "–" : compact(n));
const sign = (x) => (x > 0 ? "+" : x < 0 ? "−" : "±");
// "47,1 mi de passageiros", "650 mil passageiros", "812 passageiros" (pt-BR: "de" only after mi / bi / tri).
const de = (n) => (Math.abs(n) >= 1e6 ? " de" : "");

function usd(n) {
  if (n == null || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return `R$ ${dec(n / 1e12, 2)} trilhões`;
  if (a >= 1e9) return `R$ ${dec(n / 1e9, a >= 1e10 ? 1 : 2)} bilhões`;
  if (a >= 1e6) return `R$ ${dec(n / 1e6, 1)} milhões`;
  return `R$ ${int(n)}`;
}

// Fallbacks only: infrastructure.json `hubs` carries the names of this edition.
const HUB_NAME = { L: "Aeroporto grande", M: "Aeroporto médio", S: "Aeroporto pequeno", N: "Aeroporto regional" };
const PORT_TYPE = { coastal: "Porto marítimo", great_lakes: "Porto lacustre", inland: "Porto fluvial" };
const HERITAGE_TYPE = { cultural: "Bem cultural", natural: "Bem natural", misto: "Bem misto", mixed: "Bem misto" };

export const tips = {
  port(p, m) {
    const yr = p.year ?? "";
    const lines = [
      `<b>${esc(p.name)}</b> ${muted(`${esc(PORT_TYPE[p.type] || "Porto")}${p.state ? `, ${esc(p.state)}` : ""}`)}`,
      `#${esc(p.rank)} em tonelagem · <b>${num(p.tons)}</b>${de(p.tons)} toneladas${yr ? ` (${esc(yr)})` : ""}`,
    ];
    if (p.foreign != null || p.domestic != null) lines.push(`Longo curso ${num(p.foreign)} · cabotagem ${num(p.domestic)}`);
    if (p.imports != null || p.exports != null) lines.push(`Importações ${num(p.imports)} · exportações ${num(p.exports)}`);
    lines.push(muted("Posicionado no centro da área do porto (portos fluviais longos são aproximados)."));
    return lines.join("<br>");
  },
  airport(a, m) {
    const lines = [`<b>${esc(a.id)} · ${esc(a.name)}</b> ${muted(esc([a.city, a.state].filter(Boolean).join(", ")))}`];
    const hubName = a.hub ? m?.data?.infrastructure?.hubs?.[a.hub] || HUB_NAME[a.hub] || a.hub : "";
    if (hubName) lines.push(esc(hubName));
    if (a.enplanements != null) {
      let ch = "";
      if (a.enplanements_prev > 0) {
        const r = a.enplanements / a.enplanements_prev - 1;
        ch = ` (${sign(r)}${dec(Math.abs(r * 100), 1)}% sobre ${a.year - 1})`;
      }
      lines.push(`<b>${num(a.enplanements)}</b>${de(a.enplanements)} passageiros${a.year != null ? ` em ${esc(a.year)}` : ""}${ch}`);
    }
    if (a.international > 0) lines.push(`${num(a.international)} em voos internacionais`);
    lines.push(muted("ANAC: passageiros embarcados e desembarcados no ano."));
    return lines.join("<br>");
  },
  fort(f, m) {
    const comp = m.data.military?.components?.find((c) => c.id === f.component);
    const name = comp?.name || FORT_KINDS[fortKind(f.component)]?.name || "Instalação de defesa";
    const tier = { major: "Grande instalação", base: "Base", site: "Unidade" }[f.tier] || "";
    const status = { act: "", semi: " · semiativa", care: " · em manutenção" }[f.status] ?? "";
    const lines = [
      `<b>${esc(f.name)}</b> ${muted(esc(f.state || ""))}`,
      `${esc(name)}${f.joint ? " · base conjunta" : ""}${tier ? ` · ${esc(tier)}` : ""}${esc(status)}`,
    ];
    if (f.area_km2 != null) lines.push(`Área ${int(f.area_km2)} km²`);
    lines.push(muted("Tamanho pelo perímetro da área: não há efetivo publicado por base."));
    return lines.join("<br>");
  },
  range(r, m) {
    const comp = m.data.military?.components?.find((c) => c.id === r.component);
    return [
      `<b>${esc(r.name)}</b> ${muted(esc(r.state || ""))}`,
      ["Terreno restrito", comp?.name ? esc(comp.name) : "", r.area_km2 != null ? `${int(r.area_km2)} km²` : ""].filter(Boolean).join(" · "),
      muted("Uma das maiores áreas militares, desenhada nos hexágonos que ocupa."),
    ].join("<br>");
  },
  wonder(x, m) {
    const k = WONDER_KINDS[x.kind]?.name || "Maravilha";
    const rule = m.data.wonders?.rules?.find((r) => r.id === x.rule);
    const mt = x.metrics || {};
    const lines = [`<b>${esc(x.name)}</b> ${muted(esc([x.state].filter(Boolean).join("")))}`];
    const rank = x.rank != null ? `#${esc(x.rank)} ` : "";
    if (x.rule === "research_university" || (!x.rule && x.kind === "university")) {
      lines.push(`${esc(k)} · ${rank}em programas de pós-graduação nota 7 da CAPES`);
      const prog = [mt.programs7 != null ? `<b>${int(mt.programs7)}</b> programas nota 7` : "", mt.programs6 != null ? `${int(mt.programs6)} nota 6` : ""].filter(Boolean);
      if (prog.length) lines.push(prog.join(" · "));
      if (mt.enrollment != null) lines.push(`${int(mt.enrollment)} matrículas${mt.enrollment_year != null ? ` (${esc(mt.enrollment_year)})` : ""}${mt.public != null ? ` · ${mt.public ? "pública" : "privada"}` : ""}`);
    } else if (x.rule === "world_heritage") {
      lines.push(`Patrimônio Mundial da Unesco${mt.designated ? ` desde ${esc(mt.designated)}` : ""}`);
      const what = [HERITAGE_TYPE[mt.type] || (mt.type ? esc(mt.type) : ""), mt.criteria ? `critérios ${esc(String(mt.criteria).replace(/,\s*/g, ", "))}` : ""].filter(Boolean);
      if (what.length) lines.push(what.join(" · "));
    } else {
      lines.push(`${esc(k)} · ${rank}em visitas entre as unidades de conservação federais`);
      if (mt.visits != null) lines.push(`<b>${num(mt.visits)}</b>${de(mt.visits)} visitas${mt.year != null ? ` (${esc(mt.year)})` : ""}`);
      // (areas under 10 km² are left out: this edition's file rounds some of them down to 0)
      const what = [mt.unit_type ? esc(mt.unit_type) : "", mt.area_km2 >= 10 ? `${int(mt.area_km2)} km²` : "", "ICMBio"].filter(Boolean);
      lines.push(what.join(" · "));
    }
    if (rule?.text) lines.push(muted(esc(rule.text)));
    return lines.join("<br>");
  },
  route(rt, m) {
    const r = rt.route;
    const t = m.data.trade || {};
    const a = rt.a?.short || rt.a?.name || r.a, b = rt.b?.short || rt.b?.name || r.b;
    const modes = Object.entries(r.modes || {}).filter(([, v]) => v >= 0.05).sort((p, q) => q[1] - p[1])
      .map(([k, v]) => `${esc(MODE_STYLE[k]?.label || k)} ${Math.round(v * 100)}%`).join(" · ");
    const com = t.commodities?.[r.top_commodity];
    const lines = [
      `<b>${esc(a)} ⇄ ${esc(b)}</b> ${muted(`rota de comércio #${esc(r.rank)}`)}`,
      `<b>${usd(r.value_musd * 1e6)}</b> em carga por ano, ${num(r.tons_k * 1e3)}${de(r.tons_k * 1e3)} toneladas${t.year != null ? ` (estimativa de ${esc(t.year)})` : ""}`,
    ];
    if (modes) lines.push(modes);
    if (com) lines.push(`Principal mercadoria: ${esc(com)}`);
    lines.push(muted("Soma dos dois sentidos. Desenhada como um arco entre a maior cidade de cada zona: o dado registra onde a carga começa e termina, não o trajeto."));
    return lines.join("<br>");
  },
};
