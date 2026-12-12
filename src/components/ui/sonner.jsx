import * as React from "react";
import { Toaster as Sonner, toast } from "sonner";
import { CircleCheck, Info, TriangleAlert, OctagonX, Loader2 } from "lucide-react";

// Toaster de shadcn/ui (Sonner) con el estilo MAIA: los colores y la esquina
// salen del tema de la app. En modo oscuro se pone en oscuro (antes iba
// siempre en claro y los avisos salían blancos encima de la app oscura).
//
// Los avisos SIEMPRE se pueden quitar (Carlos, 12 dic 2026: en su iPhone no
// se dejaban deslizar). Había dos trabas:
//  1. Con una ventana u hoja abierta, Radix le pone pointer-events:none a la
//     página entera y los avisos lo heredaban: el dedo los atravesaba. El CSS
//     de abajo los deja tocables siempre.
//  2. Tocar un aviso con una ventana abierta contaba como "picaste afuera" y
//     cerraba la ventana. Por eso el toque se detiene en <body>, antes de
//     llegar a quien escucha en `document` (Radix); React ya lo recibió.
// Además, un toque simple quita el aviso (los que llevan testId): antes los
// verdes dejaban pasar el dedo para no tapar la flecha de regresar; ahora con
// tocarlos se van.
const ESTILO_TOCABLE = `[data-sonner-toast][data-visible="true"]{pointer-events:auto}`;

function useAvisosTocables() {
  React.useEffect(() => {
    const enAviso = (e) => e.target instanceof Element && e.target.closest("[data-sonner-toast]");
    const detener = (e) => {
      if (!enAviso(e)) return;
      e.stopPropagation();
      // Sin esto, tocar el aviso le quita el cursor al campo donde se está
      // escribiendo y se esconde el teclado.
      if (e.type === "mousedown") e.preventDefault();
    };
    const alTocar = (e) => {
      const li = enAviso(e);
      if (!li || e.target.closest("button, a, [role=button]")) return;
      const id = li.getAttribute("data-testid");
      if (id) toast.dismiss(id);
    };
    const tipos = ["pointerdown", "mousedown", "touchstart", "focusin"];
    tipos.forEach((t) => document.body.addEventListener(t, detener));
    document.addEventListener("click", alTocar, true);
    return () => {
      tipos.forEach((t) => document.body.removeEventListener(t, detener));
      document.removeEventListener("click", alTocar, true);
    };
  }, []);
}

const Toaster = ({ style, oscuro = false, ...props }) => {
  useAvisosTocables();
  return (
    <>
      <style>{ESTILO_TOCABLE}</style>
      <Sonner
        theme={oscuro ? "dark" : "light"}
        className="toaster group"
        icons={{
          success: <CircleCheck className="size-4" />,
          info: <Info className="size-4" />,
          warning: <TriangleAlert className="size-4" />,
          error: <OctagonX className="size-4" />,
          loading: <Loader2 className="size-4 animate-spin" />,
        }}
        style={{
          "--normal-bg": "hsl(var(--popover))",
          "--normal-text": "hsl(var(--popover-foreground))",
          "--normal-border": "hsl(var(--border))",
          "--border-radius": "var(--radius-lg)",
          ...style,
        }}
        {...props}
      />
    </>
  );
};

export { Toaster };
