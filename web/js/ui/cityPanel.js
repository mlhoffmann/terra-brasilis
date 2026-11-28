import { css } from "../color.js";
import { esc, popShort } from "../format.js";
import { isCapital } from "../world.js";
import { yieldGrid, amenities, saude, industries, gdpRow, popLine, growthSpan, showPanel, hidePanel } from "./infoPanel.js";

/**
 * ctx: {w, nation, onClose, onPedia, onState(stateIndex)}
 */
export function openCityPanel(city, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const owner = city.cell != null ? w.raw.owner[city.cell] : -1;
  const col = css(w.stateColor[owner] || [190, 190, 190]);

  // The city's states as links to their state panels.
  const states = (city.states || [])
    .map((abbr) => ({ abbr, i: w.raw.states.findIndex((s) => s.abbr === abbr) }))
    .map(({ abbr, i }) => (i >= 0 && ctx.onState
      ? `<button class="chip" data-state="${i}" title="Abrir ${esc(w.raw.states[i].name)}">${esc(abbr)}</button>`
      : `<span class="chip">${esc(abbr)}</span>`))
    .join("");

  const growth = growthSpan(city, n);

  // Os municípios da região, do maior para o menor (a população vem de counties.json, se já carregou).
  const nomes = new Map((w.raw.counties || []).map((c) => [c.geoid, c.name]));
  const membros = (city.counties || []).map((g) => ({ g, name: nomes.get(g) || g, pop: ctx.countyPop?.(g) ?? null }))
    .sort((a, b) => (b.pop ?? -1) - (a.pop ?? -1) || a.name.localeCompare(b.name, "pt-BR"));
  const listaMun = membros.length > 1 && ctx.onCounty
    ? `<div class="city-list">${membros.map((m) => `<button class="city-row" data-county="${esc(m.g)}">
        <span class="cr-name">${m.g === city.hub ? "● " : ""}${esc(m.name)}</span>
        <span class="cr-pop">${m.pop != null ? popShort(m.pop) : ""}</span><span class="cr-go" aria-hidden="true">›</span></button>`).join("")}</div>`
    : "";

  showPanel({
    kind: "city",
    stripe: col,
    title: city.name,
    titleHtml: `${isCapital(city) ? `<span class="cap" title="Capital do país">★</span> ` : ""}${esc(city.name)}`,
    sub: `${esc(city.full || "")}${states ? `<div class="chips">${states}</div>` : ""}`,
    headExtra: popLine(city, growth),
    sections: [
      { title: "Rendimentos", html: `<div class="yield-grid">${yieldGrid(nation, city.yields)}</div>` },
      { title: "Renda e condições de vida", html: amenities(city, n) + gdpRow(city) },
      saude(city, n) && { title: "Saúde e segurança", html: saude(city, n) },
      { title: "Distritos · onde as pessoas trabalham", html: industries(city, nation) },
      listaMun && { title: `Municípios da região (${membros.length})`, html: listaMun },
    ],
    foot: `Fonte: ${esc(nation.vintage)}${nation.gdp_vintage ? `; PIB: ${esc(nation.gdp_vintage)}` : ""}.
      Ocupados = pessoal ocupado em empresas com CNPJ, contado onde fica o empregador.
      N× em verde = a parcela do setor no pessoal ocupado é N× a parcela nacional.`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
      panel.querySelectorAll("[data-county]").forEach((b) => (b.onclick = () => ctx.onCounty(b.dataset.county)));
    },
  });
}

export const closeCityPanel = hidePanel;
