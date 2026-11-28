# Origem do código e licenças

Este repositório junta dois trabalhos.

**1. O aplicativo do mapa (`web/`) e a base do pipeline (`pipeline/core/`)** vêm do
[usaciv](https://karpathy.ai/usaciv/), de Andrej Karpathy, publicado sob a licença MIT
(Copyright (c) 2026 Andrej Karpathy). O texto da licença está em [`web/LICENSE`](web/LICENSE) e em
`pipeline/core/LICENSE`, e vale também para as adaptações feitas aqui: a tradução da interface para o português,
os ajustes para os dados do Brasil e os módulos de `pipeline/` escritos sobre a mesma arquitetura
(`mundo.py` porta `pipeline/build/world.py`; `camadas.py` porta a rasterização de `pipeline/build/infrastructure.py`).
O contrato de dados em [`docs/DATA_CONTRACTS.md`](docs/DATA_CONTRACTS.md) é o do projeto original.

**2. Os scripts de coleta (`scripts/`) e os dados já tratados (`dados/`)** vêm do projeto
[Terra Brasilis](https://github.com/letsdata/terra-brasilis), do Let's Data, do qual este repositório é um fork.
O repositório de origem não declara licença. Os dados em si são públicos, de órgãos brasileiros, e cada arquivo
`dados/FONTES-*.md` diz a fonte, o ano e a licença de cada coluna.
