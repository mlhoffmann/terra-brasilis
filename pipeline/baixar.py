"""Baixa os arquivos brutos que o mapa precisa além dos CSV de dados/ (malhas, relevo, Natural Earth, SIDRA).

Tudo fica em dados/brutos/mapa/ (fora do git) e é reaproveitado nas execuções seguintes. Só biblioteca padrão.

Uso: python3 -m pipeline.baixar [--forcar]
"""
from __future__ import annotations

import gzip
import sys
import time
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
BRUTOS = RAIZ / "dados" / "brutos" / "mapa"

NE_TAG = "v5.1.2"
NE = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/{NE_TAG}/geojson"
# ETOPO 2022 (15 segundos de arco) pelo ERDDAP da NOAA, um ponto a cada 20 (5 minutos, ~9 km), na janela do mapa.
# O servidor usa longitudes de 0 a 360: 282..335 = 78°W..25°W (pipeline/mundo.py converte de volta).
ETOPO_PASSO = 20
ETOPO_LAT, ETOPO_LON = (-37, 9), (282, 335)
MALHAS = "https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR"
SIDRA = "https://apisidra.ibge.gov.br/values"

ARQUIVOS = {
    # nome local: (url, descrição)
    "ibge_malha_municipios.geojson": (
        f"{MALHAS}?intrarregiao=municipio&qualidade=intermediaria&formato=application/vnd.geo%2Bjson",
        "Malha municipal (API de malhas v3, qualidade intermediária)"),
    "ibge_localidades_municipios.json": (
        "https://servicodados.ibge.gov.br/api/v1/localidades/municipios",
        "Municípios com UF e Região Geográfica Imediata"),
    f"ne_{NE_TAG}_50m_admin_0_countries.geojson": (f"{NE}/ne_50m_admin_0_countries.geojson", "Países"),
    f"ne_{NE_TAG}_50m_lakes.geojson": (f"{NE}/ne_50m_lakes.geojson", "Lagos"),
    f"ne_{NE_TAG}_10m_rivers_lake_centerlines.geojson": (f"{NE}/ne_10m_rivers_lake_centerlines.geojson", "Rios"),
    f"ne_{NE_TAG}_10m_roads.geojson": (f"{NE}/ne_10m_roads.geojson", "Rodovias"),
    f"ne_{NE_TAG}_10m_railroads.geojson": (f"{NE}/ne_10m_railroads.geojson", "Ferrovias"),
    "etopo2022_brasil.csv": (
        "https://oceanwatch.pifsc.noaa.gov/erddap/griddap/ETOPO_2022_v1_15s.csv"
        f"?z%5B({ETOPO_LAT[0]}):{ETOPO_PASSO}:({ETOPO_LAT[1]})%5D%5B({ETOPO_LON[0]}):{ETOPO_PASSO}:({ETOPO_LON[1]})%5D",
        "ETOPO 2022, relevo e profundidade do mar"),
    # Censo 2022: população, variação desde 2010 e taxa de crescimento (tabela 4709)
    "sidra_4709_populacao.json": (f"{SIDRA}/t/4709/n6/all/v/93,5936,10605/p/2022?formato=json", "População 2022 e variação 2010–2022"),
    # PIB dos Municípios, último ano: PIB, impostos e valor adicionado por setor (tabela 5938)
    "sidra_5938_pib.json": (f"{SIDRA}/t/5938/n6/all/v/37,543,513,517,6575,525/p/last%201?formato=json", "PIB dos Municípios por setor"),
}


def baixar(nome: str, url: str, forcar: bool = False) -> Path:
    destino = BRUTOS / nome
    if destino.exists() and destino.stat().st_size > 0 and not forcar:
        return destino
    BRUTOS.mkdir(parents=True, exist_ok=True)
    ultimo = None
    for tentativa in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "mapa-hex/1.0", "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=600) as r:
                dados = r.read()
                if r.headers.get("Content-Encoding") == "gzip" or dados[:2] == b"\x1f\x8b":
                    dados = gzip.decompress(dados)
            tmp = destino.with_suffix(destino.suffix + ".part")
            tmp.write_bytes(dados)
            tmp.replace(destino)
            print(f"  ok  {nome}  ({len(dados) / 1e6:.1f} MB)")
            return destino
        except Exception as e:  # noqa: BLE001 - rede: tenta de novo
            ultimo = e
            time.sleep(3 * (tentativa + 1))
    raise RuntimeError(f"não consegui baixar {nome}: {ultimo}")


def main() -> None:
    forcar = "--forcar" in sys.argv
    so = [a for a in sys.argv[1:] if not a.startswith("--")]
    falhas = []
    for nome, (url, _) in ARQUIVOS.items():
        if so and not any(s in nome for s in so):
            continue
        try:
            baixar(nome, url, forcar)
        except RuntimeError as e:
            print(f"  FALHOU  {e}")
            falhas.append(nome)
    if falhas:
        sys.exit(f"{len(falhas)} arquivo(s) faltando: {', '.join(falhas)}")


if __name__ == "__main__":
    main()
