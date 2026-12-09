"""
Empaqueta los datos y el código para AWS Lambda.

Uso:
  python3 preprocesado/empaquetar.py datos <salida_gtfs_a_json> <carpeta_lambda>
      Agrupa los ~3900 ficheros de parada en GRUPOS bloques (JSON comprimido con gzip y en base64)
      y escribe <carpeta_lambda>/datos/ con calendario.json, indice_paradas.json, info.json
      (con "grupos") y paradas/<n>.b64.

  python3 preprocesado/empaquetar.py zip <carpeta_build> <ruta_zip>
      Crea el ZIP para subir a Lambda, con el contenido de <carpeta_build> en la raíz
      (index.js, node_modules/, datos/...).
"""
import base64
import gzip
import json
import os
import shutil
import sys
import zipfile

GRUPOS = 64
MAX_BYTES_ZIP = 50_000_000  # límite de Lambda para subir un ZIP desde la consola
COPIAR = ("calendario.json", "indice_paradas.json", "lineas.json")


def grupo_de(clave, grupos=GRUPOS):
    """Debe coincidir con grupoDe() en lambda/horarios.js."""
    h = 0
    for c in clave:
        h = (h * 31 + ord(c)) % 1000003
    return h % grupos


def escribir_datos(origen, destino):
    paradas_dir = os.path.join(origen, "paradas")
    grupos = {}
    for nombre in os.listdir(paradas_dir):
        if not nombre.endswith(".json"):
            continue
        clave = nombre[: -len(".json")]
        with open(os.path.join(paradas_dir, nombre), encoding="utf-8") as f:
            grupos.setdefault(grupo_de(clave), {})[clave] = json.load(f)
    if not grupos:
        sys.exit(f"ERROR: no hay paradas en {paradas_dir}")

    os.makedirs(os.path.join(destino, "paradas"))
    for n, contenido in grupos.items():
        crudo = json.dumps(contenido, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        texto = base64.b64encode(gzip.compress(crudo, 9, mtime=0))
        with open(os.path.join(destino, "paradas", f"{n}.b64"), "wb") as f:
            f.write(texto)

    for nombre in COPIAR:
        shutil.copyfile(os.path.join(origen, nombre), os.path.join(destino, nombre))
    with open(os.path.join(origen, "info.json"), encoding="utf-8") as f:
        info = json.load(f)
    info["grupos"] = GRUPOS
    with open(os.path.join(destino, "info.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, ensure_ascii=False, indent=2)
    return info


def crear_zip(carpeta, ruta_zip):
    os.makedirs(os.path.dirname(os.path.abspath(ruta_zip)), exist_ok=True)
    temporal = ruta_zip + ".nuevo"
    n = 0
    with zipfile.ZipFile(temporal, "w", zipfile.ZIP_DEFLATED) as z:
        for raiz, dirs, nombres in os.walk(carpeta):
            dirs.sort()
            for nombre in sorted(nombres):
                ruta = os.path.join(raiz, nombre)
                z.write(ruta, os.path.relpath(ruta, carpeta).replace(os.sep, "/"))
                n += 1
    tam = os.path.getsize(temporal)
    if tam > MAX_BYTES_ZIP:
        os.remove(temporal)
        sys.exit(f"ERROR: el ZIP ocupa {tam / 1e6:.1f} MB y Lambda solo admite {MAX_BYTES_ZIP / 1e6:.0f} MB desde la consola")
    os.replace(temporal, ruta_zip)
    print(f"ZIP para Lambda: {ruta_zip} ({n} ficheros, {tam / 1e6:.1f} MB)")


def main_datos(origen, carpeta_lambda):
    destino = os.path.join(carpeta_lambda, "datos")
    temporal = destino + ".nuevo"
    if os.path.isdir(temporal):
        shutil.rmtree(temporal)
    info = escribir_datos(origen, temporal)
    # Se sustituye la carpeta de golpe para no dejar datos a medias si algo falla antes.
    if os.path.isdir(destino):
        shutil.rmtree(destino)
    os.rename(temporal, destino)
    print(f"Datos en {destino}: {info['paradas']} paradas en {GRUPOS} grupos, "
          f"válidos del {info['valido_desde']} al {info['valido_hasta']}")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "datos":
        main_datos(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 4 and sys.argv[1] == "zip":
        crear_zip(sys.argv[2], sys.argv[3])
    else:
        print(__doc__)
        sys.exit(1)
