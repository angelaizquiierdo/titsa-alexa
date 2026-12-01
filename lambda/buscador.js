'use strict';
/**
 * Búsqueda de paradas por nombre en indice_paradas.json ([[numero, nombre], ...]).
 */

const PALABRAS_VACIAS = new Set(['la', 'el', 'los', 'las', 'de', 'del', 'en', 'parada', 'calle', 'c', 'y']);
const MAX_OPCIONES = 5;

const RE_T = /\s*\(\s*T\s*\)\s*$/i;

/** ¿El nombre termina en "(T)"? */
const tieneT = (nombre) => RE_T.test(nombre || '');

/** "La Paz (T)" -> "La Paz con T", para que Alexa lo lea con claridad. */
const nombreHablado = (nombre) => String(nombre || '').replace(RE_T, ' con T');

function normalizar(s) {
  return String(s || '')
    .replace(RE_T, '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const palabras = (s) => normalizar(s).split(' ').filter((p) => p && !PALABRAS_VACIAS.has(p));

/**
 * Devuelve las paradas que mejor coinciden con lo que ha dicho el usuario.
 *  1) nombre idéntico (ignorando "(T)", tildes y mayúsculas)
 *  2) nombres que contienen todas las palabras dichas
 *  3) nombres con más palabras en común (al menos la mitad)
 * Resultado: [{ id, nombre }, ...]
 */
function buscarPorNombre(indice, texto) {
  const q = normalizar(texto);
  if (!q) return [];
  const qPal = palabras(texto);
  const aObj = ([id, nombre]) => ({ id: String(id), nombre });

  const exactas = indice.filter(([, n]) => normalizar(n) === q);
  if (exactas.length) return exactas.map(aObj);

  if (qPal.length) {
    const contienen = indice.filter(([, n]) => {
      const p = new Set(palabras(n));
      return qPal.every((w) => p.has(w));
    });
    if (contienen.length) return contienen.map(aObj);

    let mejor = 0;
    let mejores = [];
    for (const fila of indice) {
      const p = new Set(palabras(fila[1]));
      const comunes = qPal.filter((w) => p.has(w)).length;
      if (comunes > mejor) { mejor = comunes; mejores = [fila]; } else if (comunes === mejor && comunes > 0) mejores.push(fila);
    }
    if (mejor > 0 && mejor / qPal.length >= 0.5) return mejores.map(aObj);
  }
  return [];
}

/** Busca una parada por su número en el índice. */
function buscarPorNumero(indice, numero) {
  const n = String(numero).replace(/^0+(?=\d)/, '');
  const fila = indice.find(([id]) => String(id).replace(/^0+(?=\d)/, '') === n);
  return fila ? { id: String(fila[0]), nombre: fila[1] } : null;
}

/**
 * Interpreta la respuesta a "¿cuál quieres?".
 * respuesta: id del slot OPCION_PARADA ("1".."5", "T", "SIN_T") o un número dicho.
 */
function elegirOpcion(opciones, respuesta) {
  if (respuesta === null || respuesta === undefined) return null;
  const r = String(respuesta).toUpperCase();
  if (r === 'T' || r === 'SIN_T') {
    const quiereT = r === 'T';
    const filtradas = opciones.filter((o) => tieneT(o.nombre) === quiereT);
    return filtradas.length === 1 ? filtradas[0] : null;
  }
  // Puede decir la posición ("la segunda", "2") o el número de la parada ("1501")
  const porId = opciones.find((o) => o.id.replace(/^0+/, '') === r.replace(/^0+/, ''));
  if (porId) return porId;
  const pos = parseInt(r, 10);
  if (pos >= 1 && pos <= opciones.length) return opciones[pos - 1];
  return null;
}

const ORDINALES = ['primera', 'segunda', 'tercera', 'cuarta', 'quinta'];

/** "la primera, La Paz, parada 1500; la segunda, La Paz con T, parada 1501" */
function listarOpciones(opciones) {
  return opciones
    .map((o, i) => `la ${ORDINALES[i]}, ${nombreHablado(o.nombre)}, parada ${o.id}`)
    .join('; ');
}

module.exports = {
  buscarPorNombre, buscarPorNumero, elegirOpcion, listarOpciones, nombreHablado, tieneT, normalizar, MAX_OPCIONES,
};
