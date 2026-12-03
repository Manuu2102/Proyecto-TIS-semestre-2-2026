import { actualizarTokens, borrarSesion, tokensActuales } from "./sesion";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

/** Momento (ms) en que vence el token guardado, leído de su campo `exp`; null si no hay o no se puede leer. */
export function vencimientoToken(): number | null {
  const token = sessionStorage.getItem("token");
  if (!token) return null;
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Sesión vencida: borra los datos guardados y vuelve al login. */
export function irAlLoginPorExpiracion() {
  borrarSesion();
  window.location.replace("/login");
}

// Una sola renovación a la vez: si varias peticiones reciben 401 juntas, esperan la misma
let renovando: Promise<boolean> | null = null;

/** Pide tokens nuevos con el refresh_token (POST /auth/refresh). true si se renovó. */
export function renovarSesion(): Promise<boolean> {
  renovando ??= (async () => {
    const { token, refreshToken } = tokensActuales();
    if (!refreshToken) return false;
    // Otra pestaña ya la renovó: basta con tomar su token
    if (token && token !== sessionStorage.getItem("token")) {
      actualizarTokens(token, refreshToken);
      const vence = vencimientoToken();
      if (vence && vence - Date.now() > 60_000) return true;
    }
    try {
      const res = await fetch(`${API}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) return false;
      const data = await res.json();
      actualizarTokens(data.access_token, data.refresh_token);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    renovando = null;
  });
  return renovando;
}

/**
 * fetch con el token. Si el backend responde 401 se renueva la sesión una vez y se repite
 * la petición; si no se puede renovar, se cierra la sesión.
 */
async function pedir(path: string, init: RequestInit = {}): Promise<Response> {
  const enviar = () => {
    const token = sessionStorage.getItem("token");
    return fetch(`${API}${path}`, {
      ...init,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
  };
  const tenia = !!sessionStorage.getItem("token");
  let res = await enviar();
  if (res.status === 401 && tenia) {
    if (await renovarSesion()) res = await enviar();
    if (res.status === 401) {
      irAlLoginPorExpiracion();
      throw new Error("La sesión expiró. Inicia sesión nuevamente.");
    }
  }
  return res;
}

/** Respuesta con error: lanza el mensaje del backend. */
async function fallar(res: Response): Promise<never> {
  const err = await res.json().catch(() => ({}));
  const mensaje = Array.isArray(err.message) ? err.message.join(" ") : err.message;
  throw new Error(mensaje || `Error ${res.status}`);
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await pedir(path, {
    // Siempre datos frescos: tras una acción la pantalla no debe mostrar una respuesta en caché
    cache: "no-store",
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!res.ok) return fallar(res);
  return res.json();
}
export const apiPost = <T>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const apiPatch = <T>(path: string, body?: unknown) =>
  api<T>(path, { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) });

export const apiDelete = <T>(path: string) => api<T>(path, { method: "DELETE" });

/** POST multipart (con archivos). El navegador pone el Content-Type con su boundary. */
export async function apiPostForm<T>(path: string, form: FormData): Promise<T> {
  const res = await pedir(path, { method: "POST", body: form });
  if (!res.ok) return fallar(res);
  return res.json();
}

/** PUT multipart (con archivos). */
export async function apiPutForm<T>(path: string, form: FormData): Promise<T> {
  const res = await pedir(path, { method: "PUT", body: form });
  if (!res.ok) return fallar(res);
  return res.json();
}

/** Trae un archivo protegido y devuelve una URL local (blob:) para mostrarlo o abrirlo. */
export async function apiArchivoUrl(path: string): Promise<string> {
  const res = await pedir(path);
  if (!res.ok) return fallar(res);
  return URL.createObjectURL(await res.blob());
}

/**
 * Descarga un archivo generado por el backend (PDF, Excel). Usa el nombre que envía el
 * servidor en Content-Disposition; si el backend rechaza, lanza el error con su mensaje.
 */
export async function apiDescargar(path: string, nombrePorDefecto = "archivo"): Promise<void> {
  const res = await pedir(path);
  if (!res.ok) return fallar(res);
  const nombre =
    res.headers.get("Content-Disposition")?.match(/filename="?([^";]+)"?/)?.[1] ?? nombrePorDefecto;
  const url = URL.createObjectURL(await res.blob());
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  URL.revokeObjectURL(url);
}
