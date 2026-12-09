#!/usr/bin/env bash
# Regenera los datos que van dentro de la Lambda a partir del GTFS de TITSA que TÚ descargas a mano.
#
# Antes de ejecutarlo:
#   1. Descarga https://www.titsa.com/Google_transit.zip con el navegador.
#   2. Copia el ZIP (o los .txt ya descomprimidos) en la carpeta gtfs/ de este proyecto.
#
# Uso:
#   ./actualizar_datos.sh                  # usa gtfs/ (si hay varios ZIP, el más reciente)
#   ./actualizar_datos.sh otra/carpeta     # usa otra carpeta
#   ./actualizar_datos.sh ruta/al/gtfs.zip # usa ese ZIP
#
# El script NO descarga nada de internet.
#
# Resultado:
#   lambda/datos/                                       datos que lee la skill
#   skill-package/interactionModels/custom/es-ES.json   modelo con los nombres de parada actuales
#   dist/lambda.zip                                     ZIP para subir a AWS Lambda
set -euo pipefail

cd "$(dirname "$0")"
RAIZ="$(pwd)"
MODELO="skill-package/interactionModels/custom/es-ES.json"
ENTRADA="${1:-$RAIZ/gtfs}"

for programa in python3 npm; do
  command -v "$programa" >/dev/null || { echo "ERROR: falta el programa $programa"; exit 1; }
done

if [ $# -eq 0 ] && [ ! -d "$ENTRADA" ]; then
  mkdir -p "$ENTRADA"
  echo "He creado la carpeta $ENTRADA"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ZIP="$TMP/gtfs.zip"

echo "== Preparando el GTFS"
python3 -I "$RAIZ/preprocesado/preparar_gtfs.py" "$ENTRADA" "$ZIP"

echo "== Convirtiendo a JSON"
python3 -I "$RAIZ/preprocesado/gtfs_a_json.py" "$ZIP" "$TMP/salida" "$RAIZ/$MODELO"
cp "$TMP/salida/modelo-es-ES.json" "$RAIZ/$MODELO"

echo "== Empaquetando para la Lambda"
python3 -I "$RAIZ/preprocesado/empaquetar.py" datos "$TMP/salida" "$RAIZ/lambda"

# Se monta el ZIP en una carpeta aparte, solo con lo que necesita Lambda (sin dependencias de pruebas).
BUILD="$TMP/build"
mkdir -p "$BUILD"
cp "$RAIZ"/lambda/*.js "$RAIZ/lambda/package.json" "$BUILD/"
cp -r "$RAIZ/lambda/datos" "$BUILD/datos"
(cd "$BUILD" && npm install --omit=dev --no-audit --no-fund --loglevel=error)
python3 -I "$RAIZ/preprocesado/empaquetar.py" zip "$BUILD" "$RAIZ/dist/lambda.zip"

python3 -I - "$RAIZ/lambda/datos/info.json" <<'EOF2'
import json, sys
i = json.load(open(sys.argv[1], encoding="utf-8"))
print(f"\nHorarios válidos del {i['valido_desde']} al {i['valido_hasta']}.")
EOF2

cat <<'EOF2'

Para que Alexa use los datos nuevos:
  1. Consola de AWS → Lambda → titsa-alexa → Code → Upload from → .zip file → dist/lambda.zip.
  2. Solo si han cambiado nombres de parada: consola de Alexa → Build → Interaction Model → JSON Editor,
     pega skill-package/interactionModels/custom/es-ES.json, pulsa Save y Build skill.
EOF2
