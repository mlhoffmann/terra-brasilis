"""A bibliografia do Almanaque: sources.json, com o arquivo, o tamanho e o sha256 do que foi realmente usado."""
from __future__ import annotations

import hashlib
from datetime import datetime, timezone

from .baixar import ARQUIVOS
from .comum import BRUTOS, DADOS, escrever_web

DOMINIO = "Domínio público"
IBGE = "Dados públicos do IBGE, uso livre com citação da fonte"
GOV = "Dados abertos do governo federal, uso livre com citação da fonte"

# id, título, órgão, página, licença, descrição, usos, edição, arquivos (dados/<csv> ou nome em dados/brutos/mapa/)
FONTES = [
    ("censo_2022", "Censo Demográfico 2022", "IBGE", "https://sidra.ibge.gov.br/pesquisa/censo-demografico/demografico-2022", IBGE,
     "População, variação desde 2010, renda domiciliar per capita, alfabetização, ensino superior, religião, saneamento, idade mediana, povos indígenas e quilombolas, por município.",
     ["População e crescimento", "Lentes de renda, educação, saneamento, fé e gente", "Painéis de cidade e estado"], "Censo 2022",
     ["municipios.csv", "social.csv", "sidra_4709_populacao.json"]),
    ("pib_municipios", "Produto Interno Bruto dos Municípios", "IBGE", "https://sidra.ibge.gov.br/pesquisa/pib-munic/tabelas", IBGE,
     "PIB a preços correntes e valor adicionado da agropecuária, da indústria, dos serviços e da administração pública, por município. O IBGE abre a divisão por setor com dois anos de atraso em relação ao total.",
     ["Ouro (PIB) das cidades, dos estados e do país", "PIB por setor", "Lente de PIB per capita"], "PIB 2023; setores 2021",
     ["municipios.csv", "sidra_5938_pib.json"]),
    ("cempre", "Cadastro Central de Empresas (CEMPRE)", "IBGE", "https://sidra.ibge.gov.br/pesquisa/cempre/tabelas", IBGE,
     "Pessoal ocupado em empresas e órgãos com CNPJ, por seção da CNAE e município. Células com poucas empresas são sigilosas e ficam de fora das somas. Quem trabalha por conta própria ou sem registro não aparece.",
     ["Comida, Produção, Ciência e Cultura", "Setores em que as pessoas trabalham", "Distritos e selos das cidades"], "CEMPRE 2024",
     ["empregos.csv"]),
    ("ibge_malha", "Malha municipal (API de malhas v3)", "IBGE", "https://servicodados.ibge.gov.br/api/docs/malhas?versao=3", IBGE,
     "Contorno dos municípios em qualidade intermediária. Cada hexágono pertence ao município e à UF da maioria dos seus 7 pontos de amostra.",
     ["Terra e mar", "Fronteiras dos estados", "Município de cada hexágono"], "Malha 2022",
     ["ibge_malha_municipios.geojson"]),
    ("ibge_regioes", "Divisão regional: Regiões Geográficas Imediatas", "IBGE", "https://www.ibge.gov.br/geociencias/organizacao-do-territorio/divisao-regional/15778-divisoes-regionais-do-brasil.html", IBGE,
     "As 510 regiões geográficas imediatas de 2017, cada uma organizada em torno de um centro urbano. São as cidades do mapa, com o nome do seu maior município.",
     ["Cidades e seus hexágonos"], "Divisão regional de 2017", ["ibge_localidades_municipios.json"]),
    ("ibge_areas", "Áreas territoriais e Base de Localidades", "IBGE", "https://www.ibge.gov.br/geociencias/organizacao-do-territorio/estrutura-territorial/15761-areas-dos-municipios.html", IBGE,
     "Área oficial e coordenadas da sede de cada município.", ["Densidade", "Posição das cidades"], "2025", ["municipios.csv", "ufs.csv"]),
    ("ibge_biomas", "Biomas do Brasil 1:250.000", "IBGE", "https://www.ibge.gov.br/geociencias/informacoes-ambientais/estudos-ambientais/15842-biomas.html", IBGE,
     "Bioma predominante de cada município: Amazônia, Cerrado, Mata Atlântica, Caatinga, Pampa e Pantanal.",
     ["Tipo de floresta e de campo no terreno"], "2019", ["municipios.csv"]),
    ("ibge_agro", "Pesquisas agropecuárias (PAM, PPM, PEVS, PSILV)", "IBGE", "https://sidra.ibge.gov.br/pesquisa/pam/tabelas", IBGE,
     "Valor e quantidade produzida de lavouras, pecuária, extração vegetal e silvicultura por município.",
     ["Principal produto do campo na tabela de municípios"], "2025", ["agro.csv"]),
    ("mapbiomas", "MapBiomas Coleção 11: cobertura e uso da terra", "Projeto MapBiomas", "https://brasil.mapbiomas.org/estatisticas/", "CC BY 4.0",
     "Área de cada classe de cobertura e uso da terra por município, de 1985 a hoje. O projeto publica estatísticas por município, não o mapa de pixels, então a cobertura é a mesma em todos os hexágonos de um município.",
     ["Cobertura do solo no terreno", "Lentes de floresta, floresta perdida, lavoura e pasto, área urbana"], "Coleção 11, ano de 2025", ["cobertura.csv"]),
    ("etopo", "ETOPO 2022, modelo global de relevo", "NOAA National Centers for Environmental Information (via ERDDAP)", "https://www.ncei.noaa.gov/products/etopo-global-relief-model", DOMINIO,
     "Altitude da terra e profundidade do mar, um ponto a cada ~9 km. O relevo de cada hexágono (plano, colinas, montanhas) vem da média e do desvio-padrão das amostras de terra dentro dele.",
     ["Relevo", "Sombreamento", "Profundidade do mar"], "ETOPO 2022, 15 segundos de arco, um ponto a cada 20", ["etopo2022_brasil.csv"]),
    ("natural_earth", "Natural Earth (países, lagos, rios)", "Natural Earth", "https://www.naturalearthdata.com/", DOMINIO,
     "Países vizinhos (desenhados sob névoa), grandes lagos e represas e os rios principais.",
     ["Terra estrangeira", "Lagos e represas", "Rios"], "Natural Earth v5.1.2",
     ["ne_v5.1.2_50m_admin_0_countries.geojson", "ne_v5.1.2_50m_lakes.geojson", "ne_v5.1.2_10m_rivers_lake_centerlines.geojson"]),
    ("natural_earth_roads", "Natural Earth 1:10m: rodovias e ferrovias", "Natural Earth", "https://www.naturalearthdata.com/", DOMINIO,
     "Rodovias e ferrovias principais como desenho de mapa, sem nome nem tráfego. O traçado é de versões antigas do Natural Earth e parte da malha ferroviária está desativada.",
     ["Rodovias no mapa", "Ferrovias no mapa"], "Natural Earth v5.1.2 (1:10m)",
     ["ne_v5.1.2_10m_roads.geojson", "ne_v5.1.2_10m_railroads.geojson"]),
    ("aneel_siga", "SIGA: Sistema de Informações de Geração da ANEEL", "ANEEL", "https://dadosabertos.aneel.gov.br/dataset/siga-sistema-de-informacoes-de-geracao-da-aneel", GOV,
     "Empreendimentos de geração em operação, com potência outorgada, fonte e coordenadas.",
     ["Hidrelétricas, térmicas, nucleares, eólicas, solares e biomassa no mapa", "Energia por estado"], "2026", ["pontos/usinas.csv"]),
    ("anm_cfem", "Arrecadação da CFEM", "Agência Nacional de Mineração", "https://dados.gov.br/dados/conjuntos-dados/sistema-arrecadacao", GOV,
     "Compensação financeira pela exploração mineral recolhida por município e substância. Mede a mineração declarada; o ícone fica na sede do município, não na mina.",
     ["Minérios no mapa", "CFEM na tabela de municípios"], "2025", ["pontos/mineracao_municipio.csv"]),
    ("anp_producao", "Produção de petróleo e gás natural por campo", "ANP", "https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos", GOV,
     "Produção anual de cada campo, em terra e no mar, com a posição do campo.", ["Petróleo e gás no mapa"], "2025", ["pontos/petroleo.csv"]),
    ("anac_aeroportos", "Aeródromos e movimentação de passageiros", "ANAC", "https://www.gov.br/anac/pt-br/assuntos/dados-e-estatisticas", GOV,
     "Cadastro de aeródromos públicos e passageiros pagos embarcados e desembarcados no ano.", ["Aeroportos no mapa"], "2025", ["pontos/aeroportos.csv"]),
    ("icmbio_ucs", "Unidades de conservação federais e visitação", "MMA / ICMBio", "https://www.gov.br/icmbio/pt-br", GOV,
     "Cadastro Nacional de Unidades de Conservação e o número de visitas de cada unidade federal.", ["Maravilhas: parques mais visitados"], "Visitação de 2025",
     ["pontos/areas_protegidas.csv"]),
    ("inep_capes", "Censo da Educação Superior e Avaliação da Pós-Graduação", "INEP / CAPES", "https://www.gov.br/inep/pt-br/acesso-a-informacao/dados-abertos/microdados/censo-da-educacao-superior", GOV,
     "Matrículas de cada instituição de ensino superior e as notas dos seus programas de pós-graduação.", ["Maravilhas: universidades"], "2024",
     ["pontos/universidades.csv"]),
    ("unesco", "Lista do Patrimônio Mundial", "Unesco (posições pelo Wikidata)", "https://whc.unesco.org/en/statesparties/br", "Lista pública; coordenadas CC0 (Wikidata)",
     "Os sítios brasileiros inscritos na Lista do Patrimônio Mundial, com ano de inscrição e critérios.", ["Maravilhas: Patrimônio Mundial"], "2026",
     ["pontos/patrimonio_unesco.csv"]),
    ("datasus_cnes", "Cadastro Nacional de Estabelecimentos de Saúde (CNES)", "Ministério da Saúde / DATASUS", "https://datasus.saude.gov.br/informacoes-de-saude-tabnet/", GOV,
     "Médicos e enfermeiros com vínculo em estabelecimentos de saúde e leitos de internação, por município do estabelecimento, pelo TabNet. Um profissional que atende em dois municípios é contado nos dois.",
     ["Lentes de médicos, enfermeiros, leitos e leitos de UTI", "Painéis de saúde"], "Competência de outubro de 2026", ["saude.csv"]),
    ("datasus_sim_sinasc", "Sistema de Informações sobre Mortalidade (SIM) e sobre Nascidos Vivos (SINASC)", "Ministério da Saúde / DATASUS", "https://datasus.saude.gov.br/informacoes-de-saude-tabnet/", GOV,
     "Óbitos de menores de um ano, óbitos por causas externas (agressões, acidentes de transporte) e nascidos vivos por município de residência, com idade da mãe, consultas de pré-natal, tipo de parto e peso ao nascer, pelo TabNet. Cinco anos fechados são somados.",
     ["Lentes de mortalidade infantil, pré-natal, mães adolescentes, cesáreas e baixo peso", "Lentes de homicídios e mortes no trânsito", "Painéis de saúde"], "2020–2024", ["saude.csv"]),
    ("atlas_desastres", "Atlas Digital de Desastres no Brasil", "Ministério da Integração e do Desenvolvimento Regional", "https://atlasdigital.mdr.gov.br/", GOV,
     "Reconhecimentos federais de situação de emergência e estado de calamidade pública por município e tipo de desastre.",
     ["Lente de desastres", "Colunas de desastres na tabela de municípios"], "2016–2025", ["desastres.csv"]),
    ("atlas_idhm", "Atlas do Desenvolvimento Humano no Brasil", "PNUD, Ipea e Fundação João Pinheiro", "http://www.atlasbrasil.org.br/", "Uso livre com citação da fonte",
     "Índice de Desenvolvimento Humano Municipal e seus três componentes, e a esperança de vida ao nascer. O mais recente por município é o de 2010.", ["Lente de IDHM", "Lente de expectativa de vida", "Painéis"], "2010", ["idhm.csv", "saude.csv"]),
]


def _arquivo(nome: str) -> dict | None:
    bruto = BRUTOS / nome
    caminho = bruto if bruto.exists() else DADOS / nome
    if not caminho.exists():
        return None
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    st = caminho.stat()
    url = ARQUIVOS[nome][0] if nome in ARQUIVOS else None
    return {"file": nome if bruto.exists() else f"dados/{nome}", "url": url,
            "retrieved": datetime.fromtimestamp(st.st_mtime, timezone.utc).date().isoformat(),
            "sha256": h.hexdigest(), "bytes": st.st_size}


def construir() -> None:
    saida = []
    for fid, titulo, orgao, pagina, licenca, desc, usos, edicao, arquivos in FONTES:
        fs = [a for a in (_arquivo(n) for n in arquivos) if a]
        for a in fs:
            a["url"] = a["url"] or pagina
        saida.append({"id": fid, "title": titulo, "publisher": orgao, "homepage": pagina, "license": licenca,
                      "description": desc, "used_for": usos, "vintage": edicao, "files": fs})
    escrever_web("sources.json", saida)
    print(f"    {len(saida)} fontes, {sum(len(s['files']) for s in saida)} arquivos citados")


if __name__ == "__main__":
    construir()
