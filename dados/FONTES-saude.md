# Fontes de dados/saude.csv

Gerado por `scripts/saude_datasus.py` (só biblioteca padrão). Uma linha por município (`cod` = código IBGE de 7 dígitos).
As respostas brutas ficam em `dados/brutos/saude/`.

| Coluna | O que é | Fonte | Período |
| --- | --- | --- | --- |
| `medicos` | Médicos (indivíduos) com vínculo em estabelecimentos de saúde do município | CNES, TabNet `cnes/cnv/prid02br.def`, coluna Médicos, total | competência em `competencia_cnes` |
| `enfermeiros` | Enfermeiros (indivíduos) | CNES, mesma tabela, coluna Ocupações de Nível Superior, "Enfermeiro" | idem |
| `leitos`, `leitos_sus` | Leitos de internação existentes e os que atendem pelo SUS | CNES, TabNet `cnes/cnv/leiintbr.def` | idem |
| `obitos_infantis` | Óbitos de menores de 1 ano, por município de residência | SIM, TabNet `sim/cnv/inf10br.def` | `periodo_nascimentos` (5 anos somados) |
| `nascidos_vivos` | Nascidos vivos, por município de residência da mãe | SINASC, TabNet `sinasc/cnv/nvbr.def` | idem |
| `nascidos_maes_ate_19` | Nascidos de mães com até 19 anos | SINASC, por idade da mãe | idem |
| `nascidos_prenatal_7mais`, `nascidos_prenatal_informado` | Nascidos cujas mães fizeram 7 ou mais consultas de pré-natal, e o total com essa informação | SINASC, por consultas de pré-natal | idem |
| `nascidos_cesarea`, `nascidos_parto_informado` | Nascidos por parto cesáreo, e o total com o tipo de parto informado | SINASC, por tipo de parto | idem |
| `nascidos_baixo_peso`, `nascidos_peso_informado` | Nascidos com menos de 2.500 g, e o total com o peso informado | SINASC, por peso ao nascer | idem |
| `obitos_causas_externas`, `obitos_homicidio`, `obitos_transporte` | Óbitos por causas externas; por agressão (X85–Y09); em acidentes de transporte (V01–V99), por residência | SIM, TabNet `sim/cnv/ext10br.def`, grande grupo CID-10 | idem |
| `leitos_uti` | Leitos de UTI existentes (todos os tipos) | CNES, TabNet `cnes/cnv/leiutibr.def` | competência mais recente |
| `esperanca_vida_2010` | Esperança de vida ao nascer, em anos | Atlas do Desenvolvimento Humano (PNUD, Ipea, FJP), série `ADH_ESPVIDA` do Ipeadata | 2010 |

Licença: dados abertos do Ministério da Saúde (DATASUS) e do Ipea, uso livre com citação da fonte.

Cuidados:

- O CNES conta o profissional no município do estabelecimento. Quem atende em dois municípios aparece nos dois, então a soma dos municípios é maior que o número de médicos do país.
- Anos que a página do TabNet marca como preliminares (e o ano corrente) ficam de fora de SIM e SINASC.
- A taxa de mortalidade infantil é `obitos_infantis / nascidos_vivos × 1.000` sobre os cinco anos; o pipeline não a calcula com menos de 100 nascidos. Onde há sub-registro de óbitos a taxa fica abaixo da real.
- A esperança de vida municipal não é publicada desde 2010; o IBGE só divulga por estado.
