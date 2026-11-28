// The advisors' data model: three "levels" (states, metros = cidades, counties = municípios) of rows with typed fields, plus the links
// between rows and the hex map (row → highlight, cell → row). Built once from app.data (counties.json optional).
//
//   level = {id, label, noun, rows: [row], fields: [field], field(key), value(row, key),
//            highlight(rows, opts) → app.state.highlight, rowAtCell(cell) → row | null, focus(row), byKey: Map}
//   row   = {key, name, sub, level, ref, v: {fieldKey: value}}
//   field = {key, label, format, unit, higher_is, source, description, lens?, group, derived?}
import { fin, ratio } from "./util.js";
import { frameBox } from "./frame.js";

const COUNTY_LENS = {
  density: "density", income: "income", gdp_pc: "gdp_pc", idhm: "idhm", median_age: "age", indigenous: "indigenous", quilombola: "quilombola",
  bachelors: "bachelors", literacy: "literacy", sewer: "sewer", water: "water",
  forest: "forest", forest_loss: "forest_loss", crop: "farmland", pasture: "farmland", developed: "developed",
  evangelical: "evangelical", faith_tradition: "faith_tradition", disasters: "disasters",
  life_expectancy: "life_expectancy", infant_mortality: "infant_mortality", doctors_per_1k: "doctors", nurses_per_1k: "nurses",
  beds_per_1k: "beds", prenatal7: "prenatal", teen_mothers: "teen_mothers",
  cesarean: "cesarean", low_birth_weight: "low_birth_weight", icu_beds_per_100k: "icu_beds", homicide_rate: "homicides", traffic_death_rate: "traffic_deaths",
};
const HEALTH_KEYS = ["life_expectancy", "infant_mortality", "doctors", "doctors_per_1k", "nurses_per_1k", "beds_per_1k", "beds_sus_share",
  "prenatal7", "teen_mothers", "births", "cesarean", "low_birth_weight", "icu_beds_per_100k"];
const VIOLENCE_KEYS = ["homicide_rate", "traffic_death_rate", "external_death_rate"];
// County measures we can roll up to states and cities as population-weighted means.
const ROLLUP = ["density", "median_age", "indigenous", "quilombola", "catholic", "evangelical", "no_religion"];
// Rolled-up means that only approximate the area's true value (a median, a mean of rates or of an index).
const APPROX = new Set(["median_age"]);
// County counts summed to states and cities, with their share recomputed from the implied denominators
// (count ÷ share = the county's base population). None in this edition.
const SUMS = [];
// County counts and amounts simply summed to states and cities.
const TOTALS = ["disasters", "droughts", "floods", "mining_cfem", "agro_value"];
// State and city rows carry these under their own names; the county-style key reads the same value and field.
const ALIAS = { income: "median_income", bachelors: "higher_ed", water: "water_supply", jobs: "employed" };
const LAND_KEYS = ["forest", "crop", "pasture", "grass", "shrub", "wetland", "developed"];
export const LAND_LABEL = {
  forest: "Floresta", crop: "Lavoura", pasture: "Pastagem", grass: "Cerrado e campos", shrub: "Caatinga", wetland: "Pantanal", developed: "Área urbana",
};
export const LAND_COLOR = {
  forest: "#3f7a3a", crop: "#d2c457", pasture: "#93b852", grass: "#b9b06a", shrub: "#c9a874", wetland: "#4f9a86", developed: "#9a8f9e",
};
export { LAND_KEYS };

export function buildData(app) {
  const { cities = [], states = [], nation = {}, counties, resources, sources = [] } = app.data;
  const w = app.w;
  const grid = w.grid;
  const owner = w.raw.owner;
  const countyOf = w.raw.county || [];
  const n = grid.size;

  // --- cell indexes ---------------------------------------------------------------------------------------------
  const stateCells = new Map();
  const countyCells = new Map();
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (!(o >= 0)) continue;
    if (!stateCells.has(o)) stateCells.set(o, []);
    stateCells.get(o).push(i);
    const c = countyOf[i];
    if (c >= 0) {
      if (!countyCells.has(c)) countyCells.set(c, []);
      countyCells.get(c).push(i);
    }
  }
  // cell → metro: footprints, smaller metros first so a bigger metro's majority wins; then every city's own cell.
  const cellMetro = new Map();
  for (let k = cities.length - 1; k >= 0; k--) for (const cell of cities[k].footprint || []) cellMetro.set(cell, cities[k]);
  for (const c of cities) if (c.cell != null) cellMetro.set(c.cell, c);

  const srcTitle = new Map(sources.map((s) => [s.id, s]));
  const nat = nation.nation || {};
  const vintage = nation.vintage || "Censo 2022";
  const countyVintage = counties?.vintage || "Censo 2022";

  // --- fields ---------------------------------------------------------------------------------------------------
  const F = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: o.higher_is || "neutral", source: o.source || "", description: o.description || "", lens: o.lens || null, group: o.group || "Economia", derived: !!o.derived });
  const yrs = (nat.growth_years || []).join("–");
  const mean = "Média dos municípios ponderada pela população.";
  const econFields = (src) => [
    F("population", "População", "int", { unit: "pessoas", source: src, group: "Gente", description: "População residente (Censo 2022).", lens: "density" }),
    F("growth", `Crescimento${yrs ? ` ${yrs}` : ""}`, "signed", { unit: "variação da população", higher_is: "neutral", source: src, group: "Gente", description: `Variação da população entre os Censos de ${(nat.growth_years || [2010, 2022]).join(" e ")}, em limites compatibilizados.` }),
    F("gdp", "PIB", "money", { unit: "R$ por ano", source: "pib_municipios", description: `${nation.gdp_vintage || "IBGE, PIB dos Municípios"}: PIB a preços correntes, contado onde a produção acontece.` }),
    F("gdp_pc", "PIB per capita", "usd", { unit: "R$ por habitante", higher_is: "good", source: "pib_municipios", description: "PIB ÷ população do Censo 2022 (anos diferentes).", lens: "gdp_pc" }),
    F("median_income", "Renda per capita", "usd", { unit: "R$ por mês", higher_is: "good", source: src, group: "Prosperidade", description: `Rendimento domiciliar per capita médio, em reais por mês (Censo 2022). ${mean}`, lens: "income" }),
    F("idhm", "IDHM", "index", { unit: "índice (0 a 1)", higher_is: "good", source: "atlas_idhm", group: "Prosperidade", description: `Índice de Desenvolvimento Humano Municipal de 2010. ${mean}`, lens: "idhm" }),
    // No data for these in this edition (always null): the levels drop every field without a value.
    F("median_rent", "Aluguel", "usd", { unit: "R$ por mês", source: src, group: "Prosperidade" }),
    F("home_value", "Valor do imóvel", "usd", { unit: "R$", source: src, group: "Prosperidade" }),
    F("affordability", "Imóvel ÷ renda", "ratio", { higher_is: "bad", group: "Prosperidade", derived: true }),
    F("rent_burden", "Aluguel ÷ renda", "pct", { higher_is: "bad", source: src, group: "Prosperidade" }),
    F("unemployment", "Desemprego", "pct", { higher_is: "bad", source: src, group: "Prosperidade" }),
    F("literacy", "Alfabetização", "pct", { unit: "pessoas de 15 anos ou mais", higher_is: "good", source: src, group: "Conhecimento", description: `Taxa de alfabetização das pessoas de 15 anos ou mais (Censo 2022). ${mean}`, lens: "literacy" }),
    F("higher_ed", "Ensino superior", "pct", { unit: "adultos de 25+ com superior completo", higher_is: "good", source: src, group: "Conhecimento", description: `Pessoas de 25 anos ou mais com ensino superior completo (Censo 2022). ${mean}`, lens: "bachelors" }),
    F("sewer", "Esgoto por rede", "pct", { unit: "moradores", higher_is: "good", source: src, group: "Dia a dia", description: `Moradores em domicílios ligados à rede de esgoto (Censo 2022). ${mean}`, lens: "sewer" }),
    F("water_supply", "Água por rede", "pct", { unit: "moradores", higher_is: "good", source: src, group: "Dia a dia", description: `Moradores em domicílios ligados à rede geral de água (Censo 2022). ${mean}`, lens: "water" }),
    // Saúde (DATASUS e Atlas do Desenvolvimento Humano): as mesmas contas de pipeline/economia.py indicadores_saude().
    F("life_expectancy", "Expectativa de vida", "years", { unit: "anos, 2010", higher_is: "good", source: "atlas_idhm", group: "Saúde", description: `Esperança de vida ao nascer em 2010 (Atlas do Desenvolvimento Humano). ${mean}`, lens: "life_expectancy" }),
    F("infant_mortality", "Mortalidade infantil", "float", { unit: "óbitos por mil nascidos vivos", higher_is: "bad", source: "datasus_sim_sinasc", group: "Saúde", description: "Óbitos de menores de um ano por mil nascidos vivos, cinco anos somados, por residência (SIM e SINASC).", lens: "infant_mortality" }),
    F("doctors", "Médicos", "int", { unit: "pessoas", source: "datasus_cnes", group: "Saúde", description: "Médicos com vínculo em estabelecimentos de saúde (CNES), contados onde trabalham." }),
    F("doctors_per_1k", "Médicos por mil hab.", "float", { unit: "por mil habitantes", higher_is: "good", source: "datasus_cnes", group: "Saúde", description: "Médicos (CNES) ÷ população do Censo 2022 × 1.000.", lens: "doctors" }),
    F("nurses_per_1k", "Enfermeiros por mil hab.", "float", { unit: "por mil habitantes", higher_is: "good", source: "datasus_cnes", group: "Saúde", description: "Enfermeiros (CNES) ÷ população do Censo 2022 × 1.000.", lens: "nurses" }),
    F("beds_per_1k", "Leitos por mil hab.", "float", { unit: "por mil habitantes", higher_is: "good", source: "datasus_cnes", group: "Saúde", description: "Leitos de internação existentes (CNES) ÷ população do Censo 2022 × 1.000.", lens: "beds" }),
    F("beds_sus_share", "Leitos do SUS", "pct", { unit: "dos leitos", source: "datasus_cnes", group: "Saúde", description: "Parcela dos leitos de internação que atende pelo SUS (CNES)." }),
    F("prenatal7", "Pré-natal com 7+ consultas", "pct", { unit: "dos nascidos", higher_is: "good", source: "datasus_sim_sinasc", group: "Saúde", description: "Nascidos cujas mães fizeram sete ou mais consultas de pré-natal (SINASC).", lens: "prenatal" }),
    F("teen_mothers", "Mães adolescentes", "pct", { unit: "dos nascidos", higher_is: "bad", source: "datasus_sim_sinasc", group: "Saúde", description: "Nascidos de mães com até 19 anos (SINASC).", lens: "teen_mothers" }),
    F("cesarean", "Cesáreas", "pct", { unit: "dos nascidos", source: "datasus_sim_sinasc", group: "Saúde", description: "Nascidos por parto cesáreo (SINASC).", lens: "cesarean" }),
    F("low_birth_weight", "Baixo peso ao nascer", "pct", { unit: "dos nascidos", higher_is: "bad", source: "datasus_sim_sinasc", group: "Saúde", description: "Nascidos com menos de 2.500 g (SINASC).", lens: "low_birth_weight" }),
    F("icu_beds_per_100k", "Leitos de UTI por 100 mil hab.", "float", { unit: "por 100 mil habitantes", higher_is: "good", source: "datasus_cnes", group: "Saúde", description: "Leitos de UTI existentes (CNES) ÷ população do Censo 2022 × 100.000.", lens: "icu_beds" }),
    F("homicide_rate", "Homicídios", "float", { unit: "por 100 mil hab. por ano", higher_is: "bad", source: "datasus_sim_sinasc", group: "Riscos", description: "Óbitos por agressão por 100 mil habitantes por ano, cinco anos somados, pela residência da vítima (SIM).", lens: "homicides" }),
    F("traffic_death_rate", "Mortes no trânsito", "float", { unit: "por 100 mil hab. por ano", higher_is: "bad", source: "datasus_sim_sinasc", group: "Riscos", description: "Óbitos em acidentes de transporte por 100 mil habitantes por ano, cinco anos somados (SIM).", lens: "traffic_deaths" }),
    F("external_death_rate", "Mortes por causas externas", "float", { unit: "por 100 mil hab. por ano", higher_is: "bad", source: "datasus_sim_sinasc", group: "Riscos", description: "Todos os óbitos por causas externas por 100 mil habitantes por ano (SIM)." }),
    F("employed", "Pessoal ocupado", "int", { unit: "pessoas, onde fica o empregador", source: "cempre", description: "Pessoal ocupado em empresas e órgãos com CNPJ, contado onde fica o empregador e não onde as pessoas moram (IBGE, CEMPRE 2024). Células sigilosas ficam de fora." }),
    ...(nation.yields || []).filter((y) => y.unit !== "usd").map((y) => F(`y_${y.key}`, `Ocupados em ${String(y.label).toLowerCase()}`, "int", { unit: "pessoal ocupado", source: "cempre", description: y.description })),
  ];
  const rollupFields = () => counties ? [...ROLLUP.map((k) => {
    const f = counties.fields.find((x) => x.key === k);
    if (!f) return null;
    const approx = APPROX.has(k);
    return F(k, f.label + (approx ? " ≈" : ""), f.format, {
      unit: f.unit, higher_is: f.higher_is, source: f.source || "censo_2022", group: groupOf(k), lens: COUNTY_LENS[k],
      description: k === "density" ? `População ÷ área, somadas nos municípios da área (${countyVintage}).`
        : `${f.description} ${mean.slice(0, -1)}${approx ? " (uma aproximação: não é o valor próprio da área)" : ""}.`,
      derived: true,
    });
  }), ...TOTALS.map((k) => {
    const f = counties.fields.find((x) => x.key === k);
    return f ? F(k, f.label, f.format === "usd" ? "money" : f.format, { unit: f.unit, higher_is: f.higher_is, source: f.source, group: groupOf(k), lens: COUNTY_LENS[k], description: `${f.description} Soma dos municípios da área.`, derived: true }) : null;
  }), ...SUMS.flatMap(([n, p]) => {
    const fn = counties.fields.find((x) => x.key === n), fp = counties.fields.find((x) => x.key === p);
    if (!fn || !fp) return [];
    return [
      F(n, fn.label, fn.format, { unit: fn.unit, source: fn.source, group: groupOf(n), description: `${fn.description} Soma dos municípios da área.`, derived: true }),
      F(p, fp.label, fp.format, { unit: fp.unit, source: fp.source, group: groupOf(p), lens: COUNTY_LENS[p], description: `${fp.description} Soma dos municípios ÷ soma das suas populações de base.`, derived: true }),
    ];
  })].filter(Boolean) : [];

  // --- roll-ups from counties -------------------------------------------------------------------------------------
  const roll = { states: new Map(), metros: new Map() };
  const cRows = [];
  if (counties) {
    const col = Object.fromEntries(counties.columns.map((k, j) => [k, j]));
    counties.rows.forEach((r, i) => cRows.push({ r, i }));
    const add = (map, key, r) => {
      if (key == null) return;
      let a = map.get(key);
      if (!a) map.set(key, (a = { pop: 0, land: 0, s: {}, wt: {}, n: {}, d: {}, dn: {}, dp: {}, zp: {}, t: {} }));
      const pop = r[col.population];
      if (fin(pop)) a.pop += pop;
      if (fin(r[col.land_km2])) a.land += r[col.land_km2];
      for (const k of ROLLUP) {
        if (k === "density") continue;
        const v = r[col[k]];
        if (fin(v) && fin(pop) && pop > 0) {
          a.s[k] = (a.s[k] || 0) + v * pop;
          a.wt[k] = (a.wt[k] || 0) + pop;
        }
      }
      for (const k of TOTALS) {
        const v = r[col[k]];
        if (fin(v)) a.t[k] = (a.t[k] || 0) + v;
      }
      for (const [n, p] of SUMS) {
        if (col[n] == null) continue;
        const c = r[col[n]], s = col[p] != null ? r[col[p]] : null;
        if (!fin(c)) continue;
        a.n[n] = (a.n[n] || 0) + c;
        // A county with a zero count (share 0) has no implied base: it is estimated from its population at the
        // base-to-population ratio of the other counties (if every county is zero the share stays null, not 0).
        if (fin(s) && s > 0) {
          a.d[n] = (a.d[n] || 0) + c / s;
          a.dn[n] = (a.dn[n] || 0) + c;
          if (fin(pop)) a.dp[n] = (a.dp[n] || 0) + pop;
        } else if (c === 0 && fin(pop)) a.zp[n] = (a.zp[n] || 0) + pop;
      }
    };
    for (const { r } of cRows) {
      add(roll.states, r[col.state], r);
      add(roll.metros, r[col.cbsa], r);
    }
  }
  const rolled = (map, key) => {
    const a = map.get(key);
    const out = {};
    if (!a) return out;
    out.density = a.land > 0 ? a.pop / a.land : null;
    out.land_km2 = a.land || null;
    for (const k of ROLLUP) if (k !== "density") out[k] = a.wt[k] ? a.s[k] / a.wt[k] : null;
    for (const k of TOTALS) out[k] = a.t[k] ?? null;
    for (const [n, p] of SUMS) {
      out[n] = a.n[n] ?? null;
      const zeroBase = a.zp[n] && a.dp[n] ? (a.zp[n] * a.d[n]) / a.dp[n] : 0;
      out[p] = a.d[n] > 0 ? a.dn[n] / (a.d[n] + zeroBase) : null;
    }
    return out;
  };

  const econValues = (o) => ({
    population: o.population ?? null,
    growth: o.growth ?? null,
    gdp: o.gdp ?? o.yields?.gold ?? null,
    gdp_pc: ratio(o.gdp ?? o.yields?.gold, o.population),
    median_income: o.median_income ?? null,
    median_rent: o.median_rent ?? null,
    home_value: o.home_value ?? null,
    affordability: ratio(o.home_value, o.median_income),
    rent_burden: o.rent_burden ?? null,
    unemployment: o.unemployment ?? null,
    employed: o.employed ?? null,
    idhm: o.idhm ?? null, literacy: o.literacy ?? null, higher_ed: o.higher_ed ?? null, sewer: o.sewer ?? null, water_supply: o.water_supply ?? null,
    ...Object.fromEntries([...HEALTH_KEYS, ...VIOLENCE_KEYS].map((k) => [k, o[k] ?? null])),
    ...Object.fromEntries((nation.yields || []).filter((y) => y.unit !== "usd").map((y) => [`y_${y.key}`, o.yields?.[y.key] ?? null])),
  });

  // --- resources by place ---------------------------------------------------------------------------------------
  const items = resources?.items || [];
  const typeById = new Map((resources?.types || []).map((t) => [t.id, t]));
  const mwByMetro = new Map();
  items.forEach((it) => {
    if (typeById.get(it.type)?.unit !== "MW" || !fin(it.value) || !it.cbsa) return;
    mwByMetro.set(it.cbsa, (mwByMetro.get(it.cbsa) || 0) + it.value);
  });

  // --- states ---------------------------------------------------------------------------------------------------
  const stateRows = (Array.isArray(states) ? states : []).map((s, idx) => ({
    key: s.abbr, name: s.name, sub: s.abbr, level: "states", ref: idx,
    v: {
      name: s.name, abbr: s.abbr, ...econValues(s), ...rolled(roll.states, s.abbr),
      ...Object.fromEntries(LAND_KEYS.map((k) => [`land_${k}`, s.land?.[k] ?? null])),
      energy_mw: s.energy ? s.energy.total : null,
    },
  }));
  const landFields = LAND_KEYS.map((k) => F(`land_${k}`, LAND_LABEL[k], "pct", { unit: "parcela da terra", source: "mapbiomas", group: "Terra", description: `Parcela da terra do estado em ${LAND_LABEL[k].toLowerCase()} (MapBiomas Coleção 11, somada pelos municípios).`, lens: k === "forest" ? "forest" : k === "developed" ? "developed" : k === "crop" || k === "pasture" ? "farmland" : null }));
  const energyField = F("energy_mw", "Potência mapeada", "mw", { unit: "MW das usinas no mapa", source: "aneel_siga", group: "Economia", description: "Potência das usinas desenhadas no mapa como recursos (cada tipo acima do seu corte de tamanho): não é a capacidade instalada total." });
  const states_ = makeLevel({
    id: "states", label: "Estados", noun: "estado", alias: ALIAS,
    rows: stateRows,
    fields: [F("name", "Estado", "text", { group: "Nome" }), ...econFields("censo_2022"), ...rollupFields(), F("land_km2", "Área", "km2", { unit: "km²", source: "ibge_areas", group: "Terra", description: "Área territorial, somada pelos municípios (IBGE).", derived: true }), ...landFields, energyField],
    highlight: (rows) => ({ states: new Set(rows.map((r) => r.ref)) }),
    rowAtCell: (cell, byKey) => (owner[cell] >= 0 ? stateRows[owner[cell]] || null : null),
    focus: (row) => app.selectState(row.ref, { fly: true }),
    cellsOf: (row) => stateCells.get(row.ref) || [],
  });

  // --- metros ---------------------------------------------------------------------------------------------------
  const metroRows = cities.map((c) => ({
    key: c.id, name: c.name, sub: (c.states || []).join("–"), level: "metros", ref: c,
    v: {
      name: c.name, states: (c.states || []).join("–"), kind: c.metro === false ? "Pequena" : "Grande", n_counties: (c.counties || []).length || null,
      ...econValues(c), ...rolled(roll.metros, c.id), energy_mw: mwByMetro.get(c.id) ?? 0,
    },
  }));
  const metroByCity = new Map(metroRows.map((r) => [r.ref, r]));
  const metros = makeLevel({
    id: "metros", label: "Cidades", noun: "cidade", alias: ALIAS,
    rows: metroRows,
    fields: [F("name", "Cidade", "text", { group: "Nome", description: nation.notes?.cities || "" }), F("states", "UF", "text", { group: "Nome", description: "Sigla da unidade da federação." }), F("kind", "Porte", "text", { group: "Nome", description: "Grande: o maior município da cidade tem 100 mil habitantes ou mais. Pequena: os demais." }), F("n_counties", "Municípios", "int", { unit: "municípios", source: "ibge_regioes", group: "Nome", description: "Número de municípios da Região Geográfica Imediata (IBGE, 2017)." }), ...econFields("censo_2022"), ...rollupFields(), F("land_km2", "Área", "km2", { unit: "km²", source: "ibge_areas", group: "Terra", description: "Área territorial, somada pelos municípios (IBGE).", derived: true }), energyField],
    highlight: (rows, o = {}) => {
      const cells = new Set();
      for (const r of rows) for (const c of r.ref.footprint || [r.ref.cell]) cells.add(c);
      return { cells, cities: rows.length <= (o.ringMax ?? 30) ? new Set(rows.map((r) => r.key)) : undefined };
    },
    rowAtCell: (cell) => { const c = cellMetro.get(cell); return c ? metroByCity.get(c) : null; },
    focus: (row) => app.selectCity(row.ref, { fly: true }),
    cellsOf: (row) => row.ref.footprint || [row.ref.cell],
  });

  // --- counties ---------------------------------------------------------------------------------------------------
  let counties_ = null;
  if (counties) {
    const cols = counties.columns;
    const cityName = new Map(cities.map((c) => [c.id, c.name]));
    // counties.json carries the faith_tradition category id; tables and filters read better with its name.
    const tradName = new Map((app.lensById?.get("faith_tradition")?.categories || []).map((c) => [c.id, c.name]));
    const countyRows = cRows.map(({ r, i }) => {
      const v = {};
      cols.forEach((k, j) => (v[k] = r[j]));
      v.metro = v.cbsa ? cityName.get(v.cbsa) || null : null;
      if (v.faith_tradition != null) v.faith_tradition = tradName.get(v.faith_tradition) || v.faith_tradition;
      return { key: v.geoid, name: shortCounty(v.name), full: v.name, sub: v.state, level: "counties", ref: i, v };
    });
    // counties.json rows follow world.json counties; map by geoid anyway in case they ever diverge.
    const worldIdx = new Map((w.raw.counties || []).map((c, k) => [c.geoid, k]));
    for (const row of countyRows) row.ref = worldIdx.get(row.key) ?? row.ref;
    const rowByWorld = new Map(countyRows.map((r) => [r.ref, r]));
    // Counties smaller than a hex own no cell: counties.json `cell` (the hex nearest the county's centre) stands in.
    const cellsOfRow = (r) => countyCells.get(r.ref) || (Number.isInteger(r.v.cell) ? [r.v.cell] : []);
    const fields = counties.fields.filter((f) => f.key !== "cbsa" && f.key !== "geoid" && f.key !== "cell").map((f) => ({
      ...F(f.key, f.label, f.key === "idhm" ? "index" : f.key === "growth" ? "signed" : f.format, { unit: f.unit, higher_is: f.higher_is, source: f.source, description: f.description, lens: COUNTY_LENS[f.key], group: groupOf(f.key) }),
    }));
    fields.splice(2, 0, F("metro", "Cidade", "text", { group: "Nome", source: "ibge_regioes", description: "A cidade (Região Geográfica Imediata do IBGE) a que o município pertence." }));
    counties_ = makeLevel({
      id: "counties", label: "Municípios", noun: "município",
      rows: countyRows, fields,
      highlight: (rows) => {
        const cells = new Set();
        for (const r of rows) for (const c of cellsOfRow(r)) cells.add(c);
        return { cells };
      },
      rowAtCell: (cell) => (countyOf[cell] >= 0 ? rowByWorld.get(countyOf[cell]) || null : null),
      focus: (row) => {
        let cells = cellsOfRow(row);
        // A county smaller than a hex owns no cell: frame its metro instead, or open its state.
        if (!cells.length && row.v.cbsa) cells = cities.find((c) => c.id === row.v.cbsa)?.footprint || [];
        if (!cells.length) return app.selectState(row.v.state, { fly: true });
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const c of cells) {
          const x = grid.cx(c), y = grid.cy(c);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        const R = grid.R * 6;
        frameBox(app, { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R }, { pad: 24, maxScale: 2.4 });
      },
      cellsOf: (row) => cellsOfRow(row),
    });
  }

  const countiesOffMap = counties_ ? counties_.rows.filter((r) => !counties_.cellsOf(r).length).length : 0; // no hex, not even a stand-in
  return {
    app, nation, nat, vintage, countyVintage, countiesOffMap,
    levels: { states: states_, metros, counties: counties_ },
    stateCells, countyCells, cellMetro, metroByCity,
    items, typeById,
    source: (id) => srcTitle.get(id) || null,
  };
}

/** Short name of a município for tables and chart labels: the name itself (there is no "County" suffix to abbreviate). */
export function shortCounty(name) {
  return String(name || "");
}

function groupOf(k) {
  if (["name", "state", "states", "metro", "kind", "n_counties"].includes(k)) return "Nome";
  if (["population", "density", "median_age", "growth", "indigenous", "quilombola"].includes(k)) return "Gente";
  if (["income", "median_income", "idhm"].includes(k)) return "Prosperidade";
  if (["bachelors", "higher_ed", "literacy"].includes(k)) return "Conhecimento";
  if (["sewer", "water", "water_supply"].includes(k)) return "Dia a dia";
  if (HEALTH_KEYS.includes(k)) return "Saúde";
  if (VIOLENCE_KEYS.includes(k)) return "Riscos";
  if (["land_km2", "forest", "forest_loss", "crop", "pasture", "developed", "biome"].includes(k)) return "Terra";
  if (["faith_tradition", "catholic", "evangelical", "no_religion"].includes(k)) return "Fé";
  if (["disasters", "droughts", "floods"].includes(k)) return "Riscos";
  if (["gdp", "gdp_pc", "jobs", "employed", "mining_cfem", "top_crop", "agro_value", "energy_mw"].includes(k)) return "Economia";
  return "Outros";
}

function makeLevel(def) {
  const alias = def.alias || {};
  const fieldByKey = new Map();
  const byKey = new Map(def.rows.map((r) => [r.key, r]));
  // A field is offered only when at least one row has a value for it (no all-empty columns).
  const hasData = (f) => f.key === "name" || def.rows.some((r) => r.v[f.key] != null && r.v[f.key] !== "");
  const prune = () => {
    for (let i = def.fields.length - 1; i >= 0; i--) if (!hasData(def.fields[i])) def.fields.splice(i, 1);
    fieldByKey.clear();
    for (const f of def.fields) fieldByKey.set(f.key, f);
  };
  // County-style keys (income, bachelors, water…) read the level's own column of the same measure.
  for (const [k, to] of Object.entries(alias)) for (const r of def.rows) if (r.v[k] === undefined) r.v[k] = r.v[to] ?? null;
  prune();
  return {
    ...def,
    byKey,
    field: (k) => fieldByKey.get(k) || fieldByKey.get(alias[k]) || null,
    value: (row, k) => row.v[k] ?? null,
    numericFields: () => def.fields.filter((f) => f.format !== "text"),
    /** Add fields after the fact (optional files that load on demand); a key already present is skipped. */
    addFields(list) {
      for (const f of list) {
        if (fieldByKey.has(f.key)) continue;
        def.fields.push(f);
        fieldByKey.set(f.key, f);
      }
    },
    /** Drop the fields no row has a value for (call after the rows of added fields are filled in). */
    prune,
  };
}

// --- fields from files that load on demand ------------------------------------------------------------------------
// extendData(data, names) loads the named files through app.loadData and adds their columns to the levels once per
// data model. Missing files (null) add nothing: this edition has districts.json only (no military or citizens file).
// Returns the loaded files by name.
const F4 = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: o.higher_is || "neutral", source: o.source || "", description: o.description || "", lens: o.lens || null, group: o.group || "Outros", derived: !!o.derived });

export async function extendData(data, names) {
  const app = data.app;
  const files = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await app.loadData(n).catch(() => null)])));
  data.extended ??= new Set();
  for (const n of names) {
    if (data.extended.has(n) || !files[n]) continue;
    data.extended.add(n);
    try {
      if (n === "districts") extendDistricts(data, files[n]);
    } catch (err) {
      console.error(`advisors: could not add the ${n} columns`, err);
    }
  }
  for (const lv of Object.values(data.levels)) lv?.prune();
  return files;
}

function extendDistricts(data, d) {
  const { metros, counties } = data.levels;
  const cat = new Map((d.catalog || []).map((c) => [c.id, c]));
  const vint = d.vintage || "IBGE, CEMPRE";
  const lb = (x) => (x?.lower_bound ? " (no mínimo)" : "");
  const G = "Distritos";
  metros.addFields([
    F4("city_type", "Tipo de cidade", "text", { source: "cempre", group: G, description: `O selo da cidade: o nome do seu distrito mais forte (${vint}). Em branco: nenhum distrito passa da regra (economia diversificada).` }),
    F4("districts", "Distritos", "text", { source: "cempre", group: G, description: `Distritos em que a cidade se qualifica, do mais forte ao mais fraco. ${d.rule?.text || ""}` }),
    F4("n_districts", "Número de distritos", "int", { source: "cempre", group: G, description: "Quantos distritos passam da regra (até 5)." }),
    F4("qcew_pay", "Salário médio", "usd", { unit: "R$ por ano", source: "cempre", group: G }),
    F4("top_industry", "Atividade mais especializada", "text", { source: "cempre", group: G, description: "A seção da CNAE com o maior quociente locacional na cidade." }),
    F4("top_lq", "QL da atividade mais especializada", "lq", { unit: "× a parcela nacional do pessoal ocupado", source: "cempre", group: G, description: "Quociente locacional da atividade mais especializada: a parcela dela no pessoal ocupado da cidade ÷ a parcela no Brasil. É um piso onde o IBGE omitiu células sigilosas." }),
  ]);
  for (const r of metros.rows) {
    const c = d.cities?.[r.key];
    const top = c?.top?.[0];
    Object.assign(r.v, {
      city_type: c?.badge?.label ?? null,
      districts: c ? (c.districts || []).map((x) => cat.get(x.id)?.name || x.id).join(", ") || null : null,
      n_districts: c ? (c.districts || []).length : null,
      qcew_jobs: c?.emp ?? null, qcew_pay: c?.avg_pay ?? null,
      top_industry: top ? `${d.industries?.[top.naics]?.title || top.naics}${lb(top)}` : null,
      top_lq: top?.lq ?? null,
    });
  }
  if (counties && d.counties) {
    counties.addFields([
      F4("districts", "Distritos", "text", { source: "cempre", group: G, description: `Distritos em que o município se qualifica, do mais forte ao mais fraco (${vint}). ${d.rule?.county_note || ""}` }),
    ]);
    for (const r of counties.rows) {
      const c = d.counties[r.key];
      r.v.districts = c ? (c.districts || []).map((x) => cat.get(x[0])?.name || x[0]).join(", ") || null : null;
      r.v.qcew_jobs = c?.emp ?? null;
    }
  }
}

/** The highlight for a set of rows of one level, with defaults (gold outline, other land dimmed when asked). */
export function rowsHighlight(level, rows, opts = {}) {
  if (!level || !rows || !rows.length) return null;
  const one = rows.length === 1 ? rows[0] : null;
  const label = opts.label ?? (one ? (one.level === "states" ? one.name : `${one.full || one.name}${one.sub ? `, ${one.sub}` : ""}`) : "");
  return { ...level.highlight(rows, opts), dimOthers: !!opts.dim, color: opts.color, label };
}
