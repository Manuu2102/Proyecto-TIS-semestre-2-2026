// Pagos anticipados del copropietario o inquilino: petición por QR y su historial.
import { api, apiPostForm } from "./api";

export type EstadoPeticion = "en_revision" | "aprobada" | "rechazada";

/** Petición de pago anticipado enviada por QR. */
export type PeticionAnticipo = {
  id: string;
  departamento: number | null;
  estado: EstadoPeticion;
  motivo_rechazo: string | null;
  enviada: string;
  fecha_revision: string | null;
  total: number; // monto anticipado
};

/** Depósito de fondos ya cargado (lo registró el admin o salió de una petición aprobada). */
export type DepositoFondos = {
  id: string;
  departamento: number | null;
  monto: number;
  fecha: string; // "2026-11-20"
  metodo: string | null;
  referencia: string | null; // "Petición #12" si vino de una petición QR
};

export type MisAnticipos = {
  saldo: number;
  peticiones: PeticionAnticipo[];
  depositos: DepositoFondos[];
};

// BACKEND: GET /expensas/anticipos/mios
export const cargarMisAnticiposApi = () => api<MisAnticipos>("/expensas/anticipos/mios");

// BACKEND: GET /departamentos/mios → mis departamentos (para elegir a cuál va el anticipo)
export const cargarMisDepartamentosApi = () =>
  api<{ departamentos: { id: string; numero: number }[] }>("/departamentos/mios").then(
    (r) => r.departamentos
  );

// BACKEND: POST /expensas/anticipos/comprobante (multipart: "foto", "id_departamento", "monto")
export const enviarAnticipoApi = (idDepartamento: string, monto: number, foto: File) => {
  const form = new FormData();
  form.append("foto", foto);
  form.append("id_departamento", idDepartamento);
  form.append("monto", monto.toFixed(2));
  return apiPostForm<PeticionAnticipo>("/expensas/anticipos/comprobante", form);
};

/** Una fila del historial: petición QR o depósito registrado por la administración. */
export type FilaHistorial = {
  id: string;
  fecha: string;
  departamento: number | null;
  monto: number;
  origen: string; // "Pago por QR o transferencia" o "Registrado por la administración"
  estado: EstadoPeticion;
  motivo: string | null;
};

/**
 * Junta las peticiones QR (con su estado) y los depósitos que no salieron de una petición,
 * del más nuevo al más antiguo. Un depósito "Petición #N" ya aparece como esa petición.
 */
export function armarHistorial(d: MisAnticipos): FilaHistorial[] {
  const filas: FilaHistorial[] = d.peticiones.map((p) => ({
    id: `p-${p.id}`,
    fecha: p.enviada.slice(0, 10),
    departamento: p.departamento,
    monto: p.total,
    origen: "Pago por QR o transferencia",
    estado: p.estado,
    motivo: p.motivo_rechazo,
  }));
  for (const m of d.depositos) {
    if (m.referencia && /^Petición #\d+$/.test(m.referencia)) continue;
    filas.push({
      id: `d-${m.id}`,
      fecha: m.fecha,
      departamento: m.departamento,
      monto: m.monto,
      origen: "Registrado por la administración",
      estado: "aprobada",
      motivo: null,
    });
  }
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export const ESTADOS_ANTICIPO: Record<EstadoPeticion, { clase: string; texto: string }> = {
  en_revision: { clase: "status status-info", texto: "En revisión" },
  aprobada: { clase: "status status-success", texto: "Aprobado" },
  rechazada: { clase: "status status-danger", texto: "Rechazado" },
};
