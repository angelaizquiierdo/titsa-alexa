'use strict';
// Prueba el adaptador de DynamoDB con un cliente falso (sin conectarse a AWS).
// Uso: (cd lambda && npm install) && node test/probar_favoritas.js
const path = require('path');
const assert = require('assert');
const { DynamoFavoritas } = require(path.join(__dirname, '..', 'lambda', 'favoritas'));

const tabla = {};
const enviados = [];
const cliente = {
  async send(cmd) {
    const nombre = cmd.constructor.name;
    const { TableName, Key, Item } = cmd.input;
    enviados.push([nombre, TableName]);
    if (nombre === 'PutItemCommand') { tabla[Item.id.S] = Item; return {}; }
    if (nombre === 'GetItemCommand') { return { Item: tabla[Key.id.S] }; }
    if (nombre === 'DeleteItemCommand') { delete tabla[Key.id.S]; return {}; }
    throw new Error(`Comando inesperado ${nombre}`);
  },
};

const sobre = (userId) => ({ context: { System: { user: { userId } } } });

(async () => {
  const fav = new DynamoFavoritas({ tabla: 'titsa-alexa-favoritas', cliente });
  assert.deepStrictEqual(await fav.getAttributes(sobre('u1')), {});
  await fav.saveAttributes(sobre('u1'), { parada: '1501' });
  assert.deepStrictEqual(await fav.getAttributes(sobre('u1')), { parada: '1501' });
  assert.deepStrictEqual(await fav.getAttributes(sobre('u2')), {});
  await fav.deleteAttributes(sobre('u1'));
  assert.deepStrictEqual(await fav.getAttributes(sobre('u1')), {});
  assert.ok(enviados.every(([, t]) => t === 'titsa-alexa-favoritas'));
  console.log('Favoritas OK');
})().catch((e) => { console.error(e); process.exit(1); });
