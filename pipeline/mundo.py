"""O mapa: grade de hexágonos, terra e água, relevo, cobertura do solo, UFs, municípios e rios → world.json.

Segue o world.json (v2) de docs/DATA_CONTRACTS.md, com as trocas: estado → UF, county → município, NLCD → MapBiomas
(por município), Census → malha municipal do IBGE. Também grava o interino `_mundo` para os outros módulos.
"""
from __future__ import annotations

import csv
import math
from collections import Counter, defaultdict

from .comum import (AGUA, BRUTOS, ESTRANGEIRO, LON_MAX_CONTINENTE, MARGEM_KM, RAIO_HEX_KM, AlbersBrasil, Projecao,
                    escrever_web, ler_bruto_json, ler_csv, num, salvar_interino)
from .core.geo import Shape, ShapeIndex, geojson_lines, geojson_rings
from .core.hexgrid import SQRT3, HexGrid

NE = "ne_v5.1.2"
JANELA = (-80.0, -38.0, -24.0, 10.0)  # lon/lat em volta do Brasil e da margem do mapa

TERRA, OCEANO, COSTA, LAGO = range(4)
PROF_COSTA_M = -200
ALT_MIN_TERRA_M = -100
TABELA_AGUA = [
    {"id": TERRA, "name": "Terra", "rule": "Pelo menos 4 dos 7 pontos de amostra do hexágono (centro + 6) caem em municípios da malha do IBGE ou em países do Natural Earth."},
    {"id": OCEANO, "name": "Oceano", "color": "#1b4266", "rule": "Mar com mais de 200 m de profundidade e sem terra vizinha."},
    {"id": COSTA, "name": "Costa", "color": "#2d6d97", "rule": "Mar vizinho de um hexágono de terra, ou com menos de 200 m de profundidade (média do ETOPO 2022)."},
    {"id": LAGO, "name": "Lago ou represa", "color": "#3a80b0", "rule": "Hexágono de água (maioria dos 7 pontos fora da terra) com pontos em lagos do Natural Earth 1:50m, ou acima do nível do mar."},
]
NOTA_AGUA = (
    "A malha municipal do IBGE e os contornos de países e lagos do Natural Earth 1:50m não se encaixam exatamente. Um "
    "hexágono de mar com média do ETOPO 2022 acima do nível do mar vira terra quando 4 dos 6 vizinhos são terra, ou quando "
    "encosta ao mesmo tempo no Brasil e num país vizinho; ele fica com o dono da maioria dos vizinhos. As ilhas "
    "oceânicas (Fernando de Noronha, Trindade, São Pedro e São Paulo) ficam fora do quadro."
)

PLANO, COLINAS, MONTANHAS, PICOS = range(4)
TABELA_RELEVO = [
    {"id": PLANO, "name": "Plano", "rule": "Desvio-padrão da altitude dentro do hexágono abaixo de 85 m."},
    {"id": COLINAS, "name": "Colinas e serras baixas", "rule": "Desvio-padrão da altitude ≥ 85 m."},
    {"id": MONTANHAS, "name": "Montanhas", "rule": "Desvio-padrão da altitude ≥ 260 m, ou altitude média ≥ 2.300 m."},
    {"id": PICOS, "name": "Picos", "rule": "Altitude média ≥ 2.700 m (só nos Andes, fora do Brasil)."},
]
NOTA_RELEVO = (
    "Das amostras do ETOPO 2022 (uma a cada ~9 km, cerca de 20 por hexágono) com altitude ≥ -100 m. Hexágonos de água são "
    "sempre planos. São as mesmas regras do mapa original dos Estados Unidos."
)

URBANO_MIN_PCT = 30
# id, chave, nome, cor, regra. Os ids são fixos (docs/DATA_CONTRACTS.md): a arte de cada tile depende deles.
COBERTURA = [
    (1, "forest_deciduous", "Floresta tropical", "#3d7a34", "Floresta é o maior grupo e o município fica na Amazônia, no Cerrado, na Caatinga ou no Pantanal."),
    (2, "forest_evergreen", "Silvicultura", "#2f5a3a", "Floresta é o maior grupo e a floresta plantada (pinus, eucalipto) supera a nativa."),
    (3, "forest_mixed", "Mata Atlântica", "#43703f", "Floresta é o maior grupo e o município fica na Mata Atlântica ou no Pampa."),
    (4, "scrub", "Caatinga", "#c9b07a", "Savana e campo natural é o maior grupo e o município fica na Caatinga."),
    (5, "grassland", "Cerrado e campos", "#a9b35a", "Savana e campo natural é o maior grupo, fora da Caatinga e do Pantanal."),
    (6, "pasture", "Pastagem", "#8fb04e", "Pastagem (mais metade do mosaico de usos) é o maior grupo."),
    (7, "cropland", "Lavoura", "#c2b84e", "Agricultura (mais metade do mosaico de usos) é o maior grupo."),
    (8, "wetland", "Pantanal e áreas alagadas", "#4f8a6e", "Savana e campo natural é o maior grupo e o município fica no Pantanal."),
    (9, "urban", "Área urbana", "#8a8378", f"Área urbanizada ≥ {URBANO_MIN_PCT}% da terra do hexágono, seja qual for o resto."),
    (10, "barren", "Solo exposto e mineração", "#bfae95", "Mineração, dunas, afloramentos e outras áreas sem vegetação são o maior grupo."),
    (11, "ice", "Gelo e neve", "#e8eef2", "Não ocorre no Brasil."),
]
NOTA_COBERTURA = (
    "Do MapBiomas Coleção 11, que publica a área de cada classe por município (não por pixel). Cada hexágono mistura "
    "os municípios dos seus 7 pontos de amostra, então dentro de um município grande (Altamira tem 160 mil km²) todos os "
    "hexágonos têm a mesma cobertura. A água fica de fora das porcentagens. Países vizinhos não têm cobertura (0)."
)
PCT_CHAVES = ("forest", "crop", "pasture", "grass", "shrub", "wetland", "developed")


def classificar_relevo(media: float, dp: float) -> int:
    if media >= 2700:
        return PICOS
    if dp >= 260 or media >= 2300:
        return MONTANHAS
    if dp >= 85:
        return COLINAS
    return PLANO


def fundo_de_vale(amostras: list) -> bool:
    if len(amostras) < 6:
        return False
    v = sorted(amostras)
    lo = v[: max(3, int(len(v) * 0.6))]
    return lo[-1] < 400 and lo[-1] - lo[0] < 60


def simplificar(pontos, min_km):
    out = [pontos[0]]
    for p in pontos[1:-1]:
        if math.dist(p, out[-1]) >= min_km:
            out.append(p)
    out.append(pontos[-1])
    return out


def recortar_segmento(p, q, w, h):
    (x0, y0), (x1, y1) = p, q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, x0), (dx, w - x0), (-dy, y0), (dy, h - y0)):
        if pk == 0:
            if qk < 0:
                return None
            continue
        t = qk / pk
        if pk < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def recortar_linha(pts, w, h):
    pedacos, cur = [], []
    for p, q in zip(pts, pts[1:]):
        seg = recortar_segmento(p, q, w, h)
        if seg is None:
            if len(cur) >= 2:
                pedacos.append(cur)
            cur = []
            continue
        a, b = seg
        if cur and math.dist(cur[-1], a) < 1e-9:
            cur.append(b)
        else:
            if len(cur) >= 2:
                pedacos.append(cur)
            cur = [a, b]
        if b != q:
            pedacos.append(cur)
            cur = []
    if len(cur) >= 2:
        pedacos.append(cur)
    return pedacos


def trechos_em_terra(pts, em_terra, passo=2.0):
    trechos, cur = [], []
    for k, (p, q) in enumerate(zip(pts, pts[1:])):
        n = max(1, math.ceil(math.dist(p, q) / passo))
        for j in range(0 if k == 0 else 1, n + 1):
            t = j / n
            pt = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
            if em_terra(pt):
                cur.append(pt)
            else:
                if len(cur) >= 2:
                    trechos.append(cur)
                cur = []
    if len(cur) >= 2:
        trechos.append(cur)
    return trechos


def juntar_linhas(linhas, tol=0.5):
    linhas = [list(l) for l in linhas]
    juntou = True
    while juntou:
        juntou = False
        for a in range(len(linhas)):
            for b in range(len(linhas)):
                if a == b or not linhas[a] or not linhas[b]:
                    continue
                la, lb = linhas[a], linhas[b]
                for la2, lb2 in ((la, lb), (la, lb[::-1]), (la[::-1], lb), (la[::-1], lb[::-1])):
                    if math.dist(la2[-1], lb2[0]) <= tol:
                        linhas[a] = la2 + lb2[1:]
                        linhas[b] = []
                        juntou = True
                        break
        linhas = [l for l in linhas if l]
    return linhas


def maioria(valores, centro):
    cont = Counter(valores)
    topo = max(cont.values())
    empatados = [v for v in cont if cont[v] == topo]
    return centro if centro in empatados else empatados[0]


def na_janela(pontos) -> bool:
    x0, y0, x1, y1 = JANELA
    return any(x0 <= x <= x1 and y0 <= y <= y1 for x, y in pontos)


def cobertura_municipal() -> dict[str, dict]:
    """Por município: frações 0..1 de cada grupo do contrato (sobre a terra, sem água) e a cobertura dominante."""
    bioma = {m["cod"]: m["bioma"] for m in ler_csv("municipios.csv")}
    out = {}
    for r in ler_csv("cobertura.csv"):
        g = {k: num(r[k]) or 0.0 for k in ("floresta", "savana_campo", "pastagem", "agricultura", "silvicultura",
                                             "mosaico", "urbano", "mineracao", "outros")}
        terra = sum(g.values())
        if terra <= 0:
            continue
        b = bioma.get(r["cod"], "")
        savana = g["savana_campo"]
        grupos = {
            "forest": g["floresta"] + g["silvicultura"],
            "crop": g["agricultura"] + g["mosaico"] / 2,
            "pasture": g["pastagem"] + g["mosaico"] / 2,
            "grass": savana if b not in ("Caatinga", "Pantanal") else 0.0,
            "shrub": savana if b == "Caatinga" else 0.0,
            "wetland": savana if b == "Pantanal" else 0.0,
            "developed": g["urbano"],
            "barren": g["mineracao"] + g["outros"],
        }
        fr = {k: v / terra for k, v in grupos.items()}
        fr["_plantada"] = g["silvicultura"] / terra
        fr["_nativa"] = g["floresta"] / terra
        fr["_bioma"] = b
        out[r["cod"]] = fr
    return out


def cobertura_dominante(mix: dict, bioma: str) -> int:
    if round(100 * mix["developed"]) >= URBANO_MIN_PCT:
        return 9
    ordem = ("forest", "grass", "shrub", "wetland", "pasture", "crop", "barren")
    melhor = max(ordem, key=lambda k: mix[k])
    if mix[melhor] <= 0:
        return 0
    if melhor == "forest":
        if mix["_plantada"] > mix["_nativa"]:
            return 2
        return 3 if bioma in ("Mata Atlântica", "Pampa") else 1
    return {"grass": 5, "shrub": 4, "wetland": 8, "pasture": 6, "crop": 7, "barren": 10}[melhor]


def construir() -> None:
    municipios = ler_csv("municipios.csv")
    municipios.sort(key=lambda m: m["cod"])
    ufs = ler_csv("ufs.csv")
    ufs.sort(key=lambda u: u["cod"])
    uf_idx = {u["sigla"]: i for i, u in enumerate(ufs)}
    mun_idx = {m["cod"]: i for i, m in enumerate(municipios)}
    mun_uf = [uf_idx[m["uf"]] for m in municipios]

    malha = ler_bruto_json("ibge_malha_municipios.geojson")["features"]
    aneis_mun = {}
    for f in malha:
        cod = str(f["properties"]["codarea"])
        if cod in mun_idx:
            aneis_mun[cod] = geojson_rings(f["geometry"])
    print(f"    {len(aneis_mun)} municípios com contorno na malha (de {len(municipios)})")

    # Projeção: enquadra o Brasil continental com a margem.
    albers = AlbersBrasil()
    xs, ys = [], []
    for aneis in aneis_mun.values():
        for anel in aneis:
            if min(p[0] for p in anel) > LON_MAX_CONTINENTE:
                continue
            for lon, lat in anel:
                x, y = albers(lon, lat)
                xs.append(x)
                ys.append(y)
    proj = Projecao(min(xs), max(ys), MARGEM_KM)
    largura = max(xs) - min(xs) + 2 * MARGEM_KM
    altura = max(ys) - min(ys) + 2 * MARGEM_KM
    grade = HexGrid.covering(largura, altura, RAIO_HEX_KM)
    print(f"    grade {grade.cols}×{grade.rows} = {grade.size} hexágonos de {RAIO_HEX_KM:g} km; mapa {largura:.0f}×{altura:.0f} km")

    def forma(aneis):
        return Shape([[proj(lon, lat) for lon, lat in r] for r in aneis])

    cods_malha = sorted(aneis_mun)
    idx_mun = ShapeIndex([forma(aneis_mun[c]) for c in cods_malha], cell_km=50)
    paises = []
    for f in ler_bruto_json(f"{NE}_50m_admin_0_countries.geojson")["features"]:
        if f["properties"].get("ADM0_A3") == "BRA":
            continue
        aneis = [r for r in geojson_rings(f["geometry"]) if na_janela(r)]
        if aneis:
            paises.append({"nome": f["properties"]["ADMIN"], "aneis": aneis})
    idx_pais = ShapeIndex([forma(p["aneis"]) for p in paises], cell_km=200)
    lagos = []
    for f in ler_bruto_json(f"{NE}_50m_lakes.geojson")["features"]:
        aneis = geojson_rings(f["geometry"]) if f["geometry"] else []
        if aneis and na_janela(aneis[0]):
            lagos.append(aneis)
    idx_lago = ShapeIndex([forma(a) for a in lagos])
    print(f"    {len(paises)} países vizinhos e {len(lagos)} lagos na janela")

    # --- altitude por hexágono -------------------------------------------------------------------
    est_todas = [[0, 0.0, 0.0] for _ in range(grade.size)]
    est_terra = [[0, 0.0, 0.0] for _ in range(grade.size)]
    amostras_terra = [[] for _ in range(grade.size)]
    abaixo = [0] * grade.size
    abaixo_soma = [0.0] * grade.size
    with open(BRUTOS / "etopo2022_brasil.csv", newline="") as f:
        linhas = csv.reader(f)
        next(linhas), next(linhas)  # cabeçalho + unidades
        for la, lo, al in linhas:
            if al == "NaN":
                continue
            alt = float(al)
            lon = float(lo)
            i = grade.cell_at(*proj(lon - 360 if lon > 180 else lon, float(la)))
            if i < 0:
                continue
            if alt < 0:
                abaixo[i] += 1
                abaixo_soma[i] += alt
            for st in (est_todas[i], est_terra[i]) if alt >= ALT_MIN_TERRA_M else (est_todas[i],):
                st[0] += 1
                st[1] += alt
                st[2] += alt * alt
            if alt >= ALT_MIN_TERRA_M:
                amostras_terra[i].append(alt)

    def parte_mar(i):
        return abaixo[i] / est_todas[i][0] if est_todas[i][0] else 0.0

    def media_dp(st):
        n, s1, s2 = st
        if not n:
            return None, None
        m = s1 / n
        return m, math.sqrt(max(0.0, s2 / n - m * m))

    # --- dono de cada hexágono: maioria de 7 pontos de amostra ---------------------------------------
    desloc = [(0.0, 0.0)] + [
        (0.6 * RAIO_HEX_KM * math.cos(math.radians(60 * k - 30)), 0.6 * RAIO_HEX_KM * math.sin(math.radians(60 * k - 30)))
        for k in range(6)
    ]
    dono = [AGUA] * grade.size
    agua = [OCEANO] * grade.size
    amostras_mun: list[list[int]] = [[] for _ in range(grade.size)]
    for i in range(grade.size):
        cx, cy = grade.center(*grade.col_row(i))
        tipos, muns = [], []
        for dx, dy in desloc:
            x, y = cx + dx, cy + dy
            k = idx_mun.locate(x, y)
            if k >= 0:
                m = mun_idx[cods_malha[k]]
                muns.append(m)
                tipos.append(mun_uf[m])
            else:
                muns.append(-1)
                if idx_lago.locate(x, y) >= 0:
                    tipos.append("lago")
                elif idx_pais.locate(x, y) >= 0:
                    tipos.append(ESTRANGEIRO)
                else:
                    tipos.append("mar")
        terra = [k for k in tipos if not isinstance(k, str)]
        if len(terra) * 2 > len(tipos):
            br = [k for k in terra if k >= 0]
            n_fora = len(terra) - len(br)
            if len(br) > n_fora or (len(br) == n_fora and tipos[0] != ESTRANGEIRO):
                dono[i] = maioria(br, tipos[0])
                amostras_mun[i] = muns
            else:
                dono[i] = ESTRANGEIRO
            agua[i] = TERRA
        else:
            molhado = [k for k in tipos if isinstance(k, str)]
            m_all, _ = media_dp(est_todas[i])
            acima = m_all is not None and m_all > 0
            lago = "lago" in molhado and (acima or maioria(molhado, tipos[0] if tipos[0] in molhado else "lago") == "lago")
            agua[i] = LAGO if lago else OCEANO

    # Frestas entre a malha do IBGE e o Natural Earth ao longo das fronteiras: viram terra.
    frestas = []
    for i in range(grade.size):
        if agua[i] != OCEANO:
            continue
        m, _ = media_dp(est_todas[i])
        viz = [dono[j] for j in grade.neighbours(i) if agua[j] == TERRA]
        fronteira = ESTRANGEIRO in viz and any(o >= 0 for o in viz)
        if m is not None and m > 0 and parte_mar(i) < 0.5 and (len(viz) >= 4 or fronteira):
            frestas.append((i, Counter(viz).most_common(1)[0][0]))
    for i, o in frestas:
        dono[i], agua[i] = o, TERRA
        if o >= 0:
            amostras_mun[i] = [-1] * 7
    print(f"    {len(frestas)} frestas de água viraram terra")

    # --- município de cada hexágono brasileiro ---------------------------------------------------------
    emprestados = 0
    for i in range(grade.size):
        smp = amostras_mun[i]
        if smp and max(smp) < 0:
            viz = [k for j in grade.neighbours(i) if dono[j] == dono[i] for k in amostras_mun[j] if k >= 0]
            if viz:
                smp[0] = Counter(viz).most_common(1)[0][0]
                emprestados += 1
    municipio = [-1] * grade.size
    for i, smp in enumerate(amostras_mun):
        validos = [k for k in smp if k >= 0]
        if not validos:
            continue
        mesma = [k for k in validos if mun_uf[k] == dono[i]]
        grupo = mesma or validos
        municipio[i] = smp[0] if smp[0] in grupo else Counter(grupo).most_common(1)[0][0]
    n_br = sum(1 for o in dono if o >= 0)
    print(f"    {n_br} hexágonos do Brasil, {sum(1 for o in dono if o == ESTRANGEIRO)} de países vizinhos; "
          f"{emprestados} pegaram o município de um vizinho")

    # --- altitude, profundidade e relevo ---------------------------------------------------------------
    elev = [0] * grade.size
    relevo = [PLANO] * grade.size
    elev_max = [0] * grade.size
    sem_alt = 0
    for i in range(grade.size):
        if agua[i] == TERRA:
            m, dp = media_dp(est_terra[i])
            if m is None:
                m, dp = media_dp(est_todas[i])
                m = None if m is None else max(m, 0.0)
            if m is None:
                sem_alt += 1
                continue
            elev[i] = round(m)
            relevo[i] = classificar_relevo(max(m, 0.0), dp)
            if relevo[i] in (COLINAS, MONTANHAS) and fundo_de_vale(amostras_terra[i]):
                relevo[i] -= 1
            if amostras_terra[i]:
                elev_max[i] = max(0, round(max(amostras_terra[i])))
        else:
            m, _ = media_dp(est_todas[i])
            if m is None:
                sem_alt += 1
                elev[i] = -4000
            elif agua[i] != LAGO and abaixo[i]:
                elev[i] = round(abaixo_soma[i] / abaixo[i])
            else:
                elev[i] = min(round(m), 0)
            if agua[i] == OCEANO:
                perto = any(agua[j] == TERRA for j in grade.neighbours(i))
                agua[i] = COSTA if perto or elev[i] > PROF_COSTA_M else OCEANO
    print(f"    {sem_alt} hexágonos sem amostra de altitude")

    # --- cobertura do solo (MapBiomas por município, misturado pelos 7 pontos) -----------------------------
    cob_mun = cobertura_municipal()
    cod_de = [m["cod"] for m in municipios]
    cobertura = [0] * grade.size
    pct = {k: [0] * grade.size for k in PCT_CHAVES}
    sem_cob = 0
    for i in range(grade.size):
        if dono[i] < 0:
            continue
        frs = [cob_mun[cod_de[k]] for k in amostras_mun[i] if k >= 0 and cod_de[k] in cob_mun]
        if not frs:
            sem_cob += 1
            continue
        mix = {k: sum(f[k] for f in frs) / len(frs) for k in (*PCT_CHAVES, "barren", "_plantada", "_nativa")}
        centro = cob_mun.get(cod_de[municipio[i]]) if municipio[i] >= 0 else None
        cobertura[i] = cobertura_dominante(mix, (centro or frs[0])["_bioma"])
        for k in PCT_CHAVES:
            pct[k][i] = round(100 * mix[k])
    print(f"    {sem_cob} hexágonos do Brasil sem cobertura do solo")

    # --- rios ------------------------------------------------------------------------------------------
    def em_terra(pt):
        c = grade.cell_at(*pt)
        return c >= 0 and agua[c] == TERRA

    por_rio: dict[tuple, list] = {}
    for f in ler_bruto_json(f"{NE}_10m_rivers_lake_centerlines.geojson")["features"]:
        p = f["properties"]
        rank = p.get("scalerank")
        if not f["geometry"] or rank is None or rank > 8:
            continue
        for linha_ll in geojson_lines(f["geometry"]):
            if not na_janela(linha_ll):
                continue
            linha = [proj(lon, lat) for lon, lat in linha_ll]
            if (p.get("featurecla") or "").startswith("Lake Centerline"):
                partes = [t for pc in recortar_linha(linha, largura, altura) for t in trechos_em_terra(pc, em_terra)]
            else:
                partes = recortar_linha(linha, largura, altura)
            nome = " ".join((p.get("name") or "").split()) or None
            por_rio.setdefault((nome, int(rank)), []).extend(partes)
    rios = []
    for (nome, rank), partes in por_rio.items():
        for pedaco in juntar_linhas(partes):
            if sum(math.dist(a, b) for a, b in zip(pedaco, pedaco[1:])) < 1.0:
                continue
            pts = simplificar(pedaco, 4.0)
            if len(pts) >= 2:
                rios.append({"name": nome, "rank": rank, "pts": [round(v, 1) for p in pts for v in p]})
    print(f"    {len(rios)} trechos de rio")

    tabela_cob = [{"id": 0, "key": "none", "name": "Sem dado", "rule": "Água, país vizinho ou município sem dado do MapBiomas."}] + [
        {"id": cid, "key": chave, "name": nome, "color": cor, "rule": regra} for cid, chave, nome, cor, regra in COBERTURA
    ]
    escrever_web("world.json", {
        "version": 2,
        "grid": grade.to_dict(),
        "width": round(largura, 1),
        "height": round(altura, 1),
        "margin": MARGEM_KM,
        "owner": dono,
        "county": municipio,
        "elev": elev,
        "elev_max": elev_max,
        "water": agua,
        "relief": relevo,
        "cover": cobertura,
        "pct": pct,
        "tables": {
            "water": TABELA_AGUA, "relief": TABELA_RELEVO, "cover": tabela_cob,
            "notes": {"water": NOTA_AGUA, "relief": NOTA_RELEVO, "cover": NOTA_COBERTURA},
        },
        "states": [{"fips": u["cod"], "abbr": u["sigla"], "name": u["nome"], "region": u["regiao"]} for u in ufs],
        "counties": [{"geoid": m["cod"], "name": m["nome"]} for m in municipios],
        "rivers": rios,
    })

    # Centro de cada município em km do mapa e a célula de terra do Brasil mais próxima (dentro da própria UF se der).
    celulas_uf = defaultdict(list)
    for i, o in enumerate(dono):
        if o >= 0:
            celulas_uf[o].append(i)
    centros = [grade.center(*grade.col_row(i)) for i in range(grade.size)]

    def celula_terra(x, y, uf=None):
        c = grade.cell_at(x, y)
        if c >= 0 and dono[c] >= 0 and (uf is None or dono[c] == uf):
            return c
        pool = celulas_uf.get(uf) if uf is not None else None
        if not pool:
            pool = [i for i, o in enumerate(dono) if o >= 0]
        return min(pool, key=lambda i: (centros[i][0] - x) ** 2 + (centros[i][1] - y) ** 2)

    mun_xy, mun_cel = [], []
    for k, m in enumerate(municipios):
        x, y = proj(float(m["lon"]), float(m["lat"]))
        mun_xy.append([round(x, 1), round(y, 1)])
        mun_cel.append(celula_terra(x, y, mun_uf[k]))

    salvar_interino("mundo", {
        "grid": grade.to_dict(), "projecao": proj.to_dict(), "largura": largura, "altura": altura,
        "owner": dono, "county": municipio, "county_samples": amostras_mun, "water": agua, "cover": cobertura, "pct": pct,
        "elev": elev,
        "ufs": [u["sigla"] for u in ufs], "municipios": cod_de, "mun_uf": mun_uf, "mun_xy": mun_xy, "mun_cel": mun_cel,
    })


if __name__ == "__main__":
    construir()
