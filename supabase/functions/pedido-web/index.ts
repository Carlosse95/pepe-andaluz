// Pedidos que hace el cliente en la página (pepeandaluz.com).
//
// La página manda aquí lo que el cliente eligió y sus datos. Esta función:
// 1. Revisa todo (nada de confiar en la página: los PRECIOS se sacan otra vez
//    del menú de la app, `config-productos`; de la página solo se toma qué
//    platillo y cuánto).
// 2. Deja el pedido en el buzón `pedidos_web` (NUNCA escribe en `almacen`:
//    tendría que reescribir la lista entera y podría borrar pedidos).
// 3. Manda el aviso a los celulares del negocio.
// En la app, alguien lo acepta y entonces pasa a la lista de pedidos.
//
// Es pública (la página no tiene sesión). Para que no la llenen de basura:
// límite de pedidos por conexión y por teléfono, campo trampa para robots y
// tamaños máximos en todo.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });

type P = Record<string, unknown>;
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const numero = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const visible = (p: P) => p && !p.ocultoWeb && texto(p.nombre, 200).length > 0;
const uid = () => crypto.randomUUID();
const pesos = (n: number) => "$" + Math.round(n).toLocaleString("es-MX");

// Hoy en Mérida (la nube vive en UTC).
const hoyMerida = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Merida" }).format(new Date());
// La hora de ahora en Mérida, "HH:MM".
const horaMerida = () => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Merida", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
// Para hoy mismo: paellas, croquetas, alioli, bacalao, fabada y menudo; lo demás, con 24
// horas completas de anticipación. Y nada sale antes de 45 minutos. La página (menu-web/app.js)
// ya no deja elegirlo; aquí se revisa otra vez, con 5 minutos de tolerancia
// por lo que tarda en enviarse.
const MINUTOS_PREPARAR = 45, TOLERANCIA = 5;
const aMinutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const pideAnticipo = (p: P) => !/^\s*(croquetas?|alioli|bacalao|fabada|menudo)\b/i.test(texto(p.nombre, 80));
const masDias = (iso: string, d: number) => {
  const f = new Date(iso + "T12:00:00Z");
  f.setUTCDate(f.getUTCDate() + d);
  return f.toISOString().slice(0, 10);
};

async function huella(t: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pepe-web:" + t));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// Aviso propio de los pedidos de la página, distinto a los de pagos y cambios:
// a cada quien le llega con SU nombre ("Carlos, tienes un nuevo pedido").
async function avisar(cuerpo: string, tag: string, soloUsuario = "") {
  const { data: llaves } = await admin.from("push_llaves").select("*").eq("id", 1).maybeSingle();
  if (!llaves) return;
  webpush.setVapidDetails(llaves.contacto, llaves.publica, llaves.privada);
  const { data: activos } = await admin.from("perfiles").select("user_id, nombre").eq("activo", true);
  const nombreDe = new Map((activos || []).map((p) => [p.user_id, String(p.nombre || "").trim().split(/\s+/)[0]]));
  // En una prueba (con la clave secreta) solo le llega a quien la pidió.
  const ids = [...nombreDe.keys()].filter((id) => !soloUsuario || id === soloUsuario);
  if (!ids.length) return;
  const { data: subs } = await admin.from("push_suscripciones").select("*").in("user_id", ids);
  // Si la app está abierta y a la vista en ese aparato, ya le sale el aviso
  // de adentro; no se le manda el de afuera para que no le lleguen dos.
  const ahora = Date.now();
  const destino = (subs || []).filter((s) => !s.en_app_hasta || new Date(s.en_app_hasta).getTime() < ahora);
  let bien = 0, mal = 0;
  await Promise.all(destino.map(async (s) => {
    const nombre = nombreDe.get(s.user_id);
    const titulo = `${nombre ? nombre + ", tienes" : "Tienes"} un nuevo pedido`;
    // En compu: el aviso con su nombre, fijo hasta atenderlo y que abre la
    // sección de pedidos de la página. En iPhone/iPad ese mismo aviso NO
    // salía hasta abrir la app (13 min tarde, 27 nov 2026); con el formato
    // del aviso de pedido nuevo de la familia sí llega al momento (probado
    // con Carlos ese día, teléfono bloqueado). Así que ahí va ese formato.
    const compu = s.aparato === "Mac" || s.aparato === "Windows";
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(
          compu
            ? { title: titulo, body: cuerpo, tag, url: llaves.contacto, ir: "pedidos-web", fijo: true }
            : { title: "Nuevo pedido", body: "De la página: " + cuerpo, tag: "pedido-" + tag, url: llaves.contacto },
        ),
        { TTL: 60 * 60 * 12, urgency: "high" },
      );
      bien++;
    } catch (e) {
      mal++;
      const estado = (e as { statusCode?: number }).statusCode;
      if (estado === 404 || estado === 410) await admin.from("push_suscripciones").delete().eq("id", s.id);
    }
  }));
  console.log(`Aviso de pedido web: ${bien} enviados, ${mal} fallidos, ${(subs || []).length - destino.length} con la app abierta`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ error: "Solo POST" }, 405);

  let d: P = {};
  try {
    const crudo = await req.text();
    if (crudo.length > 20000) return responder({ error: "Pedido demasiado grande" }, 413);
    d = JSON.parse(crudo);
  } catch {
    return responder({ error: "No se entendió el pedido" }, 400);
  }
  // Campo trampa: una persona nunca lo ve ni lo llena; un robot sí.
  if (texto(d.empresa, 100)) return responder({ ok: true });

  // Prueba de punta a punta (solo con la clave de push_llaves): el pedido
  // entra de verdad, pero el aviso solo le llega a `solo_usuario`.
  let soloUsuario = "";
  const secreto = req.headers.get("x-secreto-prueba");
  if (secreto) {
    const { data: ll } = await admin.from("push_llaves").select("secreto_prueba").eq("id", 1).maybeSingle();
    if (!ll || secreto !== ll.secreto_prueba) return responder({ error: "Secreto incorrecto" }, 403);
    soloUsuario = texto(d.solo_usuario, 60) || "nadie";
  }

  // ---------- ¿Ya lo teníamos? ----------
  // Si se fue la señal, la persona lo manda otra vez con el mismo número de
  // intento: se le contesta que sí llegó, sin duplicarlo ni avisar de nuevo.
  const intento = /^[0-9a-f-]{36}$/i.test(String(d.intento || "")) ? String(d.intento).toLowerCase() : "";
  if (intento) {
    const { data: ya, error: errYa } = await admin.from("pedidos_web").select("id, total:pedido->total").eq("pedido->>intento", intento).limit(1);
    if (errYa) return responder({ error: "No pudimos recibir tu pedido. Intenta otra vez o escríbenos por WhatsApp." }, 503);
    if (ya?.length) return responder(soloUsuario ? { ok: true, total: ya[0].total, id: ya[0].id, repetido: true } : { ok: true, total: ya[0].total });
  }

  // ---------- Datos del cliente ----------
  const nombre = texto(d.nombre, 80);
  // México (o una página vieja, que no manda lada): 10 dígitos, como siempre.
  // Otro país: "+1 3055551234", con su lada, para que WhatsApp sí le llegue.
  const lada = String(d.lada || "52").replace(/\D/g, "").slice(0, 4) || "52";
  const digitos = String(d.telefono || "").replace(/\D/g, "").slice(0, 20);
  const nacional = lada === "52" ? digitos.replace(/^(?:521|044|045|52|01|1)(?=\d{10}$)/, "") :
    // En Argentina WhatsApp lleva un 9 después de la lada.
    lada === "54" && digitos.length === 10 ? "9" + digitos : digitos;
  const telefonoBien = lada === "52" || lada === "1" ? nacional.length === 10 : nacional.length >= 6 && (lada + nacional).length <= 15;
  const telefono = lada === "52" ? nacional : `+${lada} ${nacional}`;
  const fecha = texto(d.fecha, 10);
  const hora = texto(d.hora, 5);
  const aDomicilio = d.entrega === "domicilio";
  const direccion = aDomicilio ? texto(d.direccion, 300) : "";
  const ubicacion = aDomicilio ? texto(d.ubicacion, 1000) : "";
  const notasCliente = texto(d.notas, 1000);
  const hoy = hoyMerida();
  // El 24 y el 31 de diciembre no hay servicio a domicilio (17 dic 2026, igual que en la página).
  // Del 2 al 11 de enero de 2027 (la familia de viaje): solo para recoger y
  // máximo 2 pedidos al día, contando los de la app (Carlos, 29 dic 2026).
  // Igual en la página y en menu-publico.
  const enPausa = (dia: string) => dia >= "2027-01-02" && dia <= "2027-01-11";
  const TOPE_PAUSA = 2;
  const sinDomicilio = (dia: string) => ["12-24", "12-31"].includes(dia.slice(5)) || enPausa(dia);
  // Días llenos y días de solo bacalao (igual que en la página). El 23 y 24 dic
  // ya no están llenos para el bacalao: todavía hay para vender (22 dic 2026).
  const diaLleno = ["2026-12-20", "2026-12-25"].includes(fecha);
  // Días en que solo se acepta parte del menú: 23 y 24 dic solo bacalao; 30 y
  // 31 dic solo croquetas, bacalao y solomillo (29 dic 2026). Igual en la página.
  const finDeAno = ["2026-12-30", "2026-12-31"].includes(fecha);
  const soloBacalao = ["2026-12-23", "2026-12-24"].includes(fecha) || finDeAno;
  const seVendeEseDia = (nombre: string) => (finDeAno ? /^\s*(croquetas?|bacalao|solomillo)\b/i : /^\s*bacalao\b/i).test(nombre);
  const AVISO_BACALAO = finDeAno
    ? "Para el 30 y 31 de diciembre solo aceptamos pedidos de croquetas, bacalao y solomillo. Quita lo demás del pedido o elige otro día."
    : "Para el 23 y 24 de diciembre solo aceptamos pedidos de bacalao. Quita lo demás del pedido o elige otro día.";
  const falta =
    nombre.split(" ").filter((x) => x.length > 1).length < 2 ? "Escribe tu nombre completo." :
    !telefonoBien ? (lada === "52" || lada === "1" ? "Revisa tu WhatsApp: deben ser 10 dígitos. Si es de otro país, elige su lada." : "Revisa tu WhatsApp: el número no está completo.") :
    !/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha < hoy || fecha > masDias(hoy, 180) ? "Revisa el día del pedido." :
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora) ? "Revisa la hora del pedido." :
    hora < "09:00" || hora > "20:00" ? "Trabajamos de 9:00 a. m. a 8:00 p. m.: elige una hora en ese horario." :
    // Días de descanso: 25 de diciembre y 1 de enero (15 dic 2026, igual que en la página).
    diaLleno ? `${fecha === hoy ? "Por hoy" : "Para ese día"} ya no recibimos más pedidos. Elige otro día.` :
    fecha.slice(5) === "12-25" ? "El 25 de diciembre no laboramos. Elige otro día." :
    fecha.slice(5) === "01-01" ? "El 1 de enero no laboramos. Elige otro día." :
    // El 24 y el 31 de diciembre, hasta las 2:00 p. m. (igual que en la página).
    ["12-24", "12-31"].includes(fecha.slice(5)) && hora > "14:00" ? `El ${Number(fecha.slice(8))} de diciembre entregamos hasta las 2:00 p. m.: elige una hora más temprano.` :
    fecha === hoy && aMinutos(hora) < aMinutos(horaMerida()) + MINUTOS_PREPARAR - TOLERANCIA ? "Necesitamos al menos 45 minutos para prepararlo: elige una hora más tarde u otro día." :
    aDomicilio && sinDomicilio(fecha) ? "Ese día no tenemos servicio a domicilio: elige «Paso a recogerlo» u otro día." :
    aDomicilio && direccion.length < 10 ? "Escribe la dirección completa de entrega." :
    aDomicilio && ubicacion && !/^https?:\/\//i.test(ubicacion) && !/^-?\d{1,2}\.\d+,\s*-?\d{1,3}\.\d+$/.test(ubicacion) ? "Revisa la ubicación." : "";
  if (falta) return responder({ error: falta }, 400);
  if (enPausa(fecha)) {
    const { data: cuenta, error: errCuenta } = await admin.rpc("pedidos_por_dia", { desde: fecha, hasta: fecha });
    if (errCuenta) return responder({ error: "No pudimos recibir tu pedido. Intenta otra vez o escríbenos por WhatsApp." }, 503);
    if (((cuenta || [])[0]?.n || 0) >= TOPE_PAUSA) {
      return responder({ error: "Para ese día ya no tenemos lugar. Elige otro día.", lleno: true }, 400);
    }
  }

  // ---------- Límite contra abusos ----------
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "sin-ip";
  const ipHash = await huella(ip);
  const haceUnaHora = new Date(Date.now() - 3600 * 1000).toISOString();
  const [{ count: porIp }, { count: porTel }] = await Promise.all([
    admin.from("pedidos_web").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("creado_at", haceUnaHora),
    admin.from("pedidos_web").select("id", { count: "exact", head: true }).eq("pedido->>clienteTelefono", telefono).gte("creado_at", haceUnaHora),
  ]);
  if ((porIp || 0) >= 6 || (porTel || 0) >= 4) {
    return responder({ error: "Ya recibimos varios pedidos tuyos en esta hora. Escríbenos por WhatsApp y con gusto te atendemos." }, 429);
  }

  // ---------- Menú vigente (precios de la app, no de la página) ----------
  const { data: conf, error: errConf } = await admin.from("almacen").select("valor").eq("clave", "config-productos").maybeSingle();
  if (errConf || !conf) return responder({ error: "No pudimos leer el menú. Intenta en un momento." }, 503);
  const c = (conf.valor || {}) as Record<string, P[]>;
  const paellas = (c.paellas || []).filter(visible);
  const extrasPaella = (c.extrasPaella || []).filter(visible);
  const platillos = (c.extras || []).filter(visible);
  const buscar = (lista: P[], id: unknown) => lista.find((x) => String(x.id) === String(id));

  const entrada = Array.isArray(d.items) ? (d.items as P[]) : [];
  if (!entrada.length) return responder({ error: "Tu pedido está vacío." }, 400);
  if (entrada.length > 40) return responder({ error: "Es un pedido muy grande: mándanoslo por WhatsApp y con gusto lo vemos.", whatsapp: true }, 400);
  const items: P[] = [];
  for (const it of entrada) {
    if (it.tipo === "paella") {
      if (soloBacalao) return responder({ error: AVISO_BACALAO }, 400);
      const p = buscar(paellas, it.id);
      const kg = numero(it.kg);
      if (!p) return responder({ error: "Una paella de tu pedido ya no está disponible. Revisa tu pedido y envíalo otra vez.", cambio: true }, 409);
      if (kg > 60) return responder({ error: "Para más de 60 kg de una paella, mándanos tu pedido por WhatsApp y con gusto lo vemos.", whatsapp: true }, 400);
      if (kg < 1 || kg % 1 !== 0) return responder({ error: `Las paellas van por kilo entero: quita la ${texto(p.nombre, 80)} y agrégala otra vez.` }, 400);
      const precioKg = numero(p.precioKg);
      // Extras: el cliente elige cuántos de cada uno (desde el 21 nov 2026).
      // Una página vieja en caché no manda cantidad: entonces se cobra como
      // antes, uno por kilo, que es lo que esa persona vio.
      const extras: P[] = [];
      for (const e of (Array.isArray(it.extras) ? (it.extras as P[]) : []).slice(0, 40)) {
        const x = buscar(extrasPaella, e.id);
        // Ya no está a la venta: se le dice. Antes se quitaba sin avisar.
        if (!x) return responder({ error: "Un extra de tu paella ya no está disponible. Revisa tu pedido y envíalo otra vez.", cambio: true }, 409);
        const sinCantidad = e.cantidad === undefined || e.cantidad === null;
        const pedidos = sinCantidad ? kg : numero(e.cantidad);
        if (!sinCantidad && (pedidos < 1 || pedidos > 20 || pedidos % 1 !== 0)) {
          return responder({ error: "Revisa la cantidad de los extras." }, 400);
        }
        extras.push({ id: uid(), extraId: String(x.id), nombre: texto(x.nombre, 80), precio: numero(x.precio), cantidad: pedidos });
      }
      const sumaExtras = extras.reduce((a, e) => a + numero(e.precio) * numero(e.cantidad), 0);
      items.push({
        id: uid(), tipo: "paella", paellaId: String(p.id), paellaNombre: texto(p.nombre, 80),
        kg, precioKg, extras, subtotal: kg * precioKg + sumaExtras,
        enPaellera: kg >= 3, paelleraDevuelta: false,
      });
    } else {
      const x = buscar(platillos, it.id);
      const cantidad = numero(it.cantidad);
      if (!x) return responder({ error: "Un platillo de tu pedido ya no está disponible. Revisa tu pedido y envíalo otra vez.", cambio: true }, 409);
      if (cantidad > 100) return responder({ error: `Para más de 100 de ${texto(x.nombre, 80)}, mándanos tu pedido por WhatsApp y con gusto lo vemos.`, whatsapp: true }, 400);
      if (cantidad <= 0 || cantidad % 1 !== 0) return responder({ error: `Revisa la cantidad de ${texto(x.nombre, 80)}.` }, 400);
      if (soloBacalao && !seVendeEseDia(texto(x.nombre, 80))) return responder({ error: AVISO_BACALAO }, 400);
      // Sin tortilla española el 24 (agotada, 15 dic 2026) y el 31 de diciembre
      // de 2026 (no se prepara ese día, 28 dic 2026). Igual en menu-web/app.js.
      if ((fecha === "2026-12-24" || fecha === "2026-12-31") && /^\s*tortilla/i.test(texto(x.nombre, 80))) return responder({ error: `Para el ${fecha === "2026-12-31" ? "31" : "24"} de diciembre no tenemos tortilla española. Quítala del pedido o elige otro día.` }, 400);
      const faltan24 = fecha === hoy || (fecha === masDias(hoy, 1) && aMinutos(hora) < aMinutos(horaMerida()) - TOLERANCIA);
      if (faltan24 && pideAnticipo(x)) return responder({ error: `${texto(x.nombre, 80)} se pide con 24 horas de anticipación: elige otra hora u otro día, o quítalo del pedido.` }, 400);
      const precio = numero(x.precio);
      items.push({
        id: uid(), tipo: "extra", extraId: String(x.id), nombre: texto(x.nombre, 80),
        unidad: texto(x.unidad, 30) || "pieza", piezasPorUnidad: numero(x.piezasPorUnidad),
        cantidad, precio, subtotal: cantidad * precio,
      });
    }
  }
  const total = items.reduce((a, it) => a + numero(it.subtotal), 0);
  // La página manda el total que vio la persona. Si un precio cambió mientras
  // tanto, se le avisa antes de recibirlo. (Una página vieja no lo manda.)
  if (typeof d.visto === "number" && Math.abs(d.visto - total) > 0.5) {
    return responder({ error: `Un precio cambió y el total ahora es ${pesos(total)}. Revisa tu pedido y, si estás de acuerdo, envíalo otra vez.`, cambio: true }, 409);
  }

  // ---------- El pedido, con la misma forma que los de la app ----------
  const cliente = { id: uid(), nombre, telefono, direccion, ubicacion, createdAt: new Date().toISOString() };
  const notas = [
    "🌐 Pedido desde la página web",
    notasCliente,
    aDomicilio ? "Costo de envío: por confirmar con el cliente." : "",
    d.promos ? "Sí quiere recibir promociones." : "",
  ].filter(Boolean).join("\n");
  const pedido = {
    id: uid(), origen: "web", ...(intento ? { intento } : {}),
    clienteId: cliente.id, clienteNombre: nombre, clienteTelefono: telefono,
    items, total, fecha, hora,
    entrega: aDomicilio, direccion, ubicacion,
    envio: 0, recogerPaellera: false, costoRecoleccion: 0, descuentoEnvio: 0, descuentoRecoleccion: 0,
    mostrarPrecioNormal: false, iva: false,
    abonos: [], pagado: 0, saldo: total, estadoPago: "pendiente", estado: "pendiente",
    notas, terminos: "", createdAt: Date.now(),
  };

  const { data: fila, error } = await admin.from("pedidos_web").insert({ pedido, cliente, ip_hash: ipHash }).select("id").single();
  if (error) {
    console.error("No se pudo dejar el pedido web:", JSON.stringify(error));
    return responder({ error: "No pudimos recibir tu pedido. Intenta otra vez o escríbenos por WhatsApp." }, 500);
  }

  // El aviso se manda en segundo plano: el cliente ve "pedido recibido" sin
  // esperar a los celulares. El pedido ya quedó; el aviso no es crítico.
  const envioAviso = avisar(
    // Corto: el iPhone ya agrega "from Pepe Andaluz". El resto se ve en la app.
    `${nombre.split(" ").slice(0, 2).join(" ")} · ${pesos(total)}`,
    "web-" + fila.id,
    soloUsuario,
  ).catch((e) => console.error("No se pudo mandar el aviso:", String(e)));
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(envioAviso);
  else await envioAviso;

  return responder(soloUsuario ? { ok: true, total, id: fila.id } : { ok: true, total });
});
