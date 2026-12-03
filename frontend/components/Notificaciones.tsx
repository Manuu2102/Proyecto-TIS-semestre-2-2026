"use client";

import { useEffect, useRef, useState } from "react";
import { ahora } from "../lib/reloj";
import { useRouter } from "next/navigation";
import { BellIcon } from "./Icons";
import { api } from "@/lib/api";

// BACKEND: GET /notificaciones → se arman con peticiones de pago y deudas (no hay tabla propia)
type Notificacion = {
  id: string;
  tipo: "comprobante" | "deuda" | "vencida" | "aprobado" | "rechazado";
  titulo: string;
  detalle: string;
  fecha: string;
  href: string;
};

const cargarNotificacionesApi = () => api<Notificacion[]>("/notificaciones");

// Cada cuánto se vuelven a pedir mientras la pantalla está abierta
const INTERVALO_MS = 60_000;

const COLOR: Record<Notificacion["tipo"], string> = {
  comprobante: "#C83232",
  deuda: "#D9A441",
  vencida: "#C83232",
  aprobado: "#2F8F5B",
  rechazado: "#9F2727",
};

/** Usuario de la sesión (campo `sub` del token): lo leído se guarda por usuario. */
function usuarioSesion(): string {
  try {
    const token = sessionStorage.getItem("token") ?? "";
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String(JSON.parse(atob(payload)).sub ?? "anonimo");
  } catch {
    return "anonimo";
  }
}

// Lo "ya leído" vive en este navegador (no hay tabla en la BD). Si falla, todo se ve como nuevo.
const claveLeidas = () => `notificaciones_leidas_${usuarioSesion()}`;
function leerLeidas(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(claveLeidas()) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function guardarLeidas(ids: Set<string>, vigentes: Notificacion[]) {
  // Solo se guardan las que siguen existiendo, para que la lista no crezca sin fin
  const actuales = new Set(vigentes.map((n) => n.id));
  try {
    localStorage.setItem(claveLeidas(), JSON.stringify([...ids].filter((id) => actuales.has(id))));
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}

function hace(iso: string) {
  const ms = ahora().getTime() - new Date(iso).getTime(); // reloj del sistema (Ajustes)
  if (ms < 0) {
    return `vence el ${new Date(iso).toLocaleDateString("es-BO", { day: "numeric", month: "short" })}`;
  }
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias < 30 ? `hace ${dias} d` : new Date(iso).toLocaleDateString("es-BO", { day: "numeric", month: "short" });
}

const ESTILOS = `
.nt-wrap{position:relative}
.nt-badge{position:absolute;top:2px;right:0;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--accent-strong,#C83232);color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center;border:1px solid var(--bg,#fff)}
.nt-panel{position:absolute;right:0;top:calc(100% + 8px);width:360px;max-width:calc(100vw - 32px);background:#fff;border:1px solid #EEE8E2;border-radius:12px;box-shadow:0 12px 32px rgba(61,42,34,.14);z-index:60;overflow:hidden}
.nt-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-bottom:1px solid #F1ECE8}
.nt-head strong{font-size:13px;color:#302D2B}
.nt-link{border:0;background:none;color:#C83232;font-size:11.5px;font-weight:600;cursor:pointer;padding:0}
.nt-link:disabled{color:#B5ADA6;cursor:default}
.nt-list{max-height:380px;overflow-y:auto;margin:0;padding:0;list-style:none}
.nt-item{display:flex;gap:10px;width:100%;text-align:left;border:0;border-bottom:1px solid #F4EFEA;background:#fff;padding:11px 14px;cursor:pointer}
.nt-item:hover{background:#FDFBF9}
.nt-item.nueva{background:#FFF8F5}
.nt-dot{width:8px;height:8px;border-radius:50%;margin-top:5px;flex-shrink:0}
.nt-txt{display:flex;flex-direction:column;gap:2px;min-width:0}
.nt-titulo{font-size:12.5px;font-weight:600;color:#302D2B}
.nt-detalle{font-size:11.5px;color:#766E69;overflow-wrap:anywhere}
.nt-fecha{font-size:10.5px;color:#9A918B}
.nt-vacio{padding:26px 14px;text-align:center;font-size:12px;color:#9A918B}
`;

export function Notificaciones() {
  const router = useRouter();
  const [lista, setLista] = useState<Notificacion[]>([]);
  // La lista arranca vacía, así que leer aquí no cambia lo que se pinta en el servidor
  const [leidas, setLeidas] = useState<Set<string>>(() => (typeof window === "undefined" ? new Set() : leerLeidas()));
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vigente = true;
    const cargar = () =>
      cargarNotificacionesApi()
        .then((n) => {
          if (!vigente) return;
          setLista(n);
          setError(false);
        })
        .catch(() => vigente && setError(true));
    cargar();
    const t = setInterval(cargar, INTERVALO_MS);
    return () => {
      vigente = false;
      clearInterval(t);
    };
  }, []);

  // Cerrar al hacer clic fuera o con Escape
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  const nuevas = lista.filter((n) => !leidas.has(n.id)).length;

  function marcar(ids: string[]) {
    const siguiente = new Set(leidas);
    ids.forEach((id) => siguiente.add(id));
    setLeidas(siguiente);
    guardarLeidas(siguiente, lista);
  }

  function abrir(n: Notificacion) {
    marcar([n.id]);
    setAbierto(false);
    router.push(n.href);
  }

  return (
    <div className="nt-wrap" ref={caja}>
      <style>{ESTILOS}</style>
      <button
        className="top-icon"
        aria-label={nuevas > 0 ? `Notificaciones, ${nuevas} sin leer` : "Notificaciones"}
        aria-expanded={abierto}
        aria-haspopup="true"
        onClick={() => setAbierto((v) => !v)}
      >
        <BellIcon size={19} />
        {nuevas > 0 && <span className="nt-badge">{nuevas > 9 ? "9+" : nuevas}</span>}
      </button>

      {abierto && (
        <div className="nt-panel" role="dialog" aria-label="Notificaciones">
          <div className="nt-head">
            <strong>Notificaciones</strong>
            <button className="nt-link" disabled={nuevas === 0} onClick={() => marcar(lista.map((n) => n.id))}>
              Marcar todo como leído
            </button>
          </div>
          {error && lista.length === 0 ? (
            <div className="nt-vacio">No se pudieron cargar las notificaciones.</div>
          ) : lista.length === 0 ? (
            <div className="nt-vacio">No tienes notificaciones.</div>
          ) : (
            <ul className="nt-list">
              {lista.map((n) => (
                <li key={n.id}>
                  <button className={`nt-item ${leidas.has(n.id) ? "" : "nueva"}`} onClick={() => abrir(n)}>
                    <span className="nt-dot" style={{ background: leidas.has(n.id) ? "#E5DED7" : COLOR[n.tipo] }} />
                    <span className="nt-txt">
                      <span className="nt-titulo">{n.titulo}</span>
                      <span className="nt-detalle">{n.detalle}</span>
                      <span className="nt-fecha">{hace(n.fecha)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
