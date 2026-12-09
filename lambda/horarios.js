'use strict';
/**
 * Lógica pura (sin Alexa) para calcular las próximas guaguas de una parada.
 * Se puede probar en local con `node test/probar.js`.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { nombreHablado } = require('./buscador');

const ZONA = 'Atlantic/Canary';
const UN_DIA = 86400;

// Carpeta con los datos ya procesados (la genera ./actualizar_datos.sh).
// Se puede cambiar con la variable de entorno DATOS_DIR (útil para las pruebas).
const DATOS_DIR = process.env.DATOS_DIR || path.join(__dirname, 'datos');

// Caché en memoria: la Lambda se reutiliza entre peticiones cercanas.
// Los datos no cambian hasta el siguiente despliegue, así que no caducan.
const cache = new Map();
const GRUPOS_EN_CACHE = 4;
const gruposCache = new Map();

/** Lee un JSON de DATOS_DIR. Devuelve null si no existe. */
function leerJSON(ruta) {
  if (cache.has(ruta)) return cache.get(ruta);
  let v = null;
  try {
    v = JSON.parse(fs.readFileSync(path.join(DATOS_DIR, ruta), 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  cache.set(ruta, v);
  return v;
}

/**
 * Grupo al que pertenece una parada. Debe coincidir con grupo_de() en preprocesado/empaquetar.py.
 */
function grupoDe(id, grupos) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.codePointAt(0)) % 1000003;
  return h % grupos;
}

/** Lee un grupo de paradas: texto base64 de un JSON comprimido con gzip. */
function leerGrupo(n) {
  if (gruposCache.has(n)) return gruposCache.get(n);
  let grupo = {};
  try {
    const texto = fs.readFileSync(path.join(DATOS_DIR, 'paradas', `${n}.b64`), 'utf8');
    grupo = JSON.parse(zlib.gunzipSync(Buffer.from(texto, 'base64')).toString('utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (gruposCache.size >= GRUPOS_EN_CACHE) gruposCache.delete(gruposCache.keys().next().value);
  gruposCache.set(n, grupo);
  return grupo;
}

async function obtenerInfo() { return leerJSON('info.json'); }
async function obtenerCalendario() { return leerJSON('calendario.json'); }
async function obtenerIndice() { return leerJSON('indice_paradas.json'); }
/** {"15": "SANTA CRUZ - LA LAGUNA DIRECTA", ...} o null si los datos son antiguos. */
async function obtenerLineas() { return leerJSON('lineas.json'); }

async function obtenerParada(id) {
  const info = leerJSON('info.json');
  if (!info || !info.grupos) return null;
  const clave = String(id).trim();
  const grupo = leerGrupo(grupoDe(clave, info.grupos));
  return Object.prototype.hasOwnProperty.call(grupo, clave) ? grupo[clave] : null;
}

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

  for (const datos of parada.salidas) {
    const [seg, lin, destino, svc] = datos;
    if (lineaBuscada && normalizarLinea(lin) !== lineaBuscada) continue;
    // Un mismo viaje puede contar como "de hoy" y como "de ayer pasada la medianoche"
    const candidatos = [];
    if (activosHoy.has(svc)) candidatos.push(seg);
    if (activosAyer.has(svc)) candidatos.push(seg - UN_DIA);
    for (const t of candidatos) {
      // "datos" lleva el resto de campos (viaje, posición, origen...) para consultas.js
      if (t >= ahora.segundos && t <= limite) resultado.push({ segundos: t, linea: lin, destino, datos });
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

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2027-05-30" -> "30 de mayo de 2027" */
function fechaHablada(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

/** Días que van de la fecha "YYYYMMDD" a la fecha "YYYY-MM-DD" (negativo si ya pasó). */
function diasHasta(hoy, iso) {
  const desde = Date.UTC(+hoy.slice(0, 4), +hoy.slice(4, 6) - 1, +hoy.slice(6, 8));
  const [a, m, d] = String(iso).split('-').map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - desde) / (UN_DIA * 1000));
}

/**
 * Comprueba si los datos sirven para hoy, usando info.json.
 * Devuelve null si todo está bien, o { bloquea, texto }:
 *   bloquea = true  -> no hay horarios válidos para hoy; Alexa debe decir el texto en vez de "no hay guaguas".
 *   bloquea = false -> los horarios valen, pero caducan pronto; el texto se añade al final como aviso.
 */
function avisoCaducidad(info, ahora, diasAviso = 14) {
  if (!info || !info.valido_desde || !info.valido_hasta) {
    return { bloquea: true, texto: 'No tengo horarios cargados. Hay que actualizar los datos de la skill.' };
  }
  const restantes = diasHasta(ahora.hoy, info.valido_hasta);
  if (restantes < 0) {
    return {
      bloquea: true,
      texto: `Los horarios que tengo caducaron el ${fechaHablada(info.valido_hasta)}. Hay que actualizar los datos de la skill.`,
    };
  }
  if (diasHasta(ahora.hoy, info.valido_desde) > 0) {
    return {
      bloquea: true,
      texto: `Los horarios que tengo empiezan el ${fechaHablada(info.valido_desde)}. Todavía no hay horarios para hoy.`,
    };
  }
  if (restantes <= diasAviso) {
    return { bloquea: false, texto: `Aviso: los horarios caducan el ${fechaHablada(info.valido_hasta)}.` };
  }
  return null;
}

module.exports = {
  obtenerParada, obtenerCalendario, obtenerIndice, obtenerInfo, obtenerLineas, avisoCaducidad, fechaHablada, grupoDe,
  escaparSSML, ahoraEnCanarias, proximasSalidas, frase, normalizarLinea, formatoHora, cuandoSale, UN_DIA,
};
