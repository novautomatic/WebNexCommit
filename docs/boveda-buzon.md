# Buzón de claves de la Bóveda

**Para qué sirve.** Guardar una clave en la Bóveda exige el código por correo y la contraseña maestra, y en la práctica el equipo se pasaba las claves por WhatsApp sin traspasarlas nunca. El buzón separa **guardar** de **ver**: cualquiera del equipo deja una clave sin abrir la bóveda, y queda cifrada hasta que alguien la abre y la archiva.

## Cómo se usa

1. **Desde el celular o el computador:** `/guardar-clave` (agrégala a la pantalla de inicio). Un cuadro para pegar o dictar todo el texto («Shopify de Dye Tales, usuario…, clave…»), «Rellenar campos» lo ordena, se elige proyecto o cliente y «Guardar en el buzón». No pide código ni contraseña maestra.
2. **Dictándoselo a Claude:** la herramienta `guardar_acceso` del conector (repo `back_chat_next`, `mcp-server/herramientas/boveda.js`). Claude ordena los datos y los deja en el buzón. La clave pasa por la conversación con Claude y queda en su historial: es el costo de dictarla; en `/guardar-clave` solo pasa por tu navegador.
3. **Archivar:** al abrir la Bóveda (código + contraseña maestra) aparece «Por archivar (N)». «Archivar» (o «Archivar todas») la pasa a la lista normal con su proyecto; «Descartar» la borra. Después se edita como cualquier clave.

La **primera vez** que alguien abre la Bóveda después de correr las migraciones, su navegador genera el par de llaves y activa el buzón sola. Hasta entonces `/guardar-clave` y `guardar_acceso` avisan que falta ese paso.

## Cómo está protegido

- La bóveda tiene un par de llaves ECDH P-256. La **pública** se entrega a cualquiera del equipo (`boveda_buzon_estado`); la **privada** vive en `boveda_config.clave_privada_sellada`, sellada con la llave de datos (DEK) como cada clave guardada. Solo se puede abrir con la bóveda abierta.
- Quien deja una clave la cifra con la llave pública y un par efímero por mensaje: ni el servidor, ni Supabase, ni quien la dejó pueden leerla después. En la base nunca hay texto plano.
- La tabla `boveda_buzon` no tiene permisos para el navegador: todo pasa por las funciones `boveda_buzon_*` (estado, activar, dejar, leer, archivar, descartar). Leer, archivar y descartar exigen el código por correo vigente (`boveda_verificada()`), como el resto de la bóveda. Archivar mueve la clave al buzón → bóveda en un solo paso (si falla no se pierde ni se duplica).
- El conector sigue sin poder leer la bóveda: `guardar_acceso` solo escribe y nunca devuelve la clave.
- Máximo 300 pendientes. Si alguien se va del equipo, lo que dejó pendiente sigue ahí (`equipo_id` queda en NULL).

## Formato del «sobre» (`boveda_buzon.sobre`)

`<llave efímera pública>.<iv>.<cifrado + tag>`, todo en base64 estándar.
- Llave pública de la bóveda: punto sin comprimir de P-256 (65 bytes) en base64 (`boveda_config.clave_publica`).
- Clave de cifrado: ECDH(efímera, pública) → HKDF-SHA256 (sal vacía, `info = "nexcommit-boveda-buzon-v1"`) → AES-GCM 256, IV de 12 bytes.
- Contenido: JSON `{sitio, usuario, clave, notas}`. El proyecto va aparte y en claro (`proyecto_id`, igual que en `boveda_entradas`).
- Implementaciones: navegador `src/lib/boveda.js` (`sellarParaBuzon`, `prepararAperturaBuzon`); back `mcp-server/buzon.js` en `back_chat_next`. Si cambias una, cambia la otra y sus pruebas.

## Archivos

- Migraciones (en orden): `20261221120100_boveda_buzon_1_tabla.sql`, `20261221120200_boveda_buzon_2_funciones.sql`.
- Panel: `src/pages/GuardarClave.jsx`, `src/pages/boveda/BuzonPendiente.jsx`, hooks `useBuzon*` en `src/hooks/boveda.js`, ordenador de texto `src/lib/parsearAcceso.js`.
- Ruta `/guardar-clave`: está en `vercel.json` y en `RESERVADOS` del back (`src/creador/slugs.js`), sin Clarity (grabaría las claves en pantalla) ni seguimiento de clics; como en `/admin`, GA solo ve la ruta, nunca el contenido.

## Aviso diario

Migración `20261221130100_boveda_buzon_aviso.sql`. El cron `boveda-buzon-avisar` corre cada hora (minuto 23) y llama a `boveda_buzon_avisar()`: de lunes a viernes desde las 10:00 (Santiago), si alguna clave lleva más de 2 días esperando y hoy aún no se avisó, deja un correo a los dueños por el sistema de Avisos (aviso «Bóveda · claves por archivar»; si alguien edita sus destinatarios en el panel → Avisos, se respetan). Solo lleva cantidades y la antigüedad, nunca el contenido. Se repite cada día hábil mientras haya claves viejas; al archivar o descartar todo, deja de salir. Prueba: `SELECT public.boveda_buzon_avisar(true);` (fuerza el envío si hay algo pendiente, aunque sea reciente).

## Fuera de esta versión

Recibir claves por el asistente de WhatsApp del equipo (la columna `via` ya admite `whatsapp`).
