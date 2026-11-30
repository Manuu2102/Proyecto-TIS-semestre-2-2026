"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SearchIcon } from "../../../components/Icons";
import { api } from "@/lib/api";
import {
  Chips,
  ResumenPagos,
  SelectsPagos,
  TablaPagos,
  bs,
  fechaDe,
  iniciales,
  normalizar,
  porCodigo,
  useFiltroPagos,
  type PagoBase,
  type Totales,
} from "./comun";

type DepartamentoResumen = {
  id: string;
  codigo: string;
  piso: number;
  tipo: string | null;
  ocupantes: { nombre: string; rol: string }[];
  cantidad: number;
  total: number;
  ultimoPago: string | null;
  deudasPendientes: number;
  aFavor: number;
};

type PagoDepartamento = PagoBase & { enviadoPor: string | null; ocupantes: string[] };

type DetalleDepartamento = {
  departamento: {
    id: string;
    codigo: string;
    piso: number;
    numero: number;
    tipo: string | null;
    libre: boolean;
  };
  estado: { saldo: number | null; deudasPendientes: number; montoPendiente: number; aFavor: number };
  ocupantes: { id: string; nombre: string; rol: string; desde: string; hasta: string | null; actual: boolean }[];
  totales: Totales;
  pagos: PagoDepartamento[];
};

const ESTADOS: [string, string][] = [
  ["", "Todos"],
  ["deuda", "Con deuda"],
  ["al-dia", "Al día"],
  ["a-favor", "Con saldo a favor"],
];

/** Historial de pagos por departamento. */
export function VistaDepartamentos() {
  const [departamentos, setDepartamentos] = useState<DepartamentoResumen[]>([]);
  const [seleccionado, setSeleccionado] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [estadoF, setEstadoF] = useState("");
  const [tipoDeptoF, setTipoDeptoF] = useState("");
  const [pisoF, setPisoF] = useState("");
  const [detalle, setDetalle] = useState<DetalleDepartamento | null>(null);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [error, setError] = useState("");
  const filtro = useFiltroPagos(detalle?.pagos ?? []);

  // Si se elige otro departamento antes de que llegue la respuesta, se descarta la anterior
  const pedidoActual = useRef("");

  const elegir = (id: string) => {
    setSeleccionado(id);
    setCargandoDetalle(true);
    setError("");
    filtro.limpiar();
    pedidoActual.current = id;
    api<DetalleDepartamento>(`/historial-pagos/departamentos/${id}`)
      .then((data) => {
        if (pedidoActual.current === id) setDetalle(data);
      })
      .catch((e: Error) => {
        if (pedidoActual.current !== id) return;
        setDetalle(null);
        setError(e.message || "No se pudo cargar el historial de pagos.");
      })
      .finally(() => {
        if (pedidoActual.current === id) setCargandoDetalle(false);
      });
  };

  // Departamentos con el resumen de sus pagos; se abre el primero
  useEffect(() => {
    api<{ departamentos: DepartamentoResumen[] }>("/historial-pagos/departamentos")
      .then((data) => {
        setDepartamentos(data.departamentos);
        if (data.departamentos.length > 0) elegir(data.departamentos[0].id);
      })
      .catch((e: Error) => setError(e.message || "No se pudo cargar la lista de departamentos."))
      .finally(() => setCargandoLista(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tipos = useMemo(
    () => [...new Set(departamentos.map((d) => d.tipo).filter((t): t is string => !!t))].sort(porCodigo),
    [departamentos]
  );
  const pisos = useMemo(
    () => [...new Set(departamentos.map((d) => d.piso))].sort((a, b) => a - b),
    [departamentos]
  );

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda);
    return departamentos.filter(
      (d) =>
        (!tipoDeptoF || d.tipo === tipoDeptoF) &&
        (!pisoF || String(d.piso) === pisoF) &&
        (estadoF === "" ||
          (estadoF === "deuda" && d.deudasPendientes > 0) ||
          (estadoF === "al-dia" && d.deudasPendientes === 0) ||
          (estadoF === "a-favor" && d.aFavor > 0)) &&
        (q === "" || normalizar(`${d.codigo} ${d.ocupantes.map((o) => o.nombre).join(" ")}`).includes(q))
    );
  }, [departamentos, busqueda, estadoF, tipoDeptoF, pisoF]);

  const depto = detalle?.departamento;
  const estado = detalle?.estado;
  const actuales = detalle?.ocupantes.filter((o) => o.actual) ?? [];
  const anteriores = detalle?.ocupantes.filter((o) => !o.actual) ?? [];

  return (
    <div className="ho-layout hp-layout">
      <aside className="panel ho-side">
        <div className="ho-side-head">
          <h3>Departamentos</h3>
          <span>
            {filtrados.length} {filtrados.length === 1 ? "departamento" : "departamentos"}
          </span>
        </div>
        <div className="ho-search hp-filtros">
          <div className="search-box">
            <SearchIcon size={16} />
            <input
              placeholder="Buscar por departamento u ocupante"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
          <Chips opciones={ESTADOS} valor={estadoF} onChange={setEstadoF} />
          <div className="hp-dos-selects">
            <select
              className="hp-select-depto"
              value={tipoDeptoF}
              onChange={(e) => setTipoDeptoF(e.target.value)}
              aria-label="Tipo de departamento"
            >
              <option value="">Todos los tipos</option>
              {tipos.map((t) => (
                <option key={t} value={t}>
                  Tipo {t}
                </option>
              ))}
            </select>
            <select
              className="hp-select-depto"
              value={pisoF}
              onChange={(e) => setPisoF(e.target.value)}
              aria-label="Piso"
            >
              <option value="">Todos los pisos</option>
              {pisos.map((p) => (
                <option key={p} value={String(p)}>
                  Piso {p}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="ho-list">
          {cargandoLista && <div className="empty-state">Cargando...</div>}
          {!cargandoLista && filtrados.length === 0 && (
            <div className="empty-state">{departamentos.length === 0 ? "No hay departamentos." : "Sin resultados."}</div>
          )}
          {filtrados.map((d) => (
            <button
              key={d.id}
              className={d.id === seleccionado ? "ho-item active" : "ho-item"}
              onClick={() => elegir(d.id)}
            >
              <span className="ho-floor">{d.piso}</span>
              <span className="ho-item-text hp-item-text">
                <strong>
                  {d.codigo}
                  {d.deudasPendientes > 0 && (
                    <em className="hp-badge-deuda">
                      {d.deudasPendientes} {d.deudasPendientes === 1 ? "pendiente" : "pendientes"}
                    </em>
                  )}
                </strong>
                <small>
                  {d.tipo ? `Tipo ${d.tipo}` : `Piso ${d.piso}`}
                  {d.ocupantes.length > 0 ? ` · ${d.ocupantes.map((o) => o.nombre).join(", ")}` : " · Sin ocupantes"}
                </small>
              </span>
              <span className="hp-item-total">
                <b>{bs(d.total)}</b>
                <small>
                  {d.cantidad} {d.cantidad === 1 ? "pago" : "pagos"}
                </small>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="panel ho-detail">
        {cargandoDetalle && !detalle ? (
          <div className="empty-state">Cargando historial...</div>
        ) : !depto || !estado || !detalle ? (
          <div className="empty-state">{cargandoLista ? "Cargando..." : error || "Selecciona un departamento."}</div>
        ) : (
          <>
            <div className="ho-detail-head">
              <div className="ho-floor ho-floor-lg">{depto.piso}</div>
              <div>
                <h2>Departamento {depto.codigo}</h2>
                <div className="ho-tags">
                  {depto.tipo && <span className="tag">Departamento tipo {depto.tipo}</span>}
                  <span className="tag">Piso {depto.piso}</span>
                  <span className={depto.libre ? "status status-warning" : "status status-success"}>
                    <i />
                    {depto.libre ? "Libre" : "Ocupado"}
                  </span>
                </div>
              </div>
            </div>

            <div className="ho-sections">
              <div className="hp-estado">
                <div className={estado.saldo !== null && estado.saldo > 0 ? "debe" : "ok"}>
                  <span>Saldo actual</span>
                  <strong>
                    {estado.saldo === null
                      ? "—"
                      : estado.saldo > 0
                        ? bs(estado.saldo)
                        : estado.saldo < 0
                          ? `A favor ${bs(-estado.saldo)}`
                          : "Al día"}
                  </strong>
                  <small>Según el estado de cuenta</small>
                </div>
                <div className={estado.deudasPendientes > 0 ? "debe" : "ok"}>
                  <span>Expensas pendientes</span>
                  <strong>{estado.deudasPendientes}</strong>
                  <small>{estado.deudasPendientes > 0 ? `${bs(estado.montoPendiente)} por pagar` : "Nada por pagar"}</small>
                </div>
                <div className="ok">
                  <span>Saldo a favor</span>
                  <strong>{bs(estado.aFavor)}</strong>
                  <small>Pagos anticipados sin usar</small>
                </div>
              </div>

              <ResumenPagos t={detalle.totales} />

              <div className="ho-section">
                <h4>Ocupantes</h4>
                {detalle.ocupantes.length === 0 ? (
                  <p className="ho-empty">Este departamento no tiene ni tuvo copropietarios ni inquilinos registrados.</p>
                ) : (
                  <>
                    {[...actuales, ...anteriores].map((o, i) => (
                      <div key={`${o.id}-${i}`} className={o.actual ? "ho-card" : "ho-card ho-card-past"}>
                        <div className="ho-avatar">{iniciales(o.nombre)}</div>
                        <div className="ho-card-body">
                          <strong>{o.nombre}</strong>
                          <span>
                            {o.rol} ·{" "}
                            {o.actual
                              ? `Desde ${fechaDe(o.desde)}`
                              : `${fechaDe(o.desde)} — ${o.hasta ? fechaDe(o.hasta) : "sin fecha de salida"}`}
                          </span>
                        </div>
                        {o.actual && (
                          <span className="status status-success">
                            <i />
                            Actual
                          </span>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </div>

              <div className="ho-section">
                <div className="hp-section-head">
                  <h4>Pagos</h4>
                  <SelectsPagos {...filtro} />
                </div>
                {filtro.visibles.length === 0 ? (
                  <p className="ho-empty">
                    {detalle.pagos.length === 0
                      ? "Este departamento todavía no tiene pagos registrados."
                      : "No hay pagos con el filtro seleccionado."}
                  </p>
                ) : (
                  <TablaPagos
                    pagos={filtro.visibles}
                    columna={{
                      titulo: "Ocupantes en esa fecha",
                      celda: (p) => (p.ocupantes.length > 0 ? p.ocupantes.join(", ") : "—"),
                    }}
                    detalleConcepto={(p) => (p.enviadoPor ? ` · comprobante enviado por ${p.enviadoPor}` : "")}
                  />
                )}
                <p className="hp-nota">
                  Para ver todos los movimientos (expensas emitidas, moras y pagos) usa{" "}
                  <Link href={`/estado-cuenta?depto=${depto.numero}`}>el estado de cuenta del {depto.codigo}</Link>.
                </p>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
