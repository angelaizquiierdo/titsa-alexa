"""Pruebas de expandir_abreviaturas() de preprocesado/gtfs_a_json.py. Uso: python3 test/probar_normalizacion.py"""
import os
import sys

sys.dont_write_bytecode = True  # no dejar preprocesado/__pycache__/

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "preprocesado"))
from gtfs_a_json import expandir_abreviaturas as e, nombre_para_slot  # noqa: E402

casos = {
    "INTERCAMBIADOR STA.CRUZ": "INTERCAMBIADOR SANTA CRUZ",
    "I.E.S. ADEJE 2 (T)": "IES ADEJE 2 (T)",
    "VENANCIO N.GLEZ": "VENANCIO N. GONZÁLEZ",
    "NICOLAS GLEZ. SOPRANIS": "NICOLAS GONZÁLEZ SOPRANIS",
    "ASTROFÍSICO FCO SÁNCHEZ": "ASTROFÍSICO FRANCISCO SÁNCHEZ",
    "HOSP. DEL SUR EL MOJÓN": "HOSPITAL DEL SUR EL MOJÓN",
    "URB. BUENAVISTA GREEN GOLF": "URBANIZACIÓN BUENAVISTA GREEN GOLF",
    "HOSPITALITO DR GUIGOU": "HOSPITALITO DOCTOR GUIGOU",
    "ALFREDO HDEZ. CANINO": "ALFREDO HERNÁNDEZ CANINO",
    # Sin cambios: dentro de otras palabras, dudosas o sin abreviaturas
    "COSTA ADEJE": "COSTA ADEJE",
    "ESTACIÓN ICOD": "ESTACIÓN ICOD",
    "EMP. CANDELARIA (T)": "EMP. CANDELARIA (T)",
    "LA TE": "LA TE",
    "  LA   PAZ ": "LA PAZ",
}
for entrada, esperado in casos.items():
    assert e(entrada) == esperado, f"{entrada!r} -> {e(entrada)!r}, se esperaba {esperado!r}"
assert nombre_para_slot(e("INTERCAMBIADOR STA.CRUZ")) == "INTERCAMBIADOR SANTA CRUZ"
assert nombre_para_slot(e("ARMEÑIME (T)")) == "ARMEÑIME"
print("Normalización OK")
