// Datos y utilidades de "Mi cuenta" del copropietario: Expensas (con sus extras) y Estado de cuenta.
import { api, apiArchivoUrl, apiPostForm } from "./api";

// =====================================================================
// Tipos (lo que devuelve el backend)
// =====================================================================

export type EstadoDeuda = "pendiente" | "vencida" | "en_revision";

/** GET /expensas/mis-deudas */
export type Deuda = {
  id: string;
  departamento: number;
  periodo: string; // "2026-11"
  vence: string; // "2026-11-10T00:00" (hora de La Paz)
  desglose: { concepto: string; monto: number }[]; // expensa (si la hay) y extras
  soloExtras: boolean; // deuda solo de extras, cobrados aparte de la expensa
  monto: number; // expensa + extras, sin mora
  mora: number;
  total: number;
  estado: EstadoDeuda;
};

/** Expensa ya pagada (historial). */
export type ExpensaPagada = {
  id: string;
  departamento: number;
  periodo: string; // "2026-08"
  vence: string;
  desglose: { concepto: string; monto: number }[]; // expensa (si la hay) y extras
  soloExtras: boolean;
  monto: number; // expensa + extras, sin mora
  mora: number;
  pagadoEl: string; // "2026-08-07"
  metodo: string; // "Pago con QR"
};

// =====================================================================
// LLAMADAS AL BACKEND
// =====================================================================

// BACKEND: GET /expensas/mis-deudas → deudas sin pagar de mis departamentos (de la más antigua a la más nueva)
export const cargarDeudasApi = () => api<Deuda[]>("/expensas/mis-deudas");

// BACKEND: GET /expensas/mis-pagos → expensas pagadas de mis departamentos (de la más nueva a la más antigua)
export const cargarExpensasPagadasApi = () => api<ExpensaPagada[]>("/expensas/mis-pagos");

// BACKEND: GET /expensas/mi-saldo → { saldo } a favor (fondos) de mis departamentos
export const cargarSaldoFavorApi = () => api<{ saldo: number }>("/expensas/mi-saldo").then((r) => r.saldo);

// BACKEND: GET /expensas/qr → imagen del QR de cobro del edificio
export const cargarQrApi = () => apiArchivoUrl("/expensas/qr");

// BACKEND: POST /expensas/deudas/{id}/comprobante (multipart, campo "foto")
export const enviarComprobanteApi = (idDeuda: string, foto: File) => {
  const form = new FormData();
  form.append("foto", foto);
  return apiPostForm(`/expensas/deudas/${idDeuda}/comprobante`, form);
};

// BACKEND: POST /expensas/deudas/comprobante (multipart: "foto" e "ids" separados por comas)
// Un solo comprobante para la expensa y los extras que se pagan con ella: todas o ninguna
export const enviarComprobanteVariasApi = (idsDeudas: string[], foto: File) => {
  if (idsDeudas.length === 1) return enviarComprobanteApi(idsDeudas[0], foto);
  const form = new FormData();
  form.append("foto", foto);
  form.append("ids", idsDeudas.join(","));
  return apiPostForm("/expensas/deudas/comprobante", form);
};

// =====================================================================
// Utilidades de presentación
// =====================================================================

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "2026-11" → "Noviembre 2026" */
export function nombrePeriodo(periodo: string) {
  const [anio, mes] = periodo.split("-").map(Number);
  return `${MESES[mes - 1]} ${anio}`;
}

/** "2026-11-10..." → "10 nov 2026" */
export function fechaLarga(iso: string) {
  const [anio, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  return `${dia} ${MESES_CORTOS[mes - 1]} ${anio}`;
}

/** 2380 → "Bs 2.380" */
export function bs(n: number) {
  return "Bs " + n.toLocaleString("es-BO", { maximumFractionDigits: 2 });
}

export const ESTADOS: Record<EstadoDeuda | "pagada", { clase: string; texto: string }> = {
  pendiente: { clase: "status status-warning", texto: "Pendiente" },
  vencida: { clase: "status status-danger", texto: "Vencido" },
  en_revision: { clase: "status status-info", texto: "En revisión" },
  pagada: { clase: "status status-success", texto: "Pagado" },
};

/**
 * Las expensas se pagan en orden: la siguiente es la más antigua que no está en revisión.
 * Las deudas solo de extras no cuentan: se pagan junto con la expensa que toque.
 */
export const siguienteDeuda = (deudas: Deuda[]) =>
  deudas.find((d) => !d.soloExtras && d.estado !== "en_revision") ?? null;

/** Extras de una deuda (o pago), con su concepto. */
export const extrasDe = (d: Pick<Deuda, "desglose" | "soloExtras">) =>
  d.soloExtras ? d.desglose : d.desglose.slice(1);

/** Monto de la expensa del mes, sin extras ni mora. */
export const montoExpensa = (d: Pick<Deuda, "desglose" | "soloExtras">) =>
  d.soloExtras ? 0 : (d.desglose[0]?.monto ?? 0);

// =====================================================================
// Datos del modal de pago
// =====================================================================

/** Una línea del resumen del pago: la expensa o un extra, con su concepto. */
export type LineaPago = { concepto: string; monto: number; esExtra: boolean };

/** Lo que se va a pagar de una vez: la expensa, sus extras, los extras cobrados aparte y la mora. */
export type PagoAbierto = {
  idsDeudas: string[]; // deudas que cubre el comprobante
  titulo: string; // "Pagar expensa"
  subtitulo: string; // "Noviembre 2026 · vence el 10 nov 2026"
  lineas: LineaPago[];
  mora: number;
  nombre: string; // "Noviembre 2026" (para el aviso de enviado)
  bloqueo?: string; // si llega, no se puede pagar todavía y se muestra este mensaje
};

/**
 * Pago de una deuda junto con todo lo que se debe con ella: si es una expensa, se suman
 * los extras cobrados aparte del mismo departamento; si es una deuda solo de extras, se
 * pagan todos los extras sueltos de ese departamento. La mora de todas va incluida.
 * Si hay una expensa más antigua sin pagar, queda bloqueado con el aviso.
 */
export function pagoConjunto(deuda: Deuda, deudas: Deuda[], conDepto = false): PagoAbierto {
  const siguiente = siguienteDeuda(deudas.filter((d) => d.departamento === deuda.departamento));
  const extrasSueltos = deudas.filter(
    (d) =>
      d.soloExtras && d.id !== deuda.id && d.departamento === deuda.departamento && d.estado !== "en_revision"
  );
  const grupo = [deuda, ...extrasSueltos];
  const nombre = nombrePeriodo(deuda.periodo);

  const lineas: LineaPago[] = grupo.flatMap((d) => [
    ...(d.soloExtras ? [] : [{ concepto: `Expensa ${nombrePeriodo(d.periodo)}`, monto: montoExpensa(d), esExtra: false }]),
    ...extrasDe(d).map((e) => ({
      // Si el extra es de otro mes, se aclara cuál
      concepto: d.periodo === deuda.periodo ? e.concepto : `${e.concepto} (${nombrePeriodo(d.periodo)})`,
      monto: e.monto,
      esExtra: true,
    })),
  ]);

  const cantidadExtras = lineas.filter((l) => l.esExtra).length;
  const depto = conDepto ? ` · Dpto. ${deuda.departamento}` : "";
  return {
    idsDeudas: grupo.map((d) => d.id),
    titulo: deuda.soloExtras ? "Pagar extras" : "Pagar expensa",
    subtitulo: deuda.soloExtras
      ? `${cantidadExtras} ${cantidadExtras === 1 ? "extra" : "extras"} · vence el ${fechaLarga(deuda.vence)}${depto}`
      : `${nombre} · vence el ${fechaLarga(deuda.vence)}${depto}` +
        (cantidadExtras > 0 ? ` · incluye ${cantidadExtras} ${cantidadExtras === 1 ? "extra" : "extras"}` : ""),
    lineas,
    mora: grupo.reduce((s, d) => s + d.mora, 0),
    nombre: deuda.soloExtras ? "los extras" : nombre,
    bloqueo:
      !deuda.soloExtras && siguiente && siguiente.id !== deuda.id
        ? `Debes pagar primero ${nombrePeriodo(siguiente.periodo)}. Las expensas se pagan en orden, así que todavía no puedes pagar ${nombre}.`
        : undefined,
  };
}

export const MUTED = { fontSize: 11, color: "#766E69" } as const;
