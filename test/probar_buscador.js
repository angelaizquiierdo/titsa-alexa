'use strict';
// Pruebas de la normalización y la búsqueda de paradas por nombre (casos reales de TITSA).
// Uso: node test/probar_buscador.js
const path = require('path');
const assert = require('assert');
const B = require(path.join(__dirname, '..', 'lambda', 'buscador'));

// Nombres tal como quedan tras gtfs_a_json.py (abreviaturas ya expandidas)
const indice = [
  ['2418', 'INTERCAMBIADOR SANTA CRUZ'], ['9181', 'INTERCAMBIADOR SANTA CRUZ'],
  ['7352', 'AVENIDA SANTA CRUZ'], ['9167', 'AVENIDA DE ANAGA'], ['9410', 'AVENIDA DE MADRID'],
  ['1500', 'LA PAZ'], ['1501', 'LA PAZ (T)'],
  ['4595', 'LA MONTAÑETA'], ['4811', 'LA MONTAÑETA (T)'],
  ['3001', 'ARMEÑIME (T)'], ['1770', 'AÑAZA'],
  ['2184', 'VIÑATIGO'], ['8445', 'VIÑÁTIGO'],
  ['5555', 'LA TE'], ['6001', 'IES LOS OLIVOS'],
];
const ids = (texto) => B.buscarPorNombre(indice, texto).map((o) => o.id);

// E) ñ = n, a propósito, en los dos sentidos
assert.strictEqual(B.normalizar('La Montañeta (T)'), 'la montaneta');
assert.deepStrictEqual(ids('Añaza'), ['1770']);
assert.deepStrictEqual(ids('anaza'), ['1770']);
assert.deepStrictEqual(ids('Viñátigo'), ['2184', '8445']); // TITSA lo escribe de dos formas

// D) "con T" / "sin T"
assert.deepStrictEqual(B.intencionT('Armeñime con T'), { texto: 'armenime', quiereT: true });
assert.deepStrictEqual(B.intencionT('la paz sin te'), { texto: 'la paz', quiereT: false });
assert.deepStrictEqual(B.intencionT('La Paz con la té'), { texto: 'la paz', quiereT: true });
assert.deepStrictEqual(B.intencionT('LA PAZ (T)'), { texto: 'la paz', quiereT: true });
assert.deepStrictEqual(B.intencionT('La Te'), { texto: 'la te', quiereT: null });
assert.deepStrictEqual(ids('Armeñime con T'), ['3001']);
assert.deepStrictEqual(ids('La Paz con T'), ['1501']);
assert.deepStrictEqual(ids('La Paz sin te'), ['1500']);
assert.deepStrictEqual(ids('La Paz'), ['1500', '1501']);
assert.deepStrictEqual(ids('la montañeta con te'), ['4811']);
assert.deepStrictEqual(ids('Añaza con T'), ['1770']); // no hay versión con T: se devuelve la que hay
assert.deepStrictEqual(ids('La Te'), ['5555']);

// C) abreviaturas ya expandidas en los datos
assert.deepStrictEqual(ids('Intercambiador de Santa Cruz'), ['2418', '9181']);
assert.deepStrictEqual(ids('IES Los Olivos'), ['6001']);

// F) una palabra genérica sola no basta
assert.deepStrictEqual(ids('avenida trinidad'), []);
assert.deepStrictEqual(ids('avenida de anaga'), ['9167']);
assert.deepStrictEqual(ids('anaga'), ['9167']);

console.log('Buscador OK');
