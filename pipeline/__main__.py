"""Monta web/data/ a partir de dados/ e dos arquivos brutos.

  python3 -m pipeline               baixa o que faltar e reconstrói tudo
  python3 -m pipeline mundo lentes  só as etapas pedidas (na ordem abaixo)
  python3 -m pipeline servir [porta]  serve web/ em http://127.0.0.1:8791
"""
from __future__ import annotations

import http.server
import sys
from functools import partial

from . import baixar, camadas, conferir, distritos, economia, fontes, lentes, mundo, recursos
from .comum import RAIZ

# A ordem importa: economia lê o mundo; recursos e camadas leem as cidades; economia relê os recursos para a
# energia por estado, por isso roda de novo depois deles.
ETAPAS = [
    ("mundo", mundo.construir, "grade, terreno, UFs, municípios e rios → world.json"),
    ("economia", economia.construir, "cidades, estados e país → cities.json, states.json, nation.json"),
    ("recursos", recursos.construir, "usinas, minérios, petróleo e gás → resources.json"),
    ("estados", economia.construir, "de novo, para a energia por estado"),
    ("lentes", lentes.construir, "lentes e tabela de municípios → lenses.json, counties.json"),
    ("camadas", camadas.construir, "rodovias, ferrovias, aeroportos e maravilhas → infrastructure.json, wonders.json"),
    ("distritos", distritos.construir, "especialização por setor → districts.json"),
    ("fontes", fontes.construir, "bibliografia do Almanaque → sources.json"),
    ("conferir", conferir.main, "valida web/data contra o contrato (termina com erro se algo falhar)"),
]


class SemCache(http.server.SimpleHTTPRequestHandler):
    """Servidor de desenvolvimento: manda o navegador nunca guardar os arquivos, para que um simples recarregar
    sempre mostre o código e os dados atuais (os módulos ES ficam presos no cache com facilidade)."""

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, *args):  # silencioso
        pass


def servir(porta: int) -> None:
    manip = partial(SemCache, directory=str(RAIZ / "web"))
    with http.server.ThreadingHTTPServer(("127.0.0.1", porta), manip) as srv:
        print(f"http://127.0.0.1:{porta}  (Ctrl+C para parar)")
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            pass


def main() -> None:
    args = sys.argv[1:]
    if args and args[0] == "servir":
        return servir(int(args[1]) if len(args) > 1 else 8791)
    nomes = [n for n, _, _ in ETAPAS]
    desconhecidas = [a for a in args if a not in nomes]
    if desconhecidas:
        sys.exit(f"etapa desconhecida: {', '.join(desconhecidas)}. Etapas: {', '.join(nomes)}, servir")
    if not args:
        print("baixar: arquivos brutos (reaproveita o que já existe)")
        sys.argv = [sys.argv[0]]
        baixar.main()
    for nome, fn, desc in ETAPAS:
        if args and nome not in args:
            continue
        print(f"{nome}: {desc}")
        fn()


if __name__ == "__main__":
    main()
