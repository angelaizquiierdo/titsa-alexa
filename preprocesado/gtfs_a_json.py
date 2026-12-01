#!/usr/bin/env python3
"""
Convierte el GTFS de TITSA (Google_transit.zip) en ficheros JSON pequeños
que la skill de Alexa puede descargar en milisegundos.

Salida (en la carpeta indicada):
  calendario.json          -> {"20261201": [0, 3, 7], ...}  servicios activos por fecha
  paradas/<stop_id>.json   -> {"id": "1234", "nombre": "...",
                               "salidas": [[segundos, "linea", "destino", servicio], ...]}
  info.json                -> fecha de generación y rango de validez del feed

  indice_paradas.json      -> [["1234", "Avenida Trinidad"], ...] para buscar por nombre
  modelo-es-ES.json        -> (opcional) modelo de Alexa con todos los nombres de parada

Uso:
  python gtfs_a_json.py Google_transit.zip salida/ [modelo_base_es-ES.json]
"""
import csv
import io
import json
import os
import re
import sys
import zipfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone


def leer_csv(zf, nombre):
    """Devuelve un lector de diccionarios para un fichero del zip (o None si no existe)."""
    nombres = {os.path.basename(n): n for n in zf.namelist()}
    if nombre not in nombres:
        return None
    f = zf.open(nombres[nombre])
    texto = io.TextIOWrapper(f, encoding="utf-8-sig", newline="")
    lector = csv.DictReader(texto)
    # Quita espacios de los nombres de columna (algunos feeds los traen)
    lector.fieldnames = [c.strip() for c in lector.fieldnames]
    return lector


def hora_a_segundos(h):
    """'25:10:00' -> 90600. GTFS permite horas >= 24 para viajes que pasan de medianoche."""
    h = (h or "").strip()
    if not h:
        return None
    partes = h.split(":")
    return int(partes[0]) * 3600 + int(partes[1]) * 60 + int(partes[2] if len(partes) > 2 else 0)


def a_fecha(s):
    return datetime.strptime(s.strip(), "%Y%m%d").date()


def construir_calendario(zf, indice_servicio):
    activos = defaultdict(set)  # fecha 'YYYYMMDD' -> set(índices de servicio)
    dias = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    fechas_min, fechas_max = [], []

    cal = leer_csv(zf, "calendar.txt")
    if cal:
        for fila in cal:
            sid = fila["service_id"].strip()
            if sid not in indice_servicio:
                continue
            idx = indice_servicio[sid]
            ini, fin = a_fecha(fila["start_date"]), a_fecha(fila["end_date"])
            fechas_min.append(ini)
            fechas_max.append(fin)
            d = ini
            while d <= fin:
                if fila[dias[d.weekday()]].strip() == "1":
                    activos[d.strftime("%Y%m%d")].add(idx)
                d += timedelta(days=1)

    excepciones = leer_csv(zf, "calendar_dates.txt")
    if excepciones:
        for fila in excepciones:
            sid = fila["service_id"].strip()
            if sid not in indice_servicio:
                continue
            idx = indice_servicio[sid]
            f = fila["date"].strip()
            fechas_min.append(a_fecha(f))
            fechas_max.append(a_fecha(f))
            if fila["exception_type"].strip() == "1":
                activos[f].add(idx)
            else:
                activos[f].discard(idx)

    calendario = {f: sorted(s) for f, s in sorted(activos.items()) if s}
    rango = (min(fechas_min).isoformat(), max(fechas_max).isoformat()) if fechas_min else (None, None)
    return calendario, rango


def nombre_para_slot(nombre):
    """'La Paz (T)' -> 'La Paz'. Alexa solo necesita letras, números y espacios."""
    n = re.sub(r"\(\s*T\s*\)\s*$", "", nombre, flags=re.IGNORECASE)
    n = re.sub(r"[^0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ ]+", " ", n)
    return re.sub(r"\s+", " ", n).strip()[:140]


def generar_modelo(ruta_base, nombres, ruta_salida):
    """Copia el modelo de interacción rellenando el tipo LISTA_PARADAS con los nombres reales."""
    with open(ruta_base, encoding="utf-8") as f:
        modelo = json.load(f)
    unicos = sorted({nombre_para_slot(n) for n in nombres if nombre_para_slot(n)}, key=str.lower)
    valores = [{"name": {"value": n}} for n in unicos]
    for tipo in modelo["interactionModel"]["languageModel"]["types"]:
        if tipo["name"] == "LISTA_PARADAS":
            tipo["values"] = valores
    with open(ruta_salida, "w", encoding="utf-8") as f:
        json.dump(modelo, f, ensure_ascii=False, indent=2)
    print(f"Modelo de interacción con {len(valores)} nombres de parada: {ruta_salida}")


def main(ruta_zip, carpeta_salida, modelo_base=None):
    os.makedirs(os.path.join(carpeta_salida, "paradas"), exist_ok=True)
    zf = zipfile.ZipFile(ruta_zip)

    # Paradas
    paradas = {}
    for fila in leer_csv(zf, "stops.txt"):
        paradas[fila["stop_id"].strip()] = {
            "nombre": fila.get("stop_name", "").strip(),
            "codigo": (fila.get("stop_code") or "").strip(),
        }

    # Líneas
    lineas = {}
    for fila in leer_csv(zf, "routes.txt"):
        corto = (fila.get("route_short_name") or "").strip()
        lineas[fila["route_id"].strip()] = corto or (fila.get("route_long_name") or "").strip()

    # Viajes
    indice_servicio = {}
    viajes = {}
    for fila in leer_csv(zf, "trips.txt"):
        sid = fila["service_id"].strip()
        if sid not in indice_servicio:
            indice_servicio[sid] = len(indice_servicio)
        viajes[fila["trip_id"].strip()] = (
            lineas.get(fila["route_id"].strip(), "?"),
            (fila.get("trip_headsign") or "").strip(),
            indice_servicio[sid],
        )

    # Horarios de paso: una sola lectura; guardamos la última parada de cada viaje
    # para (a) no anunciar viajes que terminan en esa parada y (b) usarla como destino
    # cuando el viaje no trae trip_headsign.
    por_parada = defaultdict(list)
    ultima = {}  # trip_id -> (stop_sequence, stop_id)
    for fila in leer_csv(zf, "stop_times.txt"):
        tid = fila["trip_id"].strip()
        if tid not in viajes:
            continue
        seq = int(fila["stop_sequence"])
        stop = fila["stop_id"].strip()
        if tid not in ultima or seq > ultima[tid][0]:
            ultima[tid] = (seq, stop)
        if (fila.get("pickup_type") or "0").strip() == "1":
            continue  # no se puede subir en esta parada
        seg = hora_a_segundos(fila.get("departure_time") or fila.get("arrival_time"))
        if seg is None:
            continue
        por_parada[stop].append((seg, tid, seq))

    total = 0
    for stop_id, filas in por_parada.items():
        salidas = []
        for seg, tid, seq in filas:
            if ultima[tid][0] == seq:
                continue  # el viaje termina aquí
            linea, destino, svc = viajes[tid]
            if not destino:
                destino = paradas.get(ultima[tid][1], {}).get("nombre", "")
            salidas.append([seg, linea, destino, svc])
        if not salidas:
            continue
        salidas.sort()
        info = paradas.get(stop_id, {"nombre": "", "codigo": ""})
        doc = {"id": stop_id, "nombre": info["nombre"], "salidas": salidas}
        # Se guarda por stop_id y, si es distinto, también por stop_code
        # (el número que aparece en la marquesina).
        claves = {stop_id}
        if info["codigo"]:
            claves.add(info["codigo"])
        for clave in claves:
            with open(os.path.join(carpeta_salida, "paradas", f"{clave}.json"), "w", encoding="utf-8") as f:
                json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        total += 1

    # Índice para buscar por nombre: [[numero_parada, nombre], ...]
    indice = []
    for stop_id in por_parada:
        if not os.path.exists(os.path.join(carpeta_salida, "paradas", f"{stop_id}.json")):
            continue
        info = paradas.get(stop_id, {"nombre": "", "codigo": ""})
        indice.append([info["codigo"] or stop_id, info["nombre"]])
    indice.sort(key=lambda x: (x[1], x[0]))
    with open(os.path.join(carpeta_salida, "indice_paradas.json"), "w", encoding="utf-8") as f:
        json.dump(indice, f, ensure_ascii=False, separators=(",", ":"))

    if modelo_base:
        generar_modelo(modelo_base, [n for _, n in indice], os.path.join(carpeta_salida, "modelo-es-ES.json"))

    calendario, rango = construir_calendario(zf, indice_servicio)
    with open(os.path.join(carpeta_salida, "calendario.json"), "w", encoding="utf-8") as f:
        json.dump(calendario, f, separators=(",", ":"))
    with open(os.path.join(carpeta_salida, "info.json"), "w", encoding="utf-8") as f:
        json.dump({
            "generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "valido_desde": rango[0],
            "valido_hasta": rango[1],
            "paradas": total,
            "fuente": "TITSA - datos.tenerife.es (CC-BY)",
        }, f, ensure_ascii=False, indent=2)

    print(f"OK: {total} paradas, {len(calendario)} días de calendario, validez {rango[0]} a {rango[1]}")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        print(__doc__)
        sys.exit(1)
    main(*sys.argv[1:])
