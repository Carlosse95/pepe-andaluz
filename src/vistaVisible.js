// Cuánto se ve DE VERDAD de la pantalla. En iPhone/iPad, cuando sale el
// teclado, Safari no achica la página (100vh sigue siendo la pantalla entera):
// lo que se encoge es la "vista visible". Las ventanas que se medían con vh
// quedaban detrás del teclado y Safari arrastraba toda la página hacia arriba
// para enseñar lo que se escribía, hasta dejar la pantalla corrida.
//
// Aquí se publica esa medida en dos variables de CSS, que usan las ventanas
// (Agregar ítem, Mi perfil, confirmaciones) para caber arriba del teclado:
//   --alto-visible   alto que se ve (sin el teclado)
//   --arriba-visible cuánto se corrió la vista hacia abajo

// Con el iPhone Duo trabado (ver "trabada" abajo) lo fijo —encabezado, menú y
// "+"— se va con la página al deslizar. Ahí la página se desliza por dentro de
// #root (clase "desliza-dentro"). Por eso el resto de la app pregunta y mueve
// el desplazamiento con estas dos funciones, no con window directamente.
const porDentro = () => document.documentElement.classList.contains("desliza-dentro") && document.getElementById("root");
export const dondeVa = () => { const c = porDentro(); return c ? c.scrollTop : window.scrollY; };
export const irA = (top, suave) => (porDentro() || window).scrollTo({ top, behavior: suave ? "smooth" : "auto" });

export function seguirVistaVisible() {
  const vv = window.visualViewport;
  if (!vv) return;
  const raiz = document.documentElement;
  // Las listas y menús (Radix) también se miden con este alto: con CERO salían
  // aplastados, sin opciones (el menú del "+", los tipos, los calendarios). A
  // quien pregunte se le contesta el alto de la pantalla cuando viene en cero.
  const original = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height");
  const altoReal = () => (original?.get ? original.get.call(vv) : vv.height);
  if (original?.get && original.configurable) {
    Object.defineProperty(VisualViewport.prototype, "height", {
      ...original,
      get() { const alto = original.get.call(this); return alto < 100 ? window.innerHeight : alto; },
    });
  }
  let tecladoAbierto = false;

  // En el iPhone Duo abierto el teclado ocupa media pantalla y Safari no
  // siempre sube la página: al tocar los kilos de un pedido, el número y sus
  // botones − y + quedaban tapados y parecía que se habían trabado. Si el
  // campo que se acaba de tocar quedó detrás del teclado, se sube la página lo
  // justo para verlo. Solo al abrir el teclado o cambiar de campo, nunca
  // mientras se escribe, para no mover la pantalla con cada letra. Las ventanas
  // se acomodan solas con las variables de abajo.
  let espera = 0;
  const descubrirCampo = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const campo = document.activeElement;
      if (!tecladoAbierto || !campo?.matches?.("input, textarea")) return;
      if (campo.closest("[role=dialog], [role=alertdialog], .af-modal-overlay")) return;
      const caja = campo.getBoundingClientRect();
      // 80: la barra de flechas y palomita que va encima del teclado.
      const limite = vv.offsetTop + vv.height - 80;
      const tapado = Math.min(caja.bottom - limite, caja.top - vv.offsetTop - 80);
      if (tapado > 0) (porDentro() || window).scrollBy(0, tapado);
    }, 250);
  };
  document.addEventListener("focusin", descubrirCampo);
  document.addEventListener("focusout", () => setTimeout(() => medir(), 50));

  const medir = () => {
    // Al abrir el iPhone Duo con el teclado afuera, iOS se queda diciendo que
    // el alto visible es CERO, hasta cerrar la app (comprobado en el
    // simulador, iOS 27.2). Con eso la app creía tener el teclado siempre
    // abierto: escondía el "+" y dejaba las ventanas sin altura. Un alto así
    // no existe, y sin un campo tocado tampoco hay teclado.
    const trabada = altoReal() < 100;
    const campo = document.activeElement;
    const escribiendo = Boolean(campo?.matches?.("input, textarea, select, [contenteditable=true]"));
    const abierto = !trabada && escribiendo && vv.height < window.innerHeight - 120;
    // Ya trabado, así se queda hasta cerrar la app (aunque el teclado vuelva a
    // medir bien): por eso la clase se pone una vez y no se quita.
    if (trabada && /iPhone/.test(navigator.userAgent) && !porDentro()) {
      const y = window.scrollY;
      raiz.classList.add("desliza-dentro");
      window.scrollTo(0, 0);
      document.getElementById("root").scrollTop = y;
    }
    // Solo con el teclado de pantalla abierto. Sin teclado, las ventanas usan
    // la pantalla completa: al desplazarse, Safari del iPad a veces reporta
    // por un instante una vista más chica, y con esa medida el fondo oscuro
    // de las ventanas se quedaba cubriendo solo media pantalla.
    if (abierto) {
      raiz.style.setProperty("--alto-visible", `${Math.round(vv.height)}px`);
      raiz.style.setProperty("--arriba-visible", `${Math.round(vv.offsetTop)}px`);
      // Ya se mide justo lo visible: no hay que subir la ventana además.
      raiz.style.setProperty("--hueco-abajo", "0px");
    } else {
      raiz.style.removeProperty("--hueco-abajo");
      raiz.style.removeProperty("--alto-visible");
      raiz.style.removeProperty("--arriba-visible");
    }
    // Al cerrarse el teclado, Safari a veces deja la página corrida (con un
    // hueco abajo o el encabezado escondido). Se regresa a donde debe estar.
    if (tecladoAbierto && !abierto && porDentro()) window.scrollTo(0, 0);
    else if (tecladoAbierto && !abierto) {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(window.scrollX, Math.min(window.scrollY, max));
    }
    raiz.classList.toggle("teclado-abierto", abierto);
    const seAbrio = abierto && !tecladoAbierto;
    tecladoAbierto = abierto;
    if (seAbrio) descubrirCampo();
  };
  vv.addEventListener("resize", medir);
  vv.addEventListener("scroll", medir);
  medir();

  // Abrir o doblar el iPhone Duo con el teclado afuera (20 dic 2026,
  // reproducido en el simulador): el teclado se va, pero la página se queda
  // corrida hacia arriba ~230 px; los botones de arriba quedan fuera de la
  // pantalla y parece trabada. Al cambiar de pantalla se suelta el campo (lo
  // escrito se conserva) y se regresa la página a su lugar.
  let ancha = window.innerWidth >= 700;
  const alDoblar = () => {
    const ahora = window.innerWidth >= 700;
    if (ahora === ancha) return;
    ancha = ahora;
    if (!/iPhone/.test(navigator.userAgent)) return;
    const campo = document.activeElement;
    if (campo?.matches?.("input, textarea")) campo.blur();
    const acomodar = () => {
      medir();
      const max = Math.max(0, raiz.scrollHeight - window.innerHeight);
      const y = Math.min(Math.max(0, window.scrollY), max);
      // Un brinco de 1 px: si ya dice estar en su lugar, Safari no se mueve.
      window.scrollTo(0, y > 0 ? y - 1 : 1);
      window.scrollTo(0, y);
    };
    [60, 400, 1000].forEach((ms) => setTimeout(acomodar, ms));
  };
  window.addEventListener("resize", alDoblar);
}
