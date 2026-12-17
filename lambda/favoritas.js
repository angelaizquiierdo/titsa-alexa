'use strict';
/**
 * Guarda la parada favorita de cada usuario en una tabla de DynamoDB.
 * Implementa la interfaz PersistenceAdapter de ask-sdk-core (getAttributes / saveAttributes / deleteAttributes).
 *
 * Usa @aws-sdk/client-dynamodb, que ya viene incluido en el runtime Node.js 22 de AWS Lambda,
 * así que no hace falta meterlo en el ZIP.
 *
 * Tabla: clave de partición "id" (String). Cada elemento: { id: <userId de Alexa>, attributes: <JSON> }.
 */

class DynamoFavoritas {
  constructor({ tabla, cliente = null }) {
    this.tabla = tabla;
    this.cliente = cliente;
  }

  /** El cliente se crea al usarlo por primera vez, para que las pruebas locales no necesiten el SDK. */
  sdk() {
    if (!this.cliente) {
      const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
      this.cliente = new DynamoDBClient({});
    }
    return this.cliente;
  }

  static usuario(requestEnvelope) {
    return requestEnvelope.context.System.user.userId;
  }

  async getAttributes(requestEnvelope) {
    const { GetItemCommand } = require('@aws-sdk/client-dynamodb');
    const r = await this.sdk().send(new GetItemCommand({
      TableName: this.tabla,
      Key: { id: { S: DynamoFavoritas.usuario(requestEnvelope) } },
    }));
    return r.Item && r.Item.attributes ? JSON.parse(r.Item.attributes.S) : {};
  }

  async saveAttributes(requestEnvelope, attributes) {
    const { PutItemCommand } = require('@aws-sdk/client-dynamodb');
    await this.sdk().send(new PutItemCommand({
      TableName: this.tabla,
      Item: {
        id: { S: DynamoFavoritas.usuario(requestEnvelope) },
        attributes: { S: JSON.stringify(attributes || {}) },
      },
    }));
  }

  async deleteAttributes(requestEnvelope) {
    const { DeleteItemCommand } = require('@aws-sdk/client-dynamodb');
    await this.sdk().send(new DeleteItemCommand({
      TableName: this.tabla,
      Key: { id: { S: DynamoFavoritas.usuario(requestEnvelope) } },
    }));
  }
}

module.exports = { DynamoFavoritas };
