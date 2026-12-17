'use strict';
/**
 * Consultas detalladas (lógica pura, sin Alexa):
 *   A) líneas que pasan hoy por una parada            -> lineasDeHoy / fraseLineas
 *   B) horario de hoy de una línea en una parada       -> horarioLinea / fraseHorario
 *   G, H, J) recorrido de la próxima guagua: de dónde sale, en qué posición está la parada,
 *      cuánto tarda desde el inicio y hasta el final, y nombre completo de la línea -> fraseRecorrido
 *   I) tiempo de una parada a otra en guagua directa   -> trayectos / fraseTrayecto
 *
 * Los tiempos entre paradas son los del horario programado de TITSA (estimados), no en tiempo real.
 */
const {
  normalizarLinea, formatoHora, escaparSSML, cuandoSale, UN_DIA,
} = require('./horarios');
const { nombreHablado } = require('./buscador');

// Posición de cada campo en una salida (ver preprocesado/gtfs_a_json.py)
const SEG = 0;
const LINEA = 1;
const DESTINO = 2;
const SERVICIO = 3;
const VIAJE = 4;
const POSICION = 5;
const TOTAL = 6;
const DESDE_INICIO = 7;
const HASTA_FIN = 8;
const ORIGEN = 9;
const CAMPOS_COMPLETOS = 10; // los datos generados antes de 12/2026 solo tenían 4 campos

const PROGRAMADO = 'Tiempos estimados según el horario programado.';

// ---------- utilidades de texto ----------

const hablado = (nombre) => escaparSSML(nombreHablado(nombre));
const nombreParada = (parada) => hablado(parada.nombre) || `parada ${parada.id}`;

/** ["a", "b", "c"] -> "a, b y c" */
function listaY(elementos) {
  if (elementos.length <= 1) return elementos[0] || '';
  return `${elementos.slice(0, -1).join(', ')} y ${elementos[elementos.length - 1]}`;
}

/** 90 -> "2 minutos"; 3900 -> "1 hora y 5 minutos" */
function duracion(segundos) {
  if (segundos < 60) return 'menos de un minuto';
  const min = Math.round(segundos / 60);
  if (min < 60) return min === 1 ? '1 minuto' : `${min} minutos`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  const horas = h === 1 ? '1 hora' : `${h} horas`;
  if (!resto) return horas;
  return `${horas} y ${resto === 1 ? '1 minuto' : `${resto} minutos`}`;
}

const paradas = (n) => (n === 1 ? '1 parada' : `${n} paradas`);

/** Orden de líneas: 14, 15, 102, 110... (numérico, y luego alfabético). */
function ordenLineas(a, b) {
  const na = parseInt(a, 10);
  const nb = parseInt(b, 10);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b));
}

/** "Línea 15, SANTA CRUZ - LA LAGUNA DIRECTA" o "Línea 15" si no se conoce el nombre. */
function cabeceraLinea(linea, nombresLineas) {
  const l = normalizarLinea(linea) || linea;
  const largo = nombresLineas && nombresLineas[l];
  return largo ? `Línea ${l}, ${escaparSSML(largo)}` : `Línea ${l}`;
}

// ---------- recorrido del día ----------

/**
 * Salidas a partir de hoy, con su hora contada desde las 0:00 de hoy (t):
 * las de los servicios de hoy y las de ayer que pasan después de medianoche.
 * Con diaNatural, solo las de hoy entre las 0:00 y las 23:59 (sin las de pasada la medianoche,
 * que ya son de mañana).
 */
function* salidasDelDia(parada, calendario, ahora, { diaNatural = false } = {}) {
  const hoy = new Set(calendario[ahora.hoy] || []);
  const ayer = new Set(calendario[ahora.ayer] || []);
  for (const s of parada.salidas || []) {
    if (hoy.has(s[SERVICIO]) && !(diaNatural && s[SEG] >= UN_DIA)) yield { t: s[SEG], s, desfase: 0 };
    if (ayer.has(s[SERVICIO]) && s[SEG] >= UN_DIA) yield { t: s[SEG] - UN_DIA, s, desfase: UN_DIA };
  }
}

// ---------- A) líneas de una parada ----------

/** [{ linea: "14", destinos: ["LA LAGUNA", ...] }, ...] con las líneas que pasan hoy. */
function lineasDeHoy(parada, calendario, ahora) {
  const lineas = new Map();
  for (const { s } of salidasDelDia(parada, calendario, ahora, { diaNatural: true })) {
    const l = normalizarLinea(s[LINEA]) || s[LINEA];
    if (!lineas.has(l)) lineas.set(l, new Set());
    lineas.get(l).add(s[DESTINO]);
  }
  return [...lineas.keys()].sort(ordenLineas).map((l) => ({ linea: l, destinos: [...lineas.get(l)] }));
}

function fraseLineas(parada, lineas) {
  const nombre = nombreParada(parada);
  if (!lineas.length) return `Hoy no pasa ninguna línea por ${nombre}.`;
  if (lineas.length === 1) {
    const [{ linea, destinos }] = lineas;
    return `Por ${nombre} pasa hoy una línea: la ${linea}, hacia ${listaY(destinos.map(hablado))}.`;
  }
  // Con pocas líneas se dice también hacia dónde van; con muchas, solo los números.
  const partes = lineas.length <= 5
    ? lineas.map(({ linea, destinos }) => `la ${linea} hacia ${listaY(destinos.slice(0, 2).map(hablado))}`)
    : lineas.map(({ linea }) => `la ${linea}`);
  return `Por ${nombre} pasan hoy ${lineas.length} líneas: ${listaY(partes)}.`;
}

// ---------- B) horario de una línea ----------

/**
 * Horario de hoy de una línea en una parada, agrupado por destino:
 * [{ destino, horas: [segundos...], proximas: [segundos...] }, ...]
 */
function horarioLinea(parada, calendario, ahora, linea, maxProximas = 3) {
  const buscada = normalizarLinea(linea);
  const porDestino = new Map();
  for (const { t, s } of salidasDelDia(parada, calendario, ahora, { diaNatural: true })) {
    if (normalizarLinea(s[LINEA]) !== buscada) continue;
    if (!porDestino.has(s[DESTINO])) porDestino.set(s[DESTINO], []);
    porDestino.get(s[DESTINO]).push(t);
  }
  return [...porDestino]
    .map(([destino, horas]) => {
      horas.sort((a, b) => a - b);
      return { destino, horas, proximas: horas.filter((t) => t >= ahora.segundos).slice(0, maxProximas) };
    })
    .sort((a, b) => b.horas.length - a.horas.length);
}

function fraseHorario(parada, linea, grupos, nombresLineas) {
  const cabecera = `${cabeceraLinea(linea, nombresLineas)}, en ${nombreParada(parada)}`;
  if (!grupos.length) return `${cabecera}: hoy no pasa por esta parada.`;
  const partes = grupos.map(({ destino, horas, proximas }) => {
    const veces = horas.length === 1
      ? `una vez, a las ${formatoHora(horas[0])}`
      : `${horas.length} veces, de ${formatoHora(horas[0])} a ${formatoHora(horas[horas.length - 1])}`;
    let siguientes = 'Hoy ya no pasa más.';
    if (proximas.length === 1) siguientes = `La próxima, a las ${formatoHora(proximas[0])}.`;
    if (proximas.length > 1) siguientes = `Las próximas, a las ${listaY(proximas.map(formatoHora))}.`;
    return `hacia ${hablado(destino)} pasa hoy ${veces}. ${siguientes}`;
  });
  return `${cabecera}: ${partes.join(' Y ')}`;
}

// ---------- G, H, J) recorrido de la próxima guagua ----------

/**
 * salida: un elemento de horarios.proximasSalidas() (con "datos"), o undefined si no hay ninguna.
 */
function fraseRecorrido(parada, salida, ahora, linea, nombresLineas) {
  const nombre = nombreParada(parada);
  if (!salida) {
    const cual = linea ? `ninguna guagua de la línea ${normalizarLinea(linea)}` : 'ninguna guagua';
    return `No hay ${cual} programada en ${nombre} en las próximas tres horas.`;
  }
  const d = salida.datos || [];
  const l = normalizarLinea(salida.linea) || salida.linea;
  const destino = hablado(salida.destino);
  const cabecera = cabeceraLinea(salida.linea, nombresLineas);
  const pasa = `La próxima ${l} hacia ${destino} pasa por ${nombre} ${cuandoSale(salida.segundos, ahora.segundos)}. ${cabecera}.`;
  if (d.length < CAMPOS_COMPLETOS) {
    return `${pasa} No tengo los detalles del recorrido: hay que actualizar los datos de la skill.`;
  }
  const inicio = salida.segundos - d[DESDE_INICIO];
  const fin = salida.segundos + d[HASTA_FIN];
  const quedan = d[TOTAL] - d[POSICION];

  const desde = d[POSICION] === 1
    ? 'Empieza su recorrido en esta parada.'
    : `${inicio < ahora.segundos ? 'Salió' : 'Sale'} de ${hablado(d[ORIGEN])} a las ${formatoHora(inicio)}`
      + ` y tarda unos ${duracion(d[DESDE_INICIO])} hasta aquí: esta es su parada ${d[POSICION]} de ${d[TOTAL]}.`;
  const hasta = quedan <= 0
    ? ''
    : ` Desde aquí le ${quedan === 1 ? 'queda' : 'quedan'} ${paradas(quedan)} y unos ${duracion(d[HASTA_FIN])}`
      + ` hasta el final, en ${destino}, adonde llega a las ${formatoHora(fin)}.`;
  return `${pasa} ${desde}${hasta} ${PROGRAMADO}`;
}

// ---------- I) de una parada a otra ----------

/** viaje -> { seg, pos } con todas las pasadas de una parada (salidas y llegadas). */
function pasadasPorViaje(parada) {
  const m = new Map();
  for (const s of parada.salidas || []) {
    if (s.length >= CAMPOS_COMPLETOS) m.set(s[VIAJE], { seg: s[SEG], pos: s[POSICION] });
  }
  for (const [seg, viaje, pos] of parada.llegadas || []) m.set(viaje, { seg, pos });
  return m;
}

/**
 * Guaguas directas que salen de alguna de las paradas de origen y llegan después a alguna de destino.
 * origenes / destinos: documentos de parada (puede haber varias con el mismo nombre, una a cada lado).
 * Devuelve [{ origen, destino, linea, hacia, sale, llega, paradas }] ordenado por hora de llegada.
 */
function trayectos(origenes, destinos, calendario, ahora, { maximo = 3, ventanaMin = 180 } = {}) {
  const limite = ahora.segundos + ventanaMin * 60;
  const mapas = destinos.map((d) => ({ d, m: pasadasPorViaje(d) }));
  const vistos = new Set();
  const opciones = [];
  for (const o of origenes) {
    for (const { t, s, desfase } of salidasDelDia(o, calendario, ahora)) {
      if (t < ahora.segundos || t > limite || s.length < CAMPOS_COMPLETOS) continue;
      for (const { d, m } of mapas) {
        if (d.id === o.id) continue;
        const p = m.get(s[VIAJE]);
        if (!p || p.pos <= s[POSICION]) continue; // ese viaje no pasa por el destino, o pasa antes
        const clave = `${s[VIAJE]}-${desfase}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        opciones.push({
          origen: o, destino: d, linea: normalizarLinea(s[LINEA]) || s[LINEA], hacia: s[DESTINO],
          sale: t, llega: p.seg - desfase, paradas: p.pos - s[POSICION],
        });
      }
    }
  }
  opciones.sort((a, b) => a.llega - b.llega || b.sale - a.sale);
  return opciones.slice(0, maximo);
}

function fraseTrayecto(textoOrigen, textoDestino, opciones, ahora) {
  const de = escaparSSML(textoOrigen);
  const a = escaparSSML(textoDestino);
  if (!opciones.length) {
    return `No encuentro ninguna guagua directa de ${de} a ${a} en las próximas tres horas.`
      + ' Puede que haga falta hacer transbordo, o que hoy no haya servicio a esta hora.';
  }
  const [mejor, ...otras] = opciones;
  const paradaO = `${nombreParada(mejor.origen)}, parada ${mejor.origen.id}`;
  const paradaD = `${nombreParada(mejor.destino)}, parada ${mejor.destino.id}`;
  let texto = `De ${paradaO}, a ${paradaD}: la mejor opción es la ${mejor.linea} hacia ${hablado(mejor.hacia)},`
    + ` que sale ${cuandoSale(mejor.sale, ahora.segundos)} y llega a las ${formatoHora(mejor.llega)}:`
    + ` unos ${duracion(mejor.llega - mejor.sale)} y ${paradas(mejor.paradas)}.`;
  if (otras.length) {
    const resto = otras.map((o) => `la ${o.linea}, que sale a las ${formatoHora(o.sale)} y llega a las ${formatoHora(o.llega)}`);
    // Con varias alternativas se separan con ";" para que no se mezclen los "y"
    texto += resto.length === 1 ? ` También ${resto[0]}.` : ` También: ${resto.slice(0, -1).join('; ')}; y ${resto[resto.length - 1]}.`;
  }
  return `${texto} ${PROGRAMADO}`;
}

module.exports = {
  lineasDeHoy, fraseLineas, horarioLinea, fraseHorario, fraseRecorrido, trayectos, fraseTrayecto, duracion, listaY,
};
