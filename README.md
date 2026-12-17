# Skill de Alexa: horario de guaguas TITSA

## Cómo se habla con ella

**Por número de parada** (el que aparece en la marquesina):
> Tú: «Alexa, pregunta a horario de guaguas cuándo pasa la guagua por la parada 1234»
> Alexa: «¿Es la parada 1234, Avenida Trinidad? Sí o no.»
> Tú: «Sí» → *«En Avenida Trinidad: la 15 hacia La Laguna, en 6 minutos; luego…»*
> Si dices «No» → *«Vale. Vuelve a intentarlo. Dime el número o el nombre de la parada.»*

**Por nombre, cuando hay una versión con (T):**
> Tú: «… cuándo pasa la guagua por La Paz»
> Alexa: «He encontrado 2 paradas: la primera, La Paz, parada 1500; la segunda, La Paz con T, parada 1501. ¿Cuál quieres?»
> Tú: «La de la T» (o «la segunda», «dos», «la 1501») → horarios directamente.

**Por nombre con una sola coincidencia:** igual que por número (confirmar sí o no).

**Otras frases:**
- «cuándo pasa la 15 por la parada 1234»: solo esa línea.
- «guarda la parada La Paz»: se guarda como favorita, también con confirmación. Después basta con decir «Alexa, abre horario de guaguas».
- Se puede decir «con T» o «sin T»: «cuándo pasa la guagua por Armeñime con T» va directo a la parada con T.

**Más información sobre una parada o una línea** (todas confirman la parada igual que arriba; sin parada, usan la favorita):

| Pregunta | Ejemplo de respuesta |
|---|---|
| «qué líneas pasan por la parada 9181» | «Por Intercambiador Santa Cruz pasan hoy 47 líneas: la 10, la 14, la 15…» |
| «horario de la 15 en la parada 9181» | «Línea 15, Santa Cruz - La Laguna Directa, en Intercambiador Santa Cruz: hacia Intercambiador Laguna pasa hoy 108 veces, de 5:20 a 22:25. Las próximas, a las 15:00, 15:05 y 15:10.» |
| «de dónde viene la 15 que pasa por La Paz» (también «cuántas paradas le quedan a la 15 desde…», «detalles de la 15 en…») | «La próxima 15 hacia La Laguna pasa por La Paz en 6 minutos. Línea 15, … Salió de Intercambiador Santa Cruz a las 11:30 y tarda unos 10 minutos hasta aquí: esta es su parada 2 de 3. Desde aquí le queda 1 parada y unos 10 minutos hasta el final…» |
| «cuánto tardo de la parada 9181 a Intercambiador Laguna» (también «cómo voy de … a …», «qué guagua me lleva de … a …») | «De Intercambiador Santa Cruz, parada 9181, a Intercambiador Laguna, parada 2625: la mejor opción es la 102…, que sale en 1 minuto y llega a las 15:15: unos 16 minutos y 6 paradas. También: la 20…; y la 15…» |

Los tiempos entre paradas son los del **horario programado** de TITSA (estimados), no en tiempo real.

## Qué hay en este proyecto

| Carpeta / archivo | Qué es | Dónde se usa |
|---|---|---|
| `lambda/` | El código de la skill (JavaScript / Node.js): `index.js` (diálogo), `horarios.js` (próximas guaguas y caducidad), `consultas.js` (líneas, horario, recorrido y trayecto), `buscador.js` (búsqueda por nombre), `favoritas.js` (DynamoDB), `package.json` | AWS Lambda |
| `lambda/datos/` | Los horarios ya procesados. **No está en git**: lo genera `actualizar_datos.sh` | Dentro de la Lambda |
| `skill-package/interactionModels/custom/es-ES.json` | Las frases que Alexa entiende | Consola de Alexa, **Build → JSON Editor** |
| `gtfs/` | Aquí dejas el GTFS de TITSA que descargas a mano (ZIP o `.txt`). No está en git | Tu ordenador |
| `actualizar_datos.sh` | Toma el GTFS de `gtfs/` y prepara todo lo anterior. No descarga nada | Tu ordenador |
| `preprocesado/preparar_gtfs.py` | Descomprime y comprueba el GTFS de `gtfs/` | Lo llama `actualizar_datos.sh` |
| `preprocesado/gtfs_a_json.py` | Trocea los horarios de TITSA en un archivo por parada (con origen, posición y tiempos de cada viaje), expande abreviaturas y crea `lineas.json` | Lo llama `actualizar_datos.sh` |
| `preprocesado/empaquetar.py` | Agrupa esos archivos en 64 bloques comprimidos y crea el ZIP para Lambda | Lo llama `actualizar_datos.sh` |
| `dist/lambda.zip` | El ZIP que se sube a Lambda. No está en git | Consola de AWS |
| `test/` | Pruebas en local | Tu ordenador |

## Cómo funciona

```
TITSA (GTFS, ~20 MB) → descarga manual a gtfs/ → ./actualizar_datos.sh → dist/lambda.zip (~9,5 MB)
                                                                     ↓ se sube a mano
Tú: «Alexa, …» → AWS Lambda (código + horarios dentro) → te responde
                       ↕ solo para la parada favorita
                   DynamoDB
```

- Los horarios van **dentro** de la Lambda: para responder no se conecta a TITSA ni a ninguna web.
- La parada favorita de «guarda la parada…» se guarda en una tabla de **DynamoDB**.
- No se usa Alexa-hosted: Amazon dejó de admitir skills nuevas así desde el 8 de diciembre de 2026.

**Por qué los horarios no se actualizan solos:** TITSA rechaza las conexiones desde GitHub Actions, la copia
de Mobility Database llega con semanas de retraso y, desde la terminal, su servidor corta las descargas a menudo.
Por eso el GTFS se descarga **a mano con el navegador** y el script solo lo procesa.

**Cuándo hay que actualizar:** cada archivo de TITSA cubre unos 6 meses. Si caducan, Alexa no dice
«no hay guaguas», sino «Los horarios que tengo caducaron el …». Durante las dos semanas anteriores
añade «Aviso: los horarios caducan el …» al final de cada respuesta. Conviene actualizar también
cuando TITSA anuncie cambios de horario (verano, líneas nuevas, etc.).

---

## Coste

Para uso personal, unas decenas de consultas al día, el coste esperado es **0 $ al mes**, tanto con el
plan gratuito de AWS como después. Todo cabe en los límites que AWS mantiene gratis siempre:

| Servicio | Gratis siempre | Uso estimado de la skill |
|---|---|---|
| Lambda | 1 000 000 de peticiones y 400 000 GB-s al mes | ~1 500 peticiones y ~250 GB-s al mes (con 512 MB) |
| DynamoDB | 25 GB y 25 unidades de lectura/escritura (capacidad **provisionada**) | 1 elemento, 1 unidad de lectura y 1 de escritura |
| CloudWatch Logs | 5 GB de registros al mes | Unos pocos MB |

**Importante, el plan gratuito de AWS:** los créditos del plan gratuito duran 6 meses. **Antes de que
termine** hay que pasar la cuenta al plan de pago (*Billing and Cost Management → Upgrade plan*). Si no,
AWS cierra la cuenta y la skill deja de funcionar. Pasar al plan de pago no tiene coste por sí mismo:
mientras el uso siga dentro de la tabla de arriba, la factura será 0 $. Mira la fecha exacta en *Billing*.

Protección: crea un presupuesto en **Billing → Budgets → Create budget → Zero spend budget**.
Te avisa por correo en cuanto algo cueste más de 0,01 $.

---

## PASO 1. Generar los datos y el ZIP (en tu ordenador)

Necesitas `bash`, `python3`, `node` y `npm`.

**Cómo dejar el GTFS en `gtfs/`:**
1. Descarga <https://www.titsa.com/Google_transit.zip> con el navegador (si falla, reinténtalo: el servidor de TITSA
   a veces corta la descarga).
2. Cópialo a la carpeta `gtfs/` del proyecto, de una de estas formas:
   - Desde Windows: `explorer.exe gtfs` (en WSL, dentro de `~/titsa-alexa`) y arrastra el ZIP a la ventana.
   - Desde la terminal: `cp /mnt/c/Users/TU_USUARIO_WINDOWS/Downloads/Google_transit.zip ~/titsa-alexa/gtfs/`
3. Vale el ZIP tal cual o sus `.txt` ya descomprimidos. Si hay varios ZIP, se usa el más reciente;
   puedes borrar los antiguos cuando quieras.

Después:

```bash
./actualizar_datos.sh
```

El script (no se conecta a internet, salvo `npm install` para las dependencias de la skill):
1. Toma el GTFS de `gtfs/`, lo descomprime en una carpeta temporal y comprueba que estén los ficheros necesarios.
2. Lo convierte en `lambda/datos/`.
3. Rellena `skill-package/interactionModels/custom/es-ES.json` con todos los nombres de parada reales
   (unos 2000 en el tipo `LISTA_PARADAS`).
4. Crea `dist/lambda.zip` con el código, las dependencias y los datos.

Al terminar dice hasta qué fecha valen los horarios. También acepta otra carpeta o un ZIP concreto:
`./actualizar_datos.sh ruta/a/la/carpeta` o `./actualizar_datos.sh ruta/Google_transit.zip`.

Para abrir la carpeta desde Windows (WSL): `explorer.exe .`

## PASO 2. Tabla de DynamoDB (una sola vez)

En la consola de AWS, arriba a la derecha, elige la región **Europa (Irlanda) eu-west-1**.

1. **DynamoDB → Tables → Create table**.
2. Nombre: `titsa-alexa-favoritas`. Partition key: `id`, tipo **String**.
3. **Table settings → Customize settings**:
   - Capacity mode: **Provisioned**.
   - Read capacity: auto scaling **Off**, **1** unidad. Write capacity: auto scaling **Off**, **1** unidad.
   (Con *On-demand* también funcionaría, pero esas peticiones no entran en lo gratuito.)
4. **Create table**.

## PASO 3. Función Lambda (una sola vez)

Misma región, **eu-west-1**.

1. **Lambda → Create function → Author from scratch**.
   - Function name: `titsa-alexa`. Runtime: **Node.js 22.x**. Architecture: **arm64** (es más barata y basta).
   - **Create function**.
2. Pestaña **Code → Upload from → .zip file** → `dist/lambda.zip` → **Save**.
3. **Configuration → General configuration → Edit**: Memory **512 MB**, Timeout **8 s** → **Save**.
   (Con las consultas de trayecto se cargan varios bloques de datos; 512 MB da margen y sigue siendo gratis.)
4. **Configuration → Environment variables → Edit → Add**:
   - `TABLA_FAVORITAS` = `titsa-alexa-favoritas`
   - `SKILL_ID` = el ID de tu skill (consola de Alexa → lista de skills → *Copy Skill ID*, empieza por `amzn1.ask.skill.`)
5. **Configuration → Permissions →** haz clic en el nombre del rol → **Add permissions → Create inline policy → JSON**,
   pega esto (cambia `TU_CUENTA` por el número de 12 cifras de tu cuenta, arriba a la derecha) y guárdala como `titsa-favoritas`:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem"],
       "Resource": "arn:aws:dynamodb:eu-west-1:TU_CUENTA:table/titsa-alexa-favoritas"
     }]
   }
   ```
6. **Add trigger → Alexa → Alexa Skills Kit**, con **Skill ID verification: Enable** y el mismo ID → **Add**.
   Así solo tu skill puede llamar a la función.
7. Copia el **Function ARN** (arriba, empieza por `arn:aws:lambda:eu-west-1:`).
8. No actives **Function URL**: la función no necesita ninguna dirección pública.
9. Opcional: **CloudWatch → Log groups → /aws/lambda/titsa-alexa → Actions → Edit retention → 1 week**.

## PASO 4. Configurar la skill en la consola de Alexa

1. **Build → Interaction Model → JSON Editor**: arrastra `skill-package/interactionModels/custom/es-ES.json`
   (o ábrelo con el Bloc de notas, copia y pega) → **Save** → **Build skill**. Espera a «Build Successful».
   Comprueba que en **Slot Types → LISTA_PARADAS** salen unos 2000 valores y no solo 6.
2. **Invocations → Skill Invocation Name**: `horario de guaguas` (o dos palabras como mínimo).
3. **Build → Endpoint → AWS Lambda ARN**: pega el ARN en **Default Region** → **Save Endpoints**.

## PASO 5. Probar

1. Pestaña **Test**: cambia **Off** a **Development**.
2. Escribe `abre horario de guaguas`, luego `parada 9181` y luego `sí`. Compara con la web o la app de TITSA.
   Prueba también: `qué líneas pasan por la parada 9181`, `horario de la 15 en la parada 9181`,
   `de dónde viene la 15 que pasa por la parada 9181` y `cuánto tardo de la parada 9181 a Intercambiador Laguna`.
3. Prueba la favorita: `guarda la parada 9181`, `sí`, y después `abre horario de guaguas`.
   En DynamoDB → la tabla → **Explore table items** debe aparecer un elemento.
4. En tu Echo (misma cuenta de Amazon, idioma Español (España)): «Alexa, abre horario de guaguas».

| Lo que dice Alexa | Causa probable |
|---|---|
| «No tengo horarios cargados…» | El ZIP subido no lleva `datos/`: vuelve a ejecutar el script y súbelo |
| «Ha habido un problema con la respuesta de la skill» | Error en la Lambda: mira **Lambda → Monitor → View CloudWatch logs** |
| «The requested skill did not provide a valid response» | El ARN del Endpoint o el disparador del paso 3.6 no coinciden |
| No guarda la favorita | Falta la variable `TABLA_FAVORITAS` o el permiso del paso 3.5 |
| No entiende «qué líneas pasan…», «horario de la…», etc. | Falta pegar el modelo nuevo y pulsar **Build skill** (Paso 4.1) |
| «No tengo los detalles del recorrido…» | Los datos son anteriores a estas funciones: ejecuta el script y sube el ZIP |

## Uso privado

- **No envíes la skill a certificación ni la publiques.** En *Development* solo funciona con tu cuenta de Amazon.
- El disparador con *Skill ID verification* y la variable `SKILL_ID` hacen que nadie más pueda usar la función.
- Los horarios van dentro de la Lambda, así que el repositorio de GitHub puede ser **privado**.

## Actualizar los horarios más adelante

1. Descarga el GTFS con el navegador y déjalo en `gtfs/` (Paso 1).
2. `./actualizar_datos.sh`
3. **Lambda → titsa-alexa → Code → Upload from → .zip file** → `dist/lambda.zip`.
4. Solo si han cambiado nombres de parada o frases: Paso 4.1 (pegar el modelo y **Build skill**).

---

## Detalles que tiene en cuenta
- Hora de Canarias (`Atlantic/Canary`) con horario de verano.
- Laborables, fines de semana y festivos según el calendario de TITSA.
- Guaguas que pasan después de medianoche.
- No anuncia viajes que terminan en esa parada.
- Búsqueda de nombres sin importar tildes ni mayúsculas, y también con palabras sueltas («hospital»).
- La «ñ» cuenta como «n» a propósito: «Añaza» y «Anaza» encuentran la misma parada.
- Abreviaturas de TITSA expandidas: `STA.` → Santa, `GLEZ.` → González, `HDEZ.` → Hernández, `FCO.` → Francisco,
  `HOSP.` → Hospital, `URB.` → Urbanización, `DR` → Doctor, `I.E.S.` → IES. Así Alexa las lee y las reconoce bien.
- «con T» / «sin T» en el nombre filtra las paradas con o sin «(T)». La parada que se llama «La Te» sigue funcionando.
- Palabras genéricas («avenida», «camino», «plaza»…) no bastan por sí solas para que una parada cuente como parecida.
- Si un nombre coincide con más de 5 paradas, pide un nombre más completo o el número.
- En el trayecto entre dos paradas prueba todas las paradas con ese nombre (una a cada lado de la calle)
  y se queda con las del sentido correcto.

## Limitaciones
- Son **horarios programados**, no tiempo real (TITSA no publica tiempo real en este conjunto de datos).
- Dos paradas con el mismo nombre exacto (una a cada lado de la calle) solo se distinguen por su número.
- El trayecto entre dos paradas solo busca guaguas **directas** (sin transbordos) en las próximas 3 horas.
- Los tiempos entre paradas son estimaciones del horario de TITSA (las horas intermedias las calcula TITSA).

## Probar en local (opcional)
```bash
python3 test/crear_gtfs_ejemplo.py /tmp/gtfs.zip
python3 preprocesado/gtfs_a_json.py /tmp/gtfs.zip /tmp/salida skill-package/interactionModels/custom/es-ES.json
node test/probar.js /tmp/salida
node test/probar_consultas.js /tmp/salida
(cd lambda && npm install) && node test/conversaciones.js /tmp/salida && node test/probar_favoritas.js
node test/probar_buscador.js && python3 test/probar_normalizacion.py
```

Más detalle (servicios de AWS, flujo, pasos y registro de cambios): [Informacion_adcional.md](Informacion_adcional.md).

Datos: TITSA, Transportes Interurbanos de Tenerife, a través de datos.tenerife.es (licencia CC-BY).
