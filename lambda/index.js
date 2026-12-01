'use strict';
const Alexa = require('ask-sdk-core');
const { S3PersistenceAdapter } = require('ask-sdk-s3-persistence-adapter');
const H = require('./horarios');
const B = require('./buscador');

/*
 * Estados de la conversación (se guardan en la sesión):
 *   esperando  -> Alexa ha pedido una parada (número o nombre)
 *   confirmar  -> Alexa ha preguntado "¿Es la parada X? Sí o no"
 *   elegir     -> Alexa ha leído varias paradas parecidas (p. ej. con y sin "(T)") y pregunta cuál
 * "accion" indica qué hacer al final: 'consultar' horarios o 'guardar' como favorita.
 */

const PIDE_PARADA = 'Dime el número o el nombre de la parada.';
const REINTENTAR = `Vuelve a intentarlo. ${PIDE_PARADA}`;

// ---------- utilidades de slots ----------

function slotCrudo(h, nombre) {
  const v = Alexa.getSlotValue(h.requestEnvelope, nombre);
  return v && v !== '?' ? v : null;
}

/** Valor normalizado por Alexa (entity resolution) o, si no hay, lo que se dijo. */
function slotResuelto(h, nombre, usarId = false) {
  const s = Alexa.getSlot(h.requestEnvelope, nombre);
  if (!s || !s.value) return null;
  const auth = s.resolutions && s.resolutions.resolutionsPerAuthority;
  if (auth && auth[0] && auth[0].status.code === 'ER_SUCCESS_MATCH') {
    const v = auth[0].values[0].value;
    return usarId ? v.id : v.name;
  }
  return s.value;
}

/** Traduce lo dicho ("la segunda", "la de la te", "dos") al id de opción. */
function textoAOpcion(texto) {
  if (!texto) return null;
  const t = B.normalizar(texto);
  if (/(^| )(sin|no tiene)( la)? te?( |$)/.test(t)) return 'SIN_T';
  if (/(^| )te?$/.test(t) || / con( la)? te?( |$)/.test(t) || /^con( la)? te?$/.test(t)) return 'T';
  const tabla = { primera: 1, primero: 1, uno: 1, segunda: 2, segundo: 2, dos: 2, tercera: 3, tercero: 3, tres: 3, cuarta: 4, cuarto: 4, cuatro: 4, quinta: 5, quinto: 5, cinco: 5 };
  for (const p of t.split(' ')) if (tabla[p]) return String(tabla[p]);
  return null;
}

// ---------- sesión ----------

const sesion = (h) => h.attributesManager.getSessionAttributes();
const fijarSesion = (h, datos) => h.attributesManager.setSessionAttributes(datos);

function preguntar(h, texto, repregunta) {
  return h.responseBuilder.speak(texto).reprompt(repregunta || texto).getResponse();
}

// ---------- favoritos ----------

async function paradaFavorita(h) {
  try {
    const attrs = await h.attributesManager.getPersistentAttributes();
    return attrs.parada || null;
  } catch (e) {
    console.log('Sin persistencia:', e.message);
    return null;
  }
}

// ---------- acciones finales ----------

async function responderProximas(h, paradaId, linea) {
  const [parada, calendario] = await Promise.all([H.obtenerParada(paradaId), H.obtenerCalendario()]);
  if (!parada) {
    fijarSesion(h, { estado: 'esperando', accion: 'consultar', linea });
    return preguntar(h, `No encuentro horarios para la parada ${paradaId}. ${REINTENTAR}`, PIDE_PARADA);
  }
  const ahora = H.ahoraEnCanarias();
  const salidas = H.proximasSalidas(parada, calendario || {}, ahora, { linea });
  const texto = H.frase(parada, salidas, ahora, linea);
  return h.responseBuilder.speak(texto)
    .withSimpleCard(`Parada ${paradaId}`, texto)
    .withShouldEndSession(true)
    .getResponse();
}

async function ejecutar(h, parada, accion, linea) {
  fijarSesion(h, {});
  if (accion === 'guardar') {
    h.attributesManager.setPersistentAttributes({ parada: parada.id });
    await h.attributesManager.savePersistentAttributes();
    return h.responseBuilder
      .speak(`Listo, he guardado la parada ${parada.id}, ${H.escaparSSML(B.nombreHablado(parada.nombre))}. `
        + 'A partir de ahora basta con decir: Alexa, abre horario de guaguas.')
      .withShouldEndSession(true)
      .getResponse();
  }
  return responderProximas(h, parada.id, linea);
}

// ---------- búsqueda y confirmación ----------

function pedirConfirmacion(h, parada, accion, linea) {
  fijarSesion(h, { estado: 'confirmar', parada, accion, linea });
  const nombre = H.escaparSSML(B.nombreHablado(parada.nombre));
  return preguntar(h, `¿Es la parada ${parada.id}, ${nombre}? Sí o no.`, `¿Es la parada ${parada.id}, ${nombre}? Di sí o no.`);
}

function pedirEleccion(h, opciones, accion, linea) {
  fijarSesion(h, { estado: 'elegir', opciones, accion, linea });
  const lista = H.escaparSSML(B.listarOpciones(opciones));
  return preguntar(h,
    `He encontrado ${opciones.length} paradas: ${lista}. ¿Cuál quieres?`,
    `¿Cuál quieres? ${lista}.`);
}

function noEncontrada(h, texto, accion, linea) {
  fijarSesion(h, { estado: 'esperando', accion, linea });
  return preguntar(h, `No encuentro ninguna parada ${texto}. ${REINTENTAR}`, PIDE_PARADA);
}

async function iniciarBusqueda(h, { numero, nombre, accion, linea }) {
  const indice = (await H.obtenerIndice()) || [];

  if (numero) {
    let parada = B.buscarPorNumero(indice, numero);
    if (!parada) {
      const datos = await H.obtenerParada(numero); // por si el número es el stop_id interno
      if (datos) parada = { id: String(numero), nombre: datos.nombre };
    }
    if (!parada) return noEncontrada(h, `con el número ${numero}`, accion, linea);
    return pedirConfirmacion(h, parada, accion, linea);
  }

  const resultados = B.buscarPorNombre(indice, nombre);
  const dicho = H.escaparSSML(nombre);
  if (resultados.length === 0) return noEncontrada(h, `que se llame ${dicho}`, accion, linea);
  if (resultados.length === 1) return pedirConfirmacion(h, resultados[0], accion, linea);
  if (resultados.length <= B.MAX_OPCIONES) return pedirEleccion(h, resultados, accion, linea);

  fijarSesion(h, { estado: 'esperando', accion, linea });
  return preguntar(h,
    `Hay ${resultados.length} paradas parecidas a ${dicho}. Dime un nombre más completo o el número de la parada, que aparece en la marquesina.`,
    PIDE_PARADA);
}

/** Intenta resolver la elección cuando estamos en estado "elegir". */
function resolverEleccion(h, candidatos) {
  const s = sesion(h);
  for (const c of candidatos) {
    const elegida = B.elegirOpcion(s.opciones, c);
    if (elegida) return elegida;
  }
  return null;
}

function repetirOpciones(h) {
  const s = sesion(h);
  const lista = H.escaparSSML(B.listarOpciones(s.opciones));
  return preguntar(h, `No te he entendido. Las opciones son: ${lista}. ¿Cuál quieres? Si no es ninguna, di no.`, `¿Cuál quieres? ${lista}.`);
}

// ---------- handlers ----------

const esIntent = (h, ...nombres) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest'
  && nombres.includes(Alexa.getIntentName(h.requestEnvelope));

const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  async handle(h) {
    const fav = await paradaFavorita(h);
    if (fav) return responderProximas(h, fav, null);
    fijarSesion(h, { estado: 'esperando', accion: 'consultar' });
    return preguntar(h, `Hola. Te digo las próximas guaguas de TITSA. ${PIDE_PARADA}`, PIDE_PARADA);
  },
};

const ProximasGuaguasIntentHandler = {
  canHandle: (h) => esIntent(h, 'ProximasGuaguasIntent'),
  async handle(h) {
    const s = sesion(h);
    const numero = slotCrudo(h, 'parada');
    const nombre = slotResuelto(h, 'nombre');
    const nombreCrudo = slotCrudo(h, 'nombre');

    // Si Alexa estaba preguntando "¿cuál quieres?", la respuesta puede caer aquí ("dos", "la de la te"...)
    if (s.estado === 'elegir') {
      const elegida = resolverEleccion(h, [numero, textoAOpcion(nombreCrudo)]);
      if (elegida) return ejecutar(h, elegida, s.accion, s.linea);
      if (!numero && !nombre) return repetirOpciones(h);
    }

    const accion = s.estado ? s.accion : 'consultar';
    const linea = slotCrudo(h, 'linea') || s.linea || null;

    if (numero || nombre) return iniciarBusqueda(h, { numero, nombre, accion, linea });

    // Sin parada: usa la favorita (sin confirmar, ya se confirmó al guardarla)
    if (!s.estado) {
      const fav = await paradaFavorita(h);
      if (fav) return responderProximas(h, fav, linea);
    }
    fijarSesion(h, { estado: 'esperando', accion, linea });
    return preguntar(h, `¿De qué parada? ${PIDE_PARADA}`, PIDE_PARADA);
  },
};

const GuardarParadaIntentHandler = {
  canHandle: (h) => esIntent(h, 'GuardarParadaIntent'),
  async handle(h) {
    const numero = slotCrudo(h, 'parada');
    const nombre = slotResuelto(h, 'nombre');
    if (numero || nombre) return iniciarBusqueda(h, { numero, nombre, accion: 'guardar', linea: null });
    fijarSesion(h, { estado: 'esperando', accion: 'guardar' });
    return preguntar(h, `¿Qué parada quieres guardar? ${PIDE_PARADA}`, PIDE_PARADA);
  },
};

const ElegirOpcionIntentHandler = {
  canHandle: (h) => esIntent(h, 'ElegirOpcionIntent'),
  async handle(h) {
    const s = sesion(h);
    if (s.estado !== 'elegir') {
      fijarSesion(h, { estado: 'esperando', accion: s.accion || 'consultar', linea: s.linea });
      return preguntar(h, `No te he entendido. ${PIDE_PARADA}`, PIDE_PARADA);
    }
    const elegida = resolverEleccion(h, [
      slotResuelto(h, 'opcion', true),
      textoAOpcion(slotCrudo(h, 'opcion')),
      slotCrudo(h, 'numero'),
    ]);
    if (!elegida) return repetirOpciones(h);
    return ejecutar(h, elegida, s.accion, s.linea);
  },
};

const SiIntentHandler = {
  canHandle: (h) => esIntent(h, 'AMAZON.YesIntent'),
  async handle(h) {
    const s = sesion(h);
    if (s.estado === 'confirmar') return ejecutar(h, s.parada, s.accion, s.linea);
    if (s.estado === 'elegir') return repetirOpciones(h);
    fijarSesion(h, { estado: 'esperando', accion: s.accion || 'consultar', linea: s.linea });
    return preguntar(h, `De acuerdo. ${PIDE_PARADA}`, PIDE_PARADA);
  },
};

const NoIntentHandler = {
  canHandle: (h) => esIntent(h, 'AMAZON.NoIntent'),
  handle(h) {
    const s = sesion(h);
    if (s.estado === 'confirmar' || s.estado === 'elegir') {
      fijarSesion(h, { estado: 'esperando', accion: s.accion, linea: s.linea });
      return preguntar(h, `Vale. ${REINTENTAR}`, PIDE_PARADA);
    }
    fijarSesion(h, {});
    return h.responseBuilder.speak('¡Buen viaje!').withShouldEndSession(true).getResponse();
  },
};

const HelpIntentHandler = {
  canHandle: (h) => esIntent(h, 'AMAZON.HelpIntent'),
  handle(h) {
    const s = sesion(h);
    if (s.estado === 'confirmar') return preguntar(h, 'Dime sí si es la parada correcta, o no para buscar otra.', 'Di sí o no.');
    if (s.estado === 'elegir') return repetirOpciones(h);
    fijarSesion(h, { estado: 'esperando', accion: s.accion || 'consultar' });
    return preguntar(h,
      'Puedes decir el número de la parada, que aparece en la marquesina, o su nombre. Por ejemplo: '
      + 'cuándo pasa la guagua por la parada 1234, o cuándo pasa la 15 por La Paz. '
      + 'También puedes decir: guarda la parada 1234, y luego solo tendrás que abrir la skill. ' + PIDE_PARADA,
      PIDE_PARADA);
  },
};

const SalirIntentHandler = {
  canHandle: (h) => esIntent(h, 'AMAZON.CancelIntent', 'AMAZON.StopIntent', 'AMAZON.NavigateHomeIntent'),
  handle: (h) => h.responseBuilder.speak('¡Buen viaje!').withShouldEndSession(true).getResponse(),
};

const FallbackIntentHandler = {
  canHandle: (h) => esIntent(h, 'AMAZON.FallbackIntent'),
  handle(h) {
    const s = sesion(h);
    if (s.estado === 'confirmar') return preguntar(h, 'No te he entendido. Di sí o no.', 'Di sí o no.');
    if (s.estado === 'elegir') return repetirOpciones(h);
    return preguntar(h, `No te he entendido. ${PIDE_PARADA}`, PIDE_PARADA);
  },
};

const SessionEndedRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'SessionEndedRequest',
  handle: (h) => h.responseBuilder.getResponse(),
};

const ErrorHandler = {
  canHandle: () => true,
  handle(h, error) {
    console.log('ERROR', error && error.stack);
    return h.responseBuilder
      .speak('Ahora mismo no puedo consultar los horarios. Inténtalo de nuevo en un momento.')
      .withShouldEndSession(true)
      .getResponse();
  },
};

const builder = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    ProximasGuaguasIntentHandler,
    GuardarParadaIntentHandler,
    ElegirOpcionIntentHandler,
    SiIntentHandler,
    NoIntentHandler,
    HelpIntentHandler,
    SalirIntentHandler,
    FallbackIntentHandler,
    SessionEndedRequestHandler,
  )
  .addErrorHandlers(ErrorHandler);

// En las skills "Alexa-hosted" este bucket S3 ya existe y es gratuito.
if (process.env.S3_PERSISTENCE_BUCKET) {
  builder.withPersistenceAdapter(new S3PersistenceAdapter({ bucketName: process.env.S3_PERSISTENCE_BUCKET }));
}

exports.handler = builder.lambda();
