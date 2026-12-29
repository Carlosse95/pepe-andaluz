# Pepe Andaluz

App de pedidos para el negocio familiar de paellas del papá de Carlos (sureste
de México). React + Vite, casi todo en un solo archivo `src/AzafranApp.jsx`.
Publicada en **https://carlosse95.github.io/pepe-andaluz/** (GitHub Pages,
repo `Carlosse95/pepe-andaluz`, deploy automático al hacer `git push` a main,
tarda ~1-2 min). Nube: Supabase, proyecto `sykfhnznbneuipibatmx`.

Este archivo vive en el repo a propósito, para que sobreviva aunque la
carpeta se mueva de sitio (pasó el 21 de agosto de 2026: de
`~/Downloads/pepe-andaluz-app` a esta ubicación en iCloud).

## Dónde vive todo (desde el 21 de agosto de 2026)

```
~/Library/Mobile Documents/com~apple~CloudDocs/Pepe-Andaluz/
  pepe-andaluz-app/              ← este repo
  Respaldos-Pepe-Andaluz/        ← respaldos + .llave + respaldar.sh
  Archivo-viejo-antes-de-git/    ← un AzafranApp.jsx suelto de antes de usar git, sin uso práctico
```

Todo en una sola carpeta de iCloud, para que Carlos ya no tenga que acordarse
de dos rutas distintas.

## Reglas que no son opcionales

**1. Respaldo antes de tocar código o datos.** Correr:
```
~/Library/Mobile Documents/com~apple~CloudDocs/Pepe-Andaluz/Respaldos-Pepe-Andaluz/respaldar.sh
```
Carlos lo puso como condición después de un día en que se perdieron 111
gastos que no se pudieron reconstruir. No es "si aplica": es correrlo al
empezar y antes de cualquier cambio que escriba en Supabase. Usa la Edge
Function `respaldo` y la llave en `.llave` de esa misma carpeta — esa carpeta
está fuera del repo a propósito porque **el repo es público**. Nunca mover la
llave al repo ni imprimirla.

**2. Nunca tocar `src/config.js` con el servidor de Vite corriendo.**
Para probar en local se deja `src/config.js` en blanco (modo localStorage vía
`storageShim`). Vite recarga el módulo al vuelo: si se restaura el archivo
(`git checkout -- src/config.js`) mientras el servidor sigue arriba, la app
—que tenía datos de prueba en memoria— se reconecta a la Supabase real y en
el siguiente guardado **escribe los datos de prueba encima de los reales**.
Ya pasó una vez. Orden correcto: parar el servidor → cerrar la pestaña →
`git checkout -- src/config.js`.

**3. `almacen` se pisa entero al guardar.** En Supabase, la tabla `almacen`
guarda cada cosa (`pedidos`, `clientes`, `config-productos`, `gastos`...) como
un solo JSON completo en una fila. La app reescribe el arreglo entero desde su
copia en memoria — así que **borra cualquier cosa que no conociera**. Ningún
proceso externo (bot, script) debe escribir `almacen.pedidos` o
`almacen.clientes` directamente. El patrón correcto: dejar cada cosa nueva en
su propia tabla-buzón (ej. `pedidos_whatsapp`) y que la app la reclame
releyendo primero de la nube.

**3b. Guardado protegido (desde el 4 oct 2026).** Se perdieron dos pedidos
porque un aparato con la lista vieja (el iPad recién despertado) guardó
encima. Ahora:
- La app guarda con la RPC `guardar_almacen_si(clave, valor, hora)`: solo
  escribe si la nube sigue en la versión que ese aparato conoce. Si no,
  baja lo nuevo, junta con `fusionarVersiones` (por `id`) y reintenta.
  **Nunca volver a escribir `almacen` con un upsert a ciegas** desde la app.
- En `pedidos`, `clientes`, `presupuestos` y `gastos` (`LISTAS_PROTEGIDAS`)
  solo desaparece lo marcado con `marcarBorrados` (botón eliminar, o
  restaurar respaldo). Todo borrado nuevo debe llamar a `marcarBorrados`, o
  la red de seguridad lo volverá a poner.
- Red de seguridad en la base: el disparador `almacen_copiar_eliminados`
  copia a `almacen_eliminados` todo lo que desaparece de esas listas, con
  fecha. Para recuperar un pedido borrado: buscarlo ahí por `item_id` o
  `item->>'clienteNombre'` y volver a meter `item` a la lista.

**3c. Ningún cambio se queda en un celular en silencio (desde el 5 oct 2026).**
Un pago que Pepe registró nunca salió de su celular: la fila de subidas se
trabó en una petición colgada y todo lo de después se quedó ahí sin aviso (y
ese celular dejó de recibir cambios). Ahora:
- Todas las peticiones a Supabase tienen tope de tiempo (`fetchConTope` en
  `nube.js`: 45 s leer, 90 s escribir). Nada puede esperar para siempre.
- Cada cambio se apunta en IndexedDB (`pendientesLocales`) ANTES de subirlo,
  con la versión de la nube de la que salió, y se borra solo cuando la nube
  confirma. Al abrir la app, `recuperarPendientes` sube lo que quedó.
- `correrSubida`: si falla, el cambio NO se tira; reintenta cada 5 s, al
  volver a la app, al regresar internet y con un vigilante cada 30 s; una
  subida de más de 2 min se da por muerta.
- `LetreroNube`: solo sale (rojo, con X que lo oculta 5 min) si lleva >1 min fallando seguido o 2 min sin confirmar nada. En segundo plano (ir a WhatsApp) un corte no cuenta como falla; al volver se espera 1.5 s y se sube. Reintento cada 5 s.
- Mientras una clave tiene algo sin subir, no se le aplica lo de la nube
  (se junta al subir). Al juntar, un pedido cambiado en dos aparatos se junta
  campo por campo (y los pagos por id); `recalcularPagado` cuadra el saldo.
- **Si al chocar ya viene en fila OTRA versión de este aparato** (dos toques
  seguidos con la lista atrasada), esa versión también se junta con lo de la
  nube usando la misma base vieja, y se enseña (`subirUna`, rama del choque).
  Antes se subía tal cual contra la base nueva y regresaba lo que había
  cambiado el otro aparato (20 nov 2026: un pedido que Pepe puso en "Avisar"
  volvió a "Pendiente").

**4. Las fotos van en Supabase Storage, nunca en `almacen`.** Bucket privado
`tickets`. En el registro solo se guarda la ruta. Meter imágenes en `almacen`
lo volvería pesadísimo, por la razón del punto 3.

**5. `grep` a secas no sirve en esta máquina** — termina sin salida y sin
error, aunque el archivo sí tenga lo buscado. Usar siempre `/usr/bin/grep`.

**6. Cuidado con lo que se descarga en bucle: el plan gratis da 5 GB de
egress al mes.** El 25 de agosto de 2026 la organización entró en periodo de
gracia por pasarse (6.5 GB, 131%). La causa: la revisión de respaldo del
tiempo real volvía a bajar las SIETE claves completas cada 3 segundos con
solo tener la app abierta — 1.4 MB por ronda, ~908 MB/hora, 19,000 descargas
completas en un día. Empeoró seis veces al importar 2,930 contactos (clientes
pasó de ~90 KB a 532 KB).

Arreglado: ahora se pregunta solo `select clave, updated_at` (~600 bytes) y
se baja únicamente la clave que cambió; lo mismo al volver de segundo plano.
Quedó en ~0.69 MB/hora. La hora la pone sola la base con el disparador
`almacen_set_updated_at`, no la app: así también detecta cambios hechos por
fuera (scripts, consola de Supabase) y no depende del reloj del celular.

Segunda vuelta (28 de agosto de 2026): con eso ya arreglado, un día de
captura seguía gastando 293 MB — 8.6 GB/mes al ritmo de ese día. La causa era
otra: **quien guardaba se volvía a bajar su propio cambio.** Al guardar, la
hora de esa clave cambiaba, la revisión la veía distinta a la apuntada, creía
que había sido otro aparato y bajaba el archivo entero. Medido: 382 guardados
y 462 descargas completas el mismo día, casi uno a uno; `pedidos` pesa 1.1 MB,
así que eran ~263 MB solo en eso.

Arreglado haciendo que `almacen.set` devuelva el `updated_at` que dejó esa
escritura (`.select("updated_at")` en el mismo upsert) y que `persist` lo
anote en `horasVistas`. **Importante: la hora se pide de regreso en la misma
operación, NO con una consulta aparte** — entre una cosa y otra puede colarse
el guardado de otro aparato y entonces se anotaría la hora del otro y su
cambio no se bajaría nunca.

Tercera vuelta (25 de septiembre de 2026): `pedidos` creció a 4.2 MB (3,523
pedidos) y **cada apertura o recarga de la app bajaba todas las claves
completas**; ~45 aperturas al día. Se estimó en 265 MB/día multiplicando
conteo × `octet_length`, pero **el panel de Supabase marcó ~30 MB ese día**:
las respuestas van comprimidas (gzip) y el JSON se comprime ~8-9 veces. Para
estimar egress desde `edge_logs`, dividir los bytes crudos entre ~8, o mejor
confirmar en el panel (Organización → Usage → Egress per day), que es la
cifra real. Aun así se optimizó, porque crece con cada pedido:
`copiaLocal` (en `nube.js`, IndexedDB): se guarda cada clave con
su `updated_at` y al abrir solo se baja la que tenga hora distinta en la nube.
Regla de la copia: la hora guardada nunca puede ser más nueva que el valor
(se toma de `horas()` pedida ANTES del `get`, o del propio `set`); si hay
duda, la hora queda vieja y se vuelve a bajar. Se borra al cerrar sesión.

Storage (1 GB gratis): las fotos de tickets pesaban ~2.2 MB y sumaban ~70
MB/mes, así que el espacio se habría acabado en ~1 año. Desde el 25 sep 2026
`subirTicket` las achica a 2000 px en JPEG (~0.5 MB) antes de subirlas; si
falla, sube la original.

**Antes de agregar cualquier consulta que corra en bucle, calcular cuánto
pesa × cuántas veces por minuto.** La base de datos y el Storage están al 6%;
lo que se agota es el ancho de banda. Para medirlo de verdad: envolver
`window.fetch` en el navegador y sumar bytes, o revisar `edge_logs` agrupando
por `request.path` y `request.search`. Ojo con los `OPTIONS`: aparecen en los
registros pero son preflight, no traen datos — contar solo los `GET`.

Para probar cambios de permisos o de forma de consulta sin arriesgar a que la
app deje de guardar, se puede simular la sesión de un usuario en SQL:
`begin; set local role authenticated; set local request.jwt.claims =
'{"sub":"<user_id>","role":"authenticated"}'; ... ; rollback;`

## Cómo es Carlos (para calibrar el tono y el nivel de detalle)

Español, no programador, nuevo en GitHub/Supabase/terminal. Prefiere que
Claude ejecute directamente en vez de dar instrucciones para que él las siga.
Explicar en lenguaje llano, un paso a la vez. Usa Safari en iPhone/iPad/Mac
(ojo: `Cmd+Shift+R` en Safari abre Modo Lector, no recarga — el recargado
forzado es `Cmd+Option+R`). La app la usa principalmente su papá, desde el
celular.

**Sus instrucciones cortas admiten más de una lectura.** Ejemplo real: "dame
el número total, no por orden" sobre las croquetas se leyó como "no separes
por sabor" cuando la lectura correcta era "no me des el conteo de órdenes,
dame el total en piezas". Otro: "ya no se incrementa... la barra la quiero
así" sonaba a "quita el efecto" pero era "el efecto dejó de pasar y lo quiero
de vuelta" — casi lo contrario. Señal de alerta: instrucciones cortas sobre
cálculos/agregaciones, o con "ya no" + un verbo. Si hay dos lecturas
razonables y equivocarse es costoso (afecta varias secciones, difícil de
revertir), preferir la lectura más literal y menos destructiva, o preguntar
con un ejemplo concreto de cada interpretación antes de tocar código.

## Probando funciones de WhatsApp en el navegador de pruebas

El navegador sandbox (`mcp__Claude_Browser__*`) bloquea `window.open`
silenciosamente — sin error, sin pestaña nueva, sin request de red — incluso
en botones que sí funcionan en producción. No es un bug de la app. Para
verificar: monkey-patch de `window.open` vía `javascript_tool`
(`window.open = (url) => { window.__opens.push(url); return null; }`) y
disparar la acción con un clic real (`computer`, no `form_input`, en botones
reales). No reportar como roto solo porque no se abrió una pestaña.

## Pedidos desde la página (pepeandaluz.com) — desde el 18 nov 2026

La página (`../menu-web`) manda el pedido a la Edge Function pública
`pedido-web` (verify_jwt false). Esa función vuelve a sacar los precios de
`config-productos` (de la página solo toma qué y cuánto), limita abusos (6 por
conexión y 4 por teléfono por hora, campo trampa `empresa`), deja el pedido en
la tabla-buzón `pedidos_web` y manda el aviso push a los aparatos del negocio.
En la app tienen sección propia "Pedidos web" (`PedidosWebView`, segunda del menú, con numerito; reemplazó a "Mensajes", que era del bot pausado) y el letrero `LetreroPedidosWeb` en cualquier otra pantalla lleva ahí. Carlos pidió que NO se mezcle con la campana (historial). La ficha
`FichaPedidoWeb` tiene Llamar / WhatsApp, "Revisar y aceptar" y Rechazar.
Revisar y aceptar (desde el 20 nov 2026) = `apartarPedidoWeb` (estado
`aceptando`, para que dos aparatos no lo dupliquen) → `incorporarFilas(...,
{ soloCliente: true })` (solo da de alta al cliente) → se abre el formulario
como PEDIDO NUEVO ya lleno (`form.origen = "web"`, `form.webId = id de la
fila`) para ajustarlo con el cliente. Al guardar entra a la lista con folio,
se marca `aceptado` y se ofrece la confirmación ya con los cambios. Si se sale
sin guardar (`webEnRevision` + efecto sobre `view`), vuelve a `nuevo` y se
borra el borrador. Uno que se quede en `aceptando` más de 30 min vuelve a
salir (y se puede rechazar). En "Atendidos" se muestra el pedido como quedó
en la lista (busca por `webId` o por el id del pedido), no el de la página.

Al aceptar, el pedido entra a la lista y se abre para editar; al guardarlo ya
"no es nuevo", así que la confirmación se ofrece por la regla "pedido de la
página (`origen: "web"` o nota que empieza con 🌐) sin `avisosEnviados`"
(19 nov 2026: a un cliente real no se le ofreció). Horario: la página y la
función solo aceptan 09:00–20:00. Desde el 7 dic 2026, para hoy mismo solo
paellas, croquetas, alioli, bacalao, fabada y menudo (por nombre, en `pideAnticipo`; los
tres últimos solo si ya están hechos, lo confirma el negocio), y con 45 minutos mínimo;
todo lo demás se pide con 24 horas completas. El 24 y el 31 de diciembre se entrega solo hasta las 14:00
(`cierraDe` en la página y el mismo tope en la función; 9 dic 2026). El 25 de diciembre y el 1 de enero no se aceptan pedidos en la página (15 dic 2026); el 1 de enero tampoco en la app (`esDiaDescanso`, Carlos: "día de descanso"). La tortilla española no se vende para el 24 dic 2026 (agotada) ni para el 31 dic 2026 (no se prepara ese día; 28 dic 2026); reglas con fecha fija. Desde el 20 dic 2026 hay días llenos (`DIAS_LLENOS`: 20, 23, 24 y 25 dic; el 23 y 24 también en la app, `DIAS_LLENOS` de AzafranApp.jsx; manda sobre los de solo bacalao) y días con menú limitado (`DIAS_SOLO` en la página, `soloBacalao`/`seVendeEseDia` en la función): 23 y 24 dic 2026 solo bacalao; 30 y 31 dic 2026 solo croquetas, bacalao y solomillo (29 dic 2026). Del 2 al 11 ene 2027 (la familia de viaje): solo para recoger y máximo 2 pedidos al día contando los de la app; lo cuenta la función SQL `pedidos_por_dia` (pedidos de `almacen` + `pedidos_web` nuevo/aceptando), `menu-publico` devuelve `llenos` y `pedido-web` lo vuelve a revisar. En la app no se bloquea. La regla vive en DOS lados
(`menu-web/app.js` `revisarDia` y `pedido-web`): cambiar los dos. No aplica a
los pedidos que captura la familia en la app.

**Probar de punta a punta sin despertar a nadie:** mandar a `pedido-web` el
encabezado `x-secreto-prueba` (el de `push_llaves.secreto_prueba`) y
`solo_usuario: <user_id>` en el cuerpo: el pedido entra de verdad, pero el
aviso solo le llega a ese usuario (`solo_usuario: "nadie"` = sin aviso).
**Sin el encabezado se manda el aviso a TODA la familia** (pasó el 19 nov
2026 por un script de prueba mal hecho): revisar cada llamada antes de correrla. En los registros de la función queda
"Aviso de pedido web: N enviados, M fallidos". El título del aviso usa
`perfiles.nombre` (no el nombre personalizado del aparato): si está vacío,
llega "Tienes un nuevo pedido" sin nombre.

## Bot de WhatsApp con IA — pausado a propósito

Código en `supabase/functions/whatsapp-webhook/index.ts`. Funciona completo
(entiende el pedido, usa el menú real, dejaba el pedido en `pedidos_whatsapp`
para que la app lo recoja) salvo **enviar** mensajes: el número del negocio
está "Sin conexión" en WhatsApp Manager. Conectarlo por el camino directo de
Meta borraría la cuenta de WhatsApp Business del papá, con su historial —
**nunca intentar registrar el número desde WhatsApp Manager**, es
destructivo. Las salidas viables: un número nuevo dedicado solo al bot, o un
proveedor de coexistencia (360dialog, Wati, Twilio — normalmente de paga).
Carlos decidió pausar ahí.

## Comandos útiles

```bash
npm run dev              # servidor local (usar mcp__Claude_Browser__preview_start, no Bash)
npm run build             # antes de publicar, para revisar errores
~/Library/Mobile\ Documents/com~apple~CloudDocs/Pepe-Andaluz/Respaldos-Pepe-Andaluz/respaldar.sh
```

Verificar que el deploy de GitHub Pages ya se actualizó (no hay `gh` CLI en
todos los entornos): el hash que arma GitHub NO es el del build local (9 dic
2026), así que no esperar a que coincidan. Sacar el archivo publicado con
`curl -s https://carlosse95.github.io/pepe-andaluz/ | /usr/bin/grep -o 'assets/index-[^"]*\.js'`
y buscar dentro un texto del cambio.

## iPhone Duo: "se traba" (20 dic 2026)

Al abrir o doblar el Duo con el teclado afuera, iOS 27.2 se queda reportando `visualViewport.height = 0` hasta cerrar la app por completo (reproducido en el simulador, app instalada). Efectos: el "+" desaparecía, los menús de Radix salían aplastados y lo fijo se iba con la página al deslizar. `src/vistaVisible.js` lo detecta, contesta el alto de la pantalla y pasa a deslizar por dentro de `#root` (clase `desliza-dentro`). Por eso, para leer o mover el desplazamiento de la página usar `dondeVa()` / `irA()`, no `window.scrollY` / `window.scrollTo`.

## Producción del día (21 dic 2026)

Se abre en ventana (Hoy y Agenda). Picar un tamaño, una paella o un platillo desliza a la lista de pedidos que lo forman, con palomita. La palomita vive en el pedido: `hechos = { idDelProducto: cantidad }`; cuenta como hecho solo si la cantidad sigue igual. `firmarCambios` no firma un cambio que solo toca `hechos` (así no sale "cambió el pedido" ni va al Historial). Los días llenos (`DIAS_LLENOS` en AzafranApp.jsx) no aceptan pedidos nuevos, pero sí mover ahí uno que ya existe.

## Lo hecho: se escribe el total (22 dic 2026)

El número de cada platillo hecho (Inventario) es lo LIBRE: cada pedido lo descuenta al guardarse. Al ESCRIBIR un número (Existencias o Configurar) se toma como el total que hicieron: `ConfirmarTotalHecho` avisa cuánto está apartado (`apartadoDeHechas`: pedidos de hoy en adelante, sin entregar, que descontaron) y guarda total − apartado. Los botones + / − siguen sumando y restando sin preguntar. "Bacalao Medio kilo" descuenta 0.5 kg del Bacalao (`kiloCompletoDe`).
