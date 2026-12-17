'use strict';
/**
 * Búsqueda de paradas por nombre en indice_paradas.json ([[numero, nombre], ...]).
 */

const PALABRAS_VACIAS = new Set(['la', 'el', 'los', 'las', 'de', 'del', 'en', 'parada', 'calle', 'c', 'y']);
const MAX_OPCIONES = 5;

// Palabras demasiado comunes para que, por sí solas, una parada cuente como "parecida".
// Ej.: "avenida trinidad" no debe devolver todas las avenidas solo por "avenida".
const PALABRAS_GENERICAS = new Set([
  'avenida', 'carretera', 'camino', 'plaza', 'barranco', 'centro', 'urbanizacion', 'rambla', 'paseo',
  'cruce', 'estacion', 'intercambiador', 'colegio', 'instituto', 'ies', 'barrio', 'san', 'santa',
]);

// expresiones regulares para detectar "(T)" al final del nombre de la parada
const RE_T = /\s*\(\s*T\s*\)\s*$/i;

/** ¿El nombre termina en "(T)"? */
const tieneT = (nombre) => RE_T.test(nombre || '');

/** "La Paz (T)" -> "La Paz con T", para que Alexa lo lea con claridad. */
const nombreHablado = (nombre) => String(nombre || '').replace(RE_T, ' con T');

/**
 * Normaliza un texto para compararlo con otros: sin "(T)" final, en minúsculas, sin tildes ni signos.
 *
 * La "ñ" se convierte en "n" A PROPÓSITO: normalize('NFD') la separa en "n" + tilde y la tilde se borra.
 * Se aplica igual a lo que dice el usuario y a los nombres de TITSA, así que "Añaza" y "Anaza" coinciden
 * (Alexa no siempre transcribe la ñ, y TITSA escribe igual "VIÑATIGO" y "VIÑÁTIGO"). Comprobado con las
 * 133 paradas con ñ del GTFS de 12/2026: ninguna se confunde con otra parada distinta.
 * @param {*} s texto (lo dicho por el usuario o un nombre de parada)
 * @returns {string} p. ej. "La Montañeta (T)" -> "la montaneta"
 */
function normalizar(s) {
  return String(s || '')
    .replace(RE_T, '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// "... con T", "... con la te", "... sin te" al final de lo dicho (ya normalizado).
const RE_CON_T = /\s+(con|sin)( la)? (t|te)$/;

/**
 * Separa lo que dice el usuario de su preferencia por la versión "(T)" de la parada.
 *   "Armeñime con T" -> { texto: "armenime", quiereT: true }
 *   "La Paz sin te"  -> { texto: "la paz",   quiereT: false }
 *   "La Te"          -> { texto: "la te",    quiereT: null }  (hay una parada que se llama así)
 */
function intencionT(textoDicho) {
  if (RE_T.test(String(textoDicho || ''))) return { texto: normalizar(textoDicho), quiereT: true };
  const t = normalizar(textoDicho);
  const m = t.match(RE_CON_T);
  if (!m || m.index === 0) return { texto: t, quiereT: null };
  return { texto: t.slice(0, m.index), quiereT: m[1] === 'con' };
}

const palabras = (s) => normalizar(s).split(' ').filter((p) => p && !PALABRAS_VACIAS.has(p));
const esSignificativa = (p) => !PALABRAS_GENERICAS.has(p);

/**
 * Devuelve las paradas que mejor coinciden con lo que ha dicho el usuario.
 *  1) nombre idéntico (ignorando "(T)", tildes y mayúsculas)
 *  2) nombres que contienen todas las palabras dichas
 *  3) nombres con más palabras en común (al menos la mitad y alguna que no sea genérica)
 * Si el usuario dijo "con T" o "sin T", se quedan solo esas (si no queda ninguna, se devuelven todas).
 * Resultado: [{ id, nombre }, ...]
 */
function buscarPorNombre(indice, texto) {
  const { texto: q, quiereT } = intencionT(texto);
  const resultados = buscarSinT(indice, q);
  if (quiereT === null) return resultados;
  const filtrados = resultados.filter((o) => tieneT(o.nombre) === quiereT);
  return filtrados.length ? filtrados : resultados;
}

/** Búsqueda por nombre, sin tener en cuenta "con T" / "sin T". q ya viene normalizado. */
function buscarSinT(indice, q) {
  if (!q) return [];
  const qPal = palabras(q);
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
      const comunes = qPal.filter((w) => p.has(w));
      if (!comunes.some(esSignificativa)) continue; // solo "avenida", "camino"... no basta
      const n = comunes.length;
      if (n > mejor) { mejor = n; mejores = [fila]; } else if (n === mejor) mejores.push(fila);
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
  buscarPorNombre, buscarPorNumero, elegirOpcion, listarOpciones, nombreHablado, tieneT, normalizar, intencionT, MAX_OPCIONES,
};
