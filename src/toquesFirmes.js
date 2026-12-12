// Toques que no se pierden aunque el dedo tiemble (10 dic 2026).
//
// Las ventanas (Dialog/Sheet de Radix) traen un candado para que no se
// deslice lo de atrás: escuchan "touchmove" en todo el documento y, si creen
// que ese movimiento haría desplazar algo que no debe, lo bloquean con
// preventDefault(). El problema: un dedo de verdad casi nunca queda quieto,
// y el iPhone manda un "touchmove" aunque se mueva menos de un píxel. Si la
// lista estaba hasta arriba (o hasta abajo), el candado bloqueaba ese
// temblor, y el iPhone, al ver un movimiento bloqueado, CANCELA EL TOQUE
// completo: no hay clic.
//
// Medido en el iPhone Duo de Carlos con la página espía: de 60 toques al
// "+" de los platillos, TODOS los que tuvieron un touchmove (aunque fuera de
// 0 px) se perdieron y TODOS los que no lo tuvieron entraron. Por eso había
// que picar varias veces. En el simulador nunca pasaba: sus toques no
// tiemblan.
//
// Aquí, antes que nadie (captura en window), los movimientos de un solo dedo
// de menos de 10 px desde donde empezó el toque no se dejan pasar a esos
// candados: un temblor así no es deslizar. Deslizar de verdad (más de 10 px)
// sigue funcionando igual, y pellizcar con dos dedos no se toca.
const TEMBLOR = 10;

// Toques que solo eran para deslizar (12 dic 2026). Carlos abría pedidos sin
// querer en la pantalla de Hoy: al frenar la lista con el dedo, o al empezar
// a deslizar justo encima de un pedido, el iPhone a veces lo cuenta como
// toque. Se apunta cuándo y dónde se desplazó algo por última vez:
//  - si el dedo cae mientras esa lista todavía se mueve (la está frenando),
//    ese toque no abre nada;
//  - si la lista se movió hace menos de un cuarto de segundo, tampoco.
// Solo cuenta si lo que se movió CONTIENE lo que se tocó, para que algo que
// se desplace solo en otra parte de la pantalla no bloquee los toques.
const FRENANDO_MS = 120;
const RECIEN_MS = 250;
let ultimoDeslizar = 0;
let queSeDeslizo = null;
let frenoEn = null; // lo que se movía cuando cayó el dedo

const contiene = (cont, el) =>
  cont === document || cont === document.documentElement || cont === document.body || (cont instanceof Node && cont.contains(el));

// ¿Este toque sobre `el` fue en realidad para deslizar o frenar la lista?
export function toqueAlDeslizar(el) {
  if (!el) return false;
  if (frenoEn && contiene(frenoEn, el)) return true;
  return Date.now() - ultimoDeslizar < RECIEN_MS && !!queSeDeslizo && contiene(queSeDeslizo, el);
}

export function cuidarToquesFirmes() {
  let x0 = 0;
  let y0 = 0;
  let yaSeMovio = false;
  window.addEventListener(
    "scroll",
    (e) => {
      ultimoDeslizar = Date.now();
      queSeDeslizo = e.target;
    },
    { capture: true, passive: true }
  );
  window.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      if (!t) return;
      x0 = t.clientX;
      y0 = t.clientY;
      yaSeMovio = false;
      frenoEn = Date.now() - ultimoDeslizar < FRENANDO_MS ? queSeDeslizo : null;
    },
    { capture: true, passive: true }
  );
  window.addEventListener(
    "touchmove",
    (e) => {
      if (yaSeMovio || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.abs(t.clientX - x0) < TEMBLOR && Math.abs(t.clientY - y0) < TEMBLOR) {
        e.stopPropagation();
        return;
      }
      // Ya es un deslizar de verdad: de aquí en adelante todo pasa normal.
      yaSeMovio = true;
    },
    { capture: true, passive: true }
  );
}
