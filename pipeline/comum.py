"""Peças comuns do pipeline: caminhos, projeção do Brasil, leitura dos CSV de dados/ e escrita de web/data/.

Só biblioteca padrão. O formato de cada arquivo de web/data/ está em docs/DATA_CONTRACTS.md.
"""
from __future__ import annotations

import csv
import json
import math
import os
from pathlib import Path
from typing import Any

from .core.geo import R_EARTH_KM, Albers

RAIZ = Path(__file__).resolve().parents[1]
DADOS = RAIZ / "dados"
BRUTOS = DADOS / "brutos" / "mapa"
WEB_DATA = RAIZ / "web" / "data"

RAIO_HEX_KM = 25.0
MARGEM_KM = 200.0
# Ilhas oceânicas (Fernando de Noronha, Trindade, São Pedro e São Paulo) ficam fora do quadro, como o Alasca e o
# Havaí no mapa original: anéis inteiramente a leste deste meridiano não entram no cálculo dos limites.
LON_MAX_CONTINENTE = -34.5

AGUA, ESTRANGEIRO = -1, -2


class AlbersBrasil(Albers):
    """Albers de áreas iguais com paralelos-padrão no hemisfério sul (2°S e 22°S), meridiano central 54°W."""

    def __init__(self):
        super().__init__(lat1=-2.0, lat2=-22.0, lat0=-12.0, lon0=-54.0)

    def inverse(self, x: float, y: float) -> tuple[float, float]:
        # Com n < 0 o raio é negativo: a fórmula do hemisfério norte precisa dos sinais trocados.
        dy = self.rho0 - y
        sinal = 1.0 if self.n >= 0 else -1.0
        rho = sinal * math.hypot(x, dy)
        theta = math.atan2(sinal * x, sinal * dy)
        s = (self.c - (rho * self.n / R_EARTH_KM) ** 2) / (2 * self.n)
        return math.degrees(self.lon0 + theta / self.n), math.degrees(math.asin(max(-1.0, min(1.0, s))))


class Projecao:
    """lon/lat → km do mapa (origem no canto superior esquerdo, y para baixo)."""

    def __init__(self, min_x: float, max_y: float, margem: float = MARGEM_KM):
        self.min_x, self.max_y, self.margem = min_x, max_y, margem
        self.albers = AlbersBrasil()

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        x, y = self.albers(lon, lat)
        return x - self.min_x + self.margem, self.max_y - y + self.margem

    def inverse(self, x: float, y: float) -> tuple[float, float]:
        return self.albers.inverse(x + self.min_x - self.margem, self.max_y + self.margem - y)

    def to_dict(self) -> dict:
        return {"min_x": self.min_x, "max_y": self.max_y, "margem": self.margem}


# --- leitura -------------------------------------------------------------------------------------------------

def ler_csv(rel: str) -> list[dict]:
    with open(DADOS / rel, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def num(v: Any) -> float | None:
    """Número de uma célula de CSV; vazio, '-', '...' e 'X' (sigilo) viram None."""
    if v is None:
        return None
    s = str(v).strip()
    if s in ("", "-", "...", "..", "X", "nan", "NaN", "None"):
        return None
    try:
        x = float(s)
    except ValueError:
        return None
    return None if math.isnan(x) else x


def ler_bruto_json(nome: str) -> Any:
    with open(BRUTOS / nome, encoding="utf-8") as f:
        return json.load(f)


def sidra(nome: str) -> list[dict]:
    """Linhas de uma resposta da API SIDRA (a primeira linha é o cabeçalho)."""
    return ler_bruto_json(nome)[1:]


# --- escrita -------------------------------------------------------------------------------------------------

def _escrever(caminho: Path, texto: str) -> None:
    caminho.parent.mkdir(parents=True, exist_ok=True)
    tmp = caminho.with_name(f".{caminho.name}.{os.getpid()}.tmp")
    try:
        tmp.write_text(texto, encoding="utf-8")
        os.replace(tmp, caminho)
    finally:
        tmp.unlink(missing_ok=True)


def escrever_web(nome: str, dados: Any) -> None:
    texto = json.dumps(dados, separators=(",", ":"), allow_nan=False, ensure_ascii=False)
    _escrever(WEB_DATA / nome, texto)
    print(f"    → web/data/{nome} ({len(texto.encode()) / 1e3:.0f} kB)")


def salvar_interino(nome: str, dados: Any) -> None:
    _escrever(BRUTOS / f"_{nome}.json", json.dumps(dados, separators=(",", ":")))


def ler_interino(nome: str) -> Any:
    caminho = BRUTOS / f"_{nome}.json"
    if not caminho.exists():
        raise FileNotFoundError(f"falta {caminho.name}: rode `python3 -m pipeline mundo` antes")
    return json.loads(caminho.read_text())


def ler_web(nome: str) -> Any:
    return json.loads((WEB_DATA / nome).read_text(encoding="utf-8"))


# --- pequenas utilidades ---------------------------------------------------------------------------------------

def arred(v: float | None, casas: int = 0):
    if v is None:
        return None
    r = round(v, casas)
    return int(r) if casas == 0 else r


def percentil(valores: list[float], p: float) -> float:
    v = sorted(valores)
    if not v:
        return 0.0
    k = (len(v) - 1) * p
    lo, hi = math.floor(k), math.ceil(k)
    return v[lo] + (v[hi] - v[lo]) * (k - lo)


def sig(v: float, n: int = 2) -> float:
    """Arredonda para n algarismos significativos (limites de domínio das lentes)."""
    if v == 0:
        return 0
    d = n - 1 - math.floor(math.log10(abs(v)))
    r = round(v, d)
    return int(r) if d <= 0 else r
