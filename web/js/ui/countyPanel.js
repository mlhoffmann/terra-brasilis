// Painel de um município (edição brasileira): os números de counties.json, comparados com o Brasil onde há
// valor nacional. Abre pela busca, pelo clique num hexágono sem faixa de cidade e pela lista do painel da cidade.
import { css } from "../color.js";
import { esc, int, pct, dec, money, dollars } from "../format.js";
import { icon } from "./icon.js";
import { statRow, growthSpan, showPanel, saude } from "./infoPanel.js";

const RELIGIAO = { catholic: "Católica", evangelical: "Evangélica", none: "Sem religião", spiritist: "Espírita", afro: "Umbanda e candomblé" };

/** Linha simples "rótulo … valor" (sem comparação com o país). */
const linha = (ic, emoji, rotulo, texto) =>
  texto == null ? "" : `<div class="stat-row"><span class="sl">${icon(ic, emoji, { size: 14 })}${esc(rotulo)}</span><span><b>${texto}</b></span></div>`;

/**
 * m: o município como objeto {geoid, name, state, population, ...} (uma linha de counties.json).
 * ctx: {w, nation, cities, vintage, onClose, onPedia, onState(idx), onCity(city)}
 */
export function openCountyPanel(m, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const uf = w.raw.states.findIndex((s) => s.abbr === m.state);
  const cidade = (ctx.cities || []).find((c) => c.id === m.cbsa);
  const sede = cidade && cidade.hub === m.geoid;

  const chips = [
    uf >= 0 ? `<button class="chip" data-state="${uf}" title="Abrir ${esc(w.raw.states[uf].name)}">${esc(m.state)}</button>` : "",
    cidade ? `<button class="chip" data-city="${esc(cidade.id)}" title="${esc(cidade.full || cidade.name)}">${sede ? "Sede da região" : `Região de ${esc(cidade.name)}`} ›</button>` : "",
  ].join("");

  const ocupados = m.jobs != null ? ` · ${int(m.jobs)} ocupados` : "";
  const cabecalho = `<div class="cp-pop">${icon("pop", "👥", { size: 16 })} <b>${int(m.population)}</b> habitantes${ocupados}${growthSpan({ growth: m.growth, growth_years: n.growth_years }, n)}</div>`;

  const p1 = (x) => pct(x);
  const vida = [
    statRow("l-income", "💵", "Renda per capita / mês", m.income, n.median_income, dollars, true),
    statRow("l-amenities", "🎭", "IDHM", m.idhm, n.idhm, (x) => (x == null ? "–" : dec(x, 3)), true),
    statRow("l-broadband", "📖", "Alfabetização", m.literacy, n.literacy, p1, true),
    statRow("l-degrees", "🎓", "Ensino superior", m.bachelors, n.higher_ed, p1, true),
    statRow("l-uninsured", "🚽", "Esgoto por rede", m.sewer, n.sewer, p1, true),
    statRow("l-homeownership", "🚰", "Água por rede", m.water, n.water_supply, p1, true),
    m.gdp != null
      ? `<div class="stat-row"><span class="sl">${icon("y-gold", "💰", { size: 14 })}PIB${n.gdp_year ? ` (${n.gdp_year})` : ""}</span><span><b>${money(m.gdp)}</b>${
          m.gdp_pc != null ? `<span class="cmp">${money(m.gdp_pc)} por habitante</span>` : ""}</span></div>`
      : "",
  ].filter((html, i) => i === 6 || [m.income, m.idhm, m.literacy, m.bachelors, m.sewer, m.water][i] != null).join("");

  const gente = [
    linha("pop", "👥", "Densidade", m.density != null ? `${dec(m.density, m.density < 10 ? 1 : 0)} hab./km²` : null),
    linha("terrain", "🗺️", "Área", m.land_km2 != null ? `${int(m.land_km2)} km²` : null),
    linha("l-age", "🎂", "Idade mediana", m.median_age != null ? `${dec(m.median_age, 0)} anos` : null),
    linha("l-foreign-born", "🌍", "Indígenas", m.indigenous ? pct(m.indigenous) : null),
    linha("l-veterans", "🎖️", "Quilombolas", m.quilombola ? pct(m.quilombola) : null),
    linha("l-faith-tradition", "⛪", "Maior religião", m.faith_tradition ? `${esc(RELIGIAO[m.faith_tradition] || m.faith_tradition)}${
      m[{ catholic: "catholic", evangelical: "evangelical", none: "no_religion" }[m.faith_tradition]] != null
        ? ` · ${pct(m[{ catholic: "catholic", evangelical: "evangelical", none: "no_religion" }[m.faith_tradition]], 0)}` : ""}` : null),
  ].join("");

  const terra = [
    linha("l-forest", "🌲", "Floresta", m.forest != null ? pct(m.forest, 0) : null),
    linha("l-poverty", "🪓", "Floresta perdida desde 1985", m.forest_loss != null ? pct(m.forest_loss, 0) : null),
    linha("l-farmland", "🚜", "Lavoura", m.crop != null ? pct(m.crop, 0) : null),
    linha("l-farmland", "🐄", "Pastagem", m.pasture != null ? pct(m.pasture, 0) : null),
    linha("l-developed", "🏙️", "Área urbana", m.developed != null ? pct(m.developed, 1) : null),
    linha("y-food", "🌾", "Principal produto do campo", m.top_crop ? esc(m.top_crop) : null),
    linha("y-food", "🌾", "Valor da produção do campo", m.agro_value ? `${money(m.agro_value)} por ano` : null),
    linha("r-iron", "⛏️", "CFEM da mineração", m.mining_cfem ? `${money(m.mining_cfem)} por ano` : null),
    linha("l-disasters", "🌪️", "Desastres reconhecidos", m.disasters != null
      ? `${int(m.disasters)}${m.disasters ? ` <span class="cmp">${int(m.droughts || 0)} secas · ${int(m.floods || 0)} inundações</span>` : ""}` : null),
  ].join("");

  const semHex = !(w.raw.county || []).includes(ctx.index);
  showPanel({
    kind: "county",
    kindLabel: "Município",
    stripe: css(w.stateColor[uf] || [190, 190, 190]),
    title: m.name,
    sub: `${esc(m.state)} · código IBGE ${esc(m.geoid)}${m.biome ? ` · ${esc(m.biome)}` : ""}<div class="chips">${chips}</div>`,
    headExtra: cabecalho,
    sections: [
      vida && { title: "Renda e condições de vida", html: vida },
      saude(m, n) && { title: "Saúde e segurança", html: saude(m, n) },
      gente && { title: "Gente", html: gente },
      terra && { title: "Terra, campo e riscos", html: terra },
    ],
    foot: `Fonte: ${esc(nation.vintage)}${nation.gdp_vintage ? `; PIB: ${esc(nation.gdp_vintage)}` : ""}; Saúde: DATASUS (CNES, SIM e SINASC); MapBiomas; Atlas de Desastres (2016–2025); IDHM e expectativa de vida de 2010.
      Rendimentos e distritos existem só para a cidade (a região imediata) e para o estado.${
        semHex ? " Este município é menor que um hexágono: o destaque no mapa é o hexágono mais próximo da sede." : ""}`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
      panel.querySelectorAll("[data-city]").forEach((b) => (b.onclick = () => cidade && ctx.onCity(cidade)));
    },
  });
}
