"""Lentes por hexágono (lenses.json) e a tabela de municípios (counties.json).

As duas usam as mesmas contas municipais. Um valor municipal vai para o hexágono pelos 7 pontos de amostra da célula:
taxas e médias são ponderadas pela população (densidade do município × pontos), terra e densidade pela área.
"""
from __future__ import annotations

from collections import Counter, defaultdict

from .comum import escrever_web, ler_csv, ler_interino, num, percentil, sig
from .economia import SECAO, carregar_municipios, indicadores_saude

GRUPOS = [
    {"id": "people", "name": "Gente"}, {"id": "prosperity", "name": "Prosperidade"}, {"id": "knowledge", "name": "Conhecimento"},
    {"id": "life", "name": "Dia a dia"}, {"id": "health", "name": "Saúde"}, {"id": "faith", "name": "Fé"}, {"id": "hazards", "name": "Riscos"}, {"id": "land", "name": "Terra"},
]
R = {  # rampas de cor do mapa original, por lente
    "density": ["#1b1035", "#4b2377", "#9a3b8a", "#e0645e", "#f9b24a", "#fff3a8"],
    "income": ["#3a1c0b", "#7a4413", "#b8781f", "#e3b23c", "#f6e27f", "#fffbe0"],
    "home": ["#0b2a2e", "#165a5c", "#2f8f83", "#7cc29a", "#d4ecb0", "#ffffe0"],
    "poverty": ["#03051a", "#4c1d4b", "#a11a5b", "#e83f3f", "#f69c73", "#faebdd"],
    "age": ["#00224e", "#35456c", "#666970", "#948e77", "#c8b866", "#fee838"],
    "foreign": ["#0b0405", "#382a54", "#395d9c", "#3497a9", "#60ceac", "#def5e5"],
    "bachelors": ["#08203e", "#0f4c81", "#2a7fc1", "#5fa8e0", "#a6d1f2", "#eaf5ff"],
    "broadband": ["#1a0a2e", "#3f1d6b", "#6a3fa0", "#9a72c9", "#c9a9e6", "#f3e8ff"],
    "commute": ["#2b0b1e", "#5e1742", "#93275f", "#c84f7c", "#ea8fa8", "#fbd9e1"],
    "homeownership": ["#1c1a05", "#45410f", "#76701d", "#a8a033", "#d4ce62", "#f8f6c4"],
    "uninsured": ["#1a0505", "#4a0f0f", "#80201a", "#b8452b", "#e07b54", "#f9c9a8"],
    "forest": ["#0b1f0f", "#14401c", "#1f6b2b", "#3a9443", "#7fc07a", "#d5efcd"],
    "farmland": ["#141d05", "#2f4510", "#557019", "#84a02a", "#b8cf55", "#eef7b8"],
    "developed": ["#121218", "#2c2c3c", "#4b4b66", "#727294", "#a3a3c2", "#e2e2f0"],
    "faith": ["#1a1033", "#3d2466", "#6b3d8f", "#a5649c", "#d99a8f", "#f7dca0"],
    "amenities": ["#3b0a1e", "#7a1f3d", "#b9534f", "#e3a35c", "#c9d97a", "#7ecf8e"],
    "disasters": ["#14161f", "#2e2a4a", "#5b3466", "#93405f", "#cf6a4a", "#f4b860"],
    "veterans": ["#0d1a12", "#1f3d2a", "#3b6340", "#6b8a4e", "#a9b46a", "#ece2a6"],
}
TRADICOES = [
    {"id": "catholic", "name": "Católica", "color": "#e3b23c", "col": "religiao_catolica", "description": "Católica apostólica romana."},
    {"id": "evangelical", "name": "Evangélica", "color": "#4f7cc0", "col": "religiao_evangelica", "description": "Evangélicas de missão, pentecostais e outras."},
    {"id": "none", "name": "Sem religião", "color": "#9a9aa8", "col": "religiao_sem", "description": "Pessoas que se declararam sem religião."},
    {"id": "spiritist", "name": "Espírita", "color": "#2f9e95", "col": "religiao_espirita", "description": "Espírita."},
    {"id": "afro", "name": "Umbanda e candomblé", "color": "#8a5bb5", "col": "religiao_afro", "description": "Umbanda, candomblé e outras religiões afro-brasileiras."},
]

# id, grupo, nome, ícone, emoji, unidade, formato, escala, maior é, rampa, fonte, coluna do município, peso, descrição, nota
LENTES = [
    ("density", "people", "População", "l-people", "👥", "habitantes / km²", "int", "log", "neutral", "density", "censo_2022", "density", "area",
     "População residente do Censo 2022 dividida pela área do município (IBGE).", None),
    ("income", "prosperity", "Renda", "l-income", "💵", "renda domiciliar per capita, R$ por mês", "usd", "linear", "good", "income", "censo_2022", "income", "pop",
     "Rendimento domiciliar per capita médio em reais por mês (Censo 2022).", None),
    ("gdp_pc", "prosperity", "PIB per capita", "y-gold", "💰", "PIB por habitante, R$ por ano", "usd", "log", "good", "home", "pib_municipios", "gdp_pc", "pop",
     "PIB do município dividido pela população do Censo 2022 (IBGE, PIB dos Municípios).",
     "PIB conta onde se produz, não onde se mora: municípios com refinaria, usina, mina ou porto têm PIB per capita muito acima da renda de quem vive lá."),
    ("idhm", "prosperity", "IDHM", "l-amenities", "🎭", "índice (0 a 1)", "float", "linear", "good", "amenities", "atlas_idhm", "idhm", "pop",
     "Índice de Desenvolvimento Humano Municipal: renda, educação e longevidade (PNUD, Ipea e FJP).",
     "O IDHM municipal mais recente é o de 2010; o do Censo 2022 ainda não foi publicado."),
    ("age", "people", "Idade mediana", "l-age", "🎂", "anos", "years", "linear", "neutral", "age", "censo_2022", "median_age", "pop",
     "Idade mediana da população residente (Censo 2022).", None),
    ("indigenous", "people", "Indígenas", "l-foreign-born", "🌍", "parcela da população que se declara indígena", "pct", "log", "neutral", "foreign", "censo_2022", "indigenous", "pop",
     "Pessoas indígenas (por cor ou raça, ou que se consideram indígenas) na população do município (Censo 2022).", None),
    ("quilombola", "people", "Quilombolas", "l-veterans", "🎖️", "parcela da população que se declara quilombola", "pct", "log", "neutral", "veterans", "censo_2022", "quilombola", "pop",
     "Pessoas quilombolas na população do município (Censo 2022, a primeira contagem dessa população).", None),
    ("bachelors", "knowledge", "Ensino superior", "l-degrees", "🎓", "adultos de 25 anos ou mais com curso superior completo", "pct", "linear", "good", "bachelors", "censo_2022", "bachelors", "pop",
     "Pessoas de 25 anos ou mais com ensino superior completo (Censo 2022).", None),
    ("literacy", "knowledge", "Alfabetização", "l-broadband", "📖", "pessoas de 15 anos ou mais que sabem ler e escrever", "pct", "linear", "good", "broadband", "censo_2022", "literacy", "pop",
     "Taxa de alfabetização das pessoas de 15 anos ou mais (Censo 2022).", None),
    ("sewer", "life", "Esgoto", "l-uninsured", "🚽", "moradores em domicílios ligados à rede de esgoto", "pct", "linear", "good", "commute", "censo_2022", "sewer", "pop",
     "Moradores em domicílios com esgotamento por rede geral ou pluvial (Censo 2022).", None),
    ("water", "life", "Água encanada", "l-homeownership", "🚰", "moradores em domicílios ligados à rede de água", "pct", "linear", "good", "homeownership", "censo_2022", "water", "pop",
     "Moradores em domicílios abastecidos pela rede geral de água (Censo 2022).", None),
    ("life_expectancy", "health", "Expectativa de vida", "l-age", "❤️", "anos de vida esperados ao nascer", "years", "linear", "good", "amenities", "atlas_idhm", "life_expectancy", "pop",
     "Esperança de vida ao nascer: quantos anos viveria, em média, quem nascesse no município, mantida a mortalidade do ano do Censo (Atlas do Desenvolvimento Humano).",
     "O dado municipal mais recente é o de 2010. Depois disso o IBGE só publica a expectativa de vida por estado."),
    ("infant_mortality", "health", "Mortalidade infantil", "l-poverty", "👶", "óbitos de menores de 1 ano por mil nascidos vivos", "float", "linear", "bad", "poverty", "datasus_sim_sinasc", "infant_mortality", "pop",
     "Óbitos de menores de um ano divididos pelos nascidos vivos, no período, pelo município de residência (SIM e SINASC, Ministério da Saúde). Os cinco anos são somados para a taxa não oscilar em municípios pequenos.",
     "Sem taxa onde nasceram menos de 100 crianças em cinco anos. Onde parte dos óbitos não é registrada, a taxa fica abaixo da real."),
    ("doctors", "health", "Médicos", "l-uninsured", "🩺", "médicos por mil habitantes", "float", "log", "good", "bachelors", "datasus_cnes", "doctors_per_1k", "pop",
     "Médicos com vínculo em algum estabelecimento de saúde do município, por mil habitantes (CNES, Ministério da Saúde; população do Censo 2022).",
     "Conta onde o médico trabalha, não onde mora: quem atende em dois municípios entra nos dois, e as cidades-polo concentram os médicos da região."),
    ("nurses", "health", "Enfermeiros", "l-uninsured", "💉", "enfermeiros por mil habitantes", "float", "linear", "good", "broadband", "datasus_cnes", "nurses_per_1k", "pop",
     "Enfermeiros com vínculo em algum estabelecimento de saúde do município, por mil habitantes (CNES; população do Censo 2022).", None),
    ("beds", "health", "Leitos hospitalares", "i-health", "🛏️", "leitos de internação por mil habitantes", "float", "linear", "good", "home", "datasus_cnes", "beds_per_1k", "pop",
     "Leitos de internação existentes, do SUS e particulares, por mil habitantes (CNES; população do Censo 2022).",
     "Mais da metade dos municípios não tem hospital: os leitos ficam na cidade-polo da região."),
    ("prenatal", "health", "Pré-natal", "l-people", "🤰", "nascidos cujas mães fizeram 7 ou mais consultas de pré-natal", "pct", "linear", "good", "homeownership", "datasus_sim_sinasc", "prenatal7", "pop",
     "Nascidos vivos cujas mães fizeram sete ou mais consultas de pré-natal, entre os nascimentos com essa informação (SINASC, pelo município de residência da mãe).", None),
    ("teen_mothers", "health", "Mães adolescentes", "l-age", "🍼", "nascidos de mães com até 19 anos", "pct", "linear", "bad", "commute", "datasus_sim_sinasc", "teen_mothers", "pop",
     "Nascidos vivos de mães com até 19 anos, como parcela de todos os nascidos (SINASC, pelo município de residência da mãe).", None),
    ("cesarean", "health", "Cesáreas", "i-health", "🏥", "nascidos por parto cesáreo", "pct", "linear", "neutral", "foreign", "datasus_sim_sinasc", "cesarean", "pop",
     "Nascidos vivos por parto cesáreo, entre os nascimentos com o tipo de parto informado (SINASC, pelo município de residência da mãe).",
     "A OMS considera que acima de 10% a 15% dos partos a cesárea deixa de reduzir mortes de mães e bebês."),
    ("low_birth_weight", "health", "Baixo peso ao nascer", "l-poverty", "⚖️", "nascidos com menos de 2.500 g", "pct", "linear", "bad", "uninsured", "datasus_sim_sinasc", "low_birth_weight", "pop",
     "Nascidos vivos com menos de 2.500 gramas, entre os nascimentos com o peso informado (SINASC, pelo município de residência da mãe).", None),
    ("icu_beds", "health", "Leitos de UTI", "i-health", "🚑", "leitos de UTI por 100 mil habitantes", "float", "linear", "good", "density", "datasus_cnes", "icu_beds_per_100k", "pop",
     "Leitos de UTI existentes (adulto, pediátrica, neonatal, coronariana e de queimados), do SUS e particulares, por 100 mil habitantes (CNES; população do Censo 2022).",
     "A maioria dos municípios não tem UTI: os leitos ficam na cidade-polo e atendem a região inteira."),
    ("homicides", "hazards", "Homicídios", "l-disasters", "🕯️", "mortes por agressão por 100 mil habitantes por ano", "float", "linear", "bad", "poverty", "datasus_sim_sinasc", "homicide_rate", "pop",
     "Óbitos por agressão (CID-10 X85 a Y09) no período, por 100 mil habitantes por ano, pelo município de residência da vítima (SIM, Ministério da Saúde).",
     "Sem taxa em municípios com menos de 5 mil habitantes. Mortes por intervenção policial e as de intenção indeterminada não entram nesta conta."),
    ("traffic_deaths", "hazards", "Mortes no trânsito", "l-commute", "🚗", "mortes em acidentes de transporte por 100 mil habitantes por ano", "float", "linear", "bad", "commute", "datasus_sim_sinasc", "traffic_death_rate", "pop",
     "Óbitos em acidentes de transporte (CID-10 V01 a V99) no período, por 100 mil habitantes por ano, pelo município de residência da vítima (SIM).",
     "Sem taxa em municípios com menos de 5 mil habitantes."),
    ("forest", "land", "Floresta", "l-forest", "🌲", "parcela da terra", "pct", "linear", "neutral", "forest", "mapbiomas", "forest", "area",
     "Formação florestal nativa mais floresta plantada, como parcela da terra do município (MapBiomas Coleção 11).", None),
    ("forest_loss", "land", "Floresta perdida", "l-poverty", "🪓", "parcela da floresta de 1985 que não existe mais", "pct", "linear", "bad", "poverty", "mapbiomas", "forest_loss", "area",
     "Área de formação florestal em 1985 menos a de hoje, dividida pela de 1985 (MapBiomas Coleção 11). Onde a floresta cresceu o valor é zero.",
     "Só municípios em que a floresta cobria pelo menos 5% da área em 1985."),
    ("farmland", "land", "Lavoura e pasto", "l-farmland", "🚜", "parcela da terra", "pct", "linear", "neutral", "farmland", "mapbiomas", "farmland", "area",
     "Agricultura, pastagem e mosaico de usos, como parcela da terra do município (MapBiomas Coleção 11).", None),
    ("developed", "land", "Área urbana", "l-developed", "🏙️", "parcela da terra", "pct", "linear", "neutral", "developed", "mapbiomas", "developed", "area",
     "Área urbanizada como parcela da terra do município (MapBiomas Coleção 11).", None),
    ("evangelical", "faith", "Evangélicos", "l-faith", "🕍", "parcela da população de 10 anos ou mais", "pct", "linear", "neutral", "faith", "censo_2022", "evangelical", "pop",
     "Pessoas de 10 anos ou mais que se declararam evangélicas (Censo 2022).", None),
    ("disasters", "hazards", "Desastres", "l-disasters", "🌪️", "reconhecimentos federais", "int", "linear", "bad", "disasters", "atlas_desastres", "disasters", "pop",
     "Reconhecimentos federais de situação de emergência ou estado de calamidade pública do município no período (Atlas Digital de Desastres no Brasil, MIDR).",
     "Um reconhecimento é um ato administrativo que depende de pedido da prefeitura, não uma medida do dano."),
]

# colunas de counties.json depois de geoid, name, state: chave, rótulo, formato, unidade, maior é, fonte, descrição
CAMPOS = [
    ("population", "População", "int", "pessoas", "neutral", "censo_2022", "População residente (Censo 2022)."),
    ("land_km2", "Área", "km2", "km²", "neutral", "ibge_areas", "Área territorial do município (IBGE)."),
    ("density", "Densidade", "float", "habitantes / km²", "neutral", "censo_2022", "População ÷ área."),
    ("growth", "Crescimento 2010–2022", "pct", "variação da população", "neutral", "censo_2022", "Variação da população entre os Censos de 2010 e 2022, em limites compatibilizados."),
    ("income", "Renda per capita", "usd", "R$ por mês", "good", "censo_2022", "Rendimento domiciliar per capita médio (Censo 2022)."),
    ("gdp", "PIB", "usd", "R$ por ano", "neutral", "pib_municipios", "Produto interno bruto a preços correntes (IBGE, PIB dos Municípios)."),
    ("gdp_pc", "PIB per capita", "usd", "R$ por habitante", "good", "pib_municipios", "PIB ÷ população do Censo 2022."),
    ("idhm", "IDHM", "float", "índice (0 a 1)", "good", "atlas_idhm", "Índice de Desenvolvimento Humano Municipal de 2010."),
    ("median_age", "Idade mediana", "years", "anos", "neutral", "censo_2022", "Idade mediana (Censo 2022)."),
    ("indigenous", "Indígenas", "pct", "parcela da população", "neutral", "censo_2022", "Pessoas indígenas na população (Censo 2022)."),
    ("quilombola", "Quilombolas", "pct", "parcela da população", "neutral", "censo_2022", "Pessoas quilombolas na população (Censo 2022)."),
    ("bachelors", "Ensino superior", "pct", "adultos de 25+ com superior completo", "good", "censo_2022", "Pessoas de 25 anos ou mais com ensino superior completo (Censo 2022)."),
    ("literacy", "Alfabetização", "pct", "pessoas de 15+", "good", "censo_2022", "Taxa de alfabetização de 15 anos ou mais (Censo 2022)."),
    ("sewer", "Esgoto por rede", "pct", "moradores", "good", "censo_2022", "Moradores em domicílios ligados à rede de esgoto (Censo 2022)."),
    ("water", "Água por rede", "pct", "moradores", "good", "censo_2022", "Moradores em domicílios ligados à rede geral de água (Censo 2022)."),
    ("life_expectancy", "Expectativa de vida", "years", "anos", "good", "atlas_idhm", "Esperança de vida ao nascer em 2010 (Atlas do Desenvolvimento Humano)."),
    ("infant_mortality", "Mortalidade infantil", "float", "óbitos por mil nascidos vivos", "bad", "datasus_sim_sinasc", "Óbitos de menores de um ano por mil nascidos vivos, cinco anos somados (SIM e SINASC). Vazio com menos de 100 nascidos."),
    ("doctors", "Médicos", "int", "pessoas", "neutral", "datasus_cnes", "Médicos com vínculo em estabelecimentos de saúde do município (CNES)."),
    ("doctors_per_1k", "Médicos por mil hab.", "float", "por mil habitantes", "good", "datasus_cnes", "Médicos ÷ população do Censo 2022 × 1.000."),
    ("nurses_per_1k", "Enfermeiros por mil hab.", "float", "por mil habitantes", "good", "datasus_cnes", "Enfermeiros ÷ população do Censo 2022 × 1.000."),
    ("beds_per_1k", "Leitos por mil hab.", "float", "por mil habitantes", "good", "datasus_cnes", "Leitos de internação existentes ÷ população do Censo 2022 × 1.000."),
    ("beds_sus_share", "Leitos do SUS", "pct", "dos leitos", "neutral", "datasus_cnes", "Parcela dos leitos de internação que atende pelo SUS."),
    ("prenatal7", "Pré-natal com 7+ consultas", "pct", "dos nascidos", "good", "datasus_sim_sinasc", "Nascidos cujas mães fizeram sete ou mais consultas de pré-natal (SINASC)."),
    ("teen_mothers", "Mães adolescentes", "pct", "dos nascidos", "bad", "datasus_sim_sinasc", "Nascidos de mães com até 19 anos (SINASC)."),
    ("cesarean", "Cesáreas", "pct", "dos nascidos", "neutral", "datasus_sim_sinasc", "Nascidos por parto cesáreo (SINASC)."),
    ("low_birth_weight", "Baixo peso ao nascer", "pct", "dos nascidos", "bad", "datasus_sim_sinasc", "Nascidos com menos de 2.500 g (SINASC)."),
    ("icu_beds_per_100k", "Leitos de UTI por 100 mil hab.", "float", "por 100 mil habitantes", "good", "datasus_cnes", "Leitos de UTI existentes ÷ população do Censo 2022 × 100.000 (CNES)."),
    ("homicide_rate", "Homicídios", "float", "por 100 mil hab. por ano", "bad", "datasus_sim_sinasc", "Óbitos por agressão por 100 mil habitantes por ano, cinco anos, por residência (SIM). Vazio abaixo de 5 mil habitantes."),
    ("traffic_death_rate", "Mortes no trânsito", "float", "por 100 mil hab. por ano", "bad", "datasus_sim_sinasc", "Óbitos em acidentes de transporte por 100 mil habitantes por ano, cinco anos, por residência (SIM). Vazio abaixo de 5 mil habitantes."),
    ("external_death_rate", "Mortes por causas externas", "float", "por 100 mil hab. por ano", "bad", "datasus_sim_sinasc", "Todos os óbitos por causas externas (violência e acidentes) por 100 mil habitantes por ano (SIM)."),
    ("births", "Nascidos vivos", "int", "em cinco anos", "neutral", "datasus_sim_sinasc", "Nascidos vivos no período, por município de residência da mãe (SINASC)."),
    ("jobs", "Pessoal ocupado", "int", "pessoas", "neutral", "cempre", "Pessoal ocupado em empresas e órgãos com CNPJ (CEMPRE)."),
    ("forest", "Floresta", "pct", "parcela da terra", "neutral", "mapbiomas", "Floresta nativa e plantada (MapBiomas)."),
    ("forest_loss", "Floresta perdida", "pct", "da floresta de 1985", "bad", "mapbiomas", "Parcela da floresta de 1985 que não existe mais (MapBiomas)."),
    ("crop", "Lavoura", "pct", "parcela da terra", "neutral", "mapbiomas", "Agricultura mais metade do mosaico de usos (MapBiomas)."),
    ("pasture", "Pastagem", "pct", "parcela da terra", "neutral", "mapbiomas", "Pastagem mais metade do mosaico de usos (MapBiomas)."),
    ("developed", "Área urbana", "pct", "parcela da terra", "neutral", "mapbiomas", "Área urbanizada (MapBiomas)."),
    ("biome", "Bioma", "text", None, "neutral", "ibge_biomas", "Bioma predominante do município (IBGE)."),
    ("cbsa", "Cidade", "text", None, "neutral", "ibge_regioes", "Região Geográfica Imediata do município (id de cities.json)."),
    ("cell", "Hexágono", "int", None, "neutral", "ibge_malha", "Hexágono brasileiro mais próximo da sede do município."),
    ("faith_tradition", "Maior religião", "text", None, "neutral", "censo_2022", "Grupo religioso com mais pessoas de 10 anos ou mais (Censo 2022)."),
    ("catholic", "Católicos", "pct", "pessoas de 10+", "neutral", "censo_2022", "Pessoas que se declararam católicas (Censo 2022)."),
    ("evangelical", "Evangélicos", "pct", "pessoas de 10+", "neutral", "censo_2022", "Pessoas que se declararam evangélicas (Censo 2022)."),
    ("no_religion", "Sem religião", "pct", "pessoas de 10+", "neutral", "censo_2022", "Pessoas que se declararam sem religião (Censo 2022)."),
    ("disasters", "Desastres", "int", "reconhecimentos federais", "bad", "atlas_desastres", "Reconhecimentos federais de emergência ou calamidade no período do Atlas de Desastres."),
    ("droughts", "Secas e estiagens", "int", "reconhecimentos", "bad", "atlas_desastres", "Reconhecimentos por seca ou estiagem."),
    ("floods", "Inundações e enxurradas", "int", "reconhecimentos", "bad", "atlas_desastres", "Reconhecimentos por inundação, enxurrada ou alagamento."),
    ("mining_cfem", "CFEM da mineração", "usd", "R$ por ano", "neutral", "anm_cfem", "Compensação financeira pela exploração mineral recolhida no município (ANM)."),
    ("top_crop", "Principal produto do campo", "text", None, "neutral", "ibge_agro", "Produto agropecuário de maior valor de produção (PAM, PPM, PEVS e PSILV)."),
    ("agro_value", "Valor da produção do campo", "usd", "R$ por ano", "neutral", "ibge_agro", "Soma do valor de produção de lavouras, pecuária, extração vegetal e silvicultura."),
]


def metricas_municipais() -> tuple[list[dict], dict]:
    """Uma linha por município (ordem de world.json counties) com todas as medidas, e os anos das fontes."""
    base, anos = carregar_municipios()
    social = {r["cod"]: r for r in ler_csv("social.csv")}
    cob = {r["cod"]: r for r in ler_csv("cobertura.csv")}
    des = {r["cod"]: r for r in ler_csv("desastres.csv")}
    cfem = {r["cod"]: num(r["cfem_reais"]) for r in ler_csv("pontos/mineracao_municipio.csv")}
    bioma = {r["cod"]: r["bioma"] or None for r in ler_csv("municipios.csv")}
    agro_total, agro_top = defaultdict(float), {}
    for r in ler_csv("agro.csv"):
        v = num(r["valor_mil_reais"])
        if v is None:
            continue
        agro_total[r["cod"]] += v * 1000
        if v > agro_top.get(r["cod"], (0, None))[0]:
            agro_top[r["cod"]] = (v, r["produto"].split(" (")[0])
    fr = lambda v: (None if num(v) is None else round(num(v) / 100, 4))  # noqa: E731
    out = []
    for m in base:
        cod = m["cod"]
        s, c, d = social.get(cod, {}), cob.get(cod), des.get(cod, {})
        v = {
            "geoid": cod, "name": m["nome"], "state": m["uf"],
            "population": int(m["pop"]), "land_km2": round(m["area"], 1) if m["area"] else None,
            "density": round(m["pop"] / m["area"], 2) if m["area"] else None,
            "growth": round(m["pop"] / m["pop2010"] - 1, 4) if m["pop2010"] else None,
            "income": num(s.get("renda_pc")),
            "gdp": m["pib"], "gdp_pc": round(m["pib"] / m["pop"]) if m["pib"] is not None and m["pop"] else None,
            "idhm": m["indicadores"]["idhm"], "median_age": num(s.get("idade_mediana")),
            "indigenous": fr(s.get("pct_indigena")), "quilombola": fr(s.get("pct_quilombola")),
            "bachelors": fr(s.get("superior_25mais")), "literacy": fr(s.get("alfabetizacao_15mais")),
            "sewer": fr(s.get("esgoto_rede")), "water": fr(s.get("agua_rede")),
            "jobs": int(m["empregados"]) if m["empregados"] is not None else None,
            "forest": None, "forest_loss": None, "crop": None, "pasture": None, "developed": None, "farmland": None,
            "biome": bioma.get(cod), "cbsa": m["rgi"], "cell": None,
            "faith_tradition": None, "catholic": fr(s.get("religiao_catolica")), "evangelical": fr(s.get("religiao_evangelica")),
            "no_religion": fr(s.get("religiao_sem")),
            "disasters": int(num(d.get("total")) or 0) if d else None,
            "droughts": int(num(d.get("seca_estiagem")) or 0) if d else None,
            "floods": int(num(d.get("inundacao_enxurrada_alagamento")) or 0) if d else None,
            "mining_cfem": round(cfem[cod]) if cfem.get(cod) else None,
            "top_crop": agro_top.get(cod, (0, None))[1], "agro_value": round(agro_total[cod]) if cod in agro_total else None,
        }
        v.update(indicadores_saude(m["saude"], m["pop"]) if m.get("saude") else {})
        v["life_expectancy"] = m["indicadores"].get("esp_vida")
        partes = [(t["id"], num(s.get(t["col"]))) for t in TRADICOES]
        partes = [(i, x) for i, x in partes if x is not None]
        if partes:
            v["faith_tradition"] = max(partes, key=lambda t: t[1])[0]
            v["_fe"] = dict(partes)
        if c:
            g = {k: num(c[k]) or 0.0 for k in ("floresta", "savana_campo", "pastagem", "agricultura", "silvicultura", "mosaico", "urbano", "mineracao", "outros")}
            terra = sum(g.values())
            if terra > 0:
                v["forest"] = round((g["floresta"] + g["silvicultura"]) / terra, 4)
                v["crop"] = round((g["agricultura"] + g["mosaico"] / 2) / terra, 4)
                v["pasture"] = round((g["pastagem"] + g["mosaico"] / 2) / terra, 4)
                v["farmland"] = round((g["agricultura"] + g["pastagem"] + g["mosaico"]) / terra, 4)
                v["developed"] = round(g["urbano"] / terra, 4)
                f85 = num(c.get("floresta_1985")) or 0.0
                if f85 >= 0.05 * terra:
                    v["forest_loss"] = round(max(0.0, (f85 - g["floresta"]) / f85), 4)
        out.append(v)
    anos["desastres"] = next((f"{r['ano_inicio']}–{r['ano_fim']}" for r in des.values() if r.get("ano_inicio")), "")
    anos["cobertura"] = next((r["ano"] for r in cob.values()), "")
    return out, anos


def construir() -> None:
    mundo = ler_interino("mundo")
    dono, amostras = mundo["owner"], mundo["county_samples"]
    n = len(dono)
    linhas, anos = metricas_municipais()
    assert [l["geoid"] for l in linhas] == mundo["municipios"], "municípios fora de ordem"
    for l, cel in zip(linhas, mundo["mun_cel"]):
        l["cell"] = cel
    dens = [l["density"] or 0.0 for l in linhas]

    def espalhar(chave: str, peso: str, casas: int, inteiro=False) -> list:
        vals = [None] * n
        for i in range(n):
            if dono[i] < 0:
                continue
            num_, den = 0.0, 0.0
            for k in amostras[i]:
                if k < 0:
                    continue
                v = linhas[k][chave]
                if v is None:
                    continue
                w = 1.0 if peso == "area" else max(dens[k], 1e-6)
                num_ += w * v
                den += w
            if den > 0:
                x = num_ / den
                vals[i] = int(round(x)) if inteiro else round(x, casas)
        return vals

    lentes = []
    for (lid, grupo, nome, icone, emoji, unidade, fmt, escala, maior, rampa, fonte, chave, peso, desc, nota) in LENTES:
        casas = {"pct": 4, "usd": 0, "int": 2, "years": 1, "float": 3}[fmt]
        vals = espalhar(chave, peso, casas, inteiro=(lid == "disasters"))
        if fmt == "usd":
            vals = [None if v is None else int(v) for v in vals]
        presentes = [v for v in vals if v is not None]
        lo, hi = percentil(presentes, 0.02), percentil(presentes, 0.98)
        if escala == "log":
            piso = {"density": 0.1, "gdp_pc": 1000, "doctors": 0.1}.get(lid, 0.0005)
            lo = max(lo, piso)
        elif fmt == "pct" and lo < 0.02:
            lo = 0
        dom = [sig(lo), sig(hi)]
        if dom[1] <= dom[0]:
            dom[1] = dom[0] + (1 if fmt in ("int", "usd") else 0.01)
        lente = {"id": lid, "group": grupo, "name": nome, "icon": icone, "emoji": emoji, "unit": unidade, "format": fmt,
                 "scale": escala, "domain": dom, "ramp": R[rampa], "higher_is": maior, "source": fonte, "description": desc,
                 "values": vals}
        if nota:
            lente["note"] = nota
        if "no período" in desc and lid != "disasters" and anos.get("nascimentos"):
            lente["description"] = desc.replace("no período", f"em {anos['nascimentos']}")
        if lid == "disasters":
            lente["description"] = desc.replace("no período", f"em {anos['desastres']}")
            lente["unit"] = f"reconhecimentos federais, {anos['desastres']}"
        lentes.append(lente)

    # lente categórica: maior grupo religioso do hexágono (pessoas = parcela × densidade × pontos)
    ids = [t["id"] for t in TRADICOES]
    vals = [None] * n
    for i in range(n):
        if dono[i] < 0:
            continue
        soma = Counter()
        for k in amostras[i]:
            if k >= 0 and "_fe" in linhas[k]:
                for t, x in linhas[k]["_fe"].items():
                    soma[t] += x * max(dens[k], 1e-6)
        if soma:
            vals[i] = ids.index(max(ids, key=lambda t: soma[t]))
    usadas = sorted({v for v in vals if v is not None})
    lentes.append({
        "id": "faith_tradition", "group": "faith", "name": "Maior religião", "icon": "l-faith-tradition", "emoji": "⛪",
        "unit": "maior grupo religioso entre as pessoas de 10 anos ou mais", "format": "category", "scale": "linear",
        "domain": [0, len(TRADICOES) - 1], "ramp": [t["color"] for t in TRADICOES], "higher_is": "neutral", "source": "censo_2022",
        "description": "O grupo religioso com mais pessoas de 10 anos ou mais em cada hexágono (Censo 2022). "
                       "Os cinco grupos são os que o projeto coletou: católica, evangélicas, sem religião, espírita e umbanda e candomblé.",
        "categories": [{k: t[k] for k in ("id", "name", "color", "description")} for t in TRADICOES],
        "values": vals,
    })
    escrever_web("lenses.json", {"vintage": "Censo 2022", "groups": GRUPOS, "lenses": lentes})
    print(f"    {len(lentes)} lentes; maior religião: {len(usadas)} categorias em uso; "
          + ", ".join(f"{l['id']} {l['domain']}" for l in lentes[:6]))

    colunas = ["geoid", "name", "state"] + [c[0] for c in CAMPOS]
    campos = [
        {"key": "geoid", "label": "Código IBGE", "format": "text", "unit": None, "higher_is": "neutral", "source": "ibge_malha", "description": "Código de 7 dígitos do município."},
        {"key": "name", "label": "Município", "format": "text", "unit": None, "higher_is": "neutral", "source": "ibge_malha", "description": "Nome do município."},
        {"key": "state", "label": "UF", "format": "text", "unit": None, "higher_is": "neutral", "source": "ibge_malha", "description": "Sigla da unidade da federação."},
    ] + [{"key": k, "label": rot, "format": fmt, "unit": un, "higher_is": maior, "source": fonte, "description": desc}
         for k, rot, fmt, un, maior, fonte, desc in CAMPOS]
    escrever_web("counties.json", {
        "vintage": "Censo 2022", "fields": campos, "columns": colunas,
        "rows": [[l.get(c) for c in colunas] for l in linhas],
    })


if __name__ == "__main__":
    construir()
