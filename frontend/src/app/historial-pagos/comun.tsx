"use client";

import { useMemo, useState } from "react";

/** Lo que comparten las vistas por departamento y por usuario del historial de pagos. */

export type TipoPago = "Pago de expensa" | "Pago anticipado";

export type PagoBase = {
  id: string;
  fecha: string; // YYYY-MM-DD
  departamento: string;
  tipo: TipoPago;
  concepto: string;
  monto: number;
  mora: number;
  metodo: string;
  referencia: string;
  registradoPor: string;
};

export type Totales = {
  cantidad: number;
  total: number;
  expensas: number;
  anticipos: number;
  mora: number;
  ultimoPago: string | null;
};

export const bs = (n: number) =>
  `Bs ${n.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "2024-03-15" → "15/03/2024"
export const fechaDe = (fecha: string | null | undefined) => {
  if (!fecha) return "";
  const [anio, mes, dia] = fecha.slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
};

export const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

export const normalizar = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export const porCodigo = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

/** Filtros de año y tipo sobre una lista de pagos. */
export function useFiltroPagos<P extends PagoBase>(pagos: P[]) {
  const [anio, setAnio] = useState("");
  const [tipo, setTipo] = useState("");

  const anios = useMemo(
    () => [...new Set(pagos.map((p) => p.fecha.slice(0, 4)))].sort().reverse(),
    [pagos]
  );
  const visibles = useMemo(
    () => pagos.filter((p) => (!anio || p.fecha.startsWith(anio)) && (!tipo || p.tipo === tipo)),
    [pagos, anio, tipo]
  );

  const limpiar = () => {
    setAnio("");
    setTipo("");
  };

  return { anio, setAnio, tipo, setTipo, anios, visibles, limpiar };
}

export function SelectsPagos({
  anio,
  setAnio,
  tipo,
  setTipo,
  anios,
}: Pick<ReturnType<typeof useFiltroPagos>, "anio" | "setAnio" | "tipo" | "setTipo" | "anios">) {
  return (
    <div className="hp-selects">
      <select value={anio} onChange={(e) => setAnio(e.target.value)} aria-label="Año">
        <option value="">Todos los años</option>
        {anios.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo de pago">
        <option value="">Todos los tipos</option>
        <option value="Pago de expensa">Pagos de expensa</option>
        <option value="Pago anticipado">Pagos anticipados</option>
      </select>
    </div>
  );
}

/** Tarjetas con los totales pagados. */
export function ResumenPagos({ t }: { t: Totales }) {
  return (
    <div className="hp-resumen">
      <div>
        <span>Total pagado</span>
        <strong>{bs(t.total)}</strong>
      </div>
      <div>
        <span>Expensas pagadas</span>
        <strong>{bs(t.expensas)}</strong>
      </div>
      <div>
        <span>Pagos anticipados</span>
        <strong>{bs(t.anticipos)}</strong>
      </div>
      <div>
        <span>Mora pagada</span>
        <strong>{bs(t.mora)}</strong>
      </div>
      <div>
        <span>Último pago</span>
        <strong>{t.ultimoPago ? fechaDe(t.ultimoPago) : "—"}</strong>
      </div>
    </div>
  );
}

/**
 * Tabla de pagos. La segunda columna cambia según la vista: el departamento (vista por
 * usuario) o quiénes ocupaban el departamento en esa fecha (vista por departamento).
 */
export function TablaPagos<P extends PagoBase>({
  pagos,
  columna,
  detalleConcepto,
}: {
  pagos: P[];
  columna: { titulo: string; celda: (p: P) => React.ReactNode };
  detalleConcepto?: (p: P) => string;
}) {
  const total = pagos.reduce((s, p) => s + p.monto, 0);
  return (
    <div className="table-wrap hp-tabla">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>{columna.titulo}</th>
            <th>Concepto</th>
            <th>Monto</th>
            <th>Mora</th>
            <th>Método</th>
            <th>Referencia</th>
            <th>Registrado por</th>
          </tr>
        </thead>
        <tbody>
          {pagos.map((p) => (
            <tr key={p.id}>
              <td>{fechaDe(p.fecha)}</td>
              <td>{columna.celda(p)}</td>
              <td>
                <div className="hp-concepto">
                  <span>{p.concepto}</span>
                  <small>
                    {p.tipo}
                    {detalleConcepto?.(p)}
                  </small>
                </div>
              </td>
              <td>
                <strong>{bs(p.monto)}</strong>
              </td>
              <td>{p.mora > 0 ? bs(p.mora) : "—"}</td>
              <td>{p.metodo}</td>
              <td>{p.referencia || "—"}</td>
              <td>{p.registradoPor}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ background: "#fff0eb", fontWeight: 700 }}>
            <td colSpan={3}>
              Total ({pagos.length} {pagos.length === 1 ? "pago" : "pagos"})
            </td>
            <td>{bs(total)}</td>
            <td colSpan={4} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Chips de filtro (Todos / ...). */
export function Chips({
  opciones,
  valor,
  onChange,
}: {
  opciones: [string, string][];
  valor: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="hp-chips">
      {opciones.map(([v, texto]) => (
        <button key={v} className={valor === v ? "hp-chip active" : "hp-chip"} onClick={() => onChange(v)}>
          {texto}
        </button>
      ))}
    </div>
  );
}
