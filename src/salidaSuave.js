import * as React from "react";

// Ventanas que se van suave aunque las quiten de golpe (12 dic 2026).
//
// Casi todas las ventanas de la app se dibujan así: {abierta && <Dialog open>}.
// Al cerrarlas (la X, Cancelar, Guardar) la pantalla las BORRA en ese mismo
// instante, y ninguna animación alcanza a correr: se cerraban "de golpe".
//
// Aquí, justo antes de que se borre, se saca una copia idéntica de lo que se
// veía (fondo oscuro + ventana), se deja en su mismo lugar sin que reciba
// toques, se le pone la clase "af-saliendo" (el CSS la hace bajar o
// desvanecerse) y se quita sola al terminar. Para quien mira, es la ventana
// que se va.
//
// Si la ventana ya hizo su propia animación de salida (data-state="closed"),
// no se copia: saldría dos veces.
export function useSalidaSuave(ref) {
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const padre = el.parentNode;
    return () => {
      if (!padre || !el || el.getAttribute("data-state") === "closed") return;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const copia = el.cloneNode(true);
      // Lo desplazado por dentro (la lista del catálogo) se queda donde
      // estaba; si no, la copia saldría con la lista hasta arriba.
      const originales = el.querySelectorAll("*");
      const copias = copia.querySelectorAll("*");
      originales.forEach((o, i) => { if (o.scrollTop && copias[i]) copias[i].dataset.scroll = o.scrollTop; });
      copia.removeAttribute("id");
      copia.setAttribute("aria-hidden", "true");
      copia.style.pointerEvents = "none";
      copia.classList.add("af-saliendo");
      padre.appendChild(copia);
      copia.querySelectorAll("[data-scroll]").forEach((c) => { c.scrollTop = Number(c.dataset.scroll); });
      let quitada = false;
      const quitar = () => { if (!quitada) { quitada = true; copia.remove(); } };
      copia.addEventListener("animationend", (e) => { if (e.target === copia) quitar(); });
      setTimeout(quitar, 600); // por si la animación no corre
    };
  }, [ref]);
}

// Junta una ref de afuera con la nuestra.
export function juntarRefs(...refs) {
  return (nodo) => refs.forEach((r) => { if (typeof r === "function") r(nodo); else if (r) r.current = nodo; });
}
