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
export function seguirVistaVisible() {
  const vv = window.visualViewport;
  if (!vv) return;
  const raiz = document.documentElement;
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
      if (tapado > 0) window.scrollBy(0, tapado);
    }, 250);
  };
  document.addEventListener("focusin", descubrirCampo);

  const medir = () => {
    const abierto = vv.height < window.innerHeight - 120;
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
    if (tecladoAbierto && !abierto) {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(window.scrollX, Math.min(window.scrollY, max));
    }
    const seAbrio = abierto && !tecladoAbierto;
    tecladoAbierto = abierto;
    if (seAbrio) descubrirCampo();
  };
  vv.addEventListener("resize", medir);
  vv.addEventListener("scroll", medir);
  medir();
}
