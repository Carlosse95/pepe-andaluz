import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { useSalidaSuave } from "@/salidaSuave";

// Ventana de shadcn/ui (Radix Dialog). Da gratis: cerrar con Escape o tocando
// afuera, el foco atrapado adentro y la pantalla de atrás quieta.
//
// Se monta DENTRO de .af-app (no en <body>) para que tome los colores y
// medidas de la app, y el contenido va dentro del fondo oscuro para que este
// lo centre (o lo pegue abajo, como hoja, en celular).
//
// No pone el foco solo en el primer campo al abrir: en iPad eso sacaría el
// teclado sin que nadie lo pidiera. Los campos con autoFocus sí lo toman.
//
// En el celular (12 dic 2026, Carlos: "esas animaciones están increíbles,
// en toda la app"): las hojas (.af-modal, como "Agregar ítem") suben y bajan
// con la misma curva que las listas, y se cierran arrastrándolas hacia abajo
// desde arriba (la rayita o el encabezado). Las animaciones están en el CSS
// (af-hoja-in / af-hoja-out); aquí solo el arrastre.
const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

const CIERRA_PX = 110; // lo que hay que bajarla para que se cierre
const CIERRA_VEL = 0.5; // o un jalón rápido (px por ms)

function useArrastrarParaCerrar() {
  const estado = React.useRef(null);
  const cerrarRef = React.useRef(null);

  const onPointerDown = (e) => {
    const hoja = e.currentTarget;
    if (!hoja.classList.contains("af-modal") || !window.matchMedia("(max-width: 699px)").matches) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const t = e.target;
    if (t.closest("button, a, input, textarea, select, [role=combobox], [contenteditable]")) return;
    const arriba = e.clientY - hoja.getBoundingClientRect().top;
    if (!t.closest(".af-modal-header") && !(t === hoja && arriba < 32)) return;
    estado.current = { y0: e.clientY, t0: performance.now(), dy: 0, id: e.pointerId, hoja };
  };
  const onPointerMove = (e) => {
    const s = estado.current;
    if (!s || e.pointerId !== s.id) return;
    s.dy = Math.max(0, e.clientY - s.y0);
    if (s.dy > 4 && !s.capturado) {
      s.capturado = true;
      try { s.hoja.setPointerCapture(e.pointerId); } catch { /* ya soltó */ }
    }
    s.hoja.style.transform = s.dy ? `translateY(${s.dy}px)` : "";
  };
  const soltar = (e) => {
    const s = estado.current;
    if (!s || e.pointerId !== s.id) return;
    estado.current = null;
    const vel = s.dy / Math.max(1, performance.now() - s.t0);
    if (s.dy > CIERRA_PX || (s.dy > 24 && vel > CIERRA_VEL)) {
      // Se va desde donde la dejó el dedo, no desde arriba.
      s.hoja.style.setProperty("--desde", `${s.dy}px`);
      s.hoja.style.transform = "";
      cerrarRef.current?.click();
      return;
    }
    if (!s.dy) return;
    // Regresa a su lugar. Con la API de animaciones y no con "transition":
    // las transiciones están apagadas dentro de las ventanas en el celular
    // (ver el CSS, por lo que se trababa el iPhone Duo).
    const desde = s.dy;
    s.hoja.style.transform = "";
    s.hoja.animate([{ transform: `translateY(${desde}px)` }, { transform: "translateY(0)" }], { duration: 280, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
  };
  return { cerrarRef, handlers: { onPointerDown, onPointerMove, onPointerUp: soltar, onPointerCancel: soltar } };
}

const DialogContent = React.forwardRef(
  ({ className, overlayClassName, titulo = "Ventana", children, onOpenAutoFocus, ...props }, ref) => {
    const { cerrarRef, handlers } = useArrastrarParaCerrar();
    // Al cerrarse (aunque la pantalla la borre de golpe), se va suave.
    const fondoRef = React.useRef(null);
    useSalidaSuave(fondoRef);
    const juntar = (nombre) => (e) => { handlers[nombre](e); props[nombre]?.(e); };
    return (
      <DialogPrimitive.Portal container={typeof document !== "undefined" ? document.querySelector(".af-app") || undefined : undefined}>
        <DialogPrimitive.Overlay ref={fondoRef} className={cn("af-modal-overlay", overlayClassName)}>
          <DialogPrimitive.Content
            ref={ref}
            className={className}
            aria-describedby={undefined}
            onOpenAutoFocus={onOpenAutoFocus || ((e) => e.preventDefault())}
            {...props}
            onPointerDown={juntar("onPointerDown")}
            onPointerMove={juntar("onPointerMove")}
            onPointerUp={juntar("onPointerUp")}
            onPointerCancel={juntar("onPointerCancel")}
          >
            <DialogPrimitive.Title className="sr-only">{titulo}</DialogPrimitive.Title>
            <DialogPrimitive.Close ref={cerrarRef} className="hidden" tabIndex={-1} aria-hidden="true" />
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    );
  }
);
DialogContent.displayName = "DialogContent";

const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn("font-display text-lg font-bold", className)} {...props} />
));
DialogTitle.displayName = "DialogTitle";

export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogTitle };
