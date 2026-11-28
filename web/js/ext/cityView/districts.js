// City View "Districts": the metro's real industry specialisation (districts.json, BLS QCEW) as strategy-game
// districts, plus the Encampment tier from military.json (installations + armed-forces residents).
//
//   cityDistricts(ddata, mil, id) → [district]   the metro's districts, strongest first, each with what the dock and
//                                                the map plaques need ({id, name, short, color, icon, lq, emp, …})
//   badgeOf(ddata, id) → {label, text, color, icon, district} | null | undefined   the city-type badge
//   districtsHtml(m, ddata, mil) → HTML          the section body
//   badgeHtml(m, ddata) → HTML                   the header badge
import { esc, int, pct, dec } from "../../format.js";
import { compact, money } from "./fmt.js";
import { icon } from "../../ui/icon.js";
import { hasIcon } from "../../icons.js";

// Icons the district catalog names (d-*) are not drawn yet; until they are, a near icon from the set stands in,
// and canvas plaques without any icon get the letter in `mark`.
const FALLBACK = {
  campus: ["y-science", "🎓"], commercial_hub: ["i-finance", "💰"], industrial_zone: ["i-manufacturing", "🏭"],
  harbor: ["i-transportation", "⚓"], theater_square: ["i-arts", "🎭"], entertainment_complex: ["i-accommodation", "🎡"],
  aerodrome: ["i-transportation", "✈️"], government_plaza: ["i-public_admin", "🏛"], encampment: [null, "⛺"],
  aqueduct: ["i-utilities", "💧"], farm_belt: ["y-food", "🌾"],
};
const SHORT = {
  campus: "Campus", commercial_hub: "Finanças", industrial_zone: "Indústria", harbor: "Porto", theater_square: "Artes",
  entertainment_complex: "Turismo", aerodrome: "Aeródromo", government_plaza: "Governo", encampment: "Quartel",
  aqueduct: "Energia e água", farm_belt: "Agro",
};
const TIER = { garrison: "Guarnição", fortress: "Fortaleza" };

const catCache = new WeakMap();
function catalog(ddata) {
  let m = catCache.get(ddata);
  if (!m) catCache.set(ddata, (m = new Map((ddata?.catalog || []).map((c) => [c.id, c]))));
  return m;
}

export function iconFor(id, cat) {
  if (cat?.icon && hasIcon(cat.icon)) return cat.icon;
  const f = FALLBACK[id]?.[0];
  return f && hasIcon(f) ? f : null;
}

const instCache = new WeakMap();
function installationsById(mil) {
  let m = instCache.get(mil);
  if (!m) instCache.set(mil, (m = new Map((mil?.installations || []).map((i) => [i.id, i]))));
  return m;
}

/**
 * The metro's districts: districts.json entries (strongest first), with military.json's Encampment merged in (its
 * tier label; added at the end when only military.json has one).
 */
export function cityDistricts(ddata, mil, id) {
  const cat = catalog(ddata);
  const row = ddata?.cities?.[id] || null;
  const mc = mil?.cities?.[id] || null;
  const out = [];
  for (const d of row?.districts || []) {
    const c = cat.get(d.id) || {};
    const spec = d.via === "specialty" && d.sub;
    out.push({
      ...d, name: c.name || d.id, color: c.color || "#5a6a7a", icon: iconFor(d.id, c), emoji: FALLBACK[d.id]?.[1] || "◆",
      cat: c, subName: d.sub ? c.sub?.[d.sub] || ddata.industries?.[d.sub]?.title || d.sub : null,
      // The map plaque: a speciality-qualified district is labelled by that speciality (its own LQ is the reason).
      short: spec ? c.sub?.[d.sub] || SHORT[d.id] : SHORT[d.id] || c.name || d.id,
      mapLq: spec ? d.sub_lq : d.lq,
      military: d.id === "encampment" ? mc : null,
    });
  }
  if (mc && !out.some((d) => d.id === "encampment")) {
    const c = cat.get("encampment") || {};
    out.push({
      id: "encampment", name: c.name || "Quartel", color: c.color || "#8a4a3a", icon: iconFor("encampment", c), emoji: "⛺",
      cat: c, lq: null, emp: null, short: TIER[mc.tier] || "Quartel", mapLq: null, military: mc, militaryOnly: true,
    });
  }
  for (const d of out) {
    if (d.military) d.tierLabel = TIER[d.military.tier] || d.military.tier;
  }
  return out;
}

/** The city-type badge; undefined while districts.json is loading, null when there is none. */
export function badgeOf(ddata, id) {
  if (!ddata) return ddata; // undefined (loading) or null (missing)
  const row = ddata.cities?.[id];
  if (!row) return null;
  if (!row.badge) return { label: "Diversificada", text: "Nenhum distrito passa na regra: nenhum grupo de setores se destaca.", color: "#6a7484", icon: null, district: null };
  const c = catalog(ddata).get(row.badge.district) || {};
  return { ...row.badge, color: c.color || "#6a7484", icon: iconFor(row.badge.district, c), emoji: FALLBACK[row.badge.district]?.[1] };
}

export function badgeHtml(m, ddata) {
  const b = badgeOf(ddata, m.city.id);
  if (!b) return "";
  return `<span class="cv-type${b.district ? "" : " plain"}" style="--tc:${esc(b.color)}" title="Tipo de cidade: ${esc(b.text || b.label)} (${esc(ddata.vintage || "IBGE, CEMPRE")})">
    <span class="cv-type-ic">${icon(b.icon, b.emoji || "◆", { size: 13 })}</span>${esc(b.label)}</span>`;
}

const ge = (lb) => (lb ? "≥" : "");
const signed = (x) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${dec(Math.abs(x * 100), 1)}%`);

function lqTag(lq, lb, tip) {
  if (lq == null) return "";
  const cls = lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
  return `<span class="cv-lq ${cls}" title="${esc(tip || `Quociente locacional: ${dec(lq, 2)}× a parcela nacional do pessoal ocupado`)}">${ge(lb)}${dec(lq, 1)}×</span>`;
}

// "em 2 municípios da cidade" / "em 1 município da cidade"
const nMun = (n) => `${n} ${n === 1 ? "município" : "municípios"}`;

function districtCard(d, row, ddata, mil) {
  const nat = ddata?.national || {};
  const c = d.cat || {};
  const lb = !!d.lower_bound;
  const supTip = lb ? ` O IBGE suprimiu parte deste número em ${nMun(d.suppressed)} da cidade, então ele é um piso.` : "";
  const facts = [];
  if (d.emp != null) {
    facts.push(`<div><span>Ocupados</span><b>${ge(lb)}${compact(d.emp)}</b><small>${d.share != null ? `${pct(d.share, 1)} da cidade` : ""}</small></div>`);
  }
  if (d.avg_pay != null) {
    facts.push(`<div><span>Salário médio</span><b>${money(d.avg_pay)}</b><small>${row?.avg_pay != null ? `cidade ${money(row.avg_pay)}` : ""}</small></div>`);
  }
  if (d.strength != null) {
    facts.push(`<div title="Pessoal ocupado acima da norma nacional: ocupados − ocupados ÷ QL (é como os distritos são ordenados)"><span>Acima da norma</span><b>${ge(lb)}${compact(Math.max(0, d.strength))}</b><small>ocupados</small></div>`);
  }
  let spec = "";
  if (d.sub && d.subName) {
    // the speciality's own withheld flag (districts.json sub_lower_bound; older files: the top-industries row)
    const slb = d.sub_lower_bound ?? !!(row?.top || []).find((t) => t.naics === d.sub)?.lower_bound;
    spec = `<p class="cv-dc-sub">${d.via === "specialty" ? "Entra por" : "Especialidade mais forte"}: <b>${esc(d.subName)}</b> ${d.sub_lq != null ? lqTag(d.sub_lq, slb, slb ? `Quociente locacional: pelo menos ${dec(d.sub_lq, 2)}× a parcela nacional (parte foi suprimida, então é um piso)` : undefined) : ""}${
      d.sub_emp != null ? ` <small>${ge(slb)}${compact(d.sub_emp)} ocupados</small>` : ""}${
      d.via === "specialty" && d.lq != null ? `<br><small>Os setores do distrito, juntos, têm ${dec(d.lq, 2)}× a parcela nacional; só esta especialidade passa na regra.</small>` : ""}</p>`;
  }
  let milHtml = "";
  if (d.military) {
    const mc = d.military;
    const inst = installationsById(mil);
    const names = (mc.installations || []).map((i) => inst.get(i)?.name).filter(Boolean);
    milHtml = `<div class="cv-dc-mil">
      <p><b>${esc(d.tierLabel)}</b>${mc.naval ? " (naval)" : ""}: ${int(mc.armed_forces)} moradores nas forças armadas, ${pct(mc.share, mc.share < 0.01 ? 2 : 1)} das pessoas de 16 anos ou mais.</p>
      ${names.length ? `<p class="cv-dc-inst">${names.slice(0, 5).map((n) => `<span>${esc(n)}</span>`).join("")}${
        mc.installation_count > Math.min(5, names.length) ? `<small>e mais ${mc.installation_count - Math.min(5, names.length)}</small>` : ""}</p>` : ""}
    </div>`;
  }
  const caveat = c.caveat ? `<p class="cv-dc-cav">${esc(c.caveat)}</p>` : "";
  const title = d.militaryOnly ? `${esc(d.name)} · ${esc(d.tierLabel)}` : d.military ? `${esc(d.name)} · ${esc(d.tierLabel)}` : esc(d.name);
  return `<div class="cv-dc" style="--dc:${esc(d.color)}" title="${esc(c.description || "")}${esc(supTip)}">
    <div class="cv-dc-h"><span class="cv-dc-hex">${icon(d.icon, d.emoji, { size: 18 })}</span>
      <div class="cv-dc-t"><b>${title}</b><small>${esc(c.description || "")}</small></div>
      ${d.lq != null ? lqTag(d.lq, lb, `Quociente locacional: a parcela do pessoal ocupado da cidade nestes setores é ${dec(d.lq, 2)}× a parcela nacional.${supTip}`) : ""}</div>
    ${facts.length ? `<div class="cv-dc-f">${facts.join("")}</div>` : ""}
    ${spec}${milHtml}${caveat}
  </div>`;
}

function topTable(row, ddata) {
  const top = row?.top || [];
  if (!top.length) return "";
  const max = Math.max(...top.map((t) => t.lq || 0), 1);
  // Pay and the one-year change exist only in files that carry them (this edition's CEMPRE rows do not): a column
  // with no value at all is left out rather than shown as a row of dashes.
  const hasPay = top.some((t) => t.avg_pay != null), hasOty = top.some((t) => t.oty_pct != null);
  const cols = `minmax(0, 1fr) 66px 40px${hasPay ? " 52px" : ""}${hasOty ? " 46px" : ""}`;
  return `<h4 class="cv-h4">Setores mais especializados <span class="muted">por quociente locacional</span></h4>
  <div class="cv-top" role="table" aria-label="Setores mais especializados">
    <div class="cv-top-r cv-top-hd" role="row" style="grid-template-columns:${cols}"><span role="columnheader">Setor</span><span role="columnheader">Ocupados</span><span role="columnheader">×BR</span>${
      hasPay ? `<span role="columnheader">Salário</span>` : ""}${hasOty ? `<span role="columnheader">1 ano</span>` : ""}</div>
    ${top.map((t) => {
      const title = ddata.industries?.[t.naics]?.title || String(t.naics);
      const lb = !!t.lower_bound;
      return `<div class="cv-top-r" role="row" style="grid-template-columns:${cols}" title="${esc(title)}${lb ? `. Piso: o IBGE suprimiu o número em ${nMun(t.suppressed)} da cidade.` : ""}">
        <span role="cell" class="cv-top-n">${esc(title)}<i style="width:${((Math.log(1 + (t.lq || 0)) / Math.log(1 + max)) * 100).toFixed(1)}%"></i></span>
        <span role="cell">${ge(lb)}${compact(t.emp)}</span>
        <span role="cell"><b>${t.lq != null ? `${ge(lb)}${dec(t.lq, 1)}` : "–"}</b></span>
        ${hasPay ? `<span role="cell">${money(t.avg_pay)}</span>` : ""}
        ${hasOty ? `<span role="cell" class="${t.oty_pct == null ? "" : t.oty_pct >= 0 ? "good" : "bad"}">${signed(t.oty_pct)}</span>` : ""}</div>`;
    }).join("")}
  </div>`;
}

/** The Districts section body. ddata: districts.json (undefined while loading, null when missing). */
export function districtsHtml(m, ddata, mil) {
  if (ddata === undefined) return `<p class="muted cv-note">Carregando os distritos…</p>`;
  if (!ddata) return `<p class="muted cv-note">Os dados de distritos não estão disponíveis.</p>`;
  const id = m.city.id;
  const row = ddata.cities?.[id] || null;
  const list = cityDistricts(ddata, mil, id);
  const b = badgeOf(ddata, id);
  const src = ddata.vintage || "IBGE, CEMPRE 2024";
  let lead;
  if (!row) {
    lead = `<p class="cv-lead">O IBGE não divulga pessoal ocupado para os municípios de ${esc(m.city.name)}, por isso a cidade não tem distritos.</p>`;
  } else {
    const cnt = row.counties ? ` em ${row.counties[0]} de ${nMun(row.counties[1])}` : "";
    const pay = row.avg_pay != null ? `, salário médio ${money(row.avg_pay)}${ddata.national?.avg_pay != null ? ` (Brasil ${money(ddata.national.avg_pay)})` : ""}` : "";
    lead = `<p class="cv-lead">${b?.district ? `<b class="cv-type-l" style="--tc:${esc(b.color)}">${esc(b.label)}</b> · ${esc(b.text || "")}. ` : ""}${
      int(row.emp)} ocupados contados${esc(cnt)}${pay}.</p>`;
  }
  const cards = list.length
    ? `<div class="cv-dcs">${list.map((d) => districtCard(d, row, ddata, mil)).join("")}</div>`
    : row ? `<p class="muted cv-note">Nenhum distrito passa na regra aqui: o pessoal ocupado da cidade se distribui como o do país.</p>` : "";
  const milRule = mil?.rule && list.some((d) => d.military) ? `<p><b>Quartel</b> (military.json): ${esc(mil.rule)}</p>` : "";
  return `${lead}
    ${cards}
    ${topTable(row, ddata)}
    <div class="cv-schematic">
      <p><b>◆ No mapa</b>, cada distrito aparece como uma placa em um hexágono da cidade, perto do centro. As posições são esquemáticas: mostram em que a cidade se especializa, não onde os empregos estão.</p>
    </div>
    <details class="cv-more cv-rule"><summary>Como os distritos são escolhidos</summary>
      <p>${esc(ddata.rule?.text || "")}</p>${milRule}
      <p>O CEMPRE conta o pessoal ocupado em empresas e órgãos com CNPJ, onde fica o empregador e não onde as pessoas moram; deixa de fora os autônomos, os informais e o produtor rural pessoa física.</p>
    </details>
    <p class="cv-note">${esc(src)}. N× = quociente locacional (a parcela da cidade ÷ a parcela do Brasil); ≥ = um piso (o IBGE suprimiu o número de algum município).${
      mil && list.some((d) => d.military) ? ` Quartel: ${esc(typeof mil.vintage === "object" ? [mil.vintage.installations, mil.vintage.acs].filter(Boolean).join("; ") : mil.vintage || "")}.` : ""}</p>`;
}
