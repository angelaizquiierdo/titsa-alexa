'use strict';
/**
 * Lógica pura (sin Alexa) para calcular las próximas guaguas de una parada.
 * Se puede probar en local con `node test/probar.js`.
 */
const https = require('https');
const { nombreHablado } = require('./buscador');

const ZONA = 'Atlantic/Canary';
const UN_DIA = 86400;

// URL base donde GitHub Pages publica los JSON (sin barra final).
// Se cambia en la variable de entorno DATOS_URL o editando esta línea.
const DATOS_URL = process.env.DATOS_URL || 'https://TU_USUARIO.github.io/titsa-alexa';

// Caché en memoria: la Lambda se reutiliza entre peticiones cercanas.
const cache = new Map();
const CACHE_MS = 6 * 3600 * 1000;

function descargarJSON(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 4000 }, (res) => {
      if (res.statusCode === 404) { res.resume(); return resolve(null); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode} en ${url}`)); }
      let cuerpo = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { cuerpo += c; });
      res.on('end', () => { try { resolve(JSON.parse(cuerpo)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('Tiempo de espera agotado')));
    req.on('error', reject);
  });
}

async function obtener(ruta) {
  const guardado = cache.get(ruta);
  if (guardado && Date.now() - guardado.t < CACHE_MS) return guardado.v;
  const v = await descargarJSON(`${DATOS_URL}/${ruta}`);
  cache.set(ruta, { t: Date.now(), v });
  return v;
}

const obtenerParada = (id) => obtener(`paradas/${encodeURIComponent(String(id))}.json`);
const obtenerCalendario = () => obtener('calendario.json');
const obtenerIndice = () => obtener('indice_paradas.json');

/** Fecha y hora actuales en Canarias, sea cual sea la zona del servidor. */
function ahoraEnCanarias(fecha = new Date()) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(fecha).map((p) => [p.type, p.value]),
  );
  const hoy = `${partes.year}${partes.month}${partes.day}`;
  // Fecha de ayer: se resta un día en UTC a mediodía para evitar líos de horario de verano
  const d = new Date(Date.UTC(+partes.year, +partes.month - 1, +partes.day, 12));
  d.setUTCDate(d.getUTCDate() - 1);
  const ayer = d.toISOString().slice(0, 10).replace(/-/g, '');
  const segundos = (+partes.hour) * 3600 + (+partes.minute) * 60 + (+partes.second);
  return { hoy, ayer, segundos };
}

/** Normaliza el número de línea: "015" -> "15", "Línea 15" -> "15". */
function normalizarLinea(l) {
  if (l === undefined || l === null) return null;
  const s = String(l).replace(/^\D+/, '').replace(/^0+(?=\d)/, '').trim().toUpperCase();
  return s || null;
}

/**
 * Devuelve las próximas salidas desde "ahora".
 * Tiene en cuenta los viajes del día anterior con horas >= 24:00 (pasada la medianoche).
 */
function proximasSalidas(parada, calendario, ahora, { linea = null, maximo = 4, ventanaMin = 180 } = {}) {
  const activosHoy = new Set(calendario[ahora.hoy] || []);
  const activosAyer = new Set(calendario[ahora.ayer] || []);
  const lineaBuscada = normalizarLinea(linea);
  const limite = ahora.segundos + ventanaMin * 60;
  const resultado = [];

  for (const [seg, lin, destino, svc] of parada.salidas) {
    if (lineaBuscada && normalizarLinea(lin) !== lineaBuscada) continue;
    // Un mismo viaje puede contar como "de hoy" y como "de ayer pasada la medianoche"
    const candidatos = [];
    if (activosHoy.has(svc)) candidatos.push(seg);
    if (activosAyer.has(svc)) candidatos.push(seg - UN_DIA);
    for (const t of candidatos) {
      if (t >= ahora.segundos && t <= limite) resultado.push({ segundos: t, linea: lin, destino });
    }
  }
  resultado.sort((a, b) => a.segundos - b.segundos);
  return resultado.slice(0, maximo);
}

function escaparSSML(s) {
  return String(s).replace(/&/g, ' y ').replace(/</g, '').replace(/>/g, '');
}

function formatoHora(seg) {
  const s = ((seg % UN_DIA) + UN_DIA) % UN_DIA;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

function cuandoSale(t, ahoraSeg) {
  const min = Math.round((t - ahoraSeg) / 60);
  if (min <= 0) return 'ahora mismo';
  if (min === 1) return 'en 1 minuto';
  if (min < 60) return `en ${min} minutos`;
  return `a las ${formatoHora(t)}`;
}

/** Construye la frase que dirá Alexa. */
function frase(parada, salidas, ahora, linea) {
  const nombre = escaparSSML(nombreHablado(parada.nombre) || `parada ${parada.id}`);
  const filtro = linea ? ` de la línea ${normalizarLinea(linea)}` : '';
  if (salidas.length === 0) {
    return `No hay guaguas${filtro} programadas en ${nombre} en las próximas tres horas.`;
  }
  const trozos = salidas.map((s, i) => {
    const inicio = i === 0 ? 'la' : 'luego la';
    return `${inicio} ${escaparSSML(normalizarLinea(s.linea) || s.linea)} hacia ${escaparSSML(nombreHablado(s.destino))}, ${cuandoSale(s.segundos, ahora.segundos)}`;
  });
  const cabecera = linea ? `Línea ${normalizarLinea(linea)} en ${nombre}` : `En ${nombre}`;
  return `${cabecera}: ${trozos.join('; ')}. Según el horario programado.`;
}

module.exports = {
  obtenerParada, obtenerCalendario, obtenerIndice, escaparSSML, ahoraEnCanarias, proximasSalidas, frase, normalizarLinea, formatoHora,
};
