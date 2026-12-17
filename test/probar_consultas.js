'use strict';
// Prueba las consultas A, B, G/H/J e I con los JSON del GTFS de ejemplo.
// Uso: node test/probar_consultas.js <carpeta_con_json>   (salida de preprocesado/gtfs_a_json.py)
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const H = require('../lambda/horarios');
const C = require('../lambda/consultas');

const dir = process.argv[2];
const leer = (p) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8'));
const cal = leer('calendario.json');
const lineas = leer('lineas.json');
const parada = (id) => leer(`paradas/${id}.json`);
// Martes 1 dic 2026, 11:34 en Canarias (servicio laborable)
const ahora = H.ahoraEnCanarias(new Date('2026-12-01T11:34:00Z'));
const ver = (titulo, texto) => { console.log(`\n# ${titulo}\n   ${texto}`); return texto; };

// Utilidades
assert.strictEqual(C.duracion(30), 'menos de un minuto');
assert.strictEqual(C.duracion(60), '1 minuto');
assert.strictEqual(C.duracion(600), '10 minutos');
assert.strictEqual(C.duracion(3900), '1 hora y 5 minutos');
assert.strictEqual(C.duracion(7200), '2 horas');
assert.strictEqual(C.listaY(['a', 'b', 'c']), 'a, b y c');
assert.deepStrictEqual(lineas, { 15: 'Santa Cruz - La Laguna', 14: 'Santa Cruz - La Laguna (Rápida)' });

// A) Líneas de una parada
const l1002 = C.lineasDeHoy(parada('1002'), cal, ahora);
assert.deepStrictEqual(l1002.map((x) => x.linea), ['14', '15']);
let t = ver('A) Líneas en 1002', C.fraseLineas(parada('1002'), l1002));
assert.strictEqual(t, 'Por Avenida Trinidad pasan hoy 2 líneas: la 14 hacia Intercambiador La Laguna y la 15 hacia La Laguna.');
t = ver('A) Línea única en 1600', C.fraseLineas(parada('1600'), C.lineasDeHoy(parada('1600'), cal, ahora)));
assert.strictEqual(t, 'Por Hospital Universitario pasa hoy una línea: la 15, hacia La Laguna.');
t = C.fraseLineas(parada('1003'), C.lineasDeHoy(parada('1003'), cal, ahora));
assert.strictEqual(t, 'Hoy no pasa ninguna línea por Intercambiador La Laguna.');

// B) Horario de una línea (día natural: 0:20 es el nocturno del lunes; el del martes a las 0:20 es de mañana)
const h15 = C.horarioLinea(parada('1002'), cal, ahora, '15');
assert.deepStrictEqual(h15[0].horas.map(H.formatoHora), ['0:20', '11:40', '12:40']);
t = ver('B) Horario de la 15 en 1002', C.fraseHorario(parada('1002'), '15', h15, lineas));
assert.strictEqual(t, 'Línea 15, Santa Cruz - La Laguna, en Avenida Trinidad: hacia La Laguna pasa hoy 3 veces, de 0:20 a 12:40. '
  + 'Las próximas, a las 11:40 y 12:40.');
t = C.fraseHorario(parada('1002'), '14', C.horarioLinea(parada('1002'), cal, ahora, '014'), lineas);
assert.match(t, /pasa hoy una vez, a las 11:52\. La próxima, a las 11:52\.$/);
t = C.fraseHorario(parada('1002'), '99', C.horarioLinea(parada('1002'), cal, ahora, '99'), lineas);
assert.strictEqual(t, 'Línea 99, en Avenida Trinidad: hoy no pasa por esta parada.');
const tarde = H.ahoraEnCanarias(new Date('2026-12-01T13:00:00Z'));
assert.match(C.fraseHorario(parada('1002'), '15', C.horarioLinea(parada('1002'), cal, tarde, '15'), lineas), /Hoy ya no pasa más\.$/);

// G, H, J) Recorrido de la próxima guagua
let [sal] = H.proximasSalidas(parada('1002'), cal, ahora, { linea: '15', maximo: 1 });
t = ver('G/H/J) Próxima 15 en 1002', C.fraseRecorrido(parada('1002'), sal, ahora, '15', lineas));
assert.strictEqual(t, 'La próxima 15 hacia La Laguna pasa por Avenida Trinidad en 6 minutos. Línea 15, Santa Cruz - La Laguna. '
  + 'Salió de Intercambiador Santa Cruz a las 11:30 y tarda unos 10 minutos hasta aquí: esta es su parada 2 de 3. '
  + 'Desde aquí le queda 1 parada y unos 10 minutos hasta el final, en La Laguna, adonde llega a las 11:50. '
  + 'Tiempos estimados según el horario programado.');
[sal] = H.proximasSalidas(parada('1600'), cal, ahora, { maximo: 1 });
t = ver('G/H) Empieza en 1600', C.fraseRecorrido(parada('1600'), sal, ahora, null, lineas));
assert.match(t, /Empieza su recorrido en esta parada\. Desde aquí le quedan 2 paradas y unos 15 minutos/);
assert.match(t, /Sale|Empieza/);
assert.strictEqual(C.fraseRecorrido(parada('1002'), undefined, ahora, '99', lineas),
  'No hay ninguna guagua de la línea 99 programada en Avenida Trinidad en las próximas tres horas.');
// Datos antiguos (solo 4 campos): avisa en vez de fallar
const vieja = { ...parada('1002'), salidas: parada('1002').salidas.map((s) => s.slice(0, 4)) };
[sal] = H.proximasSalidas(vieja, cal, ahora, { maximo: 1 });
assert.match(C.fraseRecorrido(vieja, sal, ahora, null, null), /hay que actualizar los datos de la skill\.$/);

// I) Trayecto entre dos paradas
let op = C.trayectos([parada('1001')], [parada('1003')], cal, ahora);
assert.deepStrictEqual(op.map((o) => [o.linea, H.formatoHora(o.sale), H.formatoHora(o.llega), o.paradas]),
  [['14', '11:45', '12:00', 2], ['15', '12:30', '12:50', 2]]);
t = ver('I) 1001 -> 1003', C.fraseTrayecto('Intercambiador Santa Cruz', 'Intercambiador La Laguna', op, ahora));
assert.strictEqual(t, 'De Intercambiador Santa Cruz, parada 1001, a Intercambiador La Laguna, parada 1003: '
  + 'la mejor opción es la 14 hacia Intercambiador La Laguna, que sale en 11 minutos y llega a las 12:00: unos 15 minutos y 2 paradas. '
  + 'También la 15, que sale a las 12:30 y llega a las 12:50. Tiempos estimados según el horario programado.');
// Mismo nombre a cada lado de la calle: solo sirve la del sentido correcto (1004 -> Santa Cruz)
op = C.trayectos([parada('1002'), parada('1004')], [parada('1001')], cal, ahora);
assert.deepStrictEqual(op.map((o) => [o.origen.id, o.linea, H.formatoHora(o.sale), H.formatoHora(o.llega), o.paradas]),
  [['1004', '15', '12:00', '12:15', 1]]);
// Sentido contrario o sin línea directa
assert.deepStrictEqual(C.trayectos([parada('1003')], [parada('1001')], cal, ahora), []);
assert.deepStrictEqual(C.trayectos([parada('1600')], [parada('1001')], cal, ahora), []);
t = C.fraseTrayecto('Hospital Universitario', 'Intercambiador Santa Cruz', [], ahora);
assert.match(t, /^No encuentro ninguna guagua directa de Hospital Universitario a Intercambiador Santa Cruz/);

console.log('\nConsultas OK');
