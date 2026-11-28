"""Camadas opcionais do mapa: infrastructure.json (rodovias, ferrovias, aeroportos) e wonders.json (maravilhas).

Rodovias e ferrovias são rasterizadas em ligações entre hexágonos vizinhos, com as mesmas regras do mapa original
(amostra a cada 4 km, caminhada de hexágonos para preencher falhas, cantos descartados).
"""
from __future__ import annotations

import math
from collections import defaultdict

from .comum import arred, escrever_web, ler_bruto_json, ler_csv, ler_interino, num
from .core.geo import geojson_lines
from .core.hexgrid import HexGrid
from .mundo import JANELA, NE, na_janela
from .recursos import Localizador

AMOSTRA_KM = 4.0
RODOVIA_PRINCIPAL_RANK = 4   # Natural Earth scalerank até aqui (ou via expressa) = rodovia principal
RODOVIA_MAX_RANK = 7
FERROVIA_TRONCO_RANK = 5
FERROVIA_MAX_RANK = 7
AEROPORTO_MIN_PAX = 10_000
N_PARQUES, N_UNIVERSIDADES = 12, 15


# --- hexágonos ---------------------------------------------------------------------------------------------------

def _axial(g: HexGrid, c: int):
    col, row = g.col_row(c)
    return col - (row - (row & 1)) // 2, row


def _de_axial(g: HexGrid, q: int, r: int) -> int:
    col = q + (r - (r & 1)) // 2
    return g.index(col, r) if 0 <= col < g.cols and 0 <= r < g.rows else -1


def distancia_hex(g, a, b):
    (q1, r1), (q2, r2) = _axial(g, a), _axial(g, b)
    return (abs(q1 - q2) + abs(r1 - r2) + abs((q1 + r1) - (q2 + r2))) // 2


def caminhada_hex(g, a, b):
    n = distancia_hex(g, a, b)
    if n <= 1:
        return [a, b] if a != b else [a]
    (q1, r1), (q2, r2) = _axial(g, a), _axial(g, b)
    out = []
    for i in range(n + 1):
        t = i / n
        x = q1 + (q2 - q1) * t + 1e-6
        z = r1 + (r2 - r1) * t + 1e-6
        y = -x - z
        rx, ry, rz = round(x), round(y), round(z)
        dx, dy, dz = abs(rx - x), abs(ry - y), abs(rz - z)
        if dx > dy and dx > dz:
            rx = -ry - rz
        elif dy <= dz:
            rz = -rx - ry
        c = _de_axial(g, rx, rz)
        if c >= 0 and (not out or out[-1] != c):
            out.append(c)
    return out


def celulas_da_linha(g, pts):
    trechos, trecho = [], []
    def add(x, y):
        c = g.cell_at(x, y)
        if c >= 0 and (not trecho or trecho[-1] != c):
            trecho.append(c)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        passos = max(1, math.ceil(math.hypot(x1 - x0, y1 - y0) / AMOSTRA_KM))
        for i in range(passos):
            t = i / passos
            add(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
    if pts:
        add(*pts[-1])
    if len(trecho) > 1:
        trechos.append(trecho)
    return trechos


def endireitar(g, trecho):
    out = []
    for c in trecho:
        while len(out) >= 2 and c in g.neighbours(out[-2]):
            out.pop()
        if not out or out[-1] != c:
            out.append(c)
    return out


def ligacoes(g, trecho):
    out = []
    trecho = endireitar(g, [c for cam in ([trecho[0]], *(caminhada_hex(g, a, b)[1:] for a, b in zip(trecho, trecho[1:]))) for c in cam])
    for a, b in zip(trecho, trecho[1:]):
        cam = caminhada_hex(g, a, b)
        for u, v in zip(cam, cam[1:]):
            if u != v:
                out.append((u, v) if u < v else (v, u))
    return out


def rasterizar(loc: Localizador, arquivo: str, classe_de) -> list[list]:
    """[[a, b, classe]] das linhas de um GeoJSON do Natural Earth; classe_de(props) → 0, 1 ou None (fora)."""
    g, dono = loc.grade, loc.dono
    melhor: dict[tuple, int] = {}
    for f in ler_bruto_json(arquivo)["features"]:
        if not f["geometry"]:
            continue
        cls = classe_de(f["properties"])
        if cls is None:
            continue
        for linha in geojson_lines(f["geometry"]):
            if not na_janela(linha):
                continue
            pts = [loc.proj(lon, lat) for lon, lat in linha]
            for trecho in celulas_da_linha(g, pts):
                for a, b in ligacoes(g, trecho):
                    # pelo menos uma ponta no Brasil e nenhuma em país vizinho
                    if dono[a] == -2 or dono[b] == -2 or (dono[a] < 0 and dono[b] < 0):
                        continue
                    melhor[(a, b)] = min(cls, melhor.get((a, b), 9))
    return [[a, b, c] for (a, b), c in sorted(melhor.items())]


def classe_rodovia(p):
    sr = p.get("scalerank")
    sr = 99 if sr is None else sr
    if p.get("type") == "Ferry Route" or p.get("featurecla") == "Ferry":
        return None
    if sr <= RODOVIA_PRINCIPAL_RANK or p.get("expressway") == 1:
        return 0
    return 1 if sr <= RODOVIA_MAX_RANK else None


def classe_ferrovia(p):
    sr = p.get("scalerank")
    sr = 99 if sr is None else sr
    if sr > FERROVIA_MAX_RANK:
        return None
    return 0 if sr <= FERROVIA_TRONCO_RANK else 1


# --- infraestrutura ------------------------------------------------------------------------------------------------

def infraestrutura(loc: Localizador) -> None:
    rodovias = [[a, b, c, None] for a, b, c in rasterizar(loc, f"{NE}_10m_roads.geojson", classe_rodovia)]
    ferrovias = rasterizar(loc, f"{NE}_10m_railroads.geojson", classe_ferrovia)

    linhas = []
    ano = None
    for a in ler_csv("pontos/aeroportos.csv"):
        pax = num(a["passageiros"])
        if pax is None or pax < AEROPORTO_MIN_PAX or not a["lat"]:
            continue
        lg = loc.lugar(a["lon"], a["lat"])
        if lg is None:
            continue
        ano = ano or int(num(a["ano_passageiros"]) or 0) or None
        linhas.append((pax, a, lg))
    total = sum(p for p, _, _ in linhas) or 1
    linhas.sort(key=lambda t: -t[0])
    aeroportos = []
    for pax, a, lg in linhas:
        parte = pax / total
        porte = "L" if parte >= 0.01 else "M" if parte >= 0.0025 else "S" if parte >= 0.0005 else "N"
        aeroportos.append({
            "id": a["icao"] or a["ciad"], "name": a["nome"], "city": a["municipio"], "hub": porte,
            "enplanements": arred(pax), "enplanements_prev": None, "cargo_lbs": None,
            "international": arred(num(a["passageiros_internacionais"])), "year": int(num(a["ano_passageiros"]) or ano or 0),
            **lg,
        })
    escrever_web("infrastructure.json", {
        "version": 1,
        "vintage": {"roads": "Natural Earth v5.1.2 (1:10m)", "rail": "Natural Earth v5.1.2 (1:10m)", "ports": "sem dados nesta edição",
                    "airports": f"ANAC, passageiros de {ano}"},
        "sources": ["natural_earth_roads", "anac_aeroportos"],
        "rules": {
            "roads": f"Rodovias do Natural Earth 1:10m: principal = scalerank até {RODOVIA_PRINCIPAL_RANK} ou via expressa; secundária = scalerank {RODOVIA_PRINCIPAL_RANK + 1} a {RODOVIA_MAX_RANK}. O Natural Earth não traz o nome (BR-116, BR-101...) das rodovias da América do Sul.",
            "rail": f"Ferrovias do Natural Earth 1:10m: tronco = scalerank até {FERROVIA_TRONCO_RANK}; secundária = {FERROVIA_TRONCO_RANK + 1} a {FERROVIA_MAX_RANK}. É desenho de mapa, não estatística: parte da malha está desativada.",
            "ports": "Os portos não entram nesta edição: o arquivo de portos da ANTAQ não está no repositório.",
            "airports": f"Aeroportos com pelo menos {AEROPORTO_MIN_PAX:,} passageiros no ano (ANAC). O porte segue a regra da FAA aplicada ao total brasileiro: grande = 1% ou mais dos passageiros do país, médio = 0,25% a 1%, pequeno = 0,05% a 0,25%.".replace(",000", " mil"),
        },
        "road_classes": [{"id": "interstate", "name": "Rodovia principal"}, {"id": "major", "name": "Rodovia secundária"}],
        "rail_tiers": [{"id": "main", "name": "Tronco ferroviário"}, {"id": "secondary", "name": "Linha secundária"}],
        "hubs": {"L": "Aeroporto grande", "M": "Aeroporto médio", "S": "Aeroporto pequeno", "N": "Aeroporto regional"},
        "roads": rodovias, "rail": ferrovias, "ports": [], "airports": aeroportos,
    })
    print(f"    {len(rodovias)} ligações de rodovia, {len(ferrovias)} de ferrovia, {len(aeroportos)} aeroportos")


# --- maravilhas ----------------------------------------------------------------------------------------------------

def _curto(nome: str) -> str:
    for p in ("Parque Nacional da ", "Parque Nacional do ", "Parque Nacional de ", "Parque Nacional dos ", "Parque Nacional das ", "Parque Nacional ",
              "Universidade Federal do ", "Universidade Federal de ", "Universidade Federal da ", "Universidade Estadual de ", "Universidade de ",
              "Centro Histórico da Cidade de ", "Centro Histórico de ", "Cidade Histórica de "):
        if nome.startswith(p):
            return nome[len(p):]
    return nome


MINUSCULAS = {"de", "da", "do", "das", "dos", "e", "em"}


def _area_km2(v):
    """dados/pontos/areas_protegidas.csv traz a área dividida por mil (Tijuca 0,04; Iguaçu 1,7; Lençóis Maranhenses
    1,57 para 40, 1.700 e 1.570 km² reais) e arredondada a duas casas, então o valor só tem precisão de 10 km²."""
    x = num(v)
    return None if x is None else int(round(x * 1000))


def _titulo(nome: str) -> str:
    """Nomes do INEP vêm em maiúsculas ("UNIVERSIDADE DE SÃO PAULO"); os que já têm minúsculas ficam como estão."""
    if nome != nome.upper():
        return nome
    palavras = [p.lower() for p in nome.split()]
    return " ".join(p if (p in MINUSCULAS and i) else p[:1].upper() + p[1:] for i, p in enumerate(palavras))


def maravilhas(loc: Localizador) -> None:
    lista = []

    # 1. parques e outras unidades de conservação federais mais visitadas (ICMBio)
    ucs = [u for u in ler_csv("pontos/areas_protegidas.csv") if num(u["visitantes"])]
    ucs.sort(key=lambda u: -num(u["visitantes"]))
    ano_vis = None
    cel_parque = {}
    for u in ucs:
        if len([w for w in lista if w["rule"] == "national_park"]) >= N_PARQUES:
            break
        lg = loc.lugar(u["lon"], u["lat"])
        if lg is None:
            continue
        ano_vis = ano_vis or int(num(u["ano_visitacao"]) or 0) or None
        rank = len(lista) + 1
        lista.append({
            "id": f"uc-{u['codigo_uc'] or rank}", "name": u["nome"], "short": _curto(u["nome"]), "kind": "natural",
            "rule": "national_park", "rank": rank,
            "metrics": {"visits": arred(num(u["visitantes"])), "year": int(num(u["ano_visitacao"]) or 0) or None,
                        "area_km2": _area_km2(u["area_km2"]), "unit_type": u["categoria"], "created": int(num(u["ano_criacao"]) or 0) or None},
            **lg, "cells": None, "state": lg["state"], "states": u["uf"], "curated": False,
        })
        cel_parque[lg["cell"]] = u["nome"]

    # 2. universidades com mais programas de pós-graduação nota 7 da CAPES (excelência internacional)
    unis = [u for u in ler_csv("pontos/universidades.csv") if (num(u["programas_nota7"]) or 0) + (num(u["programas_nota6"]) or 0) > 0]
    unis.sort(key=lambda u: (-(num(u["programas_nota7"]) or 0), -(num(u["programas_nota6"]) or 0), -(num(u["programas_pos"]) or 0)))
    ano_uni = None
    n = 0
    for u in unis:
        if n >= N_UNIVERSIDADES:
            break
        lg = loc.lugar(u["lon"], u["lat"])
        if lg is None:
            continue
        n += 1
        ano_uni = ano_uni or int(num(u["ano"]) or 0) or None
        lista.append({
            "id": f"ies-{u['co_ies']}", "name": _titulo(u["nome"]), "short": u["sigla"] or _curto(_titulo(u["nome"])), "kind": "university",
            "rule": "research_university", "rank": n,
            "metrics": {"programs7": arred(num(u["programas_nota7"])), "programs6": arred(num(u["programas_nota6"])),
                        "programs": arred(num(u["programas_pos"])), "enrollment": arred(num(u["matriculas"])),
                        "enrollment_year": int(num(u["ano"]) or 0) or None, "public": u["publica"] == "True",
                        "rd_usd": None, "federal_usd": None, "year": None},
            **lg, "cells": None, "state": u["uf"] or lg["state"], "curated": False,
        })

    # 3. Patrimônio Mundial da Unesco: todos os sítios do Brasil, em ordem de inscrição
    sitios = sorted(ler_csv("pontos/patrimonio_unesco.csv"), key=lambda s: (int(num(s["ano_inscricao"]) or 0), s["nome"]))
    n = 0
    for s in sitios:
        if not s["lat"]:
            continue
        lg = loc.lugar(s["lon"], s["lat"], aneis=3)
        if lg is None:
            continue
        n += 1
        natural = s["tipo"].strip().lower() in ("natural", "misto")
        lista.append({
            "id": f"unesco-{s['id_unesco']}", "name": s["nome"], "short": _curto(s["nome"]), "kind": "natural" if natural else "landmark",
            "rule": "world_heritage", "rank": n,
            "metrics": {"designated": int(num(s["ano_inscricao"]) or 0) or None, "criteria": s["criterios"], "type": s["tipo"],
                        "unesco_id": s["id_unesco"], "note": s["nota"] or None},
            **lg, "cells": None, "state": s["uf"] or lg["state"], "curated": True, "listed_as": s["nome_en"],
        })

    visitas = sum(num(u["visitantes"]) or 0 for u in ucs)
    escrever_web("wonders.json", {
        "version": 1,
        "vintage": {"parks": f"ICMBio, visitação de {ano_vis}", "universities": f"CAPES e Censo da Educação Superior {ano_uni}",
                    "landmarks": "Lista do Patrimônio Mundial da Unesco"},
        "sources": ["icmbio_ucs", "inep_capes", "unesco"],
        "rules": [
            {"id": "national_park", "kind": "natural", "kinds": ["natural"], "year": ano_vis,
             "text": f"As {N_PARQUES} unidades de conservação federais mais visitadas no ano (ICMBio)."},
            {"id": "research_university", "kind": "university", "year": ano_uni,
             "text": f"As {N_UNIVERSIDADES} universidades com mais programas de pós-graduação nota 7 na avaliação da CAPES (a nota máxima, de excelência internacional); o desempate é pelos programas nota 6."},
            {"id": "world_heritage", "kind": "landmark", "kinds": ["landmark", "natural"], "curated": True,
             "text": "Todos os sítios brasileiros da Lista do Patrimônio Mundial da Unesco que cabem no mapa, numerados pela ordem de inscrição."},
        ],
        "national": {"park_visits": arred(visitas), "park_visits_year": ano_vis, "r1_universities": len(unis)},
        "wonders": lista,
    })
    print(f"    {len(lista)} maravilhas: " + ", ".join(f"{r} {sum(1 for w in lista if w['rule'] == r)}" for r in ("national_park", "research_university", "world_heritage")))


def construir() -> None:
    loc = Localizador(ler_interino("mundo"))
    infraestrutura(loc)
    maravilhas(loc)


if __name__ == "__main__":
    construir()
