// Datos de la sesión. Todas las pantallas los leen de sessionStorage (se borra al cerrar la
// pestaña). Con "Recordarme" se guarda además una copia en localStorage, y al abrir el sitio
// de nuevo se vuelve a poner en sessionStorage (ver SCRIPT_RESTAURAR_SESION en el layout).

const CLAVE_RECORDADA = "edificio_sesion";
const CLAVES = ["sesionActiva", "token", "refreshToken", "rolUsuario", "nombreUsuario"] as const;

type DatosSesion = {
  token: string;
  refreshToken: string;
  rolUsuario: string;
  nombreUsuario: string;
};

/** Guarda la sesión recién iniciada; con recordar = true sobrevive a cerrar el navegador. */
export function guardarSesion(datos: DatosSesion, recordar: boolean) {
  const valores: Record<string, string> = { sesionActiva: "true", ...datos };
  for (const clave of CLAVES) sessionStorage.setItem(clave, valores[clave]);
  if (recordar) localStorage.setItem(CLAVE_RECORDADA, JSON.stringify(valores));
  else localStorage.removeItem(CLAVE_RECORDADA);
}

function leerRecordada(): Record<string, string> | null {
  try {
    const guardada = localStorage.getItem(CLAVE_RECORDADA);
    return guardada ? (JSON.parse(guardada) as Record<string, string>) : null;
  } catch {
    return null;
  }
}

/** Tokens nuevos tras renovar la sesión (también en la copia recordada, si hay). */
export function actualizarTokens(token: string, refreshToken: string) {
  sessionStorage.setItem("token", token);
  sessionStorage.setItem("refreshToken", refreshToken);
  const recordada = leerRecordada();
  if (recordada) {
    localStorage.setItem(CLAVE_RECORDADA, JSON.stringify({ ...recordada, token, refreshToken }));
  }
}

/**
 * Tokens más nuevos disponibles. Si hay sesión recordada, otra pestaña pudo renovarla
 * (Supabase cambia el refresh_token en cada renovación), así que se usa esa copia.
 */
export function tokensActuales(): { token: string | null; refreshToken: string | null } {
  const recordada = leerRecordada();
  if (recordada?.refreshToken) {
    return { token: recordada.token ?? null, refreshToken: recordada.refreshToken };
  }
  return {
    token: sessionStorage.getItem("token"),
    refreshToken: sessionStorage.getItem("refreshToken"),
  };
}

/** Cierra la sesión en este navegador (también la recordada). */
export function borrarSesion() {
  sessionStorage.clear();
  localStorage.removeItem(CLAVE_RECORDADA);
  localStorage.removeItem("edificio_remember"); // marca vieja que ya no se usa
}

/**
 * Corre antes que React (en el <head> del layout): si esta pestaña no tiene sesión y hay
 * una recordada, la copia a sessionStorage para que todas las pantallas la encuentren.
 */
export const SCRIPT_RESTAURAR_SESION = `try{if(!sessionStorage.getItem("token")){var s=JSON.parse(localStorage.getItem("${CLAVE_RECORDADA}")||"null");if(s&&s.token){for(var k in s)sessionStorage.setItem(k,s[k]);}}}catch(e){}`;
