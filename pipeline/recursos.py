"""Recursos nos hexágonos: usinas (ANEEL), mineração (ANM/CFEM) e campos de petróleo e gás (ANP) → resources.json."""
from __future__ import annotations

from collections import defaultdict

from .comum import Projecao, arred, escrever_web, ler_csv, ler_interino, num
from .core.hexgrid import HexGrid

# Cortes (MW) de cada tipo de usina. Hidrelétricas, térmicas e nucleares são usinas inteiras; eólica, solar e
# biomassa são somadas por hexágono, porque um parque é registrado na ANEEL como dezenas de usinas pequenas.
UHE_MIN, GAS_MIN, CARVAO_MIN = 250, 300, 100
EOL_HEX_MIN, UFV_HEX_MIN, BIO_HEX_MIN = 300, 200, 150
CFEM_MIN = 3_000_000   # R$ de CFEM no ano, da substância principal do município
BOE_MIN = 5_000        # barris de óleo equivalente por dia, somados por hexágono
BOE_TXT = f"{BOE_MIN:,}".replace(",", ".")
BOE_TXT = f"{BOE_TXT}".replace(",", ".")

TIPOS = [
    {"id": "nuclear", "name": "Usina nuclear", "category": "energy", "emoji": "☢️", "icon": "r-nuclear", "color": "#e8d44d", "unit": "MW", "source": "aneel_siga",
     "description": "Todas as usinas termonucleares em operação (ANEEL, SIGA). O valor é a potência outorgada da usina."},
    {"id": "hydro", "name": "Hidrelétrica", "category": "energy", "emoji": "💧", "icon": "r-hydro", "color": "#3fa7d6", "unit": "MW", "source": "aneel_siga",
     "description": f"Usinas hidrelétricas (UHE) em operação com pelo menos {UHE_MIN} MW (ANEEL, SIGA). Itaipu aparece com a potência total da usina binacional registrada pela ANEEL."},
    {"id": "iron", "name": "Minério de ferro", "category": "mineral", "emoji": "⛓️", "icon": "r-iron", "color": "#8a4b2a", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": f"Municípios em que o ferro é a substância que mais recolhe CFEM (o royalty da mineração), com pelo menos R$ {CFEM_MIN / 1e6:.0f} milhões no ano (ANM). O ícone fica na sede do município, não na mina."},
    {"id": "gold", "name": "Ouro", "category": "mineral", "emoji": "🥇", "icon": "r-gold", "color": "#d4af37", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": f"Municípios em que o ouro é a substância que mais recolhe CFEM, com pelo menos R$ {CFEM_MIN / 1e6:.0f} milhões no ano (ANM). Só a produção declarada; o garimpo ilegal não aparece."},
    {"id": "copper", "name": "Cobre", "category": "mineral", "emoji": "🥉", "icon": "r-copper", "color": "#b87333", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": f"Municípios em que o cobre é a substância que mais recolhe CFEM, com pelo menos R$ {CFEM_MIN / 1e6:.0f} milhões no ano (ANM)."},
    {"id": "bauxite", "name": "Bauxita (alumínio)", "category": "mineral", "emoji": "🥈", "icon": "r-silver", "color": "#b8c0c8", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": f"Municípios em que a bauxita é a substância que mais recolhe CFEM, com pelo menos R$ {CFEM_MIN / 1e6:.0f} milhões no ano (ANM)."},
    {"id": "niobium", "name": "Nióbio", "category": "mineral", "emoji": "🧲", "icon": "r-rare_earths", "color": "#b05fc7", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": f"Municípios em que o nióbio (ou o pirocloro, seu minério) é a substância que mais recolhe CFEM, com pelo menos R$ {CFEM_MIN / 1e6:.0f} milhões no ano (ANM). O Brasil produz cerca de 90% do nióbio do mundo."},
    {"id": "other_ore", "name": "Outros minérios metálicos", "category": "mineral", "emoji": "🪨", "icon": "r-lead_zinc", "color": "#7d8a99", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": f"Municípios em que níquel, estanho (cassiterita), manganês, chumbo, zinco, cromo, vanádio, lítio ou outro minério metálico é a substância que mais recolhe CFEM, com pelo menos R$ {CFEM_MIN / 1e6:.0f} milhões no ano (ANM). O nome da substância está no detalhe."},
    {"id": "coal_mine", "name": "Carvão mineral", "category": "mineral", "emoji": "⛏️", "icon": "r-coal_mine", "color": "#4a4038", "unit": "R$ de CFEM/ano", "source": "anm_cfem",
     "description": "Municípios em que o carvão mineral é a substância que mais recolhe CFEM, com pelo menos R$ 1 milhão no ano (ANM)."},
    {"id": "coal_plant", "name": "Termelétrica a carvão", "category": "energy", "emoji": "🏭", "icon": "r-coal_plant", "color": "#5a5a5a", "unit": "MW", "source": "aneel_siga",
     "description": f"Termelétricas a carvão mineral em operação com pelo menos {CARVAO_MIN} MW (ANEEL, SIGA)."},
    {"id": "gas_plant", "name": "Termelétrica a gás", "category": "energy", "emoji": "⚡", "icon": "r-gas_plant", "color": "#f08a24", "unit": "MW", "source": "aneel_siga",
     "description": f"Termelétricas a gás natural em operação com pelo menos {GAS_MIN} MW (ANEEL, SIGA)."},
    {"id": "biomass", "name": "Usinas a biomassa", "category": "energy", "emoji": "🎋", "icon": "y-food", "color": "#5f8f3a", "unit": "MW", "source": "aneel_siga",
     "description": f"Termelétricas a biomassa (bagaço de cana, licor negro, resíduos florestais), onde o hexágono soma pelo menos {BIO_HEX_MIN} MW (ANEEL, SIGA). As usinas são somadas por hexágono."},
    {"id": "wind", "name": "Parques eólicos", "category": "energy", "emoji": "🌬️", "icon": "r-wind", "color": "#9fd8cb", "unit": "MW", "source": "aneel_siga",
     "description": f"Potência eólica em operação, onde o hexágono soma pelo menos {EOL_HEX_MIN} MW (ANEEL, SIGA). As usinas são somadas por hexágono, porque um parque é registrado como dezenas de usinas."},
    {"id": "solar", "name": "Usinas solares", "category": "energy", "emoji": "☀️", "icon": "r-solar", "color": "#ffc93c", "unit": "MW", "source": "aneel_siga",
     "description": f"Usinas fotovoltaicas em operação (geração centralizada), onde o hexágono soma pelo menos {UFV_HEX_MIN} MW (ANEEL, SIGA). Painéis em telhados não entram."},
    {"id": "oil", "name": "Petróleo", "category": "energy", "emoji": "🛢️", "icon": "r-oil", "color": "#3a2f2a", "unit": "boe/dia", "source": "anp_producao",
     "description": f"Campos em que o petróleo é o fluido principal, onde o hexágono soma pelo menos {BOE_TXT} barris de óleo equivalente por dia (ANP, produção por campo). Os campos do pré-sal ficam em hexágonos de mar, a até 300 km da costa."},
    {"id": "gas", "name": "Gás natural", "category": "energy", "emoji": "🔥", "icon": "r-gas", "color": "#8fb3c9", "unit": "boe/dia", "source": "anp_producao",
     "description": f"Campos em que o gás natural é o fluido principal, onde o hexágono soma pelo menos {BOE_TXT} barris de óleo equivalente por dia (ANP, produção por campo)."},
]
MINERIO = {"FERRO": "iron", "OURO": "gold", "COBRE": "copper", "BAUXITA": "bauxite", "NIÓBIO": "niobium",
           "PIROCLORO": "niobium", "CARVÃO": "coal_mine", "CARVÃO MINERAL": "coal_mine"}
OUTROS_METAIS = {"NÍQUEL", "CASSITERITA", "ESTANHO", "MANGANÊS", "CHUMBO", "ZINCO", "CROMO", "CROMITA", "VANÁDIO", "LÍTIO",
                 "ESPODUMÊNIO", "TÂNTALO", "TANTALITA", "TUNGSTÊNIO", "SCHEELITA", "PRATA", "TITÂNIO", "ILMENITA", "ZIRCÔNIO",
                 "MINÉRIO DE NÍQUEL", "MINÉRIO DE MANGANÊS", "MINÉRIO DE ESTANHO", "MINÉRIO DE ZINCO", "TERRAS RARAS", "MONAZITA",
                 "URÂNIO", "COBALTO", "MOLIBDÊNIO"}


class Localizador:
    """lon/lat → célula; para sítios em terra, a célula brasileira do ponto ou a mais próxima até 2 anéis."""

    def __init__(self, mundo: dict):
        self.grade = HexGrid(**mundo["grid"])
        p = mundo["projecao"]
        self.proj = Projecao(p["min_x"], p["max_y"], p["margem"])
        self.dono = mundo["owner"]
        self.municipio = mundo["county"]
        self.ufs = mundo["ufs"]
        self.cods = mundo["municipios"]
        self.mun_cidade = ler_interino("cidades")["mun_cidade"] if _tem_cidades() else {}

    def xy(self, lon, lat):
        x, y = self.proj(float(lon), float(lat))
        return round(x, 1), round(y, 1)

    def celula_terra(self, x, y, aneis=2) -> int:
        g = self.grade
        c = g.cell_at(x, y)
        if c < 0:
            return -1
        if self.dono[c] >= 0:
            return c
        fronteira, vistos = [c], {c}
        for _ in range(aneis):
            prox = []
            for i in fronteira:
                for j in g.neighbours(i):
                    if j not in vistos:
                        vistos.add(j)
                        prox.append(j)
            terra = [j for j in prox if self.dono[j] >= 0]
            if terra:
                return min(terra, key=lambda j: (g.center(*g.col_row(j))[0] - x) ** 2 + (g.center(*g.col_row(j))[1] - y) ** 2)
            fronteira = prox
        return -1

    def lugar(self, lon, lat, aneis=2) -> dict | None:
        """{x, y, cell, county, cbsa, state} de um sítio em terra, ou None se cair fora do mapa."""
        x, y = self.xy(lon, lat)
        c = self.celula_terra(x, y, aneis)
        if c < 0:
            return None
        m = self.municipio[c]
        cod = self.cods[m] if m >= 0 else None
        return {"x": x, "y": y, "cell": c, "county": cod, "cbsa": self.mun_cidade.get(cod), "state": self.ufs[self.dono[c]]}


def _tem_cidades() -> bool:
    from .comum import BRUTOS
    return (BRUTOS / "_cidades.json").exists()


def construir() -> None:
    mundo = ler_interino("mundo")
    loc = Localizador(mundo)
    itens = []

    def item(tipo, nome, lugar, valor, detalhe, uf=None):
        itens.append({"type": tipo, "name": nome, "x": lugar["x"], "y": lugar["y"], "cell": lugar["cell"],
                      "value": arred(valor), "detail": detalhe, "state": uf or lugar["state"], "cbsa": lugar["cbsa"]})

    # --- usinas (ANEEL) ------------------------------------------------------------------------------------
    por_hex = {"wind": defaultdict(list), "solar": defaultdict(list), "biomass": defaultdict(list)}
    fora = 0
    for u in ler_csv("pontos/usinas.csv"):
        mw = num(u["potencia_mw"]) or 0
        if not u["lat"] or not u["lon"] or mw <= 0:
            continue
        lg = loc.lugar(u["lon"], u["lat"])
        if lg is None:
            fora += 1
            continue
        ano = (u["entrada_operacao"] or "")[:4]
        det = f"{u['municipio']}, {u['uf']}" + (f" · em operação desde {ano}" if ano else "")
        t, origem, fonte = u["tipo"], u["origem"], u["fonte"]
        if t == "UTN":
            item("nuclear", u["nome"], lg, mw, det, u["uf"])
        elif t == "UHE" and mw >= UHE_MIN:
            item("hydro", u["nome"], lg, mw, det, u["uf"])
        elif t == "UTE" and fonte == "Carvão mineral" and mw >= CARVAO_MIN:
            item("coal_plant", u["nome"], lg, mw, det, u["uf"])
        elif t == "UTE" and fonte == "Gás natural" and mw >= GAS_MIN:
            item("gas_plant", u["nome"], lg, mw, det, u["uf"])
        elif t == "EOL":
            por_hex["wind"][lg["cell"]].append((mw, u, lg))
        elif t == "UFV":
            por_hex["solar"][lg["cell"]].append((mw, u, lg))
        elif t == "UTE" and origem == "Biomassa":
            por_hex["biomass"][lg["cell"]].append((mw, u, lg))
    for tipo, corte, rotulo in (("wind", EOL_HEX_MIN, "eólicas"), ("solar", UFV_HEX_MIN, "solares"), ("biomass", BIO_HEX_MIN, "a biomassa")):
        for cel, lista in por_hex[tipo].items():
            total = sum(mw for mw, _, _ in lista)
            if total < corte:
                continue
            lista.sort(key=lambda t: -t[0])
            _, maior, lg = lista[0]
            cx, cy = loc.grade.center(*loc.grade.col_row(cel))
            lg = {**lg, "x": round(cx, 1), "y": round(cy, 1)}
            nome = f"{maior['municipio']}, {maior['uf']}"
            item(tipo, nome, lg, total, f"{len(lista)} usinas {rotulo} no hexágono; a maior é {maior['nome']} ({maior['potencia_mw']} MW)")

    # --- mineração (CFEM por município, na sede) -------------------------------------------------------------
    mun = {m["cod"]: m for m in ler_csv("municipios.csv")}
    for r in ler_csv("pontos/mineracao_municipio.csv"):
        sub = (r["substancia_principal"] or "").strip().upper()
        valor = num(r["cfem_substancia_principal"]) or 0
        tipo = MINERIO.get(sub) or ("other_ore" if sub in OUTROS_METAIS else None)
        if not tipo or valor < (1_000_000 if tipo == "coal_mine" else CFEM_MIN) or r["cod"] not in mun:
            continue
        m = mun[r["cod"]]
        lg = loc.lugar(m["lon"], m["lat"])
        if lg is None:
            continue
        n = int(num(r["n_substancias"]) or 1)
        det = f"{sub.capitalize()}: R$ {valor / 1e6:.1f} mi de CFEM em {r['ano']}".replace(".", ",") + (f" · {n} substâncias no município" if n > 1 else "")
        item(tipo, f"{m['nome']}, {m['uf']}", lg, valor, det, m["uf"])

    # --- petróleo e gás (ANP, por campo; somados por hexágono, inclusive no mar) ------------------------------
    campos = {"oil": defaultdict(list), "gas": defaultdict(list)}
    for p in ler_csv("pontos/petroleo.csv"):
        boe = num(p["boe_dia"]) or 0
        if boe <= 0 or not p["lat"]:
            continue
        x, y = loc.xy(p["lon"], p["lat"])
        cel = loc.grade.cell_at(x, y)
        if cel < 0 or loc.dono[cel] == -2:
            continue
        tipo = "gas" if p["fluido_principal"].strip().upper().startswith("G") else "oil"
        campos[tipo][cel].append((boe, p, x, y))
    for tipo, por_cel in campos.items():
        for cel, lista in por_cel.items():
            total = sum(b for b, *_ in lista)
            if total < BOE_MIN:
                continue
            lista.sort(key=lambda t: -t[0])
            _, p, x, y = lista[0]
            m = loc.municipio[cel]
            cod = loc.cods[m] if m >= 0 else None
            nome = p["nome"].replace("_", " ").title()
            det = (f"Bacia de {p['bacia']}, {'no mar' if p['ambiente'] == 'mar' else 'em terra'}"
                   + (f" · {len(lista)} campos no hexágono" if len(lista) > 1 else "") + f" · {p['operador']} · {p['ano']}")
            itens.append({"type": tipo, "name": nome, "x": x, "y": y, "cell": cel, "value": arred(total), "detail": det,
                          "state": p["uf"] or (loc.ufs[loc.dono[cel]] if loc.dono[cel] >= 0 else None),
                          "cbsa": loc.mun_cidade.get(cod)})

    ordem = {t["id"]: k for k, t in enumerate(TIPOS)}
    itens.sort(key=lambda it: (ordem[it["type"]], -(it["value"] or 0)))
    nacional = {t["id"]: {"count": 0, "value": 0, "unit": t["unit"]} for t in TIPOS}
    estados: dict = defaultdict(dict)
    unidade = {t["id"]: t["unit"] for t in TIPOS}
    for it in itens:
        for alvo in (nacional, estados[it["state"]] if it["state"] else None):
            if alvo is None:
                continue
            r = alvo.setdefault(it["type"], {"count": 0, "value": 0, "unit": unidade[it["type"]]})
            r["count"] += 1
            r["value"] += it["value"] or 0
    escrever_web("resources.json", {
        "types": TIPOS, "items": itens,
        "summary": {
            "note": "Totais só dos sítios desenhados no mapa: cada tipo tem um corte de tamanho (veja a descrição), então não é a capacidade nem a produção total de um estado ou do país.",
            "national": nacional, "states": dict(estados),
        },
    })
    print(f"    {len(itens)} recursos: " + ", ".join(f"{k} {v['count']}" for k, v in nacional.items()) + f"; {fora} usinas fora do mapa")


if __name__ == "__main__":
    construir()
