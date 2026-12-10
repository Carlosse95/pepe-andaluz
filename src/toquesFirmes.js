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

export function cuidarToquesFirmes() {
  let x0 = 0;
  let y0 = 0;
  let yaSeMovio = false;
  window.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      if (!t) return;
      x0 = t.clientX;
      y0 = t.clientY;
      yaSeMovio = false;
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
