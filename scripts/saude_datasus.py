"""Indicadores de saúde por município -> dados/saude.csv

Fontes (todas públicas, sem chave):
  * TabNet/DATASUS (Ministério da Saúde), uma consulta por tabela, todos os municípios de uma vez:
      - CNES, profissionais (indivíduos): médicos e enfermeiros, competência mais recente
      - CNES, leitos de internação: existentes e SUS, competência mais recente
      - SIM, óbitos infantis por residência: cinco anos mais recentes sem a marca "preliminar"
      - SINASC, nascidos vivos por residência da mãe: os mesmos cinco anos, por idade da mãe, consultas de
        pré-natal, tipo de parto e peso ao nascer
      - SIM, óbitos por causas externas por residência: os mesmos cinco anos, por grande grupo da CID-10
        (agressões = homicídios; acidentes de transporte)
      - CNES, leitos complementares: leitos de UTI, competência mais recente
  * Ipeadata: esperança de vida ao nascer de 2010 (Atlas do Desenvolvimento Humano, série ADH_ESPVIDA)

Só biblioteca padrão. As respostas brutas ficam em dados/brutos/saude/ e são reaproveitadas.

Uso: python3 scripts/saude_datasus.py [--forcar]
"""
from __future__ import annotations

import csv
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
BRUTOS = RAIZ / "dados" / "brutos" / "saude"
TABNET = "http://tabnet.datasus.gov.br/cgi"
N_ANOS = 5
FORCAR = "--forcar" in sys.argv


def _pedir(url: str, corpo: bytes | None = None, tentativas: int = 4) -> bytes:
    ultimo = None
    for t in range(tentativas):
        try:
            cab = {"User-Agent": "Mozilla/5.0 (terra-brasilis)"}
            if corpo is not None:
                cab["Content-Type"] = "application/x-www-form-urlencoded"
            with urllib.request.urlopen(urllib.request.Request(url, data=corpo, headers=cab), timeout=600) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001 - rede: tenta de novo
            ultimo = e
            time.sleep(5 * (t + 1))
    raise RuntimeError(f"falhou {url}: {ultimo}")


def formulario(defn: str) -> dict[str, list[tuple[str, str]]]:
    """Opções (valor, rótulo) dos campos Linha, Coluna, Incremento e Arquivos de uma tabela do TabNet."""
    pagina = _pedir(f"{TABNET}/deftohtm.exe?{defn}").decode("latin1")
    out = {}
    for m in re.finditer(r'<SELECT[^>]*NAME="?([^" >]+)"?[^>]*>(.*?)</SELECT>', pagina, re.S | re.I):
        if m.group(1) in ("Linha", "Coluna", "Incremento", "Arquivos"):
            out[m.group(1)] = [(html.unescape(v), html.unescape(r).strip())
                               for v, r in re.findall(r'<OPTION VALUE="([^"]*)"[^>]*>([^<]*)', m.group(2), re.I)]
    # A página avisa os anos ainda abertos em nota ("Dados de 2025 - Preliminares"), não no rótulo do arquivo.
    out["_preliminares"] = [int(a) for a in re.findall(r"Dados de (\d{4})[^<]{0,12}Preliminar", html.unescape(pagina), re.I)]
    return out


def tabela(nome: str, defn: str, coluna: str, incrementos: list[str], arquivos: list[str]) -> tuple[list[str], dict[str, list]]:
    """Consulta por município. Devolve (cabeçalho das colunas de valor, {código de 6 dígitos: valores})."""
    BRUTOS.mkdir(parents=True, exist_ok=True)
    cache = BRUTOS / f"tabnet_{nome}.html"
    if cache.exists() and not FORCAR:
        texto = cache.read_text(encoding="latin1")
    else:
        campos = [("Linha", "Município"), ("Coluna", coluna)] + [("Incremento", i) for i in incrementos] \
            + [("Arquivos", a) for a in arquivos] + [("formato", "prn"), ("mostre", "Mostra"), ("zeradas", "exibirlz")]
        corpo = "&".join(f"{k}={urllib.parse.quote(v.encode('latin1'), safe='/-_.()*')}" for k, v in campos)
        texto = _pedir(f"{TABNET}/tabcgi.exe?{defn}", corpo.encode("ascii")).decode("latin1")
        if "<PRE>" not in texto.upper():
            raise RuntimeError(f"TabNet não devolveu tabela para {nome}: {re.sub(r'<[^>]+>', ' ', texto)[:300]}")
        cache.write_text(texto, encoding="latin1")
        print(f"  ok  tabnet_{nome}  ({len(texto) / 1e3:.0f} kB)")
    ini = texto.upper().find("<PRE>") + 5
    linhas = [l for l in html.unescape(texto[ini:texto.upper().find("</PRE>")]).splitlines() if l.strip()]
    cab = [c.strip().strip('"') for c in linhas[0].split(";")][1:]
    dados = {}
    for l in linhas[1:]:
        p = l.split(";")
        m = re.match(r'"?(\d{6}) ', p[0].strip())
        if not m:
            continue  # "MUNICIPIO IGNORADO", totais, rodapé
        dados[m.group(1)] = [0 if v.strip() in ("-", "") else float(v.replace(".", "").replace(",", ".")) for v in p[1:]]
    return cab, dados


def col(cab: list[str], *nomes: str) -> int:
    baixo = [c.lower() for c in cab]
    for n in nomes:
        if n.lower() in baixo:
            return baixo.index(n.lower())
    raise KeyError(f"coluna {nomes} não está em {cab}")


def anos_finais(form: dict) -> list[tuple[str, str]]:
    """Os N_ANOS arquivos anuais mais recentes já fechados: fica de fora o primeiro ano que a página marca como
    preliminar e todos os posteriores (o ano corrente aparece na lista ainda pela metade)."""
    corte = min(form.get("_preliminares") or [9999])
    bons = [(v, r) for v, r in form["Arquivos"] if re.fullmatch(r"\d{4}", r.strip()) and int(r) < corte]
    return bons[:N_ANOS]


def esperanca_de_vida() -> dict[str, float]:
    BRUTOS.mkdir(parents=True, exist_ok=True)
    cache = BRUTOS / "ipeadata_ADH_ESPVIDA.json"
    if not cache.exists() or FORCAR:
        cache.write_bytes(_pedir("https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='ADH_ESPVIDA')"))
        print("  ok  ipeadata_ADH_ESPVIDA")
    out = {}
    for r in json.loads(cache.read_text(encoding="utf-8"))["value"]:
        if r.get("NIVNOME") == "Municípios" and str(r.get("VALDATA", "")).startswith("2010") and r.get("VALVALOR") is not None:
            out[str(r["TERCODIGO"])] = round(float(r["VALVALOR"]), 2)
    return out


def main() -> None:
    municipios = [r["cod"] for r in csv.DictReader(open(RAIZ / "dados" / "municipios.csv", encoding="utf-8"))]

    f = formulario("cnes/cnv/prid02br.def")
    comp_pf, rot_pf = f["Arquivos"][0]
    cab, med = tabela("medicos", "cnes/cnv/prid02br.def", "Médicos", ["Quantidade"], [comp_pf])
    i_med = col(cab, "Total")
    cab2, sup = tabela("nivel_superior", "cnes/cnv/prid02br.def", "Ocupações_de_Nível_Superior", ["Quantidade"], [comp_pf])
    i_enf = col(cab2, "Enfermeiro")

    f = formulario("cnes/cnv/leiintbr.def")
    comp_lt, rot_lt = f["Arquivos"][0]
    _, leitos = tabela("leitos", "cnes/cnv/leiintbr.def", "--Não-Ativa--", ["Quantidade_existente", "Quantidade_SUS"], [comp_lt])

    f_sim, f_nv = formulario("sim/cnv/inf10br.def"), formulario("sinasc/cnv/nvbr.def")
    anos_sim, anos_nv = anos_finais(f_sim), anos_finais(f_nv)
    rot = sorted(set(r for _, r in anos_sim) & set(r for _, r in anos_nv))[-N_ANOS:]
    arq_sim = [v for v, r in anos_sim if r in rot]
    arq_nv = [v for v, r in anos_nv if r in rot]
    cab_o, obitos = tabela("obitos_infantis", "sim/cnv/inf10br.def", "Ano_do_Óbito", ["Óbitos_p/Residênc"], arq_sim)
    cab_i, nasc_idade = tabela("nascidos_idade_mae", "sinasc/cnv/nvbr.def", "Idade_da_mãe", ["Nascim_p/resid.mãe"], arq_nv)
    cab_p, nasc_pre = tabela("nascidos_prenatal", "sinasc/cnv/nvbr.def", "Consult_pré-natal", ["Nascim_p/resid.mãe"], arq_nv)
    cab_t, nasc_parto = tabela("nascidos_tipo_parto", "sinasc/cnv/nvbr.def", "Tipo_de_parto", ["Nascim_p/resid.mãe"], arq_nv)
    cab_w, nasc_peso = tabela("nascidos_peso", "sinasc/cnv/nvbr.def", "Peso_ao_nascer", ["Nascim_p/resid.mãe"], arq_nv)
    i_ces = next(k for k, c in enumerate(cab_t) if c.lower().startswith("ces"))
    i_parto_ign = [k for k, c in enumerate(cab_t) if "ignorad" in c.lower()]
    i_parto_tot = col(cab_t, "Total")
    # baixo peso: menos de 2.500 g (colunas "Menos de 500g", "500 a 999g", "1000 a 1499g", "1500 a 2499g")
    i_baixo = [k for k, c in enumerate(cab_w) if re.search(r"menos de 500|^\s*500 a 999|1000 a 1499|1500 a 2499", c.lower())]
    i_peso_ign = [k for k, c in enumerate(cab_w) if "ignorad" in c.lower()]
    i_peso_tot = col(cab_w, "Total")

    f_ext = formulario("sim/cnv/ext10br.def")
    arq_ext = [v for v, r in anos_finais(f_ext) if r in rot]
    cab_e, externas = tabela("obitos_externas", "sim/cnv/ext10br.def", "Grande_Grupo_CID10", ["Óbitos_p/Residênc"], arq_ext)
    i_ext_tot = col(cab_e, "Total")
    i_hom = next(k for k, c in enumerate(cab_e) if "agress" in c.lower())
    i_transp = next(k for k, c in enumerate(cab_e) if "transporte" in c.lower())

    f = formulario("cnes/cnv/leiutibr.def")
    cab_u, compl = tabela("leitos_complementares", "cnes/cnv/leiutibr.def", "Leitos_complementares", ["Quantidade_existente"], [f["Arquivos"][0][0]])
    i_uti = [k for k, c in enumerate(cab_u) if c.upper().startswith("UTI")]
    print(f"  baixo peso = {[cab_w[k] for k in i_baixo]}; cesárea = {cab_t[i_ces]}; homicídios = {cab_e[i_hom]}; "
          f"transporte = {cab_e[i_transp]}; UTI = {len(i_uti)} tipos de leito")
    i_ob, i_nv = col(cab_o, "Total"), col(cab_i, "Total")
    i_teen = [k for k, c in enumerate(cab_i) if re.search(r"(menor de 10|10 a 14|15 a 19)", c.lower())]
    i_pre7 = col(cab_p, "7 ou mais consultas", "7 e mais consultas", "7 ou mais")
    i_pre_ign = [k for k, c in enumerate(cab_p) if "ignorad" in c.lower()]
    i_pre_tot = col(cab_p, "Total")
    periodo = f"{rot[0]}–{rot[-1]}"
    print(f"  CNES {rot_pf}; leitos {rot_lt}; SIM/SINASC {periodo}; mães adolescentes = {[cab_i[k] for k in i_teen]}")

    vida = esperanca_de_vida()
    linhas = []
    for cod in municipios:
        c6 = cod[:6]
        nv = nasc_idade.get(c6)
        pre = nasc_pre.get(c6)
        lt = leitos.get(c6)
        pre_validos = (pre[i_pre_tot] - sum(pre[k] for k in i_pre_ign)) if pre else 0
        pt, pw, ex, ut = nasc_parto.get(c6), nasc_peso.get(c6), externas.get(c6), compl.get(c6)
        linhas.append({
            "cod": cod,
            "medicos": int(med[c6][i_med]) if c6 in med else "",
            "enfermeiros": int(sup[c6][i_enf]) if c6 in sup else "",
            "leitos": int(lt[0]) if lt else "",
            "leitos_sus": int(lt[1]) if lt else "",
            "nascidos_vivos": int(nv[i_nv]) if nv else "",
            "obitos_infantis": int(obitos[c6][i_ob]) if c6 in obitos else "",
            "nascidos_maes_ate_19": int(sum(nv[k] for k in i_teen)) if nv else "",
            "nascidos_prenatal_7mais": int(pre[i_pre7]) if pre else "",
            "nascidos_prenatal_informado": int(pre_validos) if pre else "",
            "nascidos_cesarea": int(pt[i_ces]) if pt else "",
            "nascidos_parto_informado": int(pt[i_parto_tot] - sum(pt[k] for k in i_parto_ign)) if pt else "",
            "nascidos_baixo_peso": int(sum(pw[k] for k in i_baixo)) if pw else "",
            "nascidos_peso_informado": int(pw[i_peso_tot] - sum(pw[k] for k in i_peso_ign)) if pw else "",
            "obitos_causas_externas": int(ex[i_ext_tot]) if ex else "",
            "obitos_homicidio": int(ex[i_hom]) if ex else "",
            "obitos_transporte": int(ex[i_transp]) if ex else "",
            "leitos_uti": int(sum(ut[k] for k in i_uti)) if ut else "",
            "esperanca_vida_2010": vida.get(cod, ""),
            "competencia_cnes": rot_pf, "periodo_nascimentos": periodo,
        })
    with open(RAIZ / "dados" / "saude.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(linhas[0]))
        w.writeheader()
        w.writerows(linhas)

    def soma(k):
        return sum(l[k] for l in linhas if l[k] != "")
    nv, ob = soma("nascidos_vivos"), soma("obitos_infantis")
    print(f"  dados/saude.csv: {len(linhas)} municípios; Brasil: {soma('medicos'):,} médicos, {soma('enfermeiros'):,} enfermeiros, "
          f"{soma('leitos'):,} leitos ({soma('leitos_sus'):,} SUS); {nv:,} nascidos e {ob:,} óbitos infantis em {periodo} "
          f"= {1000 * ob / nv:.1f} por mil; mães até 19 anos {100 * soma('nascidos_maes_ate_19') / nv:.1f}%; "
          f"pré-natal 7+ {100 * soma('nascidos_prenatal_7mais') / soma('nascidos_prenatal_informado'):.1f}%; "
          f"cesáreas {100 * soma('nascidos_cesarea') / soma('nascidos_parto_informado'):.1f}%; baixo peso {100 * soma('nascidos_baixo_peso') / soma('nascidos_peso_informado'):.1f}%; "
          f"{soma('obitos_homicidio'):,} homicídios, {soma('obitos_transporte'):,} mortes no transporte, {soma('obitos_causas_externas'):,} por causas externas; "
          f"{soma('leitos_uti'):,} leitos de UTI; esperança de vida em {sum(1 for l in linhas if l['esperanca_vida_2010'] != '')} municípios")


if __name__ == "__main__":
    main()
