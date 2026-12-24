// ---------------------------------------------------------------------
// Módulo de nube: Supabase (base de datos + usuarios).
//
// Si src/config.js no tiene llaves, todo cae en modo local:
// `almacen` delega en window.storage (localStorage) y no hay login.
// ---------------------------------------------------------------------

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

export const nubeActiva = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// NINGUNA consulta a la nube puede quedarse esperando para siempre.
//
// En iPhone, si la app se va a segundo plano a media subida, a veces la
// petición ni termina ni falla: se queda colgada. El 5 oct 2026 eso trabó la
// fila de guardados del celular de Pepe: un pago que registró a las 2 pm
// nunca salió de su celular, sin ningún aviso, y su celular dejó de recibir
// los cambios de los demás. Con este tope, una petición que no contesta se
// corta, cuenta como error y se reintenta.
// Subir pedidos (casi 4 MB) por datos lentos puede tardar; por eso escribir
// tiene más margen que leer.
const fetchConTope = (input, init = {}) => {
  const metodo = (init.method || "GET").toUpperCase();
  const ms = metodo === "GET" || metodo === "HEAD" ? 45000 : 90000;
  const control = new AbortController();
  const tope = setTimeout(() => control.abort(new Error("La nube no contestó a tiempo")), ms);
  if (init.signal) {
    if (init.signal.aborted) control.abort(init.signal.reason);
    else init.signal.addEventListener("abort", () => control.abort(init.signal.reason), { once: true });
  }
  return fetch(input, { ...init, signal: control.signal })
    .then(conVencimientoLocal)
    .finally(() => clearTimeout(tope));
};

// La sesión vence según el reloj DE ESTE APARATO, no el del servidor.
//
// Supabase manda la hora exacta de vencimiento (expires_at) medida con SU
// reloj, y la librería la compara con el reloj del aparato. Si el reloj del
// aparato va adelantado una hora o más (pasó con el iPad el 11 oct 2026), una
// sesión recién renovada le parece ya vencida: la vuelve a renovar, y otra
// vez, ~30 veces por minuto, hasta que Supabase lo frena (429) y termina
// cerrando la sesión, y la app te saca.
//
// Aquí se reescribe esa hora con "ahora (en este aparato) + lo que dura", que
// es lo mismo que haría la librería si el servidor no la mandara. Así el
// vencimiento cuadra con el reloj del aparato aunque esté movido.
const conVencimientoLocal = async (resp) => {
  try {
    const url = typeof resp.url === "string" ? resp.url : "";
    if (!resp.ok || !url.includes("/auth/v1/token")) return resp;
    const datos = await resp.clone().json();
    if (!datos || typeof datos.expires_in !== "number") return resp;
    datos.expires_at = Math.round(Date.now() / 1000) + datos.expires_in;
    const encabezados = new Headers(resp.headers);
    encabezados.delete("content-length");
    encabezados.delete("content-encoding");
    return new Response(JSON.stringify(datos), { status: resp.status, statusText: resp.statusText, headers: encabezados });
  } catch {
    return resp;
  }
};

// ¿Hay internet hasta Supabase? Pregunta DIRECTO, sin pasar por la librería
// de Supabase. Sirve para distinguir "no hay internet" de "la librería se
// quedó trabada": el 6 oct 2026 el iPad se quedó minutos sin preguntar nada a
// la nube, con internet, y se destrabó solo de golpe. Cualquier respuesta
// (aunque sea "no autorizado") prueba que la red está bien.
export const probarConexion = async () => {
  if (!nubeActiva) return true;
  const control = new AbortController();
  const tope = setTimeout(() => control.abort(), 8000);
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: SUPABASE_ANON_KEY },
      cache: "no-store",
      signal: control.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(tope);
  }
};

export const supabase = nubeActiva
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { fetch: fetchConTope } })
  : null;

/* ------------------------- Almacenamiento ------------------------- */
// Misma interfaz que window.storage (get/set devuelven { key, value }),
// para que la app no tenga que distinguir entre local y nube.

export const almacen = {
  // Devuelve null cuando la clave NO EXISTE, y solo lanza error cuando algo
  // salió mal de verdad (sin internet, sesión caída, la base no contesta).
  //
  // La diferencia es crítica: quien llama usa "no existe" para sembrar los
  // valores de fábrica la primera vez. Antes las dos cosas llegaban como
  // error, así que un parpadeo de internet se confundía con "no hay nada" y
  // se sembraban los valores de fábrica ENCIMA del menú real. Así se perdió
  // el menú de Pepe.
  async get(key) {
    if (!nubeActiva) return window.storage.get(key);
    const { data, error } = await supabase.from("almacen").select("valor").eq("clave", key).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return { key, value: JSON.stringify(data.valor) };
  },

  // Devuelve `updatedAt`: la hora que quedó grabada en ESTA escritura.
  //
  // Quien guarda la necesita para anotarla como "ya la conozco" y no volver a
  // bajarse el archivo completo que él mismo acaba de escribir. Se pide de
  // regreso en vez de consultarla aparte a propósito: entre la escritura y
  // una segunda consulta puede colarse el guardado de otro aparato, y
  // entonces se anotaría la hora del otro y su cambio nunca se bajaría.
  // Pidiéndola en la misma operación, la hora es siempre la de uno.
  async set(key, value) {
    if (!nubeActiva) return window.storage.set(key, value);
    const { data, error } = await supabase
      .from("almacen")
      .upsert({ clave: key, valor: JSON.parse(value), updated_at: new Date().toISOString() })
      .select("updated_at")
      .maybeSingle();
    if (error) throw error;
    return { key, value, updatedAt: data ? data.updated_at : null };
  },

  // Guarda SOLO si en la nube sigue la versión `horaEsperada` (la que este
  // aparato conoce). Si otro aparato guardó en medio, no escribe nada y
  // devuelve { ok: false, updatedAt: <hora actual> } para que la app junte
  // los dos cambios. Con horaEsperada null guarda sin condición.
  // Devuelve { ok, updatedAt }.
  async setSi(key, value, horaEsperada) {
    if (!nubeActiva) {
      await window.storage.set(key, value);
      return { ok: true, updatedAt: null };
    }
    const { data, error } = await supabase.rpc("guardar_almacen_si", {
      p_clave: key,
      p_valor: JSON.parse(value),
      p_hora: horaEsperada || null,
    });
    if (error) throw error;
    return { ok: !!(data && data.ok), updatedAt: data ? data.updated_at : null };
  },

  // Igual que setSi, pero manda SOLO lo que cambió de una lista: los objetos
  // cambiados o nuevos (completos) y los ids quitados. Pedidos pesa 3.9 MB y
  // subirlo entero en cada cambio tardaba minutos en el iPad (6 oct 2026);
  // un pedido son unos cuantos KB. La base lo aplica con la misma condición
  // de hora, así que si alguien guardó en medio se rechaza y se junta igual.
  async setParcheSi(key, parche, horaEsperada) {
    const { data, error } = await supabase.rpc("guardar_parche_si", {
      p_clave: key,
      p_cambiados: parche.cambiados,
      p_borrados: parche.borrados,
      p_hora: horaEsperada,
    });
    if (error) throw error;
    return { ok: !!(data && data.ok), updatedAt: data ? data.updated_at : null };
  },

  // Solo la HORA del último cambio de cada clave, sin los datos. Devuelve
  // { clave: hora }.
  //
  // Es lo que la app consulta cada pocos segundos para saber si hace falta
  // bajar algo. Antes preguntaba trayéndose las listas completas —más de un
  // mega por ronda, veinte rondas por minuto— y eso se comió el internet
  // mensual de Supabase en unas horas cuando la lista de clientes creció.
  // Esta respuesta son unos cientos de bytes.
  //
  // La hora la pone sola la base de datos (disparador `almacen_set_updated_at`),
  // así que también se entera de los cambios hechos fuera de la app.
  async horas() {
    if (!nubeActiva) return null;
    const { data, error } = await supabase.from("almacen").select("clave,updated_at");
    if (error) throw error;
    const mapa = {};
    (data || []).forEach((fila) => { mapa[fila.clave] = fila.updated_at; });
    return mapa;
  },
};

/* --------------------- Copia local en el aparato --------------------- */
// Guarda en el celular la última versión que se bajó de cada clave, junto
// con su hora (`updated_at`). Al abrir la app, si la hora en la nube sigue
// siendo la misma, se usa la copia y no se baja nada.
//
// Por qué: al crecer el negocio, `pedidos` llegó a 4 MB (3,500 pedidos) y
// CADA vez que se abría o recargaba la app se bajaban todas las listas
// completas, casi 5 MB (unos 600 KB ya comprimidos), unas 45 veces al día.
// Todavía cabía en el plan gratis (5 GB al mes), pero crece con cada pedido
// nuevo. Medido el 24 sep 2026.
//
// Regla para que la copia nunca engañe: cada registro guarda el valor y la
// hora JUNTOS, y la hora nunca puede ser más nueva que el valor. Si hay duda,
// la hora queda vieja → no coincide con la nube → se vuelve a bajar. Lo peor
// que puede pasar es una descarga de más, nunca enseñar datos viejos.
//
// Va en IndexedDB y no en localStorage porque localStorage tiene un tope de
// ~5 MB y ya no cabría. Si IndexedDB falla (modo privado, sin espacio), todo
// sigue funcionando como antes: simplemente se baja de la nube.
const BD_COPIA = "pepe-andaluz-copia";
let bdCopia = null;
const abrirCopia = () => {
  if (!bdCopia) {
    bdCopia = new Promise((resolve, reject) => {
      const pet = indexedDB.open(BD_COPIA, 1);
      pet.onupgradeneeded = () => pet.result.createObjectStore("claves");
      pet.onsuccess = () => resolve(pet.result);
      pet.onerror = () => reject(pet.error);
      pet.onblocked = () => reject(new Error("IndexedDB bloqueada"));
    }).catch((e) => { bdCopia = null; throw e; });
  }
  return bdCopia;
};
const operarCopia = async (modo, accion) => {
  const bd = await abrirCopia();
  return new Promise((resolve, reject) => {
    const tx = bd.transaction("claves", modo);
    const pet = accion(tx.objectStore("claves"));
    tx.oncomplete = () => resolve(pet.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Safari en iPhone a veces deja colgada la apertura de IndexedDB sin avisar
// ni con éxito ni con error. La carga de la app espera a `leer`, así que sin
// este tope se quedaría en "Cargando pedidos" para siempre. Pasado el tiempo
// se hace como si no hubiera copia y se baja de la nube.
const conTope = (promesa, ms) =>
  Promise.race([promesa, new Promise((_, rej) => setTimeout(() => rej(new Error("copia local lenta")), ms))]);

/* ------------- Cambios que todavía no llegan a la nube ------------- */
// Cada cambio se apunta aquí ANTES de intentar subirlo, y se borra solo
// cuando la nube confirma que lo recibió. Si la subida falla, se corta el
// internet o se cierra la app, el cambio NO se pierde: al volver a abrir se
// sube (juntándolo con lo que otros hayan cambiado mientras). Se guarda
// también la versión de la nube de la que salió (`base`), que es lo que
// permite juntarlo bien después.
const BD_PENDIENTES = "pepe-andaluz-pendientes";
let bdPendientes = null;
const abrirPendientes = () => {
  if (!bdPendientes) {
    bdPendientes = new Promise((resolve, reject) => {
      const pet = indexedDB.open(BD_PENDIENTES, 1);
      pet.onupgradeneeded = () => pet.result.createObjectStore("p");
      pet.onsuccess = () => resolve(pet.result);
      pet.onerror = () => reject(pet.error);
      pet.onblocked = () => reject(new Error("IndexedDB bloqueada"));
    }).catch((e) => { bdPendientes = null; throw e; });
  }
  return bdPendientes;
};
const operarPendientes = async (modo, accion) => {
  const bd = await abrirPendientes();
  return new Promise((resolve, reject) => {
    const tx = bd.transaction("p", modo);
    const pet = accion(tx.objectStore("p"));
    tx.oncomplete = () => resolve(pet && pet.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

// Por clave, las operaciones van en fila: un "borrar" (ya se subió) nunca
// puede quedar antes de un "guardar" anterior que tardó más, o al volver a
// abrir se re-subiría algo que ya estaba en la nube.
const filaPendientes = {};
const enFila = (clave, op) => {
  const sig = (filaPendientes[clave] || Promise.resolve()).then(op, op);
  filaPendientes[clave] = sig.catch(() => {});
  return sig;
};

// Espera a que todo lo apuntado ya esté escrito en el aparato. Se usa antes
// de recargar la app sola: así ningún cambio se queda a medio apuntar.
export const esperarApuntes = () =>
  conTope(Promise.all(Object.values(filaPendientes)), 6000).catch(() => {});


export const pendientesLocales = {
  // registro: { value, base: {raw, hora} | null, borrados: [ids], desde }
  guardar(clave, registro) {
    if (!nubeActiva || typeof indexedDB === "undefined") return Promise.resolve();
    return enFila(clave, async () => {
      try { await conTope(operarPendientes("readwrite", (s) => s.put(registro, clave)), 5000); } catch { /* sin copia */ }
    });
  },
  borrar(clave) {
    if (typeof indexedDB === "undefined") return Promise.resolve();
    return enFila(clave, async () => {
      try { await conTope(operarPendientes("readwrite", (s) => s.delete(clave)), 5000); } catch { /* nada */ }
    });
  },
  async todos() {
    if (!nubeActiva || typeof indexedDB === "undefined") return {};
    try {
      const bd = await conTope(abrirPendientes(), 3000);
      return await conTope(new Promise((resolve, reject) => {
        const tx = bd.transaction("p", "readonly");
        const st = tx.objectStore("p");
        const salida = {};
        const cur = st.openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) { salida[c.key] = c.value; c.continue(); } else resolve(salida);
        };
        cur.onerror = () => reject(cur.error);
      }), 5000);
    } catch {
      return {};
    }
  },
};

export const copiaLocal = {
  // { value, hora } o null si no hay copia o no se pudo leer.
  async leer(clave) {
    if (!nubeActiva || typeof indexedDB === "undefined") return null;
    try {
      const r = await conTope(operarCopia("readonly", (s) => s.get(clave)), 1500);
      return r && typeof r.value === "string" && r.hora ? r : null;
    } catch {
      return null;
    }
  },
  // `hora` debe ser la del valor que se guarda, o una ANTERIOR (nunca posterior).
  async guardar(clave, value, hora) {
    if (!nubeActiva || !hora || typeof value !== "string" || typeof indexedDB === "undefined") return;
    try {
      await operarCopia("readwrite", (s) => s.put({ value, hora }, clave));
    } catch { /* sin copia: la próxima vez se baja de la nube */ }
  },
  async borrarTodo() {
    if (typeof indexedDB === "undefined") return;
    try {
      await operarCopia("readwrite", (s) => s.clear());
    } catch { /* nada que borrar */ }
  },
};

// Escucha cambios hechos desde OTROS dispositivos (tiempo real).
// callback(clave): solo avisa QUÉ cambió; quien escucha baja esa clave.
//
// Antes se escuchaba la tabla `almacen` directo y el aviso traía la fila
// COMPLETA. Con `pedidos` pesando más de 4 MB, la base tenía que empaquetar
// esos 4 MB por cada guardado y por cada aparato conectado: se saturaba, los
// guardados se cancelaban a los 8 segundos ("no se pudo guardar en la nube"
// con internet perfecto) y el propio tiempo real se caía, así que los demás
// aparatos tardaban en enterarse. Medido el 27 sep 2026.
//
// Ahora se escucha `almacen_avisos`, que un disparador llena con solo la
// clave y la hora del cambio: unos bytes por aviso.
export const suscribirAlmacen = (callback) => {
  if (!nubeActiva) return () => {};
  const canal = supabase
    .channel("almacen-avisos")
    .on("postgres_changes", { event: "*", schema: "public", table: "almacen_avisos" }, (payload) => {
      const fila = payload.new && payload.new.clave ? payload.new : payload.old;
      if (fila && fila.clave) callback(fila.clave);
    })
    .subscribe();
  return () => supabase.removeChannel(canal);
};

/* ------------- Pedidos que llegan por WhatsApp (bot de IA) ------------- */
// El bot NUNCA escribe en `almacen`. Si lo hiciera tendría que reescribir la
// lista entera de pedidos y borraría los que la app todavía no conocía (ya
// pasó una vez). En vez de eso deja cada pedido en su propia fila, aquí, y
// la app los va pasando a la lista.

// Reclama los pedidos pendientes. El `update ... where incorporado = false`
// hace que, aunque haya varios dispositivos abiertos, cada pedido se lo
// quede uno solo: los demás reciben la lista vacía y no lo duplican.
export const reclamarPedidosWhatsApp = async () => {
  if (!nubeActiva) return [];
  const { data, error } = await supabase
    .from("pedidos_whatsapp")
    .update({ incorporado: true })
    .eq("incorporado", false)
    .select();
  if (error) throw error;
  return data || [];
};

// Si la app no alcanzó a guardarlo, el pedido se devuelve al buzón para
// reintentarlo más tarde en vez de perderse.
export const devolverPedidoWhatsApp = async (id) => {
  if (!nubeActiva) return;
  await supabase.from("pedidos_whatsapp").update({ incorporado: false }).eq("id", id);
};

// Avisa cuando el bot deja un pedido nuevo, para recogerlo al instante.
export const suscribirPedidosWhatsApp = (callback) => {
  if (!nubeActiva) return () => {};
  const canal = supabase
    .channel("pedidos-whatsapp-nuevos")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "pedidos_whatsapp" }, () => callback())
    .subscribe();
  return () => supabase.removeChannel(canal);
};

/* ------------- Pedidos que llegan desde la página (pepeandaluz.com) ------------- */
// La función `pedido-web` los deja en `pedidos_web` (nunca en `almacen`).
// Aquí NO se pasan solos a la lista: alguien los acepta o rechaza en la app.

// Los que esperan respuesta. Uno que se quedó "aceptando" más de 30 minutos
// (el aparato se cerró a la mitad) vuelve a contar como nuevo.
export const listarPedidosWeb = async () => {
  if (!nubeActiva) return [];
  const hace2min = new Date(Date.now() - 30 * 60000).toISOString(); // 30 min: lo que tarda revisarlo con el cliente
  const { data, error } = await supabase
    .from("pedidos_web")
    .select("id, pedido, cliente, estado, creado_at, resuelto_at")
    .or(`estado.eq.nuevo,and(estado.eq.aceptando,resuelto_at.lt.${hace2min})`)
    .order("creado_at", { ascending: true })
    .limit(30);
  if (error) throw error;
  return data || [];
};

// Los ya atendidos de la última semana, para la lista de "Atendidos".
export const listarPedidosWebRecientes = async () => {
  if (!nubeActiva) return [];
  const hace7dias = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { data, error } = await supabase
    .from("pedidos_web")
    .select("id, pedido, estado, creado_at, resuelto_at")
    .in("estado", ["aceptado", "rechazado"])
    .gte("creado_at", hace7dias)
    .order("resuelto_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
};

// Lo aparta para este aparato antes de pasarlo a la lista: si dos aparatos
// le dan "Aceptar" a la vez, solo a uno le regresa la fila; el otro recibe
// null y no lo duplica.
export const apartarPedidoWeb = async (id) => {
  if (!nubeActiva) return null;
  const hace2min = new Date(Date.now() - 30 * 60000).toISOString(); // 30 min: lo que tarda revisarlo con el cliente
  const { data, error } = await supabase
    .from("pedidos_web")
    .update({ estado: "aceptando", resuelto_at: new Date().toISOString() })
    .eq("id", id)
    .or(`estado.eq.nuevo,and(estado.eq.aceptando,resuelto_at.lt.${hace2min})`)
    .select("id, pedido, cliente");
  if (error) throw error;
  return (data && data[0]) || null;
};

// estado: "aceptado" | "rechazado" | "nuevo" (para devolverlo si no se pudo guardar).
export const marcarPedidoWeb = async (id, estado, userId) => {
  if (!nubeActiva) return;
  const cambios = estado === "nuevo"
    ? { estado, resuelto_at: null, resuelto_por: null }
    : { estado, resuelto_at: new Date().toISOString(), resuelto_por: userId || null };
  let q = supabase.from("pedidos_web").update(cambios).eq("id", id);
  // Rechazar: solo si nadie lo está aceptando ahora mismo. Uno que se quedó
  // "aceptando" más de 30 min (aparato cerrado a la mitad) sí se puede.
  // Devolverlo a "Por aceptar": solo si sigue apartado. Uno que ya aceptó otro
  // aparato no se regresa.
  if (estado === "nuevo") q = q.eq("estado", "aceptando");
  if (estado === "rechazado") {
    const hace2min = new Date(Date.now() - 30 * 60000).toISOString(); // 30 min: lo que tarda revisarlo con el cliente
    q = q.or(`estado.eq.nuevo,and(estado.eq.aceptando,resuelto_at.lt.${hace2min})`);
  }
  const { data, error } = await q.select("id");
  if (error) throw error;
  // Devuelve si de verdad cambió (false = otro aparato ya lo había atendido).
  return !!(data && data.length);
};

// Avisa al instante cuando llega uno (o cuando otro aparato lo resuelve).
export const suscribirPedidosWeb = (callback) => {
  if (!nubeActiva) return () => {};
  const canal = supabase
    .channel("pedidos-web")
    .on("postgres_changes", { event: "*", schema: "public", table: "pedidos_web" }, () => callback())
    .subscribe();
  return () => supabase.removeChannel(canal);
};

/* ------------- Bandeja de WhatsApp (conversaciones con clientes) ------------- */
// El bot solo apunta pedidos rutinarios; lo demás lo contesta Pepe desde
// aquí, porque el trato con él es lo que la gente busca del negocio.

export const listarConversaciones = async () => {
  if (!nubeActiva) return [];
  const { data, error } = await supabase
    .from("whatsapp_conversaciones")
    .select("*")
    .order("ultimo_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
};

export const listarMensajes = async (telefono) => {
  if (!nubeActiva) return [];
  const { data, error } = await supabase
    .from("whatsapp_mensajes")
    .select("*")
    .eq("telefono", telefono)
    .order("creado_at")
    .limit(300);
  if (error) throw error;
  return data || [];
};

// El envío pasa por el servidor: el token de WhatsApp no puede estar en la
// app, o cualquiera podría escribir a nombre del negocio.
export const enviarMensajeWhatsApp = async (telefono, texto) => {
  const { data } = await supabase.auth.getSession();
  const jwt = data && data.session && data.session.access_token;
  if (!jwt) throw new Error("Necesitas iniciar sesión para contestar.");

  const r = await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-enviar`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      authorization: `Bearer ${jwt}`,
    },
    body: JSON.stringify({ telefono, texto }),
  });
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(cuerpo.error || "No se pudo enviar el mensaje.");
  return true;
};

// Marca la conversación como vista para que deje de aparecer pendiente.
export const marcarConversacionLeida = async (telefono) => {
  if (!nubeActiva) return;
  await supabase
    .from("whatsapp_conversaciones")
    .update({ necesita_pepe: false, leido_at: new Date().toISOString() })
    .eq("telefono", telefono);
};

export const suscribirBandejaWhatsApp = (callback) => {
  if (!nubeActiva) return () => {};
  const canal = supabase
    .channel("bandeja-whatsapp")
    .on("postgres_changes", { event: "*", schema: "public", table: "whatsapp_mensajes" }, () => callback())
    .on("postgres_changes", { event: "*", schema: "public", table: "whatsapp_conversaciones" }, () => callback())
    .subscribe();
  return () => supabase.removeChannel(canal);
};

/* --------------------- Fotos de tickets (facturas) --------------------- */
// Las fotos NO van en `almacen`: ahí cada clave guarda un JSON completo que se
// reescribe entero en cada guardado, así que meter imágenes lo volvería
// pesadísimo. Van en Storage, en un bucket privado, y en el gasto solo se
// guarda la ruta.

// Las fotos del celular pesan ~2.2 MB cada una y el plan gratis da 1 GB de
// Storage: a ~70 MB al mes se llenaba en un año (medido sep 2026). Se achican
// a 2000 px por lado en JPEG antes de subir, que queda en unos 300-500 KB y
// se sigue leyendo perfecto (el lector de tickets no aprovecha más de ~1600
// px de todos modos). Si algo falla o no queda más ligera, se sube la
// original: más vale una foto pesada que perder el ticket.
const LADO_MAXIMO_FOTO = 2000;
const achicarFoto = async (archivo) => {
  try {
    if (!archivo.type || !archivo.type.startsWith("image/") || archivo.size < 600 * 1024) return archivo;
    const imagen = await createImageBitmap(archivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, LADO_MAXIMO_FOTO / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    lienzo.getContext("2d").drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    imagen.close && imagen.close();
    const blob = await new Promise((res) => lienzo.toBlob(res, "image/jpeg", 0.82));
    if (!blob || blob.size >= archivo.size) return archivo;
    return new File([blob], "ticket.jpg", { type: "image/jpeg" });
  } catch {
    return archivo;
  }
};

// Sube la foto y devuelve la ruta con la que después se recupera.
export const subirTicket = async (original) => {
  if (!nubeActiva) throw new Error("Sin conexión a la nube no se pueden guardar fotos.");
  const archivo = await achicarFoto(original);
  const ext = (archivo.name.split(".").pop() || "jpg").toLowerCase();
  // El nombre lleva la fecha para poder localizarlo desde el panel de Supabase
  // si algún día hay que buscarlo a mano.
  const ruta = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("tickets").upload(ruta, archivo, {
    contentType: archivo.type || "image/jpeg",
    upsert: false,
  });
  if (error) throw error;
  return ruta;
};

// Lee la foto del ticket y devuelve { tienda, fecha, total, confianza }.
// La lectura corre en el servidor porque la llave que la hace posible no puede
// estar en la app: cualquiera podría sacarla del navegador.
export const leerTicket = async (ruta) => {
  if (!nubeActiva || !ruta) return null;
  const { data, error } = await supabase.functions.invoke("leer-ticket", { body: { ruta } });
  if (error) {
    // El cuerpo del error trae el motivo en español; el genérico no dice nada.
    let motivo = "";
    try { motivo = (await error.context?.json())?.error || ""; } catch { /* sin cuerpo */ }
    throw new Error(motivo || "No se pudo leer el ticket.");
  }
  return data?.datos || null;
};

// El bucket es privado, así que para verla se pide una liga temporal.
export const verTicket = async (ruta) => {
  if (!nubeActiva || !ruta) return null;
  const { data, error } = await supabase.storage.from("tickets").createSignedUrl(ruta, 60 * 60);
  if (error) throw error;
  return data.signedUrl;
};

export const borrarTicket = async (ruta) => {
  if (!nubeActiva || !ruta) return;
  await supabase.storage.from("tickets").remove([ruta]);
};

/* ------------------- Recibos que se mandan al cliente ------------------- */
// WhatsApp no deja adjuntar un archivo desde una liga, así que el recibo se
// sube y en el mensaje va el enlace.

// Días que el enlace sigue sirviendo. Un año: un recibo de pago es el
// comprobante de que el cliente pagó, y lo puede querer buscar meses después
// —para su contabilidad, o porque se le perdió—. Con 30 días el enlace se
// moría antes que la necesidad, y el cliente veía un error sin entender por
// qué. No es eterno porque el recibo trae su nombre y su teléfono.
const DIAS_QUE_DURA_EL_RECIBO = 365;

export const subirRecibo = async (blob, nombreArchivo) => {
  if (!nubeActiva) throw new Error("Sin conexión a la nube no se puede compartir el recibo.");
  // La ruta lleva el pedido: si se vuelve a generar el mismo recibo se
  // reemplaza en vez de dejar copias sueltas acumulándose.
  const ruta = `${nombreArchivo}`.replace(/[^A-Za-z0-9._-]/g, "_");
  const { error } = await supabase.storage
    .from("recibos")
    .upload(ruta, blob, { contentType: "application/pdf", upsert: true });
  if (error) throw error;
  const { data, error: e2 } = await supabase.storage
    .from("recibos")
    .createSignedUrl(ruta, 60 * 60 * 24 * DIAS_QUE_DURA_EL_RECIBO);
  if (e2) throw e2;
  return data.signedUrl;
};

/* ----------------------------- Sesión ----------------------------- */

export const obtenerSesion = async () => {
  const { data } = await supabase.auth.getSession();
  return data.session || null;
};

// El aviso se pasa a la app "en el siguiente turno" (setTimeout) y no dentro
// del aviso mismo. La librería de Supabase ESPERA a que termine lo que se haga
// aquí antes de soltar la sesión, y la app aquí consulta su perfil a la nube:
// esa consulta necesita la sesión, que espera a la consulta. Es un abrazo
// mortal que Supabase documenta, y deja TODAS las consultas del aparato
// colgadas sin error (el iPad, 6 oct 2026). Así nunca se esperan entre sí.
export const alCambiarSesion = (callback) => {
  const { data } = supabase.auth.onAuthStateChange((evento, sesion) => {
    setTimeout(() => callback(sesion, evento), 0);
  });
  return () => data.subscription.unsubscribe();
};

export const iniciarSesion = async (email, password) => {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session;
};

// Al salir se borra la copia local: son los pedidos y clientes del negocio y
// no deben quedarse en un aparato donde ya no hay sesión.
export const cerrarSesion = () => {
  copiaLocal.borrarTodo();
  return supabase.auth.signOut();
};

/* ----------------------------- Perfiles ---------------------------- */

export const obtenerMiPerfil = async (userId) => {
  const { data, error } = await supabase.from("perfiles").select("*").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data;
};

export const listarPerfiles = async () => {
  const { data, error } = await supabase.from("perfiles").select("*").order("created_at");
  if (error) throw error;
  return data || [];
};

// El admin da de alta usuarios desde la app. Se usa un cliente aparte
// (sin persistir sesión) para que el signUp no cierre la sesión del admin.
export const crearUsuario = async (email, password, nombre, rol = "usuario") => {
  const clienteAlt = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await clienteAlt.auth.signUp({ email, password });
  if (error) throw error;
  if (!data.user) throw new Error("No se pudo crear el usuario.");
  // El trigger de la base crea el perfil desactivado; el admin lo activa y le pone nombre.
  const { error: e2 } = await supabase
    .from("perfiles")
    .update({ nombre: nombre || "", activo: true, rol })
    .eq("user_id", data.user.id);
  if (e2) throw e2;
  return data.user;
};

/* ------------------------ Cuenta de facturas ------------------------ */
// La cuenta "solo facturas" no puede leer el almacén (la base se lo niega).
// Solo tiene estas dos funciones: la lista de compras por facturar con los
// datos fiscales, y marcar una compra como facturada.
export const gastosPorFacturar = async () => {
  const { data, error } = await supabase.rpc("gastos_por_facturar");
  if (error) throw error;
  return data || { fiscal: {}, gastos: [] };
};

export const marcarGastoFacturado = async (id) => {
  const { data, error } = await supabase.rpc("marcar_gasto_facturado", { p_id: String(id) });
  if (error) throw error;
  return !!data;
};

export const actualizarPerfil = async (userId, cambios) => {
  const { error } = await supabase.from("perfiles").update(cambios).eq("user_id", userId);
  if (error) throw error;
};

// El admin le pone una contraseña nueva a un usuario (función cambiar-contrasena,
// que revisa en la nube que quien lo pide sea administrador).
export const cambiarContrasena = async (userId, password) => {
  const { data, error } = await supabase.functions.invoke("cambiar-contrasena", { body: { user_id: userId, password } });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
};

// ---------- Historial de movimientos ----------
// Una tabla donde solo se AGREGA: quién hizo qué y cuándo (pedidos, pagos,
// gastos, clientes). Nadie puede editar ni borrar una fila, ni el admin.
export const registrarMovimientos = async (filas) => {
  if (!nubeActiva || !filas.length) return;
  // Si un envío sí llegó pero la respuesta se perdió, al reintentar la
  // clave_local repetida se ignora en vez de duplicar la fila.
  const { error } = await supabase.from("movimientos").upsert(filas, { onConflict: "clave_local", ignoreDuplicates: true });
  if (error) throw error;
};

export const listarMovimientos = async ({ antesDe, limite = 150 } = {}) => {
  if (!nubeActiva) return [];
  let q = supabase.from("movimientos").select("*").order("creado_en", { ascending: false }).limit(limite);
  if (antesDe) q = q.lt("creado_en", antesDe);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
};

// ---------- Avisos con la app cerrada (Web Push) ----------
// La dirección de avisos de ESTE aparato queda a nombre de quien tiene la
// sesión abierta (la función de la base la reasigna si el aparato es
// compartido, como el iPad).
export const guardarSuscripcionPush = async (sus, aparato) => {
  if (!nubeActiva) return;
  const j = sus.toJSON();
  const { error } = await supabase.rpc("guardar_suscripcion_push", {
    p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_aparato: aparato || "",
  });
  if (error) throw error;
};

export const borrarSuscripcionPush = async (endpoint) => {
  if (!nubeActiva) return;
  await supabase.from("push_suscripciones").delete().eq("endpoint", endpoint);
};

// "Este aparato tiene la app abierta y a la vista": mientras dure, la nube
// no le manda el aviso de afuera (ya le sale el de adentro).
export const marcarEnApp = async (endpoint, enApp) => {
  if (!nubeActiva || !endpoint) return;
  await supabase.rpc("marcar_en_app", { p_endpoint: endpoint, p_en_app: !!enApp });
};

// Bitácora de errores (tabla errores_app): lo que truena en un aparato queda
// apuntado para revisarlo sin tener ese aparato en la mano. Si falla, nada.
export const reportarError = async (fila) => {
  if (!nubeActiva) return;
  try { await supabase.from("errores_app").insert(fila); } catch { /* sin red o sin sesión */ }
};

// Pide a la nube que avise a los demás de estos movimientos (ya subidos).
export const pedirAvisos = async (claves) => {
  if (!nubeActiva || !claves.length) return;
  await supabase.functions.invoke("enviar-avisos", { body: { claves } });
};

export const probarAvisos = async () => {
  if (!nubeActiva) return null;
  const { data, error } = await supabase.functions.invoke("enviar-avisos", { body: { prueba_propia: true } });
  if (error) throw error;
  return data;
};
