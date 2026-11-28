"""Confere web/data/ contra docs/DATA_CONTRACTS.md: formas, tamanhos, referências entre arquivos e somas.

Cada linha é OK, NOTA ou FALHA; qualquer FALHA termina com código 1.

Uso: python3 -m pipeline.conferir
"""
from __future__ import annotations

import json
import sys

from .comum import WEB_DATA

linhas: list[tuple[str, str]] = []


def ok(msg): linhas.append(("OK", msg))
def nota(msg): linhas.append(("NOTA", msg))
def falha(msg): linhas.append(("FALHA", msg))


def exige(cond: bool, msg_ok: str, msg_falha: str | None = None) -> bool:
    (ok if cond else falha)(msg_ok if cond else (msg_falha or msg_ok))
    return cond


def ler(nome: str):
    p = WEB_DATA / nome
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def main() -> None:
    mundo, cidades, estados, pais = ler("world.json"), ler("cities.json"), ler("states.json"), ler("nation.json")
    for nome, d in (("world.json", mundo), ("cities.json", cidades), ("states.json", estados), ("nation.json", pais)):
        if d is None:
            falha(f"{nome} não existe")
    if None in (mundo, cidades, estados, pais):
        return fim()

    # --- world.json ---
    g = mundo["grid"]
    n = g["cols"] * g["rows"]
    por_celula = ["owner", "county", "elev", "elev_max", "water", "relief", "cover"]
    exige(all(len(mundo[k]) == n for k in por_celula) and all(len(v) == n for v in mundo["pct"].values()),
          f"world: {n} células em todas as listas por célula", "world: lista por célula com tamanho errado")
    dono, agua = mundo["owner"], mundo["water"]
    n_uf, n_mun = len(mundo["states"]), len(mundo["counties"])
    exige(all(-2 <= o < n_uf for o in dono), f"world: owner entre -2 e {n_uf - 1}")
    exige(all((o == -1) == (a != 0) for o, a in zip(dono, agua)), "world: água ⇔ owner -1")
    exige(all(-1 <= c < n_mun for c in mundo["county"]), "world: county dentro de counties")
    exige(all((c >= 0) == (o >= 0) for c, o in zip(mundo["county"], dono)), "world: todo hexágono do Brasil tem município, e só eles",
          f"world: {sum(1 for c, o in zip(mundo['county'], dono) if (c >= 0) != (o >= 0))} hexágonos com município e dono incoerentes")
    exige(all(0 <= r <= 3 for r in mundo["relief"]) and all(0 <= c <= 11 for c in mundo["cover"]), "world: relevo 0..3 e cobertura 0..11")
    exige(all(0 <= v <= 100 for vs in mundo["pct"].values() for v in vs), "world: pct entre 0 e 100")
    exige(n_uf == 27, f"world: {n_uf} unidades da federação")
    brasil = [i for i, o in enumerate(dono) if o >= 0]
    sem_uf = [mundo["states"][k]["abbr"] for k in range(n_uf) if k not in set(dono)]
    exige(not sem_uf, "world: toda UF tem pelo menos um hexágono", f"world: UFs sem hexágono: {sem_uf}")
    ok(f"world: {len(brasil)} hexágonos do Brasil, {len(set(mundo['county'][i] for i in brasil))} municípios com hexágono próprio, {len(mundo['rivers'])} trechos de rio")

    # --- cities.json ---
    ids = [c["id"] for c in cidades]
    exige(len(set(ids)) == len(ids), f"cities: {len(ids)} ids únicos")
    exige(all(a["population"] >= b["population"] for a, b in zip(cidades, cidades[1:])), "cities: em ordem decrescente de população")
    exige(all(0 <= c["cell"] < n and dono[c["cell"]] >= 0 for c in cidades), "cities: toda cidade num hexágono do Brasil")
    exige(len({c["cell"] for c in cidades}) == len(cidades), "cities: um hexágono por cidade",
          f"cities: {len(cidades) - len({c['cell'] for c in cidades})} cidades dividem hexágono")
    exige(all(c["cell"] in c["footprint"] and all(dono[i] >= 0 for i in c["footprint"]) for c in cidades), "cities: pegada contém a célula e só terra do Brasil")
    geoids = {m["geoid"] for m in mundo["counties"]}
    membros = [cod for c in cidades for cod in c["counties"]]
    exige(set(membros) == geoids and len(membros) == len(geoids), "cities: cada município pertence a exatamente uma cidade")
    exige(sum(1 for c in cidades if c["capital"]) == 1, "cities: uma capital federal")
    siglas = {s["abbr"] for s in mundo["states"]}
    exige(all(set(c["states"]) <= siglas for c in cidades), "cities: estados válidos")
    for k in ("population", "gdp", "growth", "food", "production", "gold", "science", "culture"):
        valor = (lambda c, k=k: c["yields"][k]) if k in c_rend(pais) else (lambda c, k=k: c[k])
        com = sorted(c["ranks"][k] for c in cidades if valor(c) is not None)
        if com != list(range(1, len(com) + 1)):
            falha(f"cities: ranks.{k} não é uma permutação de 1..{len(com)}")
    ok("cities: ranks conferidos")

    # --- somas: cidades = estados = país ---
    def soma(lista, f):
        return sum(f(o) or 0 for o in lista)
    nac = pais["nation"]
    for rot, f in (("população", lambda o: o["population"]), ("PIB", lambda o: o["gdp"]), ("pessoal ocupado", lambda o: o["employed"])):
        a, b, c = soma(cidades, f), soma(estados, f), f(nac)
        exige(abs(a - c) <= 1e-6 * c and abs(b - c) <= 1e-6 * c, f"somas: {rot} das cidades = dos estados = do país ({c:,.0f})".replace(",", "."),
              f"somas: {rot} difere: cidades {a:,.0f}, estados {b:,.0f}, país {c:,.0f}")
    exige([s["abbr"] for s in estados] == [s["abbr"] for s in mundo["states"]], "states: mesma ordem de world.json")
    chaves_setor = set(pais["industries"])
    exige(all(set(o["jobs"]) == chaves_setor for o in [*cidades, *estados, nac]), "jobs: mesmas chaves de nation.industries em todo lugar")
    exige(all(o["gdp_by_industry"] is None or set(o["gdp_by_industry"]) == set(pais["gdp_industries"]) for o in [*cidades, *estados, nac]),
          "gdp_by_industry: chaves de nation.gdp_industries")
    exige(all(o["gdp_by_industry"] is None or abs(sum(o["gdp_by_industry"].values()) - o["gdp"]) <= 5 for o in [*cidades, *estados, nac]),
          "gdp_by_industry: os setores somam o PIB")

    # --- lenses.json ---
    lentes = ler("lenses.json")
    if lentes is None:
        nota("lenses.json não existe")
    else:
        grupos = {gr["id"] for gr in lentes["groups"]}
        for l in lentes["lenses"]:
            v = l["values"]
            if len(v) != n:
                falha(f"lente {l['id']}: {len(v)} valores, esperado {n}")
                continue
            if any(x is not None for i, x in enumerate(v) if dono[i] < 0):
                falha(f"lente {l['id']}: valor fora do Brasil")
            if l["group"] not in grupos:
                falha(f"lente {l['id']}: grupo {l['group']} não existe")
            if l["format"] == "category":
                nc = len(l["categories"])
                if l["domain"] != [0, nc - 1] or len(l["ramp"]) != nc or any(x is not None and not (0 <= x < nc) for x in v):
                    falha(f"lente {l['id']}: categorias incoerentes")
            elif not l["domain"][0] < l["domain"][1] or (l["scale"] == "log" and l["domain"][0] <= 0):
                falha(f"lente {l['id']}: domínio inválido {l['domain']}")
            if l["format"] == "pct" and any(x is not None and not (0 <= x <= 1) for x in v):
                falha(f"lente {l['id']}: pct fora de 0..1")
        cob = {l["id"]: sum(1 for i in brasil if l["values"][i] is not None) / len(brasil) for l in lentes["lenses"]}
        ok(f"lenses: {len(lentes['lenses'])} lentes; menor cobertura: " + ", ".join(f"{k} {v:.0%}" for k, v in sorted(cob.items(), key=lambda t: t[1])[:3]))

    fontes = ler("sources.json")
    ids_fonte = {f["id"] for f in fontes} if fontes else set()
    if fontes is None:
        nota("sources.json não existe")
    elif lentes:
        faltam = sorted({l["source"] for l in lentes["lenses"]} - ids_fonte)
        exige(not faltam, "lenses: toda fonte citada está em sources.json", f"lenses: fontes fora de sources.json: {faltam}")

    # --- resources.json ---
    rec = ler("resources.json")
    if rec is None:
        nota("resources.json não existe")
    else:
        tipos = {t["id"] for t in rec["types"]}
        exige(all(it["type"] in tipos and 0 <= it["cell"] < n for it in rec["items"]), f"resources: {len(rec['items'])} itens com tipo e célula válidos")
        em_terra = [it for it in rec["items"] if it["type"] not in ("oil", "gas")]
        exige(all(dono[it["cell"]] >= 0 for it in em_terra), "resources: usinas e minérios em hexágonos do Brasil")
        exige(all(it["cbsa"] is None or it["cbsa"] in set(ids) for it in rec["items"]), "resources: cbsa aponta para uma cidade")
        exige(set(rec["summary"]["national"]) == tipos, "resources: resumo nacional tem todos os tipos")
        if fontes:
            faltam = sorted({t["source"] for t in rec["types"]} - ids_fonte)
            exige(not faltam, "resources: toda fonte citada está em sources.json", f"resources: fontes fora de sources.json: {faltam}")

    # --- counties.json ---
    mun = ler("counties.json")
    if mun is None:
        nota("counties.json não existe")
    else:
        cols = mun["columns"]
        exige([f["key"] for f in mun["fields"]] == cols and all(len(r) == len(cols) for r in mun["rows"]), "counties: campos e colunas alinhados")
        exige([r[0] for r in mun["rows"]] == [m["geoid"] for m in mundo["counties"]], "counties: mesma ordem de world.json counties")
        ic, ib, ip = cols.index("cell"), cols.index("cbsa"), cols.index("population")
        exige(all(dono[r[ic]] >= 0 for r in mun["rows"]), "counties: célula representativa no Brasil")
        exige(all(r[ib] in set(ids) for r in mun["rows"]), "counties: todo município tem cidade")
        exige(sum(r[ip] for r in mun["rows"]) == nac["population"], "counties: a população dos municípios soma a do país")
        for f in mun["fields"]:
            if f["format"] == "pct":
                j = cols.index(f["key"])
                ruins = [r[j] for r in mun["rows"] if r[j] is not None and not (-1 <= r[j] <= 1.0001) and f["key"] != "growth"]
                if ruins:
                    falha(f"counties: {f['key']} fora de 0..1 ({ruins[:3]})")

    # --- camadas opcionais ---
    def vizinhas(i):
        col, lin = i % g["cols"], i // g["cols"]
        d = (((1, 0), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1)), ((1, 0), (1, 1), (0, 1), (-1, 0), (0, -1), (1, -1)))[lin & 1]
        return {(lin + dl) * g["cols"] + col + dc for dc, dl in d if 0 <= col + dc < g["cols"] and 0 <= lin + dl < g["rows"]}

    infra = ler("infrastructure.json")
    if infra is None:
        nota("infrastructure.json não existe")
    else:
        for chave, ncls in (("roads", len(infra["road_classes"])), ("rail", len(infra["rail_tiers"]))):
            lig = infra[chave]
            bons = all(a < b and b in vizinhas(a) and 0 <= l[2] < ncls and dono[a] != -2 and dono[b] != -2 and (dono[a] >= 0 or dono[b] >= 0)
                       for l in lig for a, b in [l[:2]])
            exige(bons and len({(l[0], l[1]) for l in lig}) == len(lig), f"infrastructure: {len(lig)} ligações de {chave} entre vizinhos, sem repetição")
        exige(all(dono[a["cell"]] >= 0 for a in infra["airports"]), f"infrastructure: {len(infra['airports'])} aeroportos em hexágonos do Brasil")
        exige(all(x["enplanements"] >= y["enplanements"] for x, y in zip(infra["airports"], infra["airports"][1:])), "infrastructure: aeroportos em ordem de passageiros")
        if not infra["ports"]:
            nota("infrastructure: sem portos nesta edição")

    mar = ler("wonders.json")
    if mar is None:
        nota("wonders.json não existe")
    else:
        regras = {r["id"]: r for r in mar["rules"]}
        exige(all(w["rule"] in regras and w["kind"] in (regras[w["rule"]].get("kinds") or [regras[w["rule"]]["kind"]]) and dono[w["cell"]] >= 0
                  for w in mar["wonders"]), f"wonders: {len(mar['wonders'])} maravilhas com regra, tipo e célula válidos")
        exige(len({w["id"] for w in mar["wonders"]}) == len(mar["wonders"]), "wonders: ids únicos")

    dist = ler("districts.json")
    if dist is None:
        nota("districts.json não existe")
    else:
        cat = {d["id"] for d in dist["catalog"]}
        exige(set(dist["cities"]) == set(ids), "districts: toda cidade tem entrada")
        exige(all(d["id"] in cat for c in dist["cities"].values() if c for d in c["districts"]), "districts: distritos do catálogo")
        exige(all(c["badge"] is None or c["badge"]["district"] in {d["id"] for d in c["districts"]} for c in dist["cities"].values() if c),
              "districts: o selo vem de um distrito da cidade")

    for nome in ("citizens.json", "disasters.json", "military.json", "trade.json"):
        if ler(nome) is None:
            nota(f"{nome} não existe nesta edição (o app funciona sem ele)")
    fim()


def c_rend(pais) -> set:
    return {y["key"] for y in pais["yields"]}


def fim() -> None:
    for nivel, msg in linhas:
        print(f"  {nivel:5} {msg}")
    falhas = sum(1 for nivel, _ in linhas if nivel == "FALHA")
    print(f"{len(linhas)} linhas, {falhas} falha(s)")
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
