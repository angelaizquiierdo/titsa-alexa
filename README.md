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

## Qué hay en este proyecto

| Carpeta | Qué es | Dónde se usa |
|---|---|---|
| `lambda/` | El código de la skill (JavaScript / Node.js): `index.js`, `horarios.js`, `buscador.js`, `package.json` | Pestaña **Code** de la consola de Alexa |
| `skill-package/interactionModels/custom/es-ES.json` | Las frases que Alexa entiende | Pestaña **Build → JSON Editor** |
| `preprocesado/gtfs_a_json.py` | Script en Python que trocea los horarios de TITSA | Lo ejecuta GitHub cada noche |
| `.github/workflows/` | La orden para que GitHub lo haga solo | GitHub |
| `test/` | Pruebas en local (no hace falta subirlas a Alexa) | Tu ordenador |

## Por qué hace falta GitHub

El archivo de horarios de TITSA es demasiado grande para que Alexa lo lea en los pocos
segundos que tiene para responder. Por eso, cada noche GitHub lo descarga, lo trocea en un
archivo pequeño por parada y lo publica en una web gratuita (GitHub Pages). Así, cuando le
preguntas a Alexa, solo descarga el archivo de esa parada.

```
TITSA (archivo grande) → GitHub, cada noche → 1 archivo pequeño por parada (web gratis)
                                                          ↑
Tú: «Alexa, …» → la skill busca la parada y lee su archivo → te responde
```

---

## PASO 1. Publicar los horarios en GitHub (una sola vez)

1. Crea una cuenta en https://github.com si no tienes.
2. Crea un repositorio **público** llamado exactamente `titsa-alexa`.
3. Sube todo el contenido de esta carpeta, incluida la carpeta oculta `.github`.
   La forma más fácil sin programas es **Add file → Upload files** y arrastrar las carpetas.
   Si `.github` no se sube por estar oculta, créala a mano con **Add file → Create new file**
   escribiendo como nombre `.github/workflows/actualizar-datos.yml` y pegando su contenido.
4. En el repositorio: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. Ve a la pestaña **Actions → Actualizar horarios TITSA → Run workflow** y espera a que salga en verde (1-3 minutos).
6. Comprueba que se abren en el navegador (cambia TU_USUARIO por tu usuario de GitHub):
   - `https://TU_USUARIO.github.io/titsa-alexa/info.json`: fechas de validez.
   - `https://TU_USUARIO.github.io/titsa-alexa/indice_paradas.json`: lista de paradas.

A partir de aquí se actualiza solo todas las noches.

## PASO 2. Configurar la skill en la consola de Alexa

Tu skill ya está creada (Spanish (Spain), Custom, Alexa-hosted Node.js). Ahora:

### 2.1 Frases que entiende (pestaña **Build**)
1. Menú izquierdo: **Interaction Model → JSON Editor**.
2. Abre en el navegador `https://TU_USUARIO.github.io/titsa-alexa/modelo-es-ES.json`
   (es el mismo `es-ES.json`, pero con **todos los nombres de parada reales** de TITSA,
   para que Alexa los reconozca mejor). Copia todo su contenido.
   *Si aún no tienes el Paso 1 hecho, puedes usar `skill-package/interactionModels/custom/es-ES.json`
   de este proyecto. Funciona, pero reconoce peor los nombres.*
3. Borra todo lo que hay en el editor, pega, y pulsa **Save** y después **Build skill**.
   Espera al mensaje «Build Successful» (1-2 minutos).
4. Menú izquierdo: **Invocations → Skill Invocation Name**. Debe poner `horario de guaguas`
   (o el nombre que prefieras, de dos palabras como mínimo). Si lo cambias: **Save** y **Build skill**.

### 2.2 Código (pestaña **Code**)
En el árbol de la izquierda verás la carpeta `lambda` con `index.js`, `package.json` y `util.js`.
1. Abre `index.js`, borra todo y pega el `lambda/index.js` de este proyecto.
2. Abre `package.json`, borra todo y pega el `lambda/package.json` de este proyecto.
3. Crea dos archivos nuevos dentro de `lambda` (icono de «New File», con la ruta `lambda/horarios.js` y `lambda/buscador.js`)
   y pega en cada uno su contenido.
4. En `horarios.js`, busca esta línea y pon tu usuario de GitHub:
   ```js
   const DATOS_URL = process.env.DATOS_URL || 'https://TU_USUARIO.github.io/titsa-alexa';
   ```
5. Pulsa **Save** y después **Deploy** (arriba a la derecha). Espera a «Deployment successful».
   `util.js` puedes dejarlo; no se usa.

### 2.3 Probar (pestaña **Test**)
1. Arriba, cambia el desplegable de **Off** a **Development**.
2. Escribe o di: `abre horario de guaguas`, y luego por ejemplo `La Paz`.
3. Ya funciona en todos los Echo conectados a tu misma cuenta de Amazon, sin publicarla.

Si algo falla: en la pestaña **Code**, el botón **CloudWatch Logs** muestra los errores.

---

## Detalles que tiene en cuenta
- Hora de Canarias (`Atlantic/Canary`) con horario de verano.
- Laborables, fines de semana y festivos según el calendario de TITSA.
- Guaguas que pasan después de medianoche.
- No anuncia viajes que terminan en esa parada.
- Búsqueda de nombres sin importar tildes ni mayúsculas, y también con palabras sueltas («hospital»).
- Si un nombre coincide con más de 5 paradas, pide un nombre más completo o el número.

## Limitaciones
- Son **horarios programados**, no tiempo real (TITSA no publica tiempo real en este conjunto de datos).
- Dos paradas con el mismo nombre exacto (una a cada lado de la calle) solo se distinguen por su número.

## Probar en local (opcional)
```bash
python test/crear_gtfs_ejemplo.py /tmp/gtfs.zip
python preprocesado/gtfs_a_json.py /tmp/gtfs.zip /tmp/salida skill-package/interactionModels/custom/es-ES.json
node test/probar.js /tmp/salida
(cd lambda && npm install) && node test/conversaciones.js /tmp/salida
```

Datos: TITSA, Transportes Interurbanos de Tenerife, a través de datos.tenerife.es (licencia CC-BY).
