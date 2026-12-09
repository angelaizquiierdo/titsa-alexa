# Información adicional: skill de Alexa «horario de guaguas» (TITSA)

> Guía de referencia para montar, conectar y mantener la skill. Escrita el 09/12/2026 para la rama `dev_manual`.
> Si algo de la consola de AWS o de Alexa no coincide con lo que ves, puede que Amazon haya cambiado los menús:
> busca la opción con un nombre parecido.

## Índice

1. [Resumen en una frase](#1-resumen-en-una-frase)
2. [Flujo de trabajo](#2-flujo-de-trabajo)
   - [2.1 Cuando haces una pregunta a Alexa](#21-cuando-haces-una-pregunta-a-alexa)
   - [2.2 Cuando actualizas los horarios](#22-cuando-actualizas-los-horarios)
3. [Servicios utilizados](#3-servicios-utilizados)
   - [3.1 Alexa Developer Console (la skill)](#31-alexa-developer-console-la-skill)
   - [3.2 AWS Lambda](#32-aws-lambda)
   - [3.3 Amazon DynamoDB](#33-amazon-dynamodb)
   - [3.4 IAM (permisos)](#34-iam-permisos)
   - [3.5 CloudWatch Logs](#35-cloudwatch-logs)
   - [3.6 Billing y Budgets](#36-billing-y-budgets)
   - [3.7 TITSA y el formato GTFS](#37-titsa-y-el-formato-gtfs)
4. [Cómo se conectan entre ellos](#4-cómo-se-conectan-entre-ellos)
5. [Puesta en marcha (una sola vez)](#5-puesta-en-marcha-una-sola-vez)
   - [Paso 0. Antes de empezar](#paso-0-antes-de-empezar)
   - [Paso 1. Generar el ZIP en tu ordenador](#paso-1-generar-el-zip-en-tu-ordenador)
   - [Paso 2. Crear la tabla de DynamoDB](#paso-2-crear-la-tabla-de-dynamodb)
   - [Paso 3. Crear la función Lambda](#paso-3-crear-la-función-lambda)
   - [Paso 4. Conectar la skill con la Lambda](#paso-4-conectar-la-skill-con-la-lambda)
   - [Paso 5. Probar](#paso-5-probar)
   - [Paso 6. Protección de costes](#paso-6-protección-de-costes)
6. [Actualizar los horarios la próxima vez](#6-actualizar-los-horarios-la-próxima-vez)
7. [Qué se actualiza y dónde](#7-qué-se-actualiza-y-dónde)
8. [Información adicional](#8-información-adicional)
   - [8.1 Costes y fechas importantes](#81-costes-y-fechas-importantes)
   - [8.2 Privacidad y seguridad](#82-privacidad-y-seguridad)
   - [8.3 Solución de problemas](#83-solución-de-problemas)
   - [8.4 Mapa de ficheros del proyecto](#84-mapa-de-ficheros-del-proyecto)
   - [8.5 Limitaciones conocidas](#85-limitaciones-conocidas)
   - [8.6 Glosario](#86-glosario)

---

## 1. Resumen en una frase

Tu Echo envía lo que dices a la **skill** de Alexa. La skill lo convierte en una petición y llama a tu
función **AWS Lambda**, que lleva dentro los horarios de TITSA, calcula las próximas guaguas y devuelve
la frase que dice Alexa. Si guardas una parada favorita, se apunta en **DynamoDB**.

---

## 2. Flujo de trabajo

### 2.1 Cuando haces una pregunta a Alexa

```
┌──────────┐  voz   ┌────────────────────┐  petición JSON  ┌──────────────────────────┐
│  Echo    │ ─────► │  Skill de Alexa    │ ──────────────► │  AWS Lambda              │
│ (tu casa)│        │  (modelo es-ES)    │                 │  titsa-alexa             │
└──────────┘        │  entiende la frase │                 │  · index.js  (diálogo)   │
     ▲              └────────────────────┘                 │  · horarios.js (cálculo) │
     │                                                     │  · datos/ (horarios)     │
     │   «En La Paz: la 15 hacia La Laguna, en 6 minutos»  └─────┬──────────────┬─────┘
     └─────────────────────────────────────────────────────────  │              │
                                                    solo favorita│              │ registros
                                                         ┌────────▼───┐   ┌──────▼──────────┐
                                                         │  DynamoDB  │   │ CloudWatch Logs │
                                                         └────────────┘   └─────────────────┘
```

1. Dices: «Alexa, pregunta a horario de guaguas cuándo pasa la guagua por la parada 9181».
2. Alexa reconoce el **nombre de invocación** («horario de guaguas») y, con el **modelo de interacción**,
   identifica el *intent* `ProximasGuaguasIntent` y el *slot* `parada = 9181`.
3. Alexa llama a tu Lambda (la dirección está en *Build → Endpoint*) enviándole esa información.
4. La Lambda comprueba que la petición viene de **tu** skill (`SKILL_ID`), busca la parada en `datos/`,
   te pide confirmación («¿Es la parada 9181…? Sí o no») y, tras el «sí», calcula las salidas
   con la hora de Canarias y el calendario (laborable, sábado, festivo).
5. Comprueba la caducidad de los datos (`info.json`). Si han caducado, lo dice en vez de inventar «no hay guaguas».
6. Devuelve la frase y Alexa la lee en tu Echo.

Con la favorita: «guarda la parada La Paz» → la Lambda escribe `{ parada: "1501" }` en DynamoDB.
Después, «Alexa, abre horario de guaguas» → la Lambda la lee y responde sin preguntar.

### 2.2 Cuando actualizas los horarios

```
www.titsa.com ──(tú, con el navegador)──► gtfs/Google_transit.zip
                                                  │
                     ./actualizar_datos.sh (tu ordenador, WSL; no descarga nada)
                     ├─ 1. preparar_gtfs.py → descomprime y comprueba el GTFS
                     ├─ 2. gtfs_a_json.py → 1 JSON por parada (abreviaturas expandidas)
                     ├─ 3. empaquetar.py  → lambda/datos/ (64 bloques) 
                     ├─ 4. modelo es-ES.json con ~2000 nombres de parada
                     └─ 5. dist/lambda.zip (código + datos, ~4,5 MB)
                                 │
                 subida manual   ▼
              Consola de AWS → Lambda titsa-alexa → Upload .zip
              (y, si cambian nombres de parada, consola de Alexa → JSON Editor → Build)
```

La descarga es **manual, con el navegador**: el servidor de TITSA bloquea las conexiones de GitHub Actions y,
desde la terminal, corta las descargas a menudo. Por eso la actualización no es automática.

---

## 3. Servicios utilizados

### 3.1 Alexa Developer Console (la skill)
- **Dónde:** <https://developer.amazon.com/alexa/console/ask>
- **Qué es:** el sitio donde se define la skill: cómo se llama, qué frases entiende y a quién llama para responder.
- **Qué contiene en tu caso:**
  - **Nombre de invocación:** `horario de guaguas`.
  - **Modelo de interacción** (`skill-package/interactionModels/custom/es-ES.json`):
    - *Intents:* `ProximasGuaguasIntent`, `GuardarParadaIntent`, `ElegirOpcionIntent` y los de Amazon (sí, no, ayuda, parar…).
    - *Slot types:* `LISTA_PARADAS` (unos 2000 nombres de parada reales) y `OPCION_PARADA` («primera», «con te»…).
  - **Endpoint:** el ARN de tu Lambda.
  - **Skill ID:** identificador único (`amzn1.ask.skill.…`), necesario para conectar con Lambda.
- **Coste:** gratis.
- **Nota:** desde el 08/12/2026 Amazon ya no permite crear skills *Alexa-hosted* (con el código alojado por Amazon).
  Por eso el código va en **tu** Lambda.

### 3.2 AWS Lambda
- **Dónde:** consola de AWS → Lambda, región **eu-west-1 (Irlanda)**.
- **Qué es:** ejecuta código sin tener un servidor encendido. Solo se ejecuta cuando Alexa la llama.
- **Qué contiene:** `dist/lambda.zip` = `index.js`, `horarios.js`, `buscador.js`, `favoritas.js`,
  `package.json`, `node_modules/` (ask-sdk) y `datos/` (horarios).
- **Configuración:** Node.js 22.x, arm64, 256 MB de memoria, 8 s de tiempo máximo.
- **Variables de entorno:**

  | Variable | Valor | Para qué |
  |---|---|---|
  | `SKILL_ID` | `amzn1.ask.skill.…` | Rechaza peticiones de cualquier otra skill |
  | `TABLA_FAVORITAS` | `titsa-alexa-favoritas` | Activa la favorita en DynamoDB. Sin ella, la skill funciona pero sin favorita |

- **Coste:** gratis siempre hasta 1 000 000 de peticiones y 400 000 GB-s al mes.

### 3.3 Amazon DynamoDB
- **Dónde:** consola de AWS → DynamoDB, región **eu-west-1**.
- **Qué es:** una base de datos en forma de tabla. La Lambda no recuerda nada entre ejecuciones, así que
  lo que haya que recordar se guarda aquí.
- **Qué guarda:** una fila por usuario de Alexa con su parada favorita:

  | id (String, clave) | attributes |
  |---|---|
  | `amzn1.ask.account.XXXX` | `{"parada":"1501"}` |

- **Configuración:** tabla `titsa-alexa-favoritas`, clave `id`, capacidad **Provisioned 1/1** sin auto scaling.
- **Coste:** gratis siempre hasta 25 GB y 25 unidades de lectura/escritura provisionadas.

### 3.4 IAM (permisos)
- **Qué es:** el sistema de permisos de AWS. Por defecto la Lambda no puede tocar nada.
- **En tu caso:** al crear la Lambda, AWS crea un **rol** (por ejemplo `titsa-alexa-role-xxxx`) que le permite
  escribir registros en CloudWatch. Hay que añadirle una política para leer, escribir y borrar **solo** en la tabla de favoritas.
- **Coste:** gratis.

### 3.5 CloudWatch Logs
- **Qué es:** donde AWS guarda lo que la Lambda escribe (`console.log`) y sus errores.
- **Dónde:** Lambda → titsa-alexa → **Monitor → View CloudWatch logs**, o CloudWatch → Log groups → `/aws/lambda/titsa-alexa`.
- **Para qué:** es lo primero que hay que mirar si Alexa dice «Ha habido un problema con la respuesta de la skill».
- **Coste:** gratis hasta 5 GB de registros al mes. Con una retención de 1 semana se queda en unos pocos MB.

### 3.6 Billing y Budgets
- **Qué es:** la facturación de tu cuenta y las alertas de gasto.
- **Para qué:** ver cuándo acaba el plan gratuito, pasar al plan de pago antes de que acabe y recibir un aviso
  si algo empieza a costar dinero (*Zero spend budget*).

### 3.7 TITSA y el formato GTFS
- **Origen:** <https://www.titsa.com/Google_transit.zip> (datos abiertos, licencia CC-BY, vía datos.tenerife.es).
- **Formato:** GTFS, un ZIP de ~20 MB con ficheros `.txt`: `stops.txt` (paradas), `routes.txt` (líneas),
  `trips.txt` (viajes), `stop_times.txt` (horas de paso, el más grande), `calendar_dates.txt` (días de servicio).
- **Validez:** cada versión cubre unos 6 meses. La actual va del **09/12/2026 al 07/06/2027**.
- **Cómo se obtiene:** a mano, con el navegador, y se deja en la carpeta `gtfs/` del proyecto.
  El servidor de TITSA da problemas con descargas automáticas (certificado incompleto, bloqueo de programas
  como `curl` y cortes a mitad de descarga), así que el script no descarga nada.
- **Nombres:** al procesarlo se expanden las abreviaturas seguras (`STA.` → Santa, `GLEZ.` → González,
  `HOSP.` → Hospital, `I.E.S.` → IES…) para que Alexa las lea y las reconozca bien.
- **Solo horarios programados:** no hay tiempo real.

---

## 4. Cómo se conectan entre ellos

| Conexión | Cómo se establece | Dónde se configura |
|---|---|---|
| **Echo → Skill** | Misma cuenta de Amazon y skill en modo *Development* | Consola de Alexa → pestaña **Test** |
| **Skill → Lambda** | La skill llama al **ARN** de la Lambda | Consola de Alexa → **Build → Endpoint** |
| **Lambda acepta solo tu skill** | Disparador *Alexa Skills Kit* con **Skill ID verification** | Lambda → **Add trigger** |
| **Lambda acepta solo tu skill (2.ª barrera)** | Variable `SKILL_ID`; el código rechaza otros IDs | Lambda → **Configuration → Environment variables** |
| **Lambda → DynamoDB** | Variable `TABLA_FAVORITAS` + permiso en el rol | Lambda → variables y **Configuration → Permissions** |
| **Lambda → CloudWatch** | Automático (el rol lo trae por defecto) | No hay que hacer nada |
| **Horarios → Lambda** | Van **dentro** del ZIP, en `datos/` | Lambda → **Code → Upload from .zip** |

Los dos identificadores que unen todo:
- **Skill ID** (`amzn1.ask.skill.…`): sale de la consola de Alexa y se pega **en Lambda** (disparador y variable).
- **Function ARN** (`arn:aws:lambda:eu-west-1:…:function:titsa-alexa`): sale de Lambda y se pega **en la consola de Alexa** (Endpoint).

---

## 5. Puesta en marcha (una sola vez)

### Paso 0. Antes de empezar
- Cuenta de **Amazon Developer** con la skill creada (Spanish (Spain), Custom) e *interactions* ya configuradas.
- Cuenta de **AWS** (la del plan gratuito).
- En tu ordenador (WSL): `bash`, `python3`, `node` y `npm`.
- En la consola de AWS, elige arriba a la derecha la región **Europa (Irlanda) eu-west-1** y no la cambies.

### Paso 1. Generar el ZIP en tu ordenador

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
cd ~/titsa-alexa
git switch dev_manual
./actualizar_datos.sh
```

Al terminar verás algo así:

```
ZIP para Lambda: /home/.../titsa-alexa/dist/lambda.zip (235 ficheros, 4.4 MB)
Horarios válidos del 2026-12-09 al 2027-06-07.
```

Para ver los ficheros desde Windows: `explorer.exe .`

### Paso 2. Crear la tabla de DynamoDB
1. **DynamoDB → Tables → Create table**.
2. **Table name:** `titsa-alexa-favoritas`. **Partition key:** `id`, tipo **String**. Sin sort key.
3. **Table settings → Customize settings:**
   - **Capacity mode:** Provisioned.
   - **Read capacity:** Auto scaling **Off**, 1 unidad.
   - **Write capacity:** Auto scaling **Off**, 1 unidad.
4. **Create table** y espera a que el estado sea *Active*.

### Paso 3. Crear la función Lambda
1. **Lambda → Create function → Author from scratch**:
   - **Function name:** `titsa-alexa`
   - **Runtime:** Node.js 22.x
   - **Architecture:** arm64
   - **Create function**
2. **Code → Upload from → .zip file** → elige `dist/lambda.zip` → **Save**.
3. **Configuration → General configuration → Edit:** Memory **256 MB**, Timeout **0 min 8 s** → **Save**.
4. En la **consola de Alexa**, en la lista de skills, pulsa **Copy Skill ID** junto a tu skill.
5. **Configuration → Environment variables → Edit → Add environment variable:**
   - `TABLA_FAVORITAS` = `titsa-alexa-favoritas`
   - `SKILL_ID` = el Skill ID copiado
   - **Save**
6. **Configuration → Permissions** → clic en el **Role name** (se abre IAM) →
   **Add permissions → Create inline policy → JSON**. Pega esto, cambiando `TU_CUENTA` por el número de
   12 cifras de tu cuenta (menú de tu usuario, arriba a la derecha):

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
   **Next** → nombre `titsa-favoritas` → **Create policy**.
7. Vuelve a la Lambda → **Add trigger** → origen **Alexa** → **Alexa Skills Kit** →
   **Skill ID verification: Enable** → pega el Skill ID → **Add**.
8. Arriba a la derecha de la Lambda, copia el **Function ARN**.
9. **No** actives **Function URL**.
10. Opcional: **CloudWatch → Log groups → `/aws/lambda/titsa-alexa` → Actions → Edit retention setting → 1 week**.
    El grupo aparece tras la primera ejecución.

### Paso 4. Conectar la skill con la Lambda
En la **consola de Alexa**, dentro de tu skill:
1. **Build → Interaction Model → JSON Editor**: arrastra `skill-package/interactionModels/custom/es-ES.json`
   (o ábrelo con el Bloc de notas, copia y pega sustituyendo todo) → **Save** → **Build skill**.
   Espera a «Build Successful». Comprueba en **Slot Types → LISTA_PARADAS** que hay unos 2000 valores y no 6.
2. **Build → Invocations → Skill Invocation Name:** `horario de guaguas`.
3. **Build → Endpoint** → **AWS Lambda ARN** → pega el Function ARN en **Default Region** → **Save Endpoints**.
   Si da error de permisos, revisa que el disparador del paso 3.7 tenga exactamente el mismo Skill ID.

### Paso 5. Probar
1. Pestaña **Test** → cambia **Off** a **Development**.
2. Escribe: `abre horario de guaguas` → `parada 9181` → `sí`. Compara con la web o la app de TITSA.
3. Favorita: `guarda la parada 9181` → `sí` → `abre horario de guaguas`.
   En DynamoDB → tabla → **Explore table items** debe aparecer una fila.
4. En tu Echo (misma cuenta de Amazon, idioma **Español (España)**): «Alexa, abre horario de guaguas».
   En la app de Alexa aparece en **Más → Skills y juegos → Tus skills → Desarrollador**.

### Paso 6. Protección de costes
1. **Billing and Cost Management → Budgets → Create budget → Use a template → Zero spend budget**,
   con tu correo → **Create budget**.
2. En **Billing → Free tier / Free plan**, apunta la **fecha exacta de fin del plan gratuito**.
3. **Antes** de esa fecha: **Upgrade plan** (pasar a plan de pago). Ver [8.1](#81-costes-y-fechas-importantes).

---

## 6. Actualizar los horarios la próxima vez

**Cuándo:**
- Cuando Alexa empiece a decir «Aviso: los horarios caducan el …» (dos semanas antes).
- Como muy tarde antes del **07/06/2027** (validez de los datos actuales).
- Cuando TITSA anuncie cambios (horario de verano, líneas nuevas, festivos especiales).

**1. Descarga el GTFS con el navegador** y déjalo en `gtfs/` (como en el [Paso 1](#paso-1-generar-el-zip-en-tu-ordenador)).

**2. Desde tu terminal (WSL):**

```bash
cd ~/titsa-alexa
git switch dev_manual          # o la rama donde esté el código
./actualizar_datos.sh
```

Comprueba en la salida que pone `== Usando .../gtfs/<el ZIP nuevo>` y la nueva fecha de validez.
También acepta otra carpeta o un ZIP concreto: `./actualizar_datos.sh ruta/Google_transit.zip`.

**Luego, en la web:**
1. **Consola de AWS** (región eu-west-1) → **Lambda → titsa-alexa → Code → Upload from → .zip file** →
   `dist/lambda.zip` → **Save**. Es inmediato; no hay que pulsar nada más.
2. **Solo si han cambiado nombres de parada:** consola de Alexa → **Build → Interaction Model → JSON Editor** →
   pega el nuevo `es-ES.json` → **Save** → **Build skill**.
   Para saber si han cambiado: `git diff --stat skill-package/` (si sale modificado, hay cambios).
3. Prueba rápida en la pestaña **Test**: `abre horario de guaguas` → `parada 9181` → `sí`.

**No hace falta** tocar DynamoDB, IAM, el disparador, las variables ni el Endpoint: se configuran una sola vez.

---

## 7. Qué se actualiza y dónde

| Qué cambia | Fichero en tu ordenador | Dónde se sube | ¿Cada actualización? |
|---|---|---|---|
| GTFS de TITSA | `gtfs/` (lo dejas tú) | No se sube: lo procesa el script | **Sí** |
| Horarios | `lambda/datos/` → dentro de `dist/lambda.zip` | Lambda → Code → Upload .zip | **Sí** |
| Código de la skill | `lambda/*.js` → dentro de `dist/lambda.zip` | Lambda → Code → Upload .zip | Solo si cambia el código |
| Nombres de parada | `skill-package/interactionModels/custom/es-ES.json` | Alexa → JSON Editor → Build skill | Solo si TITSA añade o renombra paradas |
| Frases que entiende | `skill-package/interactionModels/custom/es-ES.json` | Alexa → JSON Editor → Build skill | Solo si se cambian frases |
| Skill ID, tabla, permisos | Configuración de AWS | Lambda / IAM / DynamoDB | No (una sola vez) |
| Endpoint (ARN) | Configuración de Alexa | Alexa → Build → Endpoint | No (salvo que crees otra Lambda) |

`gtfs/`, `lambda/datos/` y `dist/` **no se guardan en git** (están en `.gitignore`): se regeneran con el script.

---

## 8. Información adicional

### 8.1 Costes y fechas importantes

**Coste esperado: 0 $ al mes**, antes y después del plan gratuito, con un uso personal (unas decenas de consultas al día).

| Servicio | Límite gratuito permanente | Uso estimado |
|---|---|---|
| Lambda | 1 000 000 peticiones + 400 000 GB-s / mes | ~1 500 peticiones, ~100 GB-s |
| DynamoDB | 25 GB + 25 RCU / 25 WCU provisionadas | 1 fila, 1 RCU / 1 WCU |
| CloudWatch Logs | 5 GB / mes | Pocos MB |
| Consola de Alexa | Gratis | — |

Lo único que podría costar algo (céntimos) es elegir DynamoDB **On-demand** en lugar de **Provisioned**.

**Fechas:**

| Fecha | Qué pasa | Qué hacer |
|---|---|---|
| 08/12/2026 | Fin de Alexa-hosted para skills nuevas | Nada: ya usas Lambda propia |
| ~Marzo de 2027 (mira la fecha exacta en *Billing*) | Fin del plan gratuito de 6 meses (100 $ de créditos) | **Antes**, *Upgrade plan*. Si no, AWS cierra la cuenta y la skill deja de funcionar |
| ~24/05/2027 | Alexa empieza a avisar de la caducidad | Ejecutar `./actualizar_datos.sh` y subir el ZIP |
| 07/06/2027 | Caducan los horarios actuales | Igual que arriba, si no se hizo antes |

### 8.2 Privacidad y seguridad
- **No publiques la skill** ni la envíes a certificación: en *Development* solo funciona con tu cuenta de Amazon.
- Solo tu skill puede llamar a la Lambda (disparador con Skill ID + variable `SKILL_ID`).
- La Lambda **no tiene dirección pública** (sin Function URL).
- El permiso de DynamoDB solo vale para **una** tabla y tres acciones.
- La Lambda no se conecta a internet al responder: los horarios van dentro.
- El repositorio de GitHub puede ser **privado**: ya no se usa GitHub Pages.
- No guardes contraseñas ni claves de AWS en el repositorio.

### 8.3 Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| «No tengo horarios cargados…» | El ZIP subido no lleva `datos/` | Ejecuta el script y vuelve a subir `dist/lambda.zip` |
| «Los horarios que tengo caducaron el …» | Datos caducados | [Sección 6](#6-actualizar-los-horarios-la-próxima-vez) |
| «Ha habido un problema con la respuesta de la skill» | Error en la Lambda | Lambda → Monitor → CloudWatch logs |
| «The requested skill did not provide a valid response» | ARN mal pegado o disparador con otro Skill ID | Revisa pasos 3.7 y 4.3 |
| Error al guardar el Endpoint | Falta el disparador Alexa Skills Kit en la Lambda | Paso 3.7 |
| No guarda la favorita | Falta `TABLA_FAVORITAS` o el permiso IAM | Pasos 3.5 y 3.6 |
| `AccessDeniedException` en los logs | El ARN de la política IAM no coincide (región, cuenta o nombre de tabla) | Revisa el JSON del paso 3.6 |
| No reconoce nombres de parada | Modelo sin los ~2000 nombres o sin *Build* | Paso 4.1 |
| `ERROR: no hay ningún GTFS en .../gtfs/` | La carpeta está vacía | Descarga el ZIP con el navegador y cópialo a `gtfs/` |
| `ERROR: ... no es un ZIP válido` o `está dañado` | La descarga del navegador se cortó | Vuelve a descargarlo; el ZIP completo pesa unos 19–20 MB |
| `ERROR: ... le faltan stops.txt, ...` | No es el GTFS de TITSA o faltan ficheros | Descarga `Google_transit.zip` de titsa.com |
| La fecha de validez no cambia | Se usó un ZIP antiguo | Mira la línea `== Usando ...`; borra los ZIP viejos de `gtfs/` |
| El navegador no termina la descarga | El servidor de TITSA corta la conexión | Reinténtalo más tarde |
| El Echo no encuentra la skill | Otra cuenta de Amazon o idioma distinto | Misma cuenta y Español (España) |

### 8.4 Mapa de ficheros del proyecto

| Fichero | Para qué sirve |
|---|---|
| `gtfs/` | Donde dejas el GTFS descargado a mano (ZIP o `.txt`) |
| `actualizar_datos.sh` | Script de actualización: toma `gtfs/`, convierte y empaqueta (no descarga nada) |
| `preprocesado/preparar_gtfs.py` | Descomprime y comprueba el GTFS de `gtfs/` |
| `preprocesado/gtfs_a_json.py` | Convierte el GTFS en un JSON por parada, calendario, índice y modelo |
| `preprocesado/empaquetar.py` | Agrupa las paradas en 64 bloques y crea `dist/lambda.zip` |
| `lambda/index.js` | Diálogo con Alexa: intents, confirmaciones, favorita, `SKILL_ID` |
| `lambda/horarios.js` | Lee `datos/`, calcula las próximas salidas, aviso de caducidad |
| `lambda/buscador.js` | Búsqueda de paradas por nombre (sin tildes, palabras sueltas) |
| `lambda/favoritas.js` | Guarda y lee la favorita en DynamoDB |
| `lambda/package.json` | Dependencias (ask-sdk-core, ask-sdk-model) |
| `skill-package/interactionModels/custom/es-ES.json` | Modelo de interacción de la skill |
| `test/` | Pruebas en local (`probar.js`, `conversaciones.js`, `probar_favoritas.js`, `probar_buscador.js`, `probar_normalizacion.py`) |
| `README.md` | Guía general del proyecto |

Pruebas en local, si cambias código:

```bash
python3 test/crear_gtfs_ejemplo.py /tmp/gtfs.zip
python3 preprocesado/gtfs_a_json.py /tmp/gtfs.zip /tmp/salida skill-package/interactionModels/custom/es-ES.json
node test/probar.js /tmp/salida
(cd lambda && npm install) && node test/conversaciones.js /tmp/salida && node test/probar_favoritas.js
node test/probar_buscador.js && python3 test/probar_normalizacion.py
```

### 8.5 Limitaciones conocidas
- **Horarios programados, no en tiempo real:** si una guagua va con retraso, Alexa no lo sabe.
- **Actualización manual:** hay que descargar el GTFS con el navegador y ejecutar el script en tu ordenador.
- **Paradas con el mismo nombre** (una a cada lado de la calle): solo se distinguen por su número.
- **Una sola favorita** por usuario.
- Nombres de parada en mayúsculas o abreviados tal como los publica TITSA (por ejemplo «INTERCAMBIADOR STA.CRUZ»).

### 8.6 Glosario

| Término | Significado |
|---|---|
| **Skill** | «App» de Alexa |
| **Invocación** | Nombre con el que abres la skill («horario de guaguas») |
| **Intent** | Lo que el usuario quiere hacer (consultar, guardar, elegir) |
| **Slot** | Hueco variable dentro de una frase (número o nombre de parada) |
| **Slot type** | Lista de valores esperados para un slot (`LISTA_PARADAS`) |
| **Endpoint** | A quién llama la skill para responder (tu Lambda) |
| **Skill ID** | Identificador único de tu skill |
| **ARN** | Identificador único de un recurso de AWS (tu Lambda, tu tabla) |
| **Región** | Centro de datos de AWS; aquí, eu-west-1 (Irlanda) |
| **Rol / política IAM** | Permisos que tiene la Lambda |
| **GTFS** | Formato estándar de horarios de transporte público |
| **Development** | Estado de la skill sin publicar: solo funciona con tu cuenta |
