// The city screen: a docked dashboard (a bottom sheet on phones) with the header (and its city-type badge),
// Citizens (figure rows from citizens.json), Districts (districts.json + military.json), Economy, Workforce,
// Resources and Compare. Plain HTML strings + inline SVG charts; render(el, model, handlers) fills `el`. The
// citizens and districts files load on demand (h.loadData) and fill their sections when they arrive.
import { dollars, esc, int, pct, dec } from "../../format.js";
import { compact, money, popShort, yieldValue } from "./fmt.js";
import { icon, glyph } from "../../ui/icon.js";
import { css } from "../../color.js";
import { isCapital } from "../../world.js";
import { sparkline, meter, bar } from "./charts.js";
import { popSeries, rankCount, resourceValue, LAND } from "./model.js";
import { citizensHtml, mountCitizens } from "./citizens.js";
import { badgeHtml, cityDistricts, districtsHtml } from "./districts.js";

const TABS = [
  // "População" until citizens.json arrives with rows for the city (this edition has no such file): then "Cidadãos".
  ["citizens", "População", "pop"],
  ["districts", "Distritos", "l-developed"],
  ["economy", "Economia", "y-gold"],
  ["workforce", "Trabalho", "y-production"],
  ["resources", "Recursos", "resources"],
  ["compare", "Comparar", "layers"],
];
const CITIZENS_LABEL = "Cidadãos", POPULATION_LABEL = "População";

const signed = (g, d = 1) => (g == null ? "–" : `${g >= 0 ? "+" : "−"}${dec(Math.abs(g * 100), d)}%`);
const rankCache = new WeakMap();
function countOf(cities, key) {
  let m = rankCache.get(cities);
  if (!m) rankCache.set(cities, (m = new Map()));
  if (!m.has(key)) m.set(key, rankCount(cities, key));
  return m.get(key);
}

function rankBadge(rank, of, label, tip) {
  if (rank == null) return "";
  const tier = rank <= 10 ? "gold" : rank <= 50 ? "silver" : "bronze";
  return `<div class="cv-rank ${tier}" title="${esc(tip || `${label}: #${rank} de ${of} cidades (1 = a maior)`)}">
    <span class="cv-medal">#${rank}</span><span class="cv-rank-l">${esc(label)}</span></div>`;
}

function lqBadge(lq) {
  if (lq == null) return "";
  const tip = `Quociente locacional: ${dec(lq, 2)}× a parcela nacional`;
  const cls = lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
  return `<span class="cv-lq ${cls}" title="${esc(tip)}">${dec(lq, 1)}×</span>`;
}

function medallion(id, fallback, bg, size = 18) {
  return `<span class="cv-med" style="--bg:${esc(bg)}">${icon(id, fallback, { size })}</span>`;
}

// --- header --------------------------------------------------------------------------------------------------------
function header(m) {
  const c = m.city, n = m.nation.nation;
  const cities = m.cityList;
  const col = css(m.stateRGB);
  const chips = m.states.map((s) => (s.index >= 0
    ? `<button class="chip" data-state="${s.index}" title="Abrir ${esc(s.name)}">${esc(s.abbr)}</button>`
    : `<span class="chip">${esc(s.abbr)}</span>`)).join("");
  const g = Number.isFinite(c.growth) ? c.growth : null;
  const yrs = Array.isArray(c.growth_years) ? c.growth_years : null;
  const growth = g == null ? "" : `<span class="cv-growth ${g >= 0 ? "good" : "bad"}" title="Variação da população${yrs ? ` ${yrs[0]}–${yrs[1]}` : ""}, entre os censos (IBGE). Brasil: ${signed(n.growth)}">${g >= 0 ? "▲" : "▼"} ${dec(Math.abs(g * 100), 1)}%${yrs ? ` <small>desde ${yrs[0]}</small>` : ""}</span>`;
  const perCap = c.gdp != null && c.population ? c.gdp / c.population : null;
  const r = c.ranks || {};
  const N = (k) => countOf(cities, k);
  return `
  <div class="sheet-grip cv-grip" aria-hidden="true"></div>
  <header class="cv-head" style="--sc:${col}">
    <div class="cv-ribbon" aria-hidden="true"></div>
    <button class="icon-btn cv-close" data-close aria-label="Fechar a Visão da cidade (Esc)" title="Voltar ao mapa (Esc)">${icon("close", "✕", { size: 13 })}</button>
    <div class="cv-kind">Visão da cidade · Região Geográfica Imediata</div>
    <div class="cv-title">
      <div class="cv-crest" aria-hidden="true"><span>${esc(popShort(c.population))}</span></div>
      <div class="cv-tt">
        <h2 class="cv-name" tabindex="-1">${isCapital(c) ? `<span class="cv-cap" title="Capital do país">★</span> ` : ""}${esc(c.name)}</h2>
        <div class="cv-full">${esc(c.full || "")}</div>
        <div class="cv-typeslot" data-ctype></div>
        ${chips ? `<div class="chips">${chips}</div>` : ""}
      </div>
    </div>
    <div class="cv-headline">
      <div class="cv-big"><span class="lbl">${icon("pop", "👥", { size: 13 })} População</span><b>${int(c.population)}</b>${growth}</div>
      <div class="cv-big"><span class="lbl">${icon("y-gold", "💰", { size: 13 })} PIB${c.gdp_year ? ` ${c.gdp_year}` : ""}</span><b>${money(c.gdp)}</b>${
        perCap != null ? `<span class="cv-sub">${money(perCap)} por habitante</span>` : ""}</div>
    </div>
    <div class="cv-ranks" aria-label="Posições entre ${cities.length} cidades">
      ${rankBadge(r.population, N("population"), "População")}
      ${rankBadge(r.gdp, N("gdp"), "PIB")}
      ${rankBadge(r.gdp_per_capita, N("gdp_per_capita"), "PIB / habitante")}
      ${rankBadge(r.growth, N("growth"), "Crescimento", r.growth != null ? `Crescimento: #${r.growth} de ${N("growth")} (1 = a que mais cresceu)` : "")}
    </div>
  </header>
  <nav class="cv-tabs" aria-label="Seções da Visão da cidade">
    ${TABS.map(([id, label, ic]) => `<button type="button" data-tab="${id}">${icon(ic, "•", { size: 14 })}<span>${label}</span></button>`).join("")}
  </nav>`;
}

// --- citizens ------------------------------------------------------------------------------------------------------
function citizens(m) {
  const c = m.city, n = m.nation.nation;
  const series = popSeries(c);
  const ch = series.length >= 2 ? series.at(-1).value / series[0].value - 1 : null;
  // sub: the small line beside the value; by default the Brazil value, left out when there is none.
  // A tile whose value is null is left out (never a row of "–").
  const row = (ic, fb, label, v, us, fmt, better, max, sub = us != null ? `BR ${fmt(us)}` : "", tick = us, tip = "") => (v == null ? "" : `
    <div class="cv-stat"${tip ? ` title="${esc(tip)}"` : ""}>
      <div class="cv-stat-top"><span class="sl">${icon(ic, fb, { size: 14 })}${esc(label)}</span>
        <span class="sv"><b>${fmt(v)}</b>${sub ? `<small>${sub}</small>` : ""}</span></div>
      ${meter(v, tick, max ?? Math.max(v || 0, us || 0) * 1.35, better)}
    </div>`);
  // Pessoal ocupado: a count has no Brazil figure to set beside it, so its ratio to the residents (and Brazil's).
  const empShare = c.employed != null && c.population > 0 ? c.employed / c.population : null;
  const usEmpShare = n.employed != null && n.population > 0 ? n.employed / n.population : null;
  const empSub = empShare == null ? ""
    : `${pct(empShare)} da pop.${usEmpShare != null ? ` · BR ${pct(usEmpShare)}` : ""}`;
  const share = (x) => pct(x);
  const multi = m.tiles.length > 1;
  const tilesNote = multi
    ? `No mapa, cada hexágono da cidade mostra <b>≈ moradores</b> (densidade de população do município × área do hexágono, uma estimativa) e o
       <b>principal uso da terra</b> (parcela da terra do hexágono)${m.residentsSum > 0
        ? `. Juntos, os ${m.tiles.length} hexágonos somam cerca de ${compact(m.residentsSum)} pessoas por essa estimativa` : ""}.`
    : `Esta cidade cabe em um só hexágono do mapa (cerca de ${compact(m.hexArea)} km²), mostrado com ela.`;
  const yrsTxt = series.map((p) => p.year);
  const censos = yrsTxt.length ? `Censos de ${yrsTxt.length > 1 ? `${yrsTxt.slice(0, -1).join(", ")} e ${yrsTxt.at(-1)}` : yrsTxt[0]}` : "Censos";
  return `
  <section class="cv-sec" id="cv-citizens" data-sec="citizens" aria-labelledby="cv-h-citizens">
    <h3 id="cv-h-citizens">${icon("pop", "👥", { size: 15 })}<span data-cz-title>${POPULATION_LABEL}</span></h3>
    <div class="cv-citizens" data-citizens>${citizensHtml(m, undefined)}</div>
    <h4 class="cv-h4" data-pop-h hidden>${POPULATION_LABEL}</h4>
    <div class="cv-card">
      <div class="cv-card-h"><span>População ${series.length ? `${series[0].year}–${series.at(-1).year}` : ""}</span>${
        ch != null ? `<span class="${ch >= 0 ? "good" : "bad"}">${signed(ch)}</span>` : ""}</div>
      ${sparkline(series, { fmt: (v) => popShort(v), title: `População de ${c.name} por ano` })}
      <p class="cv-note">${censos} (IBGE), nos limites atuais dos municípios da cidade.</p>
    </div>
    <div class="cv-stats">
      ${row("pop", "👥", "Pessoal ocupado", c.employed, null, int, null, c.population, empSub, usEmpShare != null ? usEmpShare * c.population : null,
        "Pessoal ocupado em empresas e órgãos com CNPJ (IBGE, CEMPRE), contado onde fica o empregador, comparado com a população da cidade")}
      ${row("l-income", "💵", "Renda per capita / mês", c.median_income, n.median_income, dollars, "high", undefined, undefined, undefined,
        "Renda domiciliar per capita média, em R$ por mês (Censo 2022)")}
      ${row(null, "📈", "IDHM", c.idhm, n.idhm, (x) => dec(x, 3), "high", 1, undefined, undefined,
        "Índice de Desenvolvimento Humano Municipal (Atlas do Desenvolvimento Humano, IDHM 2010), média dos municípios ponderada pela população")}
      ${row(null, "📖", "Alfabetização", c.literacy, n.literacy, share, "high", 1, undefined, undefined,
        "Pessoas de 15 anos ou mais que sabem ler e escrever (Censo 2022)")}
      ${row("l-bachelors", "🎓", "Ensino superior", c.higher_ed, n.higher_ed, share, "high", undefined, undefined, undefined,
        "Pessoas de 25 anos ou mais com ensino superior completo (Censo 2022)")}
      ${row(null, "🚰", "Esgoto por rede", c.sewer, n.sewer, share, "high", 1, undefined, undefined,
        "Moradores em domicílios ligados à rede de esgoto (Censo 2022)")}
    </div>
    <div class="cv-legend-tiles">${tileLegend(m)}<p>${tilesNote}</p></div>
    <h4 class="cv-h4">Municípios <span class="muted">(${(c.counties || []).length})</span></h4>
    <div class="cv-counties" data-counties><p class="muted cv-note">Carregando os municípios…</p></div>
  </section>`;
}

function tileLegend(m) {
  const counts = new Map();
  for (const t of m.tiles) if (t.land) counts.set(t.land.key, (counts.get(t.land.key) || 0) + 1);
  return `<div class="cv-tl">${LAND.filter((g) => counts.has(g.key)).map((g) =>
    `<span class="cv-tl-i"><i style="background:${esc(m.landColor(g.key))}"></i>${esc(g.label)} <small>${counts.get(g.key)}</small></span>`).join("")}</div>`;
}

export function countiesTable(m, data) {
  const c = m.city;
  if (!data || !Array.isArray(data.rows)) return `<p class="muted cv-note">A tabela de municípios não está disponível.</p>`;
  const col = Object.fromEntries(data.columns.map((k, j) => [k, j]));
  const want = new Set(c.counties || []);
  const rows = data.rows.filter((r) => want.has(r[col.geoid])).sort((a, b) => (b[col.population] || 0) - (a[col.population] || 0));
  if (!rows.length) return `<p class="muted cv-note">Sem municípios desta cidade na tabela.</p>`;
  const maxPop = rows[0][col.population] || 1;
  const show = rows.slice(0, 8);
  return `<div class="cv-ctable" role="table" aria-label="Municípios da cidade">
    <div class="cv-cr cv-cr-h" role="row"><span role="columnheader">Município</span><span role="columnheader">Pessoas</span><span role="columnheader">/km²</span><span role="columnheader" title="Renda domiciliar per capita média, R$ por mês">Renda</span></div>
    ${show.map((r) => `<div class="cv-cr" role="row">
      <span role="cell" class="cv-cn">${esc(r[col.name])} <small>${esc(r[col.state])}</small>${bar(r[col.population] / maxPop, "var(--sc, #c9a45c)")}</span>
      <span role="cell">${compact(r[col.population])}</span><span role="cell">${r[col.density] != null ? int(r[col.density]) : "–"}</span>
      <span role="cell">${r[col.income] != null ? dollars(r[col.income]) : "–"}</span></div>`).join("")}
    ${rows.length > show.length ? `<p class="muted cv-note">e mais ${rows.length - show.length}.</p>` : ""}
    <p class="cv-note">${esc(data.vintage || "Censo 2022")} (IBGE), por município. Renda = renda domiciliar per capita média, em R$ por mês.</p>
  </div>`;
}

// --- districts -----------------------------------------------------------------------------------------------------
function districts(m) {
  return `
  <section class="cv-sec" id="cv-districts" data-sec="districts" aria-labelledby="cv-h-districts">
    <h3 id="cv-h-districts">${icon("l-developed", "🏙", { size: 15 })}Distritos</h3>
    <div data-districts>${districtsHtml(m, undefined, null)}</div>
  </section>`;
}

// --- economy -------------------------------------------------------------------------------------------------------
function economy(m) {
  const c = m.city, nat = m.nation, n = nat.nation;
  const r = c.ranks || {};
  const cities = m.cityList;
  const perCap = c.gdp != null && c.population ? c.gdp / c.population : null;
  const usPerCap = n.gdp && n.population ? n.gdp / n.population : null;
  const yields = nat.yields.map((y) => {
    const v = c.yields?.[y.key];
    const rk = r[y.key];
    return `<div class="cv-yield" style="--yc:${esc(y.color)}" title="${esc(y.label)}: ${esc(y.description || "")}">
      <div class="ico">${glyph(y, 20)}</div><div class="val">${yieldValue(y, v)}</div>
      <div class="lbl">${esc(y.key === "gold" ? "PIB" : y.label)}</div>
      ${rk != null ? `<div class="rk">#${rk} <small>de ${countOf(cities, y.key)}</small></div>` : ""}</div>`;
  }).join("");
  const gi = m.gdpInds;
  const maxShare = gi.length ? Math.max(...gi.map((d) => Math.max(d.share, d.natShare))) : 1;
  const gdpRow = (d) => d.undisclosed
    ? `<div class="cv-ind und" title="Parte do PIB da cidade que não está distribuída entre os setores: o PIB total menos os setores divulgados.">
      <span class="cv-ind-ic" style="--bg:${esc(d.color)}">${icon(d.icon, "?", { size: 13 })}</span>
      <span class="cv-ind-n">${esc(d.short)}</span>
      <span class="cv-ind-v">${money(d.value)} <small>${pct(d.share, 0)}</small></span>
      ${bar(d.share / maxShare, "#7c8494", 0)}
    </div>`
    : `<div class="cv-ind" title="${esc(d.label)}: ${money(d.value)} (${pct(d.share)} do PIB da cidade; Brasil ${pct(d.natShare)})">
      <span class="cv-ind-ic" style="--bg:${esc(d.color)}">${icon(d.icon, "•", { size: 13 })}</span>
      <span class="cv-ind-n">${esc(d.short)}${lqBadge(d.lq)}</span>
      <span class="cv-ind-v">${money(d.value)} <small>${pct(d.share, 0)}</small></span>
      ${bar(d.share / maxShare, d.lq != null && d.lq >= 1.25 ? "#9fd76a" : "#c9a45c", d.natShare / maxShare)}
    </div>`;
  const gdpNote = nat.notes?.gdp_by_industry || "";
  return `
  <section class="cv-sec" id="cv-economy" data-sec="economy" aria-labelledby="cv-h-economy">
    <h3 id="cv-h-economy">${icon("y-gold", "💰", { size: 15 })}Economia</h3>
    <div class="cv-gdp">
      <div><span class="lbl">PIB${c.gdp_year ? ` (${c.gdp_year})` : ""}</span><b>${money(c.gdp)}</b>${r.gdp != null ? `<small>#${r.gdp} de ${countOf(cities, "gdp")}</small>` : ""}</div>
      <div><span class="lbl">PIB por habitante</span><b>${money(perCap)}</b>${
        usPerCap ? `<small class="${perCap >= usPerCap ? "good" : "bad"}">BR ${money(usPerCap)}</small>` : ""}</div>
      <div><span class="lbl">Parcela do PIB do Brasil</span><b>${c.gdp != null && n.gdp ? pct(c.gdp / n.gdp, 2) : "–"}</b><small>${pct(c.population / n.population, 2)} da população</small></div>
    </div>
    <h4 class="cv-h4">Rendimentos <span class="muted">posição entre as cidades</span></h4>
    <div class="cv-yields">${yields}</div>
    <h4 class="cv-h4">PIB por setor <span class="muted">marca = parcela do Brasil</span></h4>
    ${gi.length ? `<div class="cv-inds">${gi.slice(0, 8).map(gdpRow).join("")}</div>
      ${gi.length > 8 ? `<details class="cv-more"><summary>Todos os ${gi.length} setores</summary><div class="cv-inds">${gi.slice(8).map(gdpRow).join("")}</div></details>` : ""}`
      : `<p class="muted cv-note">Sem divisão por setor para esta cidade.</p>`}
    <p class="cv-note">${esc(nat.gdp_vintage || "IBGE, PIB dos Municípios")}, em reais correntes, contado onde a produção acontece; as parcelas são do PIB total da cidade. N× = a parcela do setor no PIB da cidade comparada com a parcela no PIB do Brasil.${
      gdpNote ? ` A divisão por setor é uma estimativa: ${esc(gdpNote.charAt(0).toLowerCase() + gdpNote.slice(1))}` : ""}</p>
  </section>`;
}

// --- workforce -----------------------------------------------------------------------------------------------------
function workforce(m) {
  const cards = m.inds.map((d) => {
    const spec = d.lq != null && d.lq >= 1.25;
    return `<div class="cv-bld${spec ? " spec" : ""}" title="${esc(d.label)}: ${int(d.jobs)} ocupados (${pct(d.share)}; Brasil ${pct(d.natShare)})">
      ${medallion(d.icon, "•", d.color, 17)}
      <div class="cv-bld-t"><span class="cv-bld-n">${esc(d.short)}</span>
        <span class="cv-bld-v">${compact(d.jobs)} <small>${pct(d.share, 1)}</small></span></div>
      ${lqBadge(d.lq)}
    </div>`;
  }).join("");
  return `
  <section class="cv-sec" id="cv-workforce" data-sec="workforce" aria-labelledby="cv-h-workforce">
    <h3 id="cv-h-workforce">${icon("y-production", "⚙️", { size: 15 })}Trabalho</h3>
    <p class="cv-lead">Em que setores trabalham os ${int(m.city.employed)} ocupados da cidade (seções da CNAE). <span class="cv-lq hi">N×</span> compara a parcela de um setor no pessoal ocupado com a parcela no Brasil.</p>
    <div class="cv-blds">${cards || `<p class="muted cv-note">Sem dados por setor.</p>`}</div>
    <p class="cv-note">IBGE, CEMPRE 2024: pessoal ocupado em empresas e órgãos com CNPJ, contado onde fica o empregador (não onde as pessoas moram). Células suprimidas ficam de fora e a agropecuária é muito subestimada. Os distritos do mapa vêm da mesma fonte: veja Distritos.</p>
  </section>`;
}

// --- resources -----------------------------------------------------------------------------------------------------
function resources(m) {
  const list = m.sites.map((s, k) => {
    const t = s.type;
    const val = resourceValue(s.item, t, compact);
    return `<button type="button" class="cv-site" data-site="${k}" title="Voar até ${esc(s.item.name)}">
      <span class="cv-med" style="--bg:${esc(t?.color || "#3a4a5e")}">${glyph(t, 16)}</span>
      <span class="cv-site-t"><b>${esc(s.item.name)}</b><small>${esc(t?.name || s.item.type)}${s.item.state ? ` · ${esc(s.item.state)}` : ""}</small>
        ${s.item.detail ? `<small class="cv-site-d">${esc(s.item.detail)}</small>` : ""}</span>
      <span class="cv-site-v">${esc(val)}<i aria-hidden="true">›</i></span>
    </button>`;
  }).join("");
  const cats = {};
  for (const s of m.sites) cats[s.type?.category || "other"] = (cats[s.type?.category || "other"] || 0) + 1;
  const mw = m.sites.filter((s) => s.type?.unit === "MW").reduce((a, s) => a + (s.item.value || 0), 0);
  const summary = m.sites.length
    ? `<p class="cv-lead">${m.sites.length === 1 ? "1 local mapeado" : `${m.sites.length} locais mapeados`}${
      mw ? ` · ${mw >= 1000 ? `${dec(mw / 1000, 1)} GW` : `${Math.round(mw)} MW`} de capacidade de geração mapeada` : ""}. Clique em um para voar até lá.</p>`
    : `<p class="muted cv-note">Nenhum recurso mapeado nesta cidade. Só os locais grandes entram no mapa (cada tipo tem um tamanho mínimo).</p>`;
  return `
  <section class="cv-sec" id="cv-resources" data-sec="resources" aria-labelledby="cv-h-resources">
    <h3 id="cv-h-resources">${icon("resources", "⛏️", { size: 15 })}Recursos</h3>
    ${summary}
    <div class="cv-sites">${list}</div>
    ${m.sites.length ? `<p class="cv-note">Locais cujo hexágono tem o centro em um dos municípios da cidade. Só os locais mapeados, não a capacidade total da cidade.</p>` : ""}
  </section>`;
}

// --- compare -------------------------------------------------------------------------------------------------------
const COMPARE = {
  size: [
    ["População", (c) => c.population, (v) => popShort(v)],
    ["PIB / hab.", (c) => (c.gdp != null && c.population ? c.gdp / c.population : null), money],
    ["Renda", (c) => c.median_income, dollars],
    ["Cresc.", (c) => (Number.isFinite(c.growth) ? c.growth : null), (v) => signed(v)],
  ],
  // (the US edition's "housing & jobs" set needs rent, home value and unemployment, which this edition lacks)
  housing: [
    ["IDHM", (c) => c.idhm, (v) => dec(v, 3)],
    ["Alfabetiz.", (c) => c.literacy, (v) => pct(v, 0)],
    ["Superior", (c) => c.higher_ed, (v) => pct(v, 0)],
    ["Esgoto", (c) => c.sewer, (v) => pct(v, 0)],
  ],
};

export function compareTable(m, set = "size") {
  const rows = [m.city, ...m.peers];
  const cols = COMPARE[set] || COMPARE.size;
  const max = cols.map(([, f]) => Math.max(...rows.map((c) => Math.abs(f(c) ?? 0))) || 1);
  return `<div class="cv-cmp" role="table" aria-label="${esc(m.city.name)} e cidades parecidas">
    <div class="cv-cmp-r cv-cmp-h" role="row"><span role="columnheader">Cidade</span>${cols.map(([l]) => `<span role="columnheader">${esc(l)}</span>`).join("")}</div>
    ${rows.map((c, k) => `<div class="cv-cmp-r${k === 0 ? " me" : ""}" role="row">
      <span role="cell">${k === 0 ? `<b class="cv-cmp-n">${esc(c.name)}</b>` : `<button type="button" class="cv-cmp-n" data-peer="${esc(c.id)}" title="Abrir ${esc(c.full || c.name)} na Visão da cidade">${esc(c.name)}</button>`}<small>${esc((c.states || []).join("–"))}</small></span>
      ${cols.map(([, f, fmt], j) => {
        const v = f(c);
        const col = v != null && v < 0 ? "#f08a6a" : k === 0 ? "#ecd08e" : "#8fa6bd";
        return `<span role="cell"><em>${v == null ? "–" : esc(fmt(v))}</em>${bar(v == null ? 0 : Math.abs(v) / max[j], col)}</span>`;
      }).join("")}
    </div>`).join("")}
  </div>`;
}

function compare(m) {
  return `
  <section class="cv-sec" id="cv-compare" data-sec="compare" aria-labelledby="cv-h-compare">
    <h3 id="cv-h-compare">${icon("layers", "⚖️", { size: 15 })}Comparar</h3>
    <p class="cv-lead">As ${m.peers.length} cidades mais próximas em população. Clique em uma para abrir.</p>
    <div class="cv-seg" role="group" aria-label="Indicadores">
      <button type="button" data-set="size" aria-pressed="true">Tamanho e riqueza</button>
      <button type="button" data-set="housing" aria-pressed="false">Desenvolvimento</button>
    </div>
    <div data-compare>${compareTable(m, "size")}</div>
  </section>`;
}

function footer(m) {
  const nat = m.nation;
  return `<div class="cv-foot">Fontes: ${esc(nat.vintage)} (IBGE)${nat.gdp_vintage ? `; PIB: ${esc(nat.gdp_vintage)}` : ""}; Atlas do Desenvolvimento
    Humano (IDHM 2010); MapBiomas; recursos: ANEEL, ANM e ANP. As posições são entre as ${m.cityList.length} cidades do mapa.
    <a href="#" data-pedia>Almanaque ›</a></div>`;
}

/**
 * Fill the dock. handlers: {onClose, onState(idx), onPeer(id), onSite(site), onSiteHover(site|null), onPedia,
 * loadCounties() → Promise<counties.json|null>, loadData(name) → Promise<data|null>, onDistricts(list)} (the
 * metro's districts once districts.json is in, for the map plaques).
 */
/**
 * Scrolls the dock to a section (its tab id, e.g. "districts"). Citizens and districts arrive later and change the
 * heights above, so the section is re-aligned as they do, for up to 4 s or until the user scrolls themselves.
 */
export function goToSection(el, id) {
  const sec = el?.querySelector(`[data-sec="${id}"]`);
  if (!sec) return false;
  const align = () => {
    const nav = el.querySelector(".cv-tabs");
    el.scrollTop = Math.max(0, sec.offsetTop - (nav?.offsetHeight || 0) - 4);
    el.onscroll?.(); // the tab spy (a scroll event is not always sent for a programmatic jump)
  };
  align();
  let ro = null;
  const stop = () => {
    ro?.disconnect();
    ro = null;
    for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.removeEventListener(t, stop);
  };
  for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.addEventListener(t, stop, { passive: true });
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => { if (sec.isConnected) align(); else stop(); });
    for (const c of el.children) ro.observe(c);
  }
  setTimeout(stop, 4000);
  return true;
}

export function render(el, m, h) {
  el.classList.add("cv-dock");
  el.style.setProperty("--sc", css(m.stateRGB));
  el.innerHTML = header(m) + citizens(m) + districts(m) + economy(m) + workforce(m) + resources(m) + compare(m) + footer(m);
  el.scrollTop = 0;

  el.querySelector("[data-close]").onclick = () => h.onClose();
  el.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => h.onState(+b.dataset.state)));
  el.querySelector("[data-pedia]").onclick = (e) => { e.preventDefault(); h.onPedia(); };

  // Sites: hover lights the hex on the map, click flies there.
  el.querySelectorAll("[data-site]").forEach((b) => {
    const s = m.sites[+b.dataset.site];
    b.onclick = () => h.onSite(s);
    b.onmouseenter = b.onfocus = () => h.onSiteHover(s);
    b.onmouseleave = b.onblur = () => h.onSiteHover(null);
  });

  // Compare: metric sets and peer links (delegated, the table is re-rendered).
  const cmp = el.querySelector("[data-compare]");
  el.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => {
    el.querySelectorAll("[data-set]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    cmp.innerHTML = compareTable(m, b.dataset.set);
  }));
  cmp.addEventListener("click", (e) => {
    const b = e.target.closest("[data-peer]");
    if (b) h.onPeer(b.dataset.peer);
  });

  // Tabs scroll to their section; the active tab follows the scroll position.
  const nav = el.querySelector(".cv-tabs");
  const tabs = [...el.querySelectorAll("[data-tab]")];
  const secs = tabs.map((t) => el.querySelector(`[data-sec="${t.dataset.tab}"]`));
  tabs.forEach((t, k) => (t.onclick = () => {
    const top = secs[k].offsetTop - nav.offsetHeight - 4;
    el.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }));
  const spy = () => {
    const y = el.scrollTop + nav.offsetHeight + 24;
    let k = 0;
    secs.forEach((s, j) => { if (s.offsetTop <= y) k = j; });
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) k = secs.length - 1;
    tabs.forEach((t, j) => t.classList.toggle("on", j === k));
  };
  el.onscroll = spy;
  spy();

  // Citizens and districts arrive with their files (each loaded once, on demand).
  const czHost = el.querySelector("[data-citizens]");
  Promise.resolve(h.loadData?.("citizens")).then((data) => {
    if (!czHost.isConnected) return;
    czHost.innerHTML = citizensHtml(m, data ?? null);
    // With citizen rows the section is "Cidadãos" and the population chart gets its own sub-heading; without the
    // file it stays a plain "População" section.
    if (data?.cities) {
      const sec = czHost.closest("[data-sec]");
      const t = sec?.querySelector("[data-cz-title]");
      if (t) t.textContent = CITIZENS_LABEL;
      const h4 = sec?.querySelector("[data-pop-h]");
      if (h4) h4.hidden = false;
      const tab = el.querySelector('[data-tab="citizens"] span');
      if (tab) tab.textContent = CITIZENS_LABEL;
    }
    mountCitizens(czHost, m, data);
  }, () => { if (czHost.isConnected) czHost.innerHTML = citizensHtml(m, null); });
  const dHost = el.querySelector("[data-districts]");
  const typeSlot = el.querySelector("[data-ctype]");
  Promise.all([h.loadData?.("districts"), Promise.resolve(h.loadData?.("military")).catch(() => null)]).then(([dd, mil]) => {
    if (!dHost.isConnected) return;
    dHost.innerHTML = districtsHtml(m, dd ?? null, mil ?? null);
    typeSlot.innerHTML = badgeHtml(m, dd ?? null);
    h.onDistricts?.(dd ? cityDistricts(dd, mil, m.city.id) : []);
  }, () => { if (dHost.isConnected) dHost.innerHTML = districtsHtml(m, null, null); });

  // Member counties arrive with counties.json (loaded once, on demand).
  const host = el.querySelector("[data-counties]");
  Promise.resolve(h.loadCounties()).then((data) => {
    if (host.isConnected) host.innerHTML = countiesTable(m, data);
  }, () => { if (host.isConnected) host.innerHTML = `<p class="muted cv-note">A tabela de municípios não está disponível.</p>`; });
}
