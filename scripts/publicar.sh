#!/bin/sh
# Publica web/ (um site estático completo) na branch gh-pages do GitHub Pages.
# Uso: sh scripts/publicar.sh   (a partir da raiz do repositório, com web/ já commitado)
set -e
cd "$(dirname "$0")/.."
python3 -m pipeline conferir
git subtree push --prefix web origin gh-pages
