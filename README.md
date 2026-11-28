# Terra Brasilis: o Brasil como jogo de estratégia

![O Brasil desenhado como mapa de jogo 4X: hexágonos de terreno, rios, nomes dos estados e as faixas das cidades](divulgacao/mapa-terreno.png)

Um visualizador (não é um jogo) que desenha o Brasil **de verdade** como um mapa de estratégia por turnos. O
terreno dos hexágonos vem da altitude e da cobertura do solo. As cidades têm faixas com rendimentos tirados do PIB
e do pessoal ocupado. Os recursos são usinas, minas e campos de petróleo reais. Rodovias, ferrovias, aeroportos e
maravilhas ficam sobre os hexágonos. Há lentes, uma Visão da cidade com distritos e um conselho de Conselheiros
para fatiar os dados. Todo número aponta para uma fonte pública no **Almanaque** do aplicativo.

| ![Lente de renda: cada hexágono colorido pela renda domiciliar per capita](divulgacao/mapa-renda.png) | ![Visão da cidade de São Paulo, com distritos e indicadores](divulgacao/mapa-cidade.png) |
| --- | --- |

Este repositório é a versão brasileira do [usaciv](https://karpathy.ai/usaciv/), de Andrej Karpathy: o aplicativo
em `web/` é o código dele (licença MIT), traduzido e adaptado, e `pipeline/` gera os mesmos arquivos de dados que
ele espera, a partir de fontes brasileiras. Os scripts de coleta em `scripts/` e os dados em `dados/` vêm do
projeto [Terra Brasilis](https://github.com/letsdata/terra-brasilis), do Let's Data. Detalhes em
[NOTICE.md](NOTICE.md).

É um site estático: módulos ES e Canvas 2D, sem framework, sem npm e sem etapa de build. O pipeline de dados usa só
a biblioteca padrão do Python.

## Rodar

```bash
python3 -m pipeline servir        # http://127.0.0.1:8791
```

Os dados prontos (`web/data/`, cerca de 6 MB) estão no repositório, então isso basta. `web/` é um site completo:
pode ser enviado como está para qualquer hospedagem estática. Para o GitHub Pages: `sh scripts/publicar.sh`.

## Refazer os dados

```bash
python3 -m pipeline               # baixa o que faltar, reconstrói web/data e confere
python3 -m pipeline lentes        # só uma etapa (mundo, economia, recursos, estados, lentes, camadas, distritos, fontes, conferir)
python3 -m pipeline.conferir      # valida web/data contra docs/DATA_CONTRACTS.md
```

A primeira execução baixa cerca de 130 MB para `dados/brutos/mapa/` (fora do git): a malha municipal do IBGE, o
Natural Earth, o relevo ETOPO 2022 e duas tabelas do SIDRA. Leva poucos segundos depois disso.

O pipeline lê os CSV de `dados/`, que os scripts de `scripts/` baixam das fontes oficiais (esses usam pandas,
shapely e outros; veja o cabeçalho de cada um):

```bash
uv venv .venv && uv pip install --python .venv/bin/python shapely numpy pandas requests openpyxl pyproj pyshp xlrd
.venv/bin/python scripts/ibge_base.py        # municípios, PIB (e ibge_agro.py, ibge_biomas.py)
.venv/bin/python scripts/social_sidra.py     # Censo 2022 e CEMPRE (e social_desastres.py, social_idhm.py)
.venv/bin/python scripts/mapbiomas_cobertura.py
.venv/bin/python scripts/pontos_usinas.py    # e os outros pontos_*.py: Unesco, áreas protegidas, aeroportos...
python3 scripts/saude_datasus.py             # saúde: TabNet/DATASUS e Ipeadata (só biblioteca padrão)
```

## Como o Brasil entra no mapa do usaciv

O contrato de dados é o do projeto original ([docs/DATA_CONTRACTS.md](docs/DATA_CONTRACTS.md)); as chaves dos
arquivos continuam em inglês para o aplicativo não mudar. O que troca é o que há dentro:

| No usaciv | Aqui | Fonte |
| --- | --- | --- |
| Estado (48 + DC) | As 27 unidades da federação | IBGE |
| County | Município (5.571) | IBGE, malha municipal |
| Cidade = área metropolitana ou micropolitana (CBSA) | Cidade = Região Geográfica Imediata (510), com o nome e a posição do seu maior município | IBGE, divisão regional de 2017 |
| Grade de hexágonos de 25 km, Albers | A mesma grade, Albers com paralelos 2°S e 22°S: 109 × 127 hexágonos, 5.253 no Brasil | |
| Relevo: ETOPO1 | ETOPO 2022, com as mesmas regras | NOAA |
| Cobertura do solo: NLCD por pixel | MapBiomas por município | MapBiomas Coleção 11 |
| Comida, Produção, Ciência, Cultura: trabalhadores por setor (ACS) | Pessoal ocupado por seção da CNAE | IBGE, CEMPRE 2024 |
| Ouro: PIB (BEA), em dólares | PIB dos Municípios, em reais | IBGE, 2023 |
| Crescimento: estimativas anuais (PEP) | Variação entre os Censos de 2010 e 2022 | IBGE |
| Renda mediana, aluguel, valor do imóvel, desemprego | Renda domiciliar per capita, IDHM, alfabetização, ensino superior, esgoto e água por rede | Censo 2022; Atlas do Desenvolvimento Humano |
| Usinas (EIA), minas (MSHA), xisto | Usinas (ANEEL), CFEM por município (ANM), campos de petróleo e gás (ANP) | |
| Aeroportos (FAA) | Aeroportos com 10 mil passageiros ou mais | ANAC |
| Maravilhas: parques, universidades R1, marcos | Unidades de conservação mais visitadas, universidades com mais programas nota 7 da CAPES, Patrimônio Mundial | ICMBio, CAPES, Unesco |
| Distritos: QCEW | Quociente locacional por seção da CNAE | IBGE, CEMPRE |
| Sem equivalente | Saúde e segurança: expectativa de vida, mortalidade infantil, médicos, enfermeiros, leitos e UTI, pré-natal, mães adolescentes, cesáreas, baixo peso ao nascer, homicídios, mortes no trânsito | DATASUS (CNES, SIM, SINASC); Atlas do Desenvolvimento Humano |
| Lentes de fé, desastres | Maior religião (Censo 2022), reconhecimentos federais de desastre | IBGE; Atlas Digital de Desastres |

## O que o original tem e esta versão não

- **Portos, rotas de comércio e a camada militar**: não há arquivo equivalente em `dados/`. O aplicativo esconde
  o que não tem dado.
- **Cidadãos** (as fileiras de bonecos por ocupação, idade e deslocamento na Visão da cidade): pedem tabelas do
  Censo que ainda não foram coletadas.
- **Desemprego, aluguel e valor do imóvel** por município: o Censo 2022 não tem equivalente direto aos do ACS.
- **Galeria de arte e gerador de trailer** (`web/dev/` no original) não foram trazidos.

## Limites conhecidos

- A cobertura do solo é por município: dentro de um município grande (Altamira tem 160 mil km²) todos os
  hexágonos têm o mesmo terreno.
- O CEMPRE só conta empresas e órgãos com CNPJ, onde fica o empregador, e omite células sigilosas. A agropecuária
  fica muito subestimada, então a Comida do mapa é pequena perto do peso real do campo.
- O PIB é de 2023, mas a divisão por setor aplica a composição de 2021, o último ano que o IBGE abriu por
  município.
- O IDHM e a expectativa de vida municipais mais recentes são os de 2010.
- Médicos, enfermeiros e leitos contam onde fica o estabelecimento de saúde: as cidades-polo concentram os da região, e quem atende em dois municípios entra nos dois.
- A mortalidade infantil soma cinco anos (2020–2024) e não é calculada onde nasceram menos de 100 crianças no período. Homicídios e mortes no trânsito são por residência da vítima e não têm taxa abaixo de 5 mil habitantes.
- Minérios aparecem na sede do município que recolhe a CFEM, não na mina. O garimpo ilegal não aparece.
- Rodovias e ferrovias vêm do Natural Earth: são desenho de mapa, sem nome (BR-116...) e com trechos antigos.
- Ilhas oceânicas (Fernando de Noronha, Trindade) ficam fora do quadro; a população delas entra nos totais.
- Desastres contam só reconhecimentos federais, que dependem de pedido da prefeitura.

## Estrutura

```text
pipeline/     baixar.py (arquivos brutos), mundo.py (grade e terreno), economia.py (cidades, estados, país),
              recursos.py, lentes.py (lentes e tabela de municípios), camadas.py (rodovias, ferrovias, aeroportos,
              maravilhas), distritos.py, fontes.py (bibliografia), conferir.py (validação), core/ (do usaciv)
scripts/      coleta das fontes oficiais → dados/*.csv
dados/        CSV por município e por ponto, com FONTES-*.md
web/          o aplicativo: js/ (main.js, render/, ui/, app/, ext/), css/, data/ (o JSON que o navegador lê)
docs/         DATA_CONTRACTS.md: o formato de cada arquivo de web/data
```

Para acrescentar uma lente: um CSV por município em `dados/` (coluna `cod` com o código IBGE de 7 dígitos), uma
linha em `LENTES` e em `CAMPOS` de `pipeline/lentes.py`, a fonte em `pipeline/fontes.py`, e
`python3 -m pipeline lentes fontes conferir`.
