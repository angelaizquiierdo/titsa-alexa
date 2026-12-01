'use strict';
// Prueba la lógica con los JSON generados a partir del GTFS de ejemplo.
// Uso: node test/probar.js <carpeta_con_json>
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const H = require('../lambda/horarios');

const dir = process.argv[2];
const leer = (p) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8'));
const cal = leer('calendario.json');
const p1002 = leer('paradas/1002.json');

function caso(titulo, fechaISO, opciones) {
  const ahora = H.ahoraEnCanarias(new Date(fechaISO));
  const s = H.proximasSalidas(p1002, cal, ahora, opciones);
  console.log(`\n# ${titulo}  (${ahora.hoy} ${H.formatoHora(ahora.segundos)})`);
  console.log('  ', H.frase(p1002, s, ahora, opciones && opciones.linea));
  return s;
}

// Martes 1 dic 2026, 11:34 hora canaria (= 11:34 UTC en invierno)
let s = caso('Martes laborable', '2026-12-01T11:34:00Z');
assert.deepStrictEqual(s.map((x) => x.linea), ['015', '014', '015']);
assert.strictEqual(s[1].destino, 'Intercambiador La Laguna'); // sin headsign -> última parada

s = caso('Solo línea 14', '2026-12-01T11:34:00Z', { linea: '14' });
assert.deepStrictEqual(s.map((x) => x.linea), ['014']);

s = caso('Sábado', '2026-12-05T11:34:00Z');
assert.deepStrictEqual(s.map((x) => x.linea), ['015']);
assert.strictEqual(s[0].segundos, 11 * 3600 + 55 * 60);

s = caso('Festivo 8 dic (martes)', '2026-12-08T11:34:00Z');
assert.strictEqual(s.length, 1);

s = caso('Pasada la medianoche (martes 00:05, viaje del lunes)', '2026-12-01T00:05:00Z');
assert.strictEqual(s.length, 1);
assert.strictEqual(H.formatoHora(s[0].segundos), '0:20');

// La parada final de un viaje no debe anunciar ese viaje
// (1003 es final de todos los viajes, así que no se genera fichero)
assert.ok(!fs.existsSync(path.join(dir, 'paradas/1003.json')));

// Horario de verano: 1 de julio 10:00 UTC = 11:00 en Canarias
assert.strictEqual(H.ahoraEnCanarias(new Date('2026-07-01T10:00:00Z')).segundos, 11 * 3600);

console.log('\nTodas las pruebas OK');
