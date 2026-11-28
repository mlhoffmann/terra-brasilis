"""Cidades, estados e país: cities.json, states.json e nation.json (docs/DATA_CONTRACTS.md).

Trocas em relação ao mapa dos EUA:
  * cidade (CBSA) → Região Geográfica Imediata do IBGE (2017), 510 no país, com o nome e a posição do seu maior
    município. Todo município pertence a uma, então os números das cidades somam o país.
  * empregos por setor (ACS) → pessoal ocupado por seção da CNAE no Cadastro Central de Empresas (CEMPRE).
  * PIB (BEA) → PIB dos Municípios do IBGE, em reais. A chave de formato continua "usd" (= dinheiro) no contrato.
  * crescimento (PEP) → variação da população entre os Censos de 2010 e 2022.
"""
from __future__ import annotations

import math
from collections import Counter, defaultdict

from .comum import (DADOS, WEB_DATA, arred, escrever_web, ler_bruto_json, ler_csv, ler_interino, ler_web, num,
                    salvar_interino, sidra)
from .core.hexgrid import HexGrid

ANO_CENSO = 2022
ANO_BASE = 2010
METRO_POLO_MIN = 100_000  # "metro": a região tem um município com 100 mil habitantes ou mais

# seção da CNAE → chave de setor (as mesmas chaves do mapa original onde há equivalente direto)
SECAO = {
    "A": "agriculture", "B": "mining", "C": "manufacturing", "D": "utilities", "E": "utilities", "F": "construction",
    "G": "retail", "H": "transportation", "I": "accommodation", "J": "information", "K": "finance", "L": "real_estate",
    "M": "professional", "N": "admin", "O": "public_admin", "P": "education", "Q": "health", "R": "arts",
    "S": "other", "T": "other", "U": "other",
}
SETORES = {
    "agriculture": "Agropecuária, produção florestal e pesca (A)",
    "mining": "Indústrias extrativas (B)",
    "manufacturing": "Indústrias de transformação (C)",
    "utilities": "Eletricidade, gás, água e saneamento (D, E)",
    "construction": "Construção (F)",
    "retail": "Comércio e reparação de veículos (G)",
    "transportation": "Transporte, armazenagem e correio (H)",
    "accommodation": "Alojamento e alimentação (I)",
    "information": "Informação e comunicação (J)",
    "finance": "Finanças e seguros (K)",
    "real_estate": "Atividades imobiliárias (L)",
    "professional": "Atividades profissionais, científicas e técnicas (M)",
    "admin": "Atividades administrativas e serviços complementares (N)",
    "public_admin": "Administração pública, defesa e seguridade social (O)",
    "education": "Educação (P)",
    "health": "Saúde e serviços sociais (Q)",
    "arts": "Artes, cultura, esporte e recreação (R)",
    "other": "Outros serviços (S, T, U)",
}
SETORES_PIB = {
    "agriculture": "Agropecuária",
    "industry": "Indústria (extrativa, transformação, construção, energia e saneamento)",
    "services": "Serviços (exceto administração pública)",
    "government": "Administração, saúde e educação públicas e seguridade social",
    "taxes": "Impostos sobre produtos, líquidos de subsídios",
}
COL_PIB = {"agriculture": "va_agro", "industry": "va_ind", "services": "va_serv", "government": "va_adm", "taxes": "impostos"}
CHAVES_RENDIMENTO = ("food", "production", "gold", "science", "culture")


def rendimentos_def(ano_emp: str, ano_pib: str, ano_va: str) -> list[dict]:
    onde = f"contado onde fica a empresa (IBGE, CEMPRE {ano_emp}). Só empresas e órgãos com CNPJ; células sigilosas ficam de fora"
    return [
        {"key": "food", "icon": "y-food", "emoji": "🌾", "label": "Comida", "color": "#7fbf3f", "unit": "workers",
         "industries": ["agriculture"],
         "description": f"Pessoal ocupado na agropecuária, produção florestal e pesca, {onde}. O campo fica muito subestimado: a maior parte de quem planta não tem CNPJ."},
        {"key": "production", "icon": "y-production", "emoji": "⚙️", "label": "Produção", "color": "#d9823b", "unit": "workers",
         "industries": ["manufacturing", "construction", "mining"],
         "description": f"Pessoal ocupado na indústria de transformação, na construção e nas indústrias extrativas, {onde}."},
        {"key": "gold", "icon": "y-gold", "emoji": "💰", "label": "Ouro", "color": "#f2c94c", "unit": "usd", "industries": [],
         "description": f"Produto interno bruto do ano em reais correntes (IBGE, PIB dos Municípios {ano_pib}). O PIB de uma cidade é a soma dos municípios da sua região imediata. A divisão por setor aplica ao PIB de {ano_pib} a composição de {ano_va}, o último ano que o IBGE abriu por município."},
        {"key": "science", "icon": "y-science", "emoji": "🔬", "label": "Ciência", "color": "#4fa3e0", "unit": "workers",
         "industries": ["professional", "information"],
         "description": f"Pessoal ocupado em atividades profissionais, científicas e técnicas e em informação e comunicação, {onde}."},
        {"key": "culture", "icon": "y-culture", "emoji": "🎭", "label": "Cultura", "color": "#b07ce0", "unit": "workers",
         "industries": ["arts"],
         "description": f"Pessoal ocupado em artes, cultura, esporte e recreação, {onde}."},
    ]


NASCIDOS_MIN = 100  # menos nascidos que isso em cinco anos: a taxa de mortalidade infantil não é calculada

CHAVES_SAUDE = ("medicos", "enfermeiros", "leitos", "leitos_sus", "nascidos_vivos", "obitos_infantis",
                "nascidos_maes_ate_19", "nascidos_prenatal_7mais", "nascidos_prenatal_informado",
                "nascidos_cesarea", "nascidos_parto_informado", "nascidos_baixo_peso", "nascidos_peso_informado",
                "obitos_causas_externas", "obitos_homicidio", "obitos_transporte", "leitos_uti")
ANOS_SIM = 5          # anos somados em SIM e SINASC (scripts/saude_datasus.py N_ANOS)
POP_MIN_TAXA = 5000   # abaixo disso as taxas de óbito por 100 mil não são calculadas (um caso muda tudo)


def indicadores_saude(s: dict, pop: float) -> dict:
    """Taxas de saúde a partir das contagens somadas (as mesmas contas para município, cidade, estado e país)."""
    def por_mil(k):
        return round(1000 * s[k] / pop, 2) if pop > 0 and k in s else None
    nv, inf = s.get("nascidos_vivos", 0), s.get("nascidos_prenatal_informado", 0)

    def parte(num_, den):
        return round(s[num_] / s[den], 4) if s.get(den, 0) >= NASCIDOS_MIN and num_ in s else None

    def por_100mil_ano(k):
        return round(100_000 * s[k] / (pop * ANOS_SIM), 1) if pop >= POP_MIN_TAXA and k in s else None
    return {
        "doctors": int(s["medicos"]) if "medicos" in s else None,
        "doctors_per_1k": por_mil("medicos"), "nurses_per_1k": por_mil("enfermeiros"),
        "beds_per_1k": por_mil("leitos"),
        "beds_sus_share": round(s["leitos_sus"] / s["leitos"], 4) if s.get("leitos") else None,
        "infant_mortality": round(1000 * s["obitos_infantis"] / nv, 1) if nv >= NASCIDOS_MIN else None,
        "teen_mothers": round(s["nascidos_maes_ate_19"] / nv, 4) if nv >= NASCIDOS_MIN else None,
        "prenatal7": round(s["nascidos_prenatal_7mais"] / inf, 4) if inf >= NASCIDOS_MIN else None,
        "births": int(nv) if "nascidos_vivos" in s else None,
        "cesarean": parte("nascidos_cesarea", "nascidos_parto_informado"),
        "low_birth_weight": parte("nascidos_baixo_peso", "nascidos_peso_informado"),
        "homicide_rate": por_100mil_ano("obitos_homicidio"),
        "traffic_death_rate": por_100mil_ano("obitos_transporte"),
        "external_death_rate": por_100mil_ano("obitos_causas_externas"),
        "icu_beds_per_100k": round(100_000 * s["leitos_uti"] / pop, 1) if pop > 0 and "leitos_uti" in s else None,
    }


class Soma:
    """Acumulador de um território (cidade, UF ou país) a partir das linhas municipais."""

    def __init__(self):
        self.pop = 0.0
        self.pop2010 = 0.0
        self.sem_2010 = False
        self.empregados = 0.0
        self.tem_emp = False
        self.empregos = defaultdict(float)
        self.sigilo = Counter()
        self.pib = 0.0
        self.tem_pib = False
        self.va = defaultdict(float)
        self.va_total = 0.0
        self.pesos = defaultdict(lambda: [0.0, 0.0])  # indicador → [Σ valor·pop, Σ pop]
        self.saude = defaultdict(float)               # contagens de dados/saude.csv (médicos, leitos, nascidos...)
        self.pop_saude = 0.0                          # população dos municípios que têm linha de saúde

    def somar(self, m: dict) -> None:
        self.pop += m["pop"]
        # Município criado depois de 2010 (Boa Esperança do Norte): a população de 2010 já está nos municípios de origem.
        if m["pop2010"] is not None:
            self.pop2010 += m["pop2010"]
        if m["empregados"] is not None:
            self.empregados += m["empregados"]
            self.tem_emp = True
        for k, v in m["empregos"].items():
            if v is None:
                self.sigilo[k] += 1
            else:
                self.empregos[k] += v
        if m["pib"] is not None:
            self.pib += m["pib"]
            self.tem_pib = True
        for k, v in m["va"].items():
            if v is not None:
                self.va[k] += v
                self.va_total += v
        if m.get("saude"):
            self.pop_saude += m["pop"]
            for k, v in m["saude"].items():
                self.saude[k] += v
        for k, v in m["indicadores"].items():
            if v is not None and m["pop"] > 0:
                self.pesos[k][0] += v * m["pop"]
                self.pesos[k][1] += m["pop"]

    def media(self, k: str, casas: int):
        s, p = self.pesos.get(k, (0.0, 0.0))
        return round(s / p, casas) if p > 0 else None

    def registro(self, ano_pib: int) -> dict:
        empregos = {k: (arred(self.empregos[k]) if k in self.empregos else None) for k in SETORES}
        soma = lambda ks: (sum(empregos[k] for k in ks if empregos[k] is not None) if any(empregos[k] is not None for k in ks) else None)  # noqa: E731
        pib = arred(self.pib) if self.tem_pib else None
        por_setor = None
        if pib is not None and self.va_total > 0:
            por_setor = {k: arred(pib * self.va[k] / self.va_total) for k in SETORES_PIB}
        cresc = None
        if not self.sem_2010 and self.pop2010 > 0:
            cresc = round(self.pop / self.pop2010 - 1, 4)
        return {
            "population": arred(self.pop),
            "employed": arred(self.empregados) if self.tem_emp else None,
            "yields": {
                "food": soma(["agriculture"]), "production": soma(["manufacturing", "construction", "mining"]),
                "gold": pib, "science": soma(["professional", "information"]), "culture": soma(["arts"]),
            },
            "jobs": empregos,
            "jobs_suppressed": sum(self.sigilo.values()) or None,
            "median_income": self.media("renda", 0),      # renda domiciliar per capita média, R$/mês (Censo 2022)
            "median_rent": None, "home_value": None, "unemployment": None, "rent_burden": None,  # sem equivalente municipal
            "idhm": self.media("idhm", 3),
            "literacy": self.media("alfabetizacao", 4),
            "higher_ed": self.media("superior", 4),
            "sewer": self.media("esgoto", 4),
            "water_supply": self.media("agua", 4),
            **indicadores_saude(self.saude, self.pop_saude), "life_expectancy": self.media("esp_vida", 1),
            "gdp": pib, "gdp_year": ano_pib if pib is not None else None,
            "gdp_by_industry": por_setor,
            "gdp_undisclosed": None,
            "gdp_estimated": list(SETORES_PIB) if por_setor else None,
            "growth": cresc, "growth_years": [ANO_BASE, ANO_CENSO],
            "pop_series": ({str(ANO_BASE): arred(self.pop2010), str(ANO_CENSO): arred(self.pop)} if cresc is not None else None),
        }


def carregar_municipios() -> tuple[list[dict], dict]:
    """Linhas municipais já numéricas (reais e pessoas inteiras, frações 0..1) e os anos de cada fonte."""
    base = ler_csv("municipios.csv")
    base.sort(key=lambda m: m["cod"])
    social = {r["cod"]: r for r in ler_csv("social.csv")}
    idhm = {r["cod"]: r for r in ler_csv("idhm.csv")}
    emp_total, emp_setor = {}, defaultdict(dict)
    ano_emp = ""
    for r in ler_csv("empregos.csv"):
        ano_emp = r["ano"] or ano_emp
        v = num(r["pessoal_ocupado"])
        if r["secao"] == "Total":
            emp_total[r["cod"]] = v
            continue
        k = SECAO[r["secao"]]
        ant = emp_setor[r["cod"]].get(k, "novo")
        # setores com duas seções (D+E, S+T+U): soma o que foi divulgado; None só se todas forem sigilosas
        emp_setor[r["cod"]][k] = v if ant == "novo" else (ant if v is None else v if ant is None else ant + v)
    pop2010 = {}
    for r in sidra("sidra_4709_populacao.json"):
        if r["D2C"] == "5936":
            pop2010[r["D1C"]] = num(r["V"])
    regioes = {str(m["id"]): m["regiao-imediata"] for m in ler_bruto_json("ibge_localidades_municipios.json")}
    saude = {r["cod"]: r for r in ler_csv("saude.csv")} if (DADOS / "saude.csv").exists() else {}

    out = []
    for m in base:
        cod = m["cod"]
        s, h = social.get(cod, {}), idhm.get(cod, {})
        pop = num(m["pop2022"]) or 0.0
        var = pop2010.get(cod)
        fr = lambda v: (None if num(v) is None else num(v) / 100)  # noqa: E731
        rg = regioes[cod]
        out.append({
            "cod": cod, "nome": m["nome"], "uf": m["uf"], "capital": m["capital"] == "1",
            "area": num(m["area_km2"]), "pop": pop, "pop2010": (pop - var) if var is not None else None,
            "pib": (num(m["pib"]) * 1000) if num(m["pib"]) is not None else None,
            "va": {k: ((num(m[c]) * 1000) if num(m[c]) is not None else None) for k, c in COL_PIB.items()},
            "empregados": emp_total.get(cod),
            "empregos": {k: emp_setor.get(cod, {}).get(k) for k in SETORES},
            "saude": ({k: num(saude[cod][k]) for k in CHAVES_SAUDE if num(saude[cod][k]) is not None} if cod in saude else None),
            "indicadores": {
                "esp_vida": num(saude.get(cod, {}).get("esperanca_vida_2010")),
                "renda": num(s.get("renda_pc")), "idhm": num(h.get("idhm")),
                "alfabetizacao": fr(s.get("alfabetizacao_15mais")), "superior": fr(s.get("superior_25mais")),
                "esgoto": fr(s.get("esgoto_rede")), "agua": fr(s.get("agua_rede")),
            },
            "rgi": str(rg["id"]), "rgi_nome": rg["nome"],
        })
    anos = {"emp": ano_emp, "pib": base[0]["pib_ano"], "va": base[0]["va_ano"]}
    if saude:
        um = next(iter(saude.values()))
        anos["cnes"], anos["nascimentos"] = um["competencia_cnes"], um["periodo_nascimentos"]
    return out, anos


def classificar(itens: list[dict], valor, chave_pop=lambda o: o["population"] or 0) -> dict:
    """id → posição (1 = maior) entre os itens com valor; empates pelo maior em população."""
    com = [(valor(o), chave_pop(o), o["id"]) for o in itens if valor(o) is not None]
    com.sort(key=lambda t: (-t[0], -t[1]))
    return {i: k + 1 for k, (_, _, i) in enumerate(com)}


def construir() -> None:
    mundo = ler_interino("mundo")
    grade = HexGrid(**mundo["grid"])
    dono, amostras = mundo["owner"], mundo["county_samples"]
    ufs = mundo["ufs"]
    mun_idx = {c: i for i, c in enumerate(mundo["municipios"])}
    municipios, anos = carregar_municipios()
    ano_pib = int(anos["pib"])

    # --- cidades: regiões geográficas imediatas -------------------------------------------------------------
    por_rgi = defaultdict(list)
    for m in municipios:
        por_rgi[m["rgi"]].append(m)
    mun_rgi = [None] * len(municipios)
    for m in municipios:
        mun_rgi[mun_idx[m["cod"]]] = m["rgi"]

    # hexágonos de cada cidade: pelo menos 4 das 7 amostras em municípios da região
    pegada = defaultdict(list)
    for i, smp in enumerate(amostras):
        if dono[i] < 0 or not smp:
            continue
        cont = Counter(mun_rgi[k] for k in smp if k >= 0)
        if cont:
            rgi, n = cont.most_common(1)[0]
            if n >= 4:
                pegada[rgi].append(i)

    cidades = []
    for rgi, membros in por_rgi.items():
        polo = max(membros, key=lambda m: m["pop"])
        s = Soma()
        for m in membros:
            s.somar(m)
        k = mun_idx[polo["cod"]]
        x, y = mundo["mun_xy"][k]
        reg = s.registro(ano_pib)
        cidades.append({
            "id": rgi, "name": polo["nome"],
            "full": f"Região Geográfica Imediata de {polo['rgi_nome']}, {polo['uf']} · {len(membros)} município{'s' if len(membros) > 1 else ''}",
            "states": [polo["uf"]], "metro": polo["pop"] >= METRO_POLO_MIN, "capital": polo["cod"] == "5300108",
            "state_capital": any(m["capital"] for m in membros),
            "x": x, "y": y, "cell": mundo["mun_cel"][k], "hub": polo["cod"], "hub_population": arred(polo["pop"]),
            **reg,
            "counties": sorted(m["cod"] for m in membros),
            "footprint": pegada.get(rgi, []),
        })
    cidades.sort(key=lambda c: -c["population"])

    # célula única por cidade, a maior escolhe primeiro; as outras vão para o hexágono livre mais perto na própria pegada
    centro = lambda i: grade.center(*grade.col_row(i))  # noqa: E731
    ocupadas = set()
    movidas = 0
    for c in cidades:
        if c["cell"] in ocupadas:
            livres = [i for i in c["footprint"] if i not in ocupadas]
            if not livres:
                livres = [j for i in [c["cell"]] for j in grade.neighbours(i) if dono[j] >= 0 and j not in ocupadas]
            if livres:
                c["cell"] = min(livres, key=lambda i: (centro(i)[0] - c["x"]) ** 2 + (centro(i)[1] - c["y"]) ** 2)
                movidas += 1
        ocupadas.add(c["cell"])
        c["footprint"] = sorted(set(c["footprint"]) | {c["cell"]})
    repetidas = len(cidades) - len({c["cell"] for c in cidades})
    print(f"    {len(cidades)} cidades (regiões imediatas), {sum(c['metro'] for c in cidades)} com polo ≥ 100 mil hab.; "
          f"{movidas} movidas para um hexágono livre, {repetidas} ainda dividem hexágono")

    def pib_pc(o):
        return o["gdp"] / o["population"] if o["gdp"] is not None and o["population"] else None

    pos = {
        "population": classificar(cidades, lambda o: o["population"]),
        "gdp": classificar(cidades, lambda o: o["gdp"]),
        "gdp_per_capita": classificar(cidades, pib_pc),
        "growth": classificar(cidades, lambda o: o["growth"]),
        **{k: classificar(cidades, lambda o, k=k: o["yields"][k]) for k in CHAVES_RENDIMENTO},
    }
    for c in cidades:
        c["ranks"] = {k: pos[k].get(c["id"]) for k in pos}
        outros = sorted((o for o in cidades if o is not c), key=lambda o: abs(math.log(o["population"] / c["population"])))
        c["peers"] = [o["id"] for o in outros[:5]]
    escrever_web("cities.json", cidades)

    # --- estados ---------------------------------------------------------------------------------------------
    nomes_uf = {u["sigla"]: u for u in ler_csv("ufs.csv")}
    recursos = ler_web("resources.json") if (WEB_DATA / "resources.json").exists() else None
    por_uf = defaultdict(Soma)
    pais = Soma()
    for m in municipios:
        por_uf[m["uf"]].somar(m)
        pais.somar(m)
    estados = []
    for i, sigla in enumerate(ufs):
        u = nomes_uf[sigla]
        reg = por_uf[sigla].registro(ano_pib)
        cel = [c for c, o in enumerate(dono) if o == i and mundo["cover"][c] > 0]
        terra = {k: round(sum(mundo["pct"][k][c] for c in cel) / len(cel) / 100, 3) for k in mundo["pct"]} if cel else None
        energia = None
        if recursos:
            tipos_mw = [t["id"] for t in recursos["types"] if t.get("unit") == "MW"]
            por_tipo = {t: 0 for t in tipos_mw}
            locais = {t: 0 for t in tipos_mw}
            for it in recursos["items"]:
                if it["state"] == sigla and it["type"] in por_tipo:
                    por_tipo[it["type"]] += it["value"] or 0
                    locais[it["type"]] += 1
            energia = {"unit": "MW", "total": arred(sum(por_tipo.values())), "by_type": {k: arred(v) for k, v in por_tipo.items()},
                       "sites": locais,
                       "note": "Só as usinas desenhadas no mapa (acima do corte de cada tipo), não a potência total do estado."}
        estados.append({"id": sigla, "fips": u["cod"], "abbr": sigla, "name": u["nome"], "region": u["regiao"], **reg,
                        "land": terra, "energy": energia})
    pos_uf = {k: classificar(estados, lambda o, k=k: o["yields"][k]) for k in CHAVES_RENDIMENTO}
    for e in estados:
        e["ranks"] = {k: pos_uf[k].get(e["id"]) for k in pos_uf}
        del e["id"]
    escrever_web("states.json", estados)

    # --- país --------------------------------------------------------------------------------------------------
    escrever_web("nation.json", {
        "vintage": f"Censo {ANO_CENSO} · CEMPRE {anos['emp']}", "year": ANO_CENSO,
        "gdp_vintage": f"IBGE, PIB dos Municípios {anos['pib']}",
        "currency": "BRL",
        "health_vintage": {"cnes": anos.get("cnes"), "births": anos.get("nascimentos"), "life_expectancy": 2010 if anos.get("cnes") else None},
        "nation": pais.registro(ano_pib),
        "yields": rendimentos_def(anos["emp"], anos["pib"], anos["va"]),
        "industries": SETORES,
        "gdp_industries": SETORES_PIB,
        "notes": {
            "cities": "Cidade = Região Geográfica Imediata (IBGE, 2017), com o nome do seu maior município.",
            "income": "Renda domiciliar per capita média em reais por mês (Censo 2022), ponderada pela população dos municípios.",
            "gdp_by_industry": f"Composição setorial de {anos['va']} aplicada ao PIB de {anos['pib']}.",
            "health": (f"Médicos, enfermeiros e leitos: CNES, {anos['cnes']}, contados no município do estabelecimento. Mortalidade infantil, "
                       f"mães adolescentes e pré-natal: SIM e SINASC, {anos['nascimentos']} somados, por município de residência. "
                       "Homicídios (agressões) e mortes no transporte: SIM, mesmos anos, por 100 mil habitantes por ano, pela residência da vítima. "
                       "Esperança de vida: Atlas do Desenvolvimento Humano, 2010.") if anos.get("cnes") else None,
        },
    })
    salvar_interino("cidades", {"mun_cidade": {m["cod"]: m["rgi"] for m in municipios}, "anos": anos})
    n = pais.registro(ano_pib)
    print(f"    Brasil: {n['population']:,} hab., PIB R$ {n['gdp'] / 1e12:.2f} tri, {n['employed']:,} ocupados (CEMPRE), "
          f"crescimento {n['growth']}")


if __name__ == "__main__":
    construir()
