import * as React from "react"

// Igual que el resto de la app: abajo de 700px es celular.
const MOBILE_BREAKPOINT = 700
export const CONSULTA_CELULAR = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

// Lo que dice la pantalla EN ESTE MOMENTO (no lo último que se apuntó).
export const esCelularAhora = () => window.matchMedia(CONSULTA_CELULAR).matches

// Al doblar el iPhone Duo (10 dic 2026), el iPhone le avisa a la página
// "ahora mides 466" y una décima de segundo después "otra vez 951" (es la
// foto que saca para la pantalla de la otra cara), y luego ya no siempre
// vuelve a avisar. La app se quedaba creyendo que seguía abierto: el botón
// del menú abría el menú de pantalla grande, que con el teléfono cerrado no
// se ve, y parecía que no hacía nada. Ahora se vuelve a preguntar al cambiar
// de tamaño, al regresar a la app y un rato después de cada cambio; y el
// botón del menú pregunta en el instante en que se toca (ver sidebar.jsx).
export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(CONSULTA_CELULAR)
    const revisar = () => setIsMobile(mql.matches)
    const tardes = []
    const revisarYLuego = () => {
      revisar()
      tardes.push(setTimeout(revisar, 400), setTimeout(revisar, 1500))
    }
    mql.addEventListener("change", revisarYLuego)
    window.addEventListener("resize", revisar)
    window.addEventListener("pageshow", revisarYLuego)
    window.addEventListener("focus", revisarYLuego)
    document.addEventListener("visibilitychange", revisarYLuego)
    revisar()
    return () => {
      mql.removeEventListener("change", revisarYLuego)
      window.removeEventListener("resize", revisar)
      window.removeEventListener("pageshow", revisarYLuego)
      window.removeEventListener("focus", revisarYLuego)
      document.removeEventListener("visibilitychange", revisarYLuego)
      tardes.forEach(clearTimeout)
    }
  }, [])

  return [!!isMobile, setIsMobile]
}
