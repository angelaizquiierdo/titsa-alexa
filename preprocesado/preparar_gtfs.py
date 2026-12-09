"""
Prepara el GTFS que has descargado a mano para que lo procese gtfs_a_json.py.

Uso:
  python3 preprocesado/preparar_gtfs.py <carpeta_o_zip> <zip_salida>

<carpeta_o_zip> puede ser:
  - una carpeta (normalmente gtfs/) con:
      a) uno o varios .zip de TITSA: se usa el más reciente, o
      b) los .txt ya descomprimidos (stops.txt, stop_times.txt, ...);
  - o directamente la ruta a un .zip.

Descomprime los .txt (solo por su nombre, ignorando carpetas internas del ZIP), comprueba que
estén los ficheros necesarios y los vuelve a juntar en <zip_salida>.
"""
import os
import sys
import zipfile
from datetime import datetime

NECESARIOS = {"stops.txt", "stop_times.txt", "trips.txt", "routes.txt"}
CALENDARIO = {"calendar.txt", "calendar_dates.txt"}  # basta con uno de los dos
URL = "https://www.titsa.com/Google_transit.zip"


def fallar(mensaje):
    sys.exit(f"ERROR: {mensaje}")


def fecha(ruta):
    return datetime.fromtimestamp(os.path.getmtime(ruta)).strftime("%d/%m/%Y %H:%M")


def comprobar(nombres, origen):
    faltan = sorted(NECESARIOS - nombres)
    if faltan:
        fallar(f"a {origen} le faltan {', '.join(faltan)}. ¿Es el GTFS de TITSA ({URL})?")
    if not (CALENDARIO & nombres):
        fallar(f"a {origen} le falta calendar.txt o calendar_dates.txt")


def desde_zip(ruta_zip, salida):
    print(f"== Usando {ruta_zip} (fecha del fichero: {fecha(ruta_zip)})")
    try:
        origen = zipfile.ZipFile(ruta_zip)
    except zipfile.BadZipFile:
        fallar(f"{ruta_zip} no es un ZIP válido. ¿Se descargó entero? Vuelve a descargarlo.")
    with origen:
        if origen.testzip() is not None:
            fallar(f"{ruta_zip} está dañado. Vuelve a descargarlo.")
        # basename -> miembro del ZIP; se ignoran carpetas internas y rutas raras ("../")
        miembros = {}
        for info in origen.infolist():
            base = os.path.basename(info.filename)
            if not info.is_dir() and base.lower().endswith(".txt"):
                miembros[base] = info
        comprobar(set(miembros), ruta_zip)
        print(f"== Descomprimiendo {len(miembros)} ficheros: {', '.join(sorted(miembros))}")
        with zipfile.ZipFile(salida, "w", zipfile.ZIP_STORED) as destino:
            for base, info in sorted(miembros.items()):
                with origen.open(info) as f, destino.open(base, "w", force_zip64=True) as g:
                    while True:
                        bloque = f.read(1 << 20)
                        if not bloque:
                            break
                        g.write(bloque)


def desde_txt(carpeta, txts, salida):
    print(f"== Usando los .txt descomprimidos de {carpeta}")
    comprobar(set(txts), carpeta)
    reciente = max((os.path.join(carpeta, t) for t in txts), key=os.path.getmtime)
    print(f"   {len(txts)} ficheros, el más reciente del {fecha(reciente)}")
    with zipfile.ZipFile(salida, "w", zipfile.ZIP_STORED) as destino:
        for t in sorted(txts):
            destino.write(os.path.join(carpeta, t), t)


def main(entrada, salida):
    if os.path.isfile(entrada):
        return desde_zip(entrada, salida)
    if not os.path.isdir(entrada):
        fallar(f"no existe {entrada}")

    ficheros = [f for f in os.listdir(entrada) if os.path.isfile(os.path.join(entrada, f))]
    zips = [os.path.join(entrada, f) for f in ficheros if f.lower().endswith(".zip")]
    if zips:
        zips.sort(key=os.path.getmtime, reverse=True)
        if len(zips) > 1:
            print(f"   Hay {len(zips)} ZIP en {entrada}; se usa el más reciente.")
        return desde_zip(zips[0], salida)

    txts = [f for f in ficheros if f.lower().endswith(".txt")]
    if txts:
        return desde_txt(entrada, txts, salida)

    fallar(
        f"no hay ningún GTFS en {entrada}/\n"
        f"  1. Descarga {URL} con el navegador.\n"
        f"  2. Copia el ZIP (o los .txt descomprimidos) en {os.path.abspath(entrada)}/\n"
        f"  3. Vuelve a ejecutar ./actualizar_datos.sh"
    )


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1], sys.argv[2])
