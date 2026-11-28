// The Almanac: what every number means and exactly where it comes from.
import { resolveTables } from "../terrain.js";
import { esc, dec, LOCALE } from "../format.js";
import { parseHex, luminance } from "../color.js";
import { icon, glyph } from "./icon.js";

const COVER_ICON = { forest_deciduous: "l-forest", forest_evergreen: "l-forest", forest_mixed: "l-forest", cropland: "l-farmland", pasture: "l-farmland", urban: "l-developed" };
// Glyph colour that reads on a resource medallion (dark on light faces such as nuclear yellow or silver).
const inkOn = (hex) => {
  try { return /^#[0-9a-f]{6}$/i.test(hex || "") && luminance(parseHex(hex)) > 0.4 ? "#1c1710" : "#f8f0d8"; } catch { return "#f8f0d8"; }
};
const CATEGORY = { energy: "Energia", mineral: "Mineração", agri: "Agropecuária" };
const SCALE = { linear: "linear", log: "logarítmica" };
// Page ids stay in English (other modules open pages by id: "Yields", "Sources"); these are the titles shown.
const TITLES = {
  "About this map": "Sobre este mapa", Yields: "Rendimentos", States: "Estados", Terrain: "Terreno", Lenses: "Lentes",
  Resources: "Recursos", Sources: "Fontes",
};
// One end of a lens scale: shares as percentages, everything else as a plain pt-BR number.
const domainText = (l, v) => (l.format === "pct" ? Number((v * 100).toPrecision(2)).toLocaleString(LOCALE) + "%" : Number(v).toLocaleString(LOCALE));

export function initPedia(data) {
  const modal = document.getElementById("pedia");
  const card = modal.querySelector(".modal-card");
  const nav = document.getElementById("pedia-nav");
  const body = document.getElementById("pedia-body");
  const srcName = (id) => data.sources?.find((s) => s.id === id)?.title || id || "";
  let restoreFocus = null;

  const h2 = (ic, fb, text) => `<h2>${icon(ic, fb, { size: 24 })}<span>${esc(text)}</span></h2>`;

  const pages = {
    "About this map": () => `
      ${h2("pedia", "📖", TITLES["About this map"])}
      <p>Este é o Brasil de verdade, desenhado como um jogo de estratégia. Nada é inventado: cada hexágono, cidade e
      número vem de dados públicos, listados em <i>Fontes</i>.</p>
      <h4>Como é feito</h4>
      <p>O Brasil continental é projetado (Albers de áreas iguais) e cortado em ${data.world.grid.cols}×${data.world.grid.rows}
      hexágonos de ${data.world.grid.radius * 2} km de canto a canto. Cada hexágono é testado em 7 pontos (o centro e 6 em volta):
      é terra quando pelo menos 4 caem em terra firme e pertence ao estado em que cai a maioria deles e, em geral, ao município
      sob o seu centro. O relevo vem das amostras de altitude dentro de cada hexágono. As ilhas oceânicas (Fernando de Noronha,
      Trindade, São Pedro e São Paulo) ficam fora do mapa.</p>
      <p><b>Cidades</b> são as 510 Regiões Geográficas Imediatas do IBGE (divisão de 2017). Cada uma leva o nome do seu maior
      município e é desenhada onde ele fica; os números cobrem a região inteira, não só esse município. Todo município
      pertence a uma região, então as cidades somam o país.</p>
      <h4>O que mais há no mapa</h4>
      <p>Rodovias e ferrovias vêm do Natural Earth 1:10m (sem o nome das rodovias; parte da malha ferroviária desenhada está
      desativada). Aeroportos são os que tiveram pelo menos 10 mil passageiros no ano (ANAC). As maravilhas são as 12 unidades
      de conservação federais mais visitadas (ICMBio), as 15 universidades com mais programas de pós-graduação nota 7 da CAPES
      e os sítios brasileiros do Patrimônio Mundial da Unesco. Os distritos de uma cidade marcam os setores em que a parcela
      do seu pessoal ocupado é pelo menos 1,25× a parcela nacional (CEMPRE), com ao menos 1.000 pessoas ou 1% do pessoal
      ocupado da cidade, até 5 por cidade.</p>
      <p>Esta edição não tem portos, camada militar, rotas de comércio nem dados de cidadãos.</p>
      <h4>Controles</h4>
      <p>Arraste ou use as setas / WASD para mover · role, +/– ou clique duplo para dar zoom · clique numa cidade ou num estado
      para abrir · / ou ⌘K para buscar · L para trocar de lente · R para mostrar ou esconder os recursos · ? para todos os
      atalhos · Esc para fechar.</p>
      <p>A barra de endereço sempre guarda um link para o que está na tela (lente, seleção e vista); use <i>Compartilhar</i>
      para copiá-lo ou para baixar uma imagem.</p>
      <h4>Créditos</h4>
      <p>O aplicativo é o código do <a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">usaciv</a>, de Andrej
      Karpathy (licença MIT), adaptado ao Brasil. Os scripts de coleta dos dados brasileiros vêm do projeto Terra Brasilis
      (Let's Data).</p>`,
    Yields: () => `
      ${h2("y-production", "⚙️", TITLES.Yields)}
      <p>Os rendimentos do Civilization aplicados a medidas reais. Os rendimentos de trabalho contam o <i>pessoal ocupado</i>
      do CEMPRE (IBGE): pessoas ocupadas em empresas e órgãos com CNPJ, contadas onde fica o empregador, não onde moram.
      Células sigilosas ficam de fora, e o campo fica muito subestimado, porque a maior parte de quem planta não tem CNPJ.
      <b>Ouro é o PIB</b>: a produção do ano em reais, contada onde se produz.</p>
      <table>${data.nation.yields.map((y) => `<tr><td class="ic" style="color:${esc(y.color)}">${glyph(y, 26)}</td><td><b style="color:${esc(y.color)}">${esc(y.label)}${y.key === "gold" ? " (PIB)" : ""}</b><br>${esc(y.description)}</td></tr>`).join("")}</table>
      <h4>População, renda e outros indicadores</h4>
      <p>População = residentes no Censo 2022. Crescimento = variação da população entre os Censos de 2010 e 2022.
      Renda per capita = renda domiciliar per capita média, em reais por mês (Censo 2022): não é mediana nem renda por
      domicílio. Nas cidades e nos estados, renda, IDHM (2010), alfabetização, ensino superior, esgoto e água por rede são
      médias dos municípios ponderadas pela população.</p>
      <p>Esta edição não tem taxa de desemprego, aluguel nem valor dos imóveis: essas medidas não existem por município
      nas fontes usadas.</p>`,
    States: () => `
      ${h2("terrain", "🗺️", TITLES.States)}
      <p>Clique em qualquer hexágono de terra sem cidade para abrir o estado. Os números de um estado são a soma dos seus
      municípios, com as mesmas fontes das cidades (${esc(data.nation.vintage)}${data.nation.gdp_vintage ? `; PIB: ${esc(data.nation.gdp_vintage)}` : ""}).
      Como cada cidade fica inteira dentro de um estado, o estado é também a soma das suas cidades.</p>
      <p><b>Posições</b> ("#3 de 27") comparam as 27 unidades da federação (os 26 estados e o Distrito Federal) em cada
      rendimento; 1 é a maior. Todas estão no mapa e somam o total do país.</p>
      ${data.states ? "" : `<p class="muted">Esta versão dos dados não tem states.json, então os painéis dos estados mostram só nomes e cidades.</p>`}`,
    Terrain: () => {
      const t = data.w?.tables || resolveTables(data.world.tables);
      const notes = data.world.tables?.notes || {};
      const note = (k) => (notes[k] ? `<p class="muted">${esc(notes[k])}</p>` : "");
      const hasCover = Array.isArray(data.world.cover);
      const row = (x) => `<tr><td class="nm">${x.color ? `<span class="swatch" style="background:${esc(x.color)}"></span>` : ""}${
        COVER_ICON[x.key] ? icon(COVER_ICON[x.key], "", { size: 15 }) + " " : ""}<b>${esc(x.name)}</b></td><td>${esc(x.rule || "")}</td></tr>`;
      return `
      ${h2("terrain", "🗺️", TITLES.Terrain)}
      <p>Cada hexágono reúne as amostras de altitude do ETOPO 2022 que caem dentro dele. O relevo vem da altitude média e
      da rugosidade (o desvio-padrão) dessas amostras; o sombreamento vem da diferença de altitude para os hexágonos
      vizinhos, com a luz vindo de noroeste.</p>
      <h4>${icon("l-forest", "🌲", { size: 16 })} Cobertura do solo</h4>
      ${hasCover
        ? `<p>A cor de base de cada hexágono é o seu grupo dominante de cobertura do solo. Os dados são do MapBiomas e vêm
           por município, não por pixel: todos os hexágonos de um município grande têm a mesma cobertura. Símbolos pequenos
           mostram a mistura: as árvores acompanham a parcela de floresta, e lavouras, juncos, arbustos e tufos de capim marcam
           lavoura e pasto, áreas alagadas, caatinga e campos.</p>
           <table>${t.cover.filter((x) => x.id > 0 && x.key !== "ice").map(row).join("")}</table>${note("cover")}`
        : `<p class="muted">Esta versão dos dados ainda não tem a camada de cobertura do solo; a terra é colorida pela altitude.</p>`}
      <h4>Relevo</h4>
      <table>${t.relief.map(row).join("")}</table>${note("relief")}
      <h4>${icon("r-hydro", "💧", { size: 16 })} Água</h4>
      <table>${t.water.filter((x) => x.id > 0).map(row).join("")}</table>${note("water")}
      <h4>Além das fronteiras</h4>
      <p class="muted">As terras dos países vizinhos aparecem sob uma névoa leve: servem de contexto e não são mapeadas
      em detalhe.</p>`;
    },
    Lenses: () => `
      ${h2("layers", "▤", TITLES.Lenses)}
      <p>As lentes recolorem o mapa por uma medida, calculada com dados dos municípios (${esc(data.lenses.vintage)} e as
      outras fontes indicadas em cada lente). Cada hexágono é amostrado em 7 pontos e recebe a média dos municípios em que
      esses pontos caem. Taxas e médias (renda, idade, escolaridade) são ponderadas pela população; as lentes de terra e a de
      densidade, pela área. Um município pequeno em que nenhum ponto cai não entra na cor do hexágono.</p>
      <p>A legenda mostra quantos hexágonos há em cada valor. Passe o mouse ou arraste sobre ela para mostrar no mapa só
      aquela faixa.</p>
      ${(data.lenses.groups || [{ id: null, name: "" }]).map((g) => {
        const ls = data.lenses.lenses.filter((l) => !g.id || l.group === g.id);
        if (!ls.length) return "";
        return `${g.name ? `<h3 class="grp">${icon(`g-${g.id}`, "", { size: 16 })} ${esc(g.name)}</h3>` : ""}${ls.map((l) => `
          <div class="lens-entry"><div class="le-ic">${glyph(l, 26)}</div><div>
          <h4>${esc(l.name)}</h4><p>${esc(l.description)}${l.note ? ` <span class="muted">${esc(l.note)}</span>` : ""}<br>
          ${Array.isArray(l.categories)
            ? `<span class="muted">${l.categories.map((c) => `<span style="white-space:nowrap"><span class="swatch" style="background:${esc(c.color)}"></span>${esc(c.name)}</span>`).join(" · ")}${l.source ? " · " + esc(srcName(l.source)) : ""}</span>`
            : `<i class="le-ramp" style="background:linear-gradient(90deg, ${(l.ramp || []).map(esc).join(",")})"></i>
          <span class="muted">Escala ${esc(SCALE[l.scale] || l.scale)}, de ${domainText(l, l.domain[0])} a ${domainText(l, l.domain[1])} (${esc(l.unit)})${
            l.higher_is === "good" ? " · quanto maior, melhor" : l.higher_is === "bad" ? " · quanto maior, pior" : ""}${l.source ? " · " + esc(srcName(l.source)) : ""}</span>`}</p></div></div>`).join("")}`;
      }).join("")}`,
    Resources: () => {
      const r = data.resources;
      if (!r?.types?.length) return `${h2("resources", "⛏️", TITLES.Resources)}<p class="muted">Esta versão dos dados não tem a camada de recursos.</p>`;
      const count = new Map();
      for (const it of r.items || []) count.set(it.type, (count.get(it.type) || 0) + 1);
      const cats = [...new Set(r.types.map((t) => t.category || "other"))];
      return `
      ${h2("resources", "⛏️", TITLES.Resources)}
      <p>Os recursos marcam as maiores usinas, os municípios mineradores e os campos de petróleo e gás nos hexágonos onde
      ficam. Só entram os que passam de um corte, descrito em cada tipo. As usinas vêm da ANEEL, com a potência em MW. A
      mineração aparece pela CFEM, o royalty recolhido em cada município (ANM), e o ícone fica na sede do município, não
      na mina. Petróleo e gás são campos da ANP somados por hexágono, quase todos no mar.</p>
      <p>Com o zoom afastado, um hexágono mostra só o seu recurso mais importante; aproxime para ver os outros. Aperte
      <b>R</b> para mostrar ou esconder.</p>
      ${cats.map((c) => `<h4>${esc(CATEGORY[c] || c)}</h4><table class="res-table">
        <tr><th></th><th>Tipo</th><th>O que conta</th><th>Sítios</th></tr>
        ${r.types.filter((t) => (t.category || "other") === c).map((t) => `<tr>
          <td class="ic"><span class="res-ic" style="background:${esc(t.color || "#24384f")};color:${inkOn(t.color)}">${glyph(t, 20)}</span></td>
          <td class="nm"><b>${esc(t.name)}</b>${t.unit ? `<br><span class="muted">valor em ${esc(t.unit)}</span>` : ""}</td>
          <td>${esc(t.description || "")}<br><span class="muted">Fonte: ${esc(srcName(t.source))}</span></td>
          <td class="num">${count.get(t.id) || 0}</td></tr>`).join("")}</table>`).join("")}
      ${r.summary?.note ? `<p class="muted">${esc(r.summary.note)}</p>` : ""}`;
    },
    Sources: () => `
      ${h2("pedia", "📖", TITLES.Sources)}
      ${data.sources.map((s) => `
        <h4>${esc(s.title)}</h4>
        <p>${esc(s.description)}<br>
        <span class="muted">${esc(s.publisher)} · ${esc(s.license)}${s.vintage ? " · " + esc(s.vintage) : ""} ·
        <a href="${esc(s.homepage)}" target="_blank" rel="noopener">página da fonte</a></span></p>
        <table>${(s.files || []).map((f) => `<tr><td><code>${esc(f.url)}</code></td><td class="muted" style="white-space:nowrap">${esc((f.retrieved || "").slice(0, 10))}<br>${dec((f.bytes || 0) / 1e6, 1)} MB</td></tr>`).join("")}</table>`).join("")}`,
  };

  const show = (name) => {
    if (!pages[name]) name = "About this map";
    body.innerHTML = pages[name]();
    body.scrollTop = 0;
    nav.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.page === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
  };
  nav.innerHTML = `<div class="hd">Almanaque</div>` + Object.keys(pages).map((p) => `<button data-page="${esc(p)}">${esc(TITLES[p] || p)}</button>`).join("");
  nav.onclick = (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) show(b.dataset.page);
  };
  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    if (restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
    restoreFocus = null;
  };
  modal.onclick = (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) close();
  };
  // Keep Tab inside the dialog.
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...card.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  return {
    open(page = "About this map") {
      if (modal.hidden) restoreFocus = document.activeElement;
      show(page);
      modal.hidden = false;
      (nav.querySelector("button.active") || card.querySelector("[data-close]"))?.focus();
    },
    close,
    get isOpen() {
      return !modal.hidden;
    },
  };
}
