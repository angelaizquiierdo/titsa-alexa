'use strict';
// Simula conversaciones completas con la skill usando los JSON generados en local.
// Uso: (cd lambda && npm install) && node test/conversaciones.js <carpeta_con_json>
// <carpeta_con_json> es la salida de preprocesado/gtfs_a_json.py (sin empaquetar).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const os = require('os');
const { execFileSync } = require('child_process');

const dir = process.argv[2];
const lambdaDir = path.join(__dirname, '..', 'lambda');

// 1) Empaqueta los JSON igual que actualizar_datos.sh y hace que la skill los lea de ahí
const empaquetado = fs.mkdtempSync(path.join(os.tmpdir(), 'titsa-prueba-'));
execFileSync('python3', ['-I', path.join(__dirname, '..', 'preprocesado', 'empaquetar.py'),
  'datos', dir, empaquetado], { stdio: 'inherit' });
process.env.DATOS_DIR = path.join(empaquetado, 'datos');
process.on('exit', () => fs.rmSync(empaquetado, { recursive: true, force: true }));
const H = require(path.join(lambdaDir, 'horarios'));
// Hora fija: martes 1 dic 2026, 11:34 en Canarias
const ahoraReal = H.ahoraEnCanarias;
H.ahoraEnCanarias = () => ahoraReal(new Date('2026-12-01T11:34:00Z'));

// 2) Persistencia en memoria en vez de DynamoDB
const almacen = {};
const favPath = require.resolve(path.join(lambdaDir, 'favoritas'));
require.cache[favPath] = {
  id: favPath, filename: favPath, loaded: true,
  exports: {
    DynamoFavoritas: class {
      async getAttributes(env) { return almacen[env.context.System.user.userId] || {}; }
      async saveAttributes(env, a) { almacen[env.context.System.user.userId] = a; }
      async deleteAttributes(env) { delete almacen[env.context.System.user.userId]; }
    },
  },
};
process.env.TABLA_FAVORITAS = 'prueba';
process.env.SKILL_ID = 'a';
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

  conversacion('A) Qué líneas pasan por una parada (con confirmación)');
  r = await di('qué líneas pasan por la parada 1002', intent('LineasParadaIntent', { parada: '1002' }));
  assert.match(r, /¿Es la parada 1002, Avenida Trinidad\?/);
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.strictEqual(r, 'Por Avenida Trinidad pasan hoy 2 líneas: la 14 hacia Intercambiador La Laguna y la 15 hacia La Laguna.');

  conversacion('A) Sin decir parada: usa la favorita');
  r = await di('qué líneas pasan', intent('LineasParadaIntent'));
  assert.strictEqual(r, 'Por La Paz con T pasa hoy una línea: la 15, hacia Santa Cruz.');

  conversacion('B) Horario de una línea, eligiendo entre paradas parecidas');
  r = await di('horario de la 15 en La Paz', intent('HorarioLineaIntent', { nombre: 'La Paz', linea: '15' }));
  assert.match(r, /He encontrado 2 paradas/);
  r = await di('la primera', intent('ElegirOpcionIntent', { opcion: 'primera' }));
  assert.strictEqual(r, 'Línea 15, Santa Cruz - La Laguna, en La Paz: hacia La Laguna pasa hoy una vez, a las 11:50. La próxima, a las 11:50.');

  conversacion('B) Horario sin decir la línea');
  r = await di('horario de la parada 1002', intent('HorarioLineaIntent', { parada: '1002' }));
  assert.match(r, /Dime también la línea/);

  conversacion('B) Pide la parada y la respuesta "parada 1002" sigue con el horario');
  r = await di('horario de la 14', intent('HorarioLineaIntent', { linea: '14' }));
  assert.match(r, /La Paz con T/); // sin parada: favorita
  r = await di('horario de la 14 en', intent('HorarioLineaIntent', { linea: '14', nombre: 'Rambla de la Luna' }));
  assert.match(r, /No encuentro ninguna parada que se llame/);
  r = await di('parada 1002', intent('ProximasGuaguasIntent', { parada: '1002' }));
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /^Línea 14, Santa Cruz - La Laguna \(Rápida\), en Avenida Trinidad: .*a las 11:52/);

  conversacion('G, H, J) De dónde viene la próxima 15 y cuánto le queda');
  await di('de dónde viene la 15 que pasa por la parada 1002', intent('RecorridoLineaIntent', { parada: '1002', linea: '15' }));
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /Salió de Intercambiador Santa Cruz a las 11:30 .* esta es su parada 2 de 3\. Desde aquí le queda 1 parada/);

  conversacion('I) Trayecto entre dos paradas por número');
  r = await di('cuánto tardo de la parada 1001 a la parada 1003',
    intent('TrayectoIntent', { paradaOrigen: '1001', paradaDestino: '1003' }));
  assert.match(r, /la mejor opción es la 14 .* llega a las 12:00: unos 15 minutos y 2 paradas/);

  conversacion('I) Trayecto por nombre, con paradas a cada lado de la calle');
  r = await di('cuánto tardo de Avenida Trinidad a Intercambiador Santa Cruz',
    intent('TrayectoIntent', { origen: 'Avenida Trinidad', destino: 'Intercambiador Santa Cruz' }));
  assert.match(r, /^De Avenida Trinidad, parada 1004, a Intercambiador Santa Cruz, parada 1001: la mejor opción es la 15 hacia Santa Cruz/);

  conversacion('I) Sin guagua directa y sin destino');
  r = await di('cuánto tardo de Hospital Universitario a Intercambiador Santa Cruz',
    intent('TrayectoIntent', { origen: 'Hospital Universitario', destino: 'Intercambiador Santa Cruz' }));
  assert.match(r, /No encuentro ninguna guagua directa/);
  r = await di('cuánto tardo de la parada 1001', intent('TrayectoIntent', { paradaOrigen: '1001' }));
  assert.match(r, /Dime el origen y el destino/);

  conversacion('Alexa resuelve el nombre y se pierde el "con T": se conserva');
  const conResolucion = intent('ProximasGuaguasIntent', {});
  conResolucion.intent.slots.nombre = {
    name: 'nombre', value: 'la paz con te',
    resolutions: { resolutionsPerAuthority: [{ authority: 'LISTA_PARADAS', status: { code: 'ER_SUCCESS_MATCH' }, values: [{ value: { name: 'La Paz', id: 'x' } }] }] },
  };
  r = await di('la paz con te', conResolucion);
  assert.match(r, /¿Es la parada 1501, La Paz con T\?/);

  conversacion('Datos caducados: avisa en vez de decir que no hay guaguas');
  H.ahoraEnCanarias = () => ahoraReal(new Date('2027-03-01T11:34:00Z'));
  r = await di('cuándo pasa la guagua por la parada 1002', intent('ProximasGuaguasIntent', { parada: '1002' }));
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /Los horarios que tengo caducaron el 31 de enero de 2027. Hay que actualizar los datos/);
  assert.doesNotMatch(r, /No hay guaguas/);

  conversacion('Datos a punto de caducar: responde y añade un aviso');
  H.ahoraEnCanarias = () => ahoraReal(new Date('2027-01-25T11:34:00Z')); // lunes laborable
  await di('parada 1002', intent('ProximasGuaguasIntent', { parada: '1002' }));
  r = await di('sí', intent('AMAZON.YesIntent'));
  assert.match(r, /^En Avenida Trinidad: .* Aviso: los horarios caducan el 31 de enero de 2027\.$/);

  conversacion('Petición de otra skill: se rechaza');
  const ajena = sobre(lanzar());
  ajena.session.application.applicationId = 'otra';
  ajena.context.System.application.applicationId = 'otra';
  await assert.rejects(new Promise((ok, ko) => handler(ajena, {}, (e, r) => (e ? ko(e) : ok(r)))));
  console.log('  rechazada');

  console.log('\nTodas las conversaciones OK');
})().catch((e) => { console.error(e); process.exit(1); });
