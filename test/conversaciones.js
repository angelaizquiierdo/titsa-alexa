'use strict';
// Simula conversaciones completas con la skill usando los JSON generados en local.
// Uso: (cd lambda && npm install) && node test/conversaciones.js <carpeta_con_json>
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const dir = process.argv[2];
const lambdaDir = path.join(__dirname, '..', 'lambda');

// 1) Datos desde disco en vez de GitHub Pages
const H = require(path.join(lambdaDir, 'horarios'));
const leer = (p) => (fs.existsSync(path.join(dir, p)) ? JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8')) : null);
H.obtenerParada = async (id) => leer(`paradas/${id}.json`);
H.obtenerCalendario = async () => leer('calendario.json');
H.obtenerIndice = async () => leer('indice_paradas.json');
// Hora fija: martes 1 dic 2026, 11:34 en Canarias
const ahoraReal = H.ahoraEnCanarias;
H.ahoraEnCanarias = () => ahoraReal(new Date('2026-12-01T11:34:00Z'));

// 2) Persistencia en memoria en vez de S3
const almacen = {};
const s3Path = require.resolve('ask-sdk-s3-persistence-adapter', { paths: [lambdaDir] });
require.cache[s3Path] = {
  id: s3Path, filename: s3Path, loaded: true,
  exports: {
    S3PersistenceAdapter: class {
      async getAttributes(env) { return almacen[env.context.System.user.userId] || {}; }
      async saveAttributes(env, a) { almacen[env.context.System.user.userId] = a; }
      async deleteAttributes(env) { delete almacen[env.context.System.user.userId]; }
    },
  },
};
process.env.S3_PERSISTENCE_BUCKET = 'prueba';
const { handler } = require(path.join(lambdaDir, 'index'));

// 3) Utilidades para construir peticiones
let atributos = {};
let nueva = true;
function sobre(request) {
  return {
    version: '1.0',
    session: { new: nueva, sessionId: 's', attributes: atributos, application: { applicationId: 'a' }, user: { userId: 'u' } },
    context: { System: { application: { applicationId: 'a' }, user: { userId: 'u' }, device: { deviceId: 'd' } } },
    request: Object.assign({ requestId: 'r', locale: 'es-ES', timestamp: new Date().toISOString() }, request),
  };
}
const intent = (name, slots = {}) => ({
  type: 'IntentRequest',
  intent: {
    name, confirmationStatus: 'NONE',
    slots: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, { name: k, value: v }])),
  },
});
const lanzar = () => ({ type: 'LaunchRequest' });

async function di(texto, request) {
  const res = await new Promise((ok, ko) => handler(sobre(request), {}, (e, r) => (e ? ko(e) : ok(r))));
  atributos = res.sessionAttributes || {};
  nueva = res.response.shouldEndSession !== false && !res.response.reprompt;
  const habla = res.response.outputSpeech.ssml.replace(/<\/?speak>/g, '');
  console.log(`  Tú:    ${texto}\n  Alexa: ${habla}`);
  return habla;
}
function conversacion(titulo) { console.log(`\n### ${titulo}`); atributos = {}; nueva = true; }

(async () => {
  let r;

  conversacion('Por número, confirma que sí');
  r = await di('cuándo pasa la guagua por la parada 1002', intent('ProximasGuaguasIntent', { parada: '1002' }));
  assert.match(r, /¿Es la parada 1002, Avenida Trinidad\? Sí o no/);
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /En Avenida Trinidad: la 15 hacia La Laguna, en 6 minutos/);

  conversacion('Por número, dice que no y vuelve a intentarlo');
  await di('parada 1002', intent('ProximasGuaguasIntent', { parada: '1002' }));
  r = await di('no', intent('AMAZON.NoIntent'));
  assert.match(r, /Vuelve a intentarlo/);
  r = await di('Hospital Universitario', intent('ProximasGuaguasIntent', { nombre: 'Hospital Universitario' }));
  assert.match(r, /¿Es la parada 1600, Hospital Universitario\?/);
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /En Hospital Universitario: la 15 hacia La Laguna, en 11 minutos/);

  conversacion('Por nombre con versión (T): elige la de la T');
  r = await di('cuándo pasa la guagua por La Paz', intent('ProximasGuaguasIntent', { nombre: 'La Paz' }));
  assert.match(r, /He encontrado 2 paradas: la primera, La Paz, parada 1500; la segunda, La Paz con T, parada 1501/);
  r = await di('la de la te', intent('ElegirOpcionIntent', { opcion: 'la de la te' }));
  assert.match(r, /En La Paz con T: la 15 hacia Santa Cruz, en 21 minutos/);

  conversacion('Por nombre con versión (T): elige "la primera"');
  await di('La Paz', intent('ProximasGuaguasIntent', { nombre: 'La Paz' }));
  r = await di('la primera', intent('ElegirOpcionIntent', { opcion: 'primera' }));
  assert.match(r, /En La Paz: la 15 hacia La Laguna, en 16 minutos/);

  conversacion('Elección que cae en otro intent ("dos")');
  await di('La Paz', intent('ProximasGuaguasIntent', { nombre: 'La Paz' }));
  r = await di('dos', intent('ProximasGuaguasIntent', { parada: '2' }));
  assert.match(r, /En La Paz con T/);

  conversacion('Elección no entendida y luego "no"');
  await di('La Paz', intent('ProximasGuaguasIntent', { nombre: 'La Paz' }));
  r = await di('la séptima', intent('ElegirOpcionIntent', { opcion: 'séptima' }));
  assert.match(r, /No te he entendido. Las opciones son/);
  r = await di('no', intent('AMAZON.NoIntent'));
  assert.match(r, /Vuelve a intentarlo/);

  conversacion('Dos paradas con el mismo nombre (una a cada lado)');
  r = await di('Avenida Trinidad', intent('ProximasGuaguasIntent', { nombre: 'avenida trinidad' }));
  assert.match(r, /He encontrado 2 paradas: la primera, Avenida Trinidad, parada 1002; la segunda, Avenida Trinidad, parada 1004/);
  r = await di('la 1004', intent('ProximasGuaguasIntent', { parada: '1004' }));
  assert.match(r, /En Avenida Trinidad: la 15 hacia Santa Cruz/);

  conversacion('Nombre parcial: "hospital"');
  r = await di('hospital', intent('ProximasGuaguasIntent', { nombre: 'hospital' }));
  assert.match(r, /¿Es la parada 1600, Hospital Universitario\?/);

  conversacion('Parada que no existe');
  r = await di('parada 9999', intent('ProximasGuaguasIntent', { parada: '9999' }));
  assert.match(r, /No encuentro ninguna parada con el número 9999. Vuelve a intentarlo/);
  r = await di('Rambla de la Luna', intent('ProximasGuaguasIntent', { nombre: 'Rambla de la Luna' }));
  assert.match(r, /No encuentro ninguna parada que se llame/);

  conversacion('Línea concreta por nombre');
  await di('cuándo pasa la 14 por la parada 1002', intent('ProximasGuaguasIntent', { parada: '1002', linea: '14' }));
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /Línea 14 en Avenida Trinidad: la 14 hacia Intercambiador La Laguna, en 18 minutos/);

  conversacion('Guardar favorita (también con confirmación) y abrir la skill');
  r = await di('guarda la parada La Paz', intent('GuardarParadaIntent', { nombre: 'La Paz' }));
  assert.match(r, /¿Cuál quieres\?/);
  r = await di('con te', intent('ElegirOpcionIntent', { opcion: 'con te' }));
  assert.match(r, /he guardado la parada 1501, La Paz con T/);
  r = await di('Alexa, abre horario de guaguas', lanzar());
  assert.match(r, /En La Paz con T/);

  console.log('\nTodas las conversaciones OK');
})().catch((e) => { console.error(e); process.exit(1); });
