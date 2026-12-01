"""Crea un GTFS pequeño con el mismo formato que el de TITSA, para probar sin conexión."""
import sys
import zipfile

ficheros = {
    "agency.txt": "agency_id,agency_name,agency_url,agency_timezone\nTITSA,TITSA,https://titsa.com,Atlantic/Canary\n",
    "stops.txt": "stop_id,stop_code,stop_name,stop_lat,stop_lon\n"
                 "1001,1001,Intercambiador Santa Cruz,28.46,-16.25\n"
                 "1002,1002,Avenida Trinidad,28.48,-16.31\n"
                 "1003,1003,Intercambiador La Laguna,28.49,-16.31\n"
                 "1004,1004,Avenida Trinidad,28.48,-16.31\n"
                 "1500,1500,La Paz,28.47,-16.26\n"
                 "1501,1501,La Paz (T),28.47,-16.26\n"
                 "1600,1600,Hospital Universitario,28.45,-16.29\n",
    "routes.txt": "route_id,agency_id,route_short_name,route_long_name,route_type\n"
                  "R15,TITSA,015,Santa Cruz - La Laguna,3\n"
                  "R14,TITSA,014,Santa Cruz - La Laguna (Rápida),3\n",
    "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                    "LAB,1,1,1,1,1,0,0,20261101,20270131\n"
                    "FIN,0,0,0,0,0,1,1,20261101,20270131\n",
    # 8 de diciembre (martes, festivo): sin servicio laborable, con servicio de fin de semana
    "calendar_dates.txt": "service_id,date,exception_type\nLAB,20261208,2\nFIN,20261208,1\n",
    "trips.txt": "route_id,service_id,trip_id,trip_headsign\n"
                 "R15,LAB,T1,La Laguna\n"
                 "R15,LAB,T2,La Laguna\n"
                 "R14,LAB,T3,\n"
                 "R15,LAB,T4,La Laguna\n"
                 "R15,FIN,T5,La Laguna\n"
                 "R15,LAB,T6,La Laguna\n"
                 "R15,LAB,T7,Santa Cruz\n",
    "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type\n"
                      "T1,11:30:00,11:30:00,1001,1,0\nT1,11:40:00,11:40:00,1002,2,0\nT1,11:50:00,11:50:00,1003,3,0\n"
                      "T2,12:30:00,12:30:00,1001,1,0\nT2,12:40:00,12:40:00,1002,2,0\nT2,12:50:00,12:50:00,1003,3,0\n"
                      "T3,11:45:00,11:45:00,1001,1,0\nT3,11:52:00,11:52:00,1002,2,0\nT3,12:00:00,12:00:00,1003,3,0\n"
                      # viaje nocturno del lunes que pasa a las 00:20 del martes
                      "T4,24:10:00,24:10:00,1001,1,0\nT4,24:20:00,24:20:00,1002,2,0\nT4,24:30:00,24:30:00,1003,3,0\n"
                      "T5,11:42:00,11:42:00,1001,1,0\nT5,11:55:00,11:55:00,1002,2,0\nT5,12:05:00,12:05:00,1003,3,0\n"
                      "T6,11:45:00,11:45:00,1600,1,0\nT6,11:50:00,11:50:00,1500,2,0\nT6,12:00:00,12:00:00,1003,3,0\n"
                      "T7,11:55:00,11:55:00,1501,1,0\nT7,12:00:00,12:00:00,1004,2,0\nT7,12:15:00,12:15:00,1001,3,0\n",
}

with zipfile.ZipFile(sys.argv[1], "w") as z:
    for nombre, contenido in ficheros.items():
        z.writestr(nombre, contenido)
print("GTFS de ejemplo creado en", sys.argv[1])
