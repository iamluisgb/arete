#!/bin/bash
# Reconstruye la figura 3D (assets/anim3d/hero.* y body_*.webp). Tarda un minuto.
#   MAKEHUMAN=/ruta/al/clon tools/anim3d-figura/build.sh
# El clon: git clone --depth 1 https://github.com/makehumancommunity/makehuman
# Dependencias: pip install numpy scipy opencv-python-headless bpy embreex; gcc.
set -e
: "${MAKEHUMAN:?Falta MAKEHUMAN: el clon de makehumancommunity/makehuman}"
cd "$(dirname "$0")"
export WORK="${WORK:-/tmp/arete-figura}"
mkdir -p "$WORK"
gcc -O3 -ffast-math -shared -fPIC rast.c -o "$WORK/rast.so" -lm
python3 cuerpo.py       # cuerpo base sobre nuestro esqueleto
python3 superficie.py   # músculos, malla ligera y texturas
python3 figura.py       # pantalón, ojos, pelo, huesos y gltf
