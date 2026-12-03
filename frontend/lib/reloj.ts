// Reloj del sistema en el frontend. Normalmente es la hora real; en pruebas sigue la hora
// que se fijó en Ajustes (backend con RELOJ_SIMULADO), para que "hoy" sea el mismo día
// en las pantallas y en el backend.
import { api } from "./api";

const CLAVE = "desfaseReloj";

function leerGuardado(): number {
  if (typeof window === "undefined") return 0;
  const v = Number(sessionStorage.getItem(CLAVE));
  return Number.isFinite(v) ? v : 0;
}

let desfaseMs = leerGuardado();

/** Hora actual del sistema (la simulada, si se cambió en Ajustes). Usar en vez de `new Date()`. */
export const ahora = () => new Date(Date.now() + desfaseMs);

/** Guarda el desfase con la hora real (lo usa Ajustes al cambiar el reloj). */
export function fijarDesfase(ms: number) {
  desfaseMs = ms;
  if (typeof window !== "undefined") sessionStorage.setItem(CLAVE, String(ms));
}

/**
 * Pide la hora al backend (GET /reloj) y guarda el desfase.
 * Devuelve true si cambió más de un minuto: la pantalla abierta calculó "hoy" con otra hora.
 */
export async function sincronizarReloj(): Promise<boolean> {
  const antes = Date.now();
  const { ahoraMs } = await api<{ ahoraMs: number }>("/reloj");
  const nuevo = ahoraMs - (antes + Date.now()) / 2;
  const cambio = Math.abs(nuevo - desfaseMs) > 60_000;
  fijarDesfase(nuevo);
  return cambio;
}
