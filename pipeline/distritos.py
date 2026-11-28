"""Distritos: especialização real por setor (CEMPRE), no formato de districts.json.

O mapa original usa o QCEW (cerca de 40 recortes NAICS com salário). Aqui a fonte é o pessoal ocupado por seção da
CNAE, então cada distrito soma seções inteiras, não há especialidades (`sub`) nem salário médio, e os distritos que
dependeriam de um recorte fino (porto, aeródromo, acampamento militar) não existem.
"""
from __future__ import annotations

from collections import defaultdict

from .comum import escrever_web, ler_web
from .economia import SETORES, carregar_municipios

LQ_MIN, EMPREGOS_MIN, PARTE_MIN, MAX_POR_CIDADE = 1.25, 1000, 0.01, 5
SELO_LQ, SELO_PARTE = 6.0, 0.03

CATALOGO = [
    {"id": "campus", "name": "Campus", "icon": "d-campus", "color": "#4a7bd0", "naics": ["professional", "information"],
     "badge": {"id": "scientific", "label": "Cidade do conhecimento", "labels": {}},
     "description": "Atividades profissionais, científicas e técnicas e informação e comunicação (seções M e J da CNAE)."},
    {"id": "commercial_hub", "name": "Centro financeiro", "icon": "d-commercial-hub", "color": "#d9a441", "naics": ["finance"],
     "badge": {"id": "commercial", "label": "Cidade financeira", "labels": {}},
     "description": "Atividades financeiras, de seguros e serviços relacionados (seção K)."},
    {"id": "industrial_zone", "name": "Zona industrial", "icon": "d-industrial-zone", "color": "#c8643b", "naics": ["manufacturing", "mining"],
     "badge": {"id": "industrial", "label": "Cidade industrial", "labels": {}},
     "description": "Indústrias de transformação e extrativas (seções C e B)."},
    {"id": "theater_square", "name": "Praça das artes", "icon": "d-theater-square", "color": "#b07ce0", "naics": ["arts"],
     "badge": {"id": "cultural", "label": "Cidade das artes", "labels": {}},
     "description": "Artes, cultura, esporte e recreação (seção R)."},
    {"id": "entertainment_complex", "name": "Polo turístico", "icon": "d-entertainment-complex", "color": "#e06a9a", "naics": ["accommodation"],
     "badge": {"id": "entertainment", "label": "Cidade turística", "labels": {}},
     "description": "Alojamento e alimentação: hotéis, pousadas, bares e restaurantes (seção I)."},
    {"id": "government_plaza", "name": "Praça do governo", "icon": "d-government-plaza", "color": "#8f9bb3", "naics": ["public_admin"],
     "badge": {"id": "governmental", "label": "Cidade administrativa", "labels": {}},
     "description": "Administração pública, defesa e seguridade social (seção O).",
     "caveat": "A seção O conta os servidores onde fica a sede do órgão: prefeituras e governos estaduais concentram o pessoal no CNPJ da capital."},
    {"id": "aqueduct", "name": "Aqueduto e usina", "icon": "d-aqueduct", "color": "#3fa7d6", "naics": ["utilities"],
     "badge": {"id": "utility", "label": "Cidade da energia", "labels": {}},
     "description": "Eletricidade, gás, água, esgoto e resíduos (seções D e E)."},
    {"id": "farm_belt", "name": "Cinturão agrícola", "icon": "y-food", "color": "#7fbf3f", "naics": ["agriculture"],
     "badge": {"id": "agricultural", "label": "Cidade do agro", "labels": {}},
     "description": "Agropecuária, produção florestal e pesca com CNPJ (seção A).",
     "caveat": "O CEMPRE só conta empresas: a agricultura familiar e o produtor pessoa física ficam de fora."},
]
_LQ_TXT = str(LQ_MIN).replace(".", ",")
_EMP_TXT = f"{EMPREGOS_MIN:,}".replace(",", ".")
TEXTO_REGRA = (
    f"Um distrito aparece quando a parcela do pessoal ocupado da cidade nas suas seções da CNAE é pelo menos {_LQ_TXT} vez a "
    f"parcela do Brasil (quociente locacional) e ele tem ao menos {_EMP_TXT} pessoas ou {PARTE_MIN:.0%} do pessoal ocupado da "
    f"cidade. Até {MAX_POR_CIDADE} por cidade, ordenados pelos empregos acima da norma nacional."
)


def distritos_de(empregos: dict, total: float, nac: dict, nac_total: float, sigilo: dict) -> list[dict]:
    out = []
    for d in CATALOGO:
        vals = [empregos.get(k) for k in d["naics"]]
        if all(v is None for v in vals) or not total:
            continue
        emp = sum(v for v in vals if v is not None)
        parte = emp / total
        parte_nac = sum(nac[k] for k in d["naics"]) / nac_total
        lq = parte / parte_nac if parte_nac > 0 else 0
        if lq < LQ_MIN or not (emp >= EMPREGOS_MIN or parte >= PARTE_MIN):
            continue
        sup = sum(sigilo.get(k, 0) for k in d["naics"])
        out.append({"id": d["id"], "lq": round(lq, 2), "emp": int(emp), "share": round(parte, 4), "avg_pay": None,
                    "sub": None, "sub_lq": None, "sub_emp": None, "sub_lower_bound": False, "via": "broad",
                    "strength": int(emp - emp / lq), "suppressed": sup, "lower_bound": sup > 0})
    out.sort(key=lambda x: -x["strength"])
    return out[:MAX_POR_CIDADE]


def construir() -> None:
    municipios, anos = carregar_municipios()
    por_mun = {m["cod"]: m for m in municipios}
    cidades = ler_web("cities.json")
    nac = defaultdict(float)
    nac_total = 0.0
    for m in municipios:
        nac_total += m["empregados"] or 0
        for k, v in m["empregos"].items():
            nac[k] += v or 0

    cat = {d["id"]: d for d in CATALOGO}
    saida_cidades = {}
    for c in cidades:
        membros = [por_mun[cod] for cod in c["counties"]]
        total = sum(m["empregados"] or 0 for m in membros)
        if not total:
            saida_cidades[c["id"]] = None
            continue
        emp, sig = {}, defaultdict(int)
        for k in SETORES:
            vs = [m["empregos"][k] for m in membros]
            sig[k] = sum(1 for v in vs if v is None)
            emp[k] = sum(v for v in vs if v is not None) if any(v is not None for v in vs) else None
        ds = distritos_de(emp, total, nac, nac_total, sig)
        topo = []
        for k in SETORES:
            if emp[k] is None or emp[k] < EMPREGOS_MIN:
                continue
            lq = (emp[k] / total) / (nac[k] / nac_total)
            topo.append({"naics": k, "emp": int(emp[k]), "lq": round(lq, 2), "avg_pay": None, "oty_pct": None,
                         "suppressed": sig[k], "lower_bound": sig[k] > 0})
        topo.sort(key=lambda t: -t["lq"])
        selo = None
        if ds:
            fortes = [d for d in ds if d["lq"] >= SELO_LQ and d["share"] >= SELO_PARTE]
            d = fortes[0] if fortes else ds[0]
            b = cat[d["id"]]["badge"]
            rotulo = "Capital federal" if c["capital"] and d["id"] == "government_plaza" else b["label"]
            selo = {"id": b["id"], "label": rotulo, "district": d["id"], "basis": "cempre",
                    "text": f"{cat[d['id']]['name']}: {'≥' if d['lower_bound'] else ''}{d['lq']:.1f}× a parcela nacional do pessoal ocupado".replace(".", ",")}
        saida_cidades[c["id"]] = {
            "emp": int(total), "avg_pay": None, "counties": [sum(1 for m in membros if m["empregados"]), len(membros)],
            "top": topo[:8], "districts": ds, "badge": selo,
        }

    saida_mun = {}
    for m in municipios:
        if not m["empregados"]:
            continue
        ds = distritos_de(m["empregos"], m["empregados"], nac, nac_total, {k: int(v is None) for k, v in m["empregos"].items()})
        saida_mun[m["cod"]] = {"emp": int(m["empregados"]), "districts": [[d["id"], d["lq"], d["emp"]] for d in ds]}

    escrever_web("districts.json", {
        "version": 1, "vintage": f"IBGE, CEMPRE {anos['emp']}", "year": int(anos["emp"]), "sources": ["cempre"],
        "rule": {"min_lq": LQ_MIN, "min_jobs": EMPREGOS_MIN, "min_share": PARTE_MIN, "specialty_lq": None, "specialty_jobs": None,
                 "specialty_share": None, "max_per_city": MAX_POR_CIDADE, "harbor_needs_water": False, "badge_lq": SELO_LQ,
                 "badge_share": SELO_PARTE, "college_share": None, "text": TEXTO_REGRA,
                 "county_note": "A mesma regra vale para cada município com pessoal ocupado divulgado."},
        "catalog": [{**d, "own": [], "sub": {}, "caveat": d.get("caveat")} for d in CATALOGO],
        "industries": {k: {"title": SETORES[k], "us_emp": int(nac[k])} for k in SETORES},
        "national": {"emp": int(nac_total), "avg_pay": None},
        "cities": saida_cidades,
        "counties": saida_mun,
    })
    com = sum(1 for v in saida_cidades.values() if v and v["districts"])
    print(f"    distritos em {com} de {len(cidades)} cidades e {sum(1 for v in saida_mun.values() if v['districts'])} municípios")


if __name__ == "__main__":
    construir()
