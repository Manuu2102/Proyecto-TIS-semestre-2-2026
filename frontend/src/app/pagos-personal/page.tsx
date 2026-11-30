"use client";

import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { Modal } from "../../../components/Modal";
import { useConfirm } from "../../../components/ConfirmModal";
import { CheckIcon, FileIcon, PlusIcon, SearchIcon, WalletIcon } from "../../../components/Icons";
import { fechaCorta, formatoBs, normalizar, soloDecimal } from "../../../lib/formato";
import {
  COMPROBANTE_MAX_MB, cargarEstadoSueldos, conceptoSueldo, generarSueldos, limiteAnticipo, listarEmpleados,
  listarMovimientosPago, obtenerComprobante, pagarSueldo, registrarMovimientoPago,
} from "../../../lib/personal";
import type {
  Comprobante, Empleado, EstadoMovimiento, EstadoSueldos, MetodoPago, MovimientoPago,
  NuevoMovimientoPago, SueldoPendiente, TipoMovimiento,
} from "../../../lib/personal";

const POR_PAGINA = 8;

type Filtro = "Todos" | TipoMovimiento;
const FILTROS: { valor: Filtro; etiqueta: string }[] = [
  { valor: "Todos", etiqueta: "Todos" },
  { valor: "Pago", etiqueta: "Sueldos" },
  { valor: "Anticipo", etiqueta: "Anticipos" },
];

const claseEstado: Record<EstadoMovimiento, string> = {
  "Pendiente": "status status-warning",
  "Pagado": "status status-success",
  "Por descontar": "status status-attention",
  "Descontado": "status status-neutral",
};

const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export default function PagosPersonalPage() {
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoPago[]>([]);
  const [estado, setEstado] = useState<EstadoSueldos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("Todos");
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  const [anticipoAbierto, setAnticipoAbierto] = useState(false);
  const [sueldoAPagar, setSueldoAPagar] = useState<SueldoPendiente | null>(null);
  const [generando, setGenerando] = useState(false);
  const [verComprobante, setVerComprobante] = useState<Comprobante | null>(null);
  const [confirmar, modalConfirmar] = useConfirm();

  async function recargar() {
    const [emps, movs, est] = await Promise.all([listarEmpleados(), listarMovimientosPago(), cargarEstadoSueldos()]);
    setEmpleados(emps);
    setMovimientos(movs);
    setEstado(est);
  }

  useEffect(() => {
    let vigente = true;
    Promise.all([listarEmpleados(), listarMovimientosPago(), cargarEstadoSueldos()])
      .then(([emps, movs, est]) => {
        if (!vigente) return;
        setEmpleados(emps);
        setMovimientos(movs);
        setEstado(est);
      })
      .catch((e: Error) => vigente && setError(e.message || "No se pudieron cargar los pagos."))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, []);

  useEffect(() => {
    if (!mensaje) return;
    const t = setTimeout(() => setMensaje(""), 4500);
    return () => clearTimeout(t);
  }, [mensaje]);

  const empleadoPorId = useMemo(() => new Map(empleados.map((e) => [e.id, e])), [empleados]);

  // Historial: lo pagado y los anticipos (los sueldos pendientes van en su propia tabla)
  const filtrados = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return movimientos
      .filter((m) => m.estado !== "Pendiente")
      .filter((m) => filtro === "Todos" || m.tipo === filtro)
      .filter((m) => !q || normalizar(empleadoPorId.get(m.empleadoId)?.nombre ?? "").includes(q))
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
  }, [movimientos, filtro, busqueda, empleadoPorId]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  // Tarjetas (el mes es el del reloj del backend)
  const mesActual = estado?.periodo ?? "";
  const pendientes = estado?.pendientes ?? [];
  const pagadoEsteMes = movimientos
    .filter((m) => m.tipo === "Pago" && m.estado === "Pagado" && mesActual && m.fecha.startsWith(mesActual))
    .reduce((total, m) => total + m.monto, 0);
  const totalPendiente = pendientes.reduce((t, p) => t + p.neto, 0);
  const anticiposPorDescontar = movimientos
    .filter((m) => m.tipo === "Anticipo" && m.estado === "Por descontar")
    .reduce((total, m) => total + m.monto, 0);

  async function abrirComprobante(c: Comprobante) {
    try {
      setVerComprobante(await obtenerComprobante(c));
    } catch (e) {
      setError((e as Error).message || "No se pudo abrir el comprobante.");
    }
  }

  function cerrarComprobante() {
    if (verComprobante?.url.startsWith("blob:")) URL.revokeObjectURL(verComprobante.url);
    setVerComprobante(null);
  }

  async function generar() {
    if (!estado || estado.generado || generando) return;
    const ok = await confirmar({
      title: "Generar sueldos",
      message: (
        <>
          ¿Generar los sueldos de <strong>{estado.mes}</strong> para {estado.faltantes}{" "}
          {estado.faltantes === 1 ? "empleado" : "empleados"}?
        </>
      ),
      warning: "Cada sueldo se genera con el salario actual del empleado y queda pendiente de pago.",
      confirmText: "Sí, generar",
      tone: "primary",
    });
    if (!ok) return;
    setGenerando(true);
    setError("");
    try {
      const r = await generarSueldos();
      await recargar();
      setMensaje(`Se generaron ${r.creados} ${r.creados === 1 ? "sueldo" : "sueldos"} de ${r.mes}.`);
    } catch (e) {
      setError((e as Error).message || "No se pudieron generar los sueldos.");
    } finally {
      setGenerando(false);
    }
  }

  /** Devuelven el mensaje de error si fallan; null si todo salió bien. */
  async function registrarAnticipo(datos: NuevoMovimientoPago): Promise<string | null> {
    try {
      await registrarMovimientoPago(datos);
      await recargar();
      setFiltro("Todos");
      setBusqueda("");
      setPagina(1);
      setAnticipoAbierto(false);
      setMensaje("Pago anticipado registrado. Se descontará del siguiente sueldo.");
      return null;
    } catch (e) {
      return (e as Error).message || "No se pudo registrar el anticipo.";
    }
  }

  async function confirmarPagoSueldo(sueldo: SueldoPendiente, metodo: MetodoPago, archivo: File): Promise<string | null> {
    try {
      await pagarSueldo(sueldo.id, metodo, archivo);
      await recargar();
      setFiltro("Todos");
      setBusqueda("");
      setPagina(1);
      setSueldoAPagar(null);
      setMensaje(`Sueldo de ${sueldo.empleado} pagado: ${formatoBs(sueldo.neto)}.`);
      return null;
    } catch (e) {
      return (e as Error).message || "No se pudo pagar el sueldo.";
    }
  }

  return (
    <DashboardLayout active="pagos-personal">
      <div className="page-header">
        <div>
          <p className="eyebrow">PERSONAL</p>
          <h1>Pagos a empleados</h1>
          <p>Genera los sueldos de cada mes, págalos y registra pagos anticipados.</p>
        </div>
        <div className="personal-actions">
          <button className="btn btn-secondary" onClick={() => setAnticipoAbierto(true)} disabled={cargando}>
            <PlusIcon size={17} />
            Registrar pago anticipado
          </button>
          <button
            className="btn btn-primary"
            onClick={generar}
            disabled={cargando || generando || !estado || estado.generado}
            title={estado?.generado ? `Los sueldos de ${estado.mes} ya están generados` : undefined}
          >
            <PlusIcon size={17} />
            {generando ? "Generando…" : `Generar sueldos${estado ? ` de ${estado.mes}` : ""}`}
          </button>
        </div>
      </div>

      {mensaje && <div className="alert alert-success" role="status" style={{ marginBottom: 16 }}>{mensaje}</div>}
      {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</div>}

      {estado && (
        <div className={`ps-banner ${estado.generado ? "ok" : ""}`}>
          <div>
            <strong>Sueldos de {estado.mes}</strong>
            <span>
              {estado.empleadosActivos === 0
                ? "No hay empleados activos."
                : estado.generado
                  ? `Generados para los ${estado.empleadosActivos} empleados activos.`
                  : `Falta generar ${estado.faltantes} de ${estado.empleadosActivos} ${estado.empleadosActivos === 1 ? "sueldo" : "sueldos"}.`}
            </span>
          </div>
          <small>Hoy: {fechaCorta(estado.hoy)}</small>
        </div>
      )}

      <div className="metric-row">
        <div className="metric-card">
          <div className="metric-icon"><WalletIcon size={20} /></div>
          <div><span>Sueldos pagados este mes</span><strong>{cargando ? "…" : formatoBs(pagadoEsteMes)}</strong></div>
        </div>
        <div className="metric-card">
          <div className="metric-icon attention"><FileIcon size={20} /></div>
          <div><span>Sueldos por pagar</span><strong>{cargando ? "…" : formatoBs(totalPendiente)}</strong></div>
        </div>
        <div className="metric-card">
          <div className="metric-icon soft"><CheckIcon size={20} /></div>
          <div><span>Anticipos por descontar</span><strong>{cargando ? "…" : formatoBs(anticiposPorDescontar)}</strong></div>
        </div>
      </div>

      {/* Sueldos pendientes */}
      <section className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-toolbar">
          <div>
            <h3>Sueldos pendientes</h3>
            <p>El monto es fijo: el sueldo menos los anticipos por descontar. Se pagan en orden, del más antiguo al más reciente.</p>
          </div>
        </div>
        {cargando ? (
          <div className="state-box">Cargando sueldos…</div>
        ) : pendientes.length === 0 ? (
          <div className="state-box">
            {estado?.generado ? "No hay sueldos pendientes: todo está pagado." : "No hay sueldos pendientes. Genera los sueldos del mes para pagarlos."}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Empleado</th>
                  <th>Concepto</th>
                  <th>Sueldo</th>
                  <th>Anticipos a descontar</th>
                  <th>Neto a pagar</th>
                  <th style={{ textAlign: "right" }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {pendientes.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.empleado}</strong>
                      <small>{p.cargo}</small>
                    </td>
                    <td>{conceptoSueldo(p.periodo)}</td>
                    <td className="money">{formatoBs(p.bruto)}</td>
                    <td className="money">
                      {p.descuento > 0 ? (
                        <>
                          − {formatoBs(p.descuento)}
                          <small>{p.anticipos.length} {p.anticipos.length === 1 ? "anticipo" : "anticipos"}</small>
                        </>
                      ) : "—"}
                    </td>
                    <td className="money"><strong>{formatoBs(p.neto)}</strong></td>
                    <td style={{ textAlign: "right" }}>
                      {p.puedePagar ? (
                        <button className="btn btn-primary btn-sm" onClick={() => setSueldoAPagar(p)}>Pagar</button>
                      ) : (
                        <span className="field-hint">Primero el sueldo anterior</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Historial */}
      <section className="panel">
        <div className="panel-toolbar">
          <div>
            <h3>Historial de pagos</h3>
            <p>{filtrados.length} {filtrados.length === 1 ? "registro encontrado" : "registros encontrados"}</p>
          </div>
        </div>

        <div className="pp-filtros">
          <div className="role-tabs" role="tablist" aria-label="Filtrar por tipo">
            {FILTROS.map((f) => (
              <button
                key={f.valor}
                type="button"
                role="tab"
                aria-selected={filtro === f.valor}
                className={`role-tab ${filtro === f.valor ? "active" : ""}`}
                onClick={() => { setFiltro(f.valor); setPagina(1); }}
              >
                {f.etiqueta}
              </button>
            ))}
          </div>
          <div className="search-box">
            <SearchIcon size={17} />
            <input
              value={busqueda}
              onChange={(e) => { setBusqueda(e.target.value); setPagina(1); }}
              placeholder="Buscar por nombre del empleado..."
              aria-label="Buscar por nombre del empleado"
            />
          </div>
        </div>

        {cargando ? (
          <div className="state-box">Cargando pagos…</div>
        ) : filtrados.length === 0 ? (
          <div className="state-box">No hay registros que coincidan con los filtros o la búsqueda realizada.</div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Empleado</th>
                    <th>Concepto</th>
                    <th>Tipo</th>
                    <th>Monto pagado</th>
                    <th>Fecha</th>
                    <th>Método</th>
                    <th>Estado</th>
                    <th>Comprobante</th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((m) => {
                    const emp = empleadoPorId.get(m.empleadoId);
                    return (
                      <tr key={m.id}>
                        <td>
                          <strong>{emp?.nombre ?? "Empleado eliminado"}</strong>
                          <small>{emp?.cargo ?? "—"}</small>
                        </td>
                        <td>{m.concepto}</td>
                        <td><span className="tag">{m.tipo === "Pago" ? "Sueldo" : "Anticipo"}</span></td>
                        <td className="money">
                          {formatoBs(m.monto)}
                          {m.descuento > 0 && (
                            <small>Sueldo {formatoBs(m.bruto)} − anticipos {formatoBs(m.descuento)}</small>
                          )}
                        </td>
                        <td>{fechaCorta(m.fecha)}</td>
                        <td>{m.metodo}</td>
                        <td><span className={claseEstado[m.estado]}><span />{m.estado}</span></td>
                        <td>
                          {m.comprobante ? (
                            <button className="btn btn-ghost btn-sm" onClick={() => abrirComprobante(m.comprobante!)}>
                              <FileIcon size={14} />
                              Ver
                            </button>
                          ) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span>
                Mostrando {(paginaActual - 1) * POR_PAGINA + 1}–{(paginaActual - 1) * POR_PAGINA + visibles.length} de {filtrados.length}
              </span>
              {totalPaginas > 1 && (
                <div className="pagination-pages">
                  <button className="page-btn" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)}>
                    Anterior
                  </button>
                  {Array.from({ length: totalPaginas }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      className={`page-btn ${n === paginaActual ? "active" : ""}`}
                      aria-current={n === paginaActual ? "page" : undefined}
                      onClick={() => setPagina(n)}
                    >
                      {n}
                    </button>
                  ))}
                  <button className="page-btn" disabled={paginaActual >= totalPaginas} onClick={() => setPagina(paginaActual + 1)}>
                    Siguiente
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <Modal open={sueldoAPagar !== null} title="Pagar sueldo" onClose={() => setSueldoAPagar(null)}>
        {sueldoAPagar && estado && (
          <PagoSueldoFormulario
            key={sueldoAPagar.id}
            sueldo={sueldoAPagar}
            hoy={estado.hoy}
            onGuardar={confirmarPagoSueldo}
            onCancel={() => setSueldoAPagar(null)}
          />
        )}
      </Modal>

      <Modal open={anticipoAbierto} title="Registrar pago anticipado" onClose={() => setAnticipoAbierto(false)}>
        {anticipoAbierto && estado && (
          <AnticipoFormulario
            empleados={empleados.filter((e) => e.activo)}
            movimientos={movimientos}
            pendientes={pendientes}
            hoy={estado.hoy}
            onGuardar={registrarAnticipo}
            onCancel={() => setAnticipoAbierto(false)}
          />
        )}
      </Modal>

      <Modal open={verComprobante !== null} title="Comprobante de pago" onClose={cerrarComprobante}>
        {verComprobante && (
          <div className="modal-form">
            <p className="field-hint" style={{ marginTop: 0 }}>{verComprobante.nombre}</p>
            {verComprobante.tipo.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={verComprobante.url} alt={`Comprobante ${verComprobante.nombre}`} style={{ maxWidth: "100%", borderRadius: 10, border: "1px solid var(--border)" }} />
            ) : (
              <iframe src={verComprobante.url} title={`Comprobante ${verComprobante.nombre}`} style={{ width: "100%", height: "65vh", border: "1px solid var(--border)", borderRadius: 10 }} />
            )}
            <div className="modal-actions">
              <a className="btn btn-secondary" href={verComprobante.url} target="_blank" rel="noopener noreferrer">
                Abrir en otra pestaña
              </a>
              <button type="button" className="btn btn-primary" onClick={cerrarComprobante}>Cerrar</button>
            </div>
          </div>
        )}
      </Modal>
      {modalConfirmar}
    </DashboardLayout>
  );
}

// =====================================================================
// Comprobante y método (compartido por los dos formularios)
// =====================================================================

function useComprobante() {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState("");

  function elegir(e: React.ChangeEvent<HTMLInputElement>) {
    const elegido = e.target.files?.[0] ?? null;
    if (!elegido) return;
    if (!(elegido.type.startsWith("image/") || elegido.type === "application/pdf")) {
      setArchivo(null);
      setError("El comprobante debe ser una imagen o un PDF.");
    } else if (elegido.size > COMPROBANTE_MAX_MB * 1024 * 1024) {
      setArchivo(null);
      setError(`El archivo supera los ${COMPROBANTE_MAX_MB} MB.`);
    } else {
      setArchivo(elegido);
      setError("");
    }
  }

  return { archivo, error, setError, elegir };
}

function CampoComprobante({ c }: { c: ReturnType<typeof useComprobante> }) {
  return (
    <div className={`field span-2 ${c.error ? "has-error" : ""}`}>
      <span>Comprobante de pago <b>*</b></span>
      <label className={`dropzone ${c.error ? "has-error" : ""}`}>
        <input type="file" accept="image/*,application/pdf" onChange={c.elegir} style={{ display: "none" }} />
        {c.archivo ? "Cambiar archivo" : "Haz clic para adjuntar el comprobante"}
        <small>Obligatorio · imagen o PDF · máximo {COMPROBANTE_MAX_MB} MB</small>
      </label>
      {c.archivo && (
        <div className="file-list">
          <div className="file-item">
            <FileIcon size={15} />
            <span>{c.archivo.name}</span>
            <small>{(c.archivo.size / 1024).toFixed(0)} KB</small>
          </div>
        </div>
      )}
      {c.error && <span className="field-error">{c.error}</span>}
    </div>
  );
}

function CampoMetodo({ valor, error, onChange }: { valor: MetodoPago | ""; error?: string; onChange: (v: MetodoPago | "") => void }) {
  return (
    <Campo label="Método de pago" error={error} className="span-2">
      <select value={valor} onChange={(e) => onChange(e.target.value as MetodoPago | "")}>
        <option value="">Selecciona un método</option>
        <option value="Efectivo">Efectivo</option>
        <option value="Transferencia">Transferencia</option>
      </select>
    </Campo>
  );
}

// =====================================================================
// Pagar sueldo: monto fijo (sueldo − anticipos), solo método y comprobante
// =====================================================================

function PagoSueldoFormulario({
  sueldo,
  hoy,
  onGuardar,
  onCancel,
}: {
  sueldo: SueldoPendiente;
  hoy: string;
  onGuardar: (sueldo: SueldoPendiente, metodo: MetodoPago, archivo: File) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [metodo, setMetodo] = useState<MetodoPago | "">("");
  const [errorMetodo, setErrorMetodo] = useState("");
  const comprobante = useComprobante();
  const [paso, setPaso] = useState<"datos" | "confirmar">("datos");
  const [errorGeneral, setErrorGeneral] = useState("");
  const [guardando, setGuardando] = useState(false);

  function continuar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sinMetodo = !metodo;
    const sinArchivo = !comprobante.archivo;
    setErrorMetodo(sinMetodo ? "Selecciona el método de pago." : "");
    if (sinArchivo) comprobante.setError(comprobante.error || "El comprobante de pago es obligatorio.");
    if (sinMetodo || sinArchivo) {
      setErrorGeneral("Completa los datos obligatorios antes de continuar.");
      return;
    }
    setErrorGeneral("");
    setPaso("confirmar");
  }

  async function confirmar() {
    if (!metodo || !comprobante.archivo) return;
    setGuardando(true);
    const falla = await onGuardar(sueldo, metodo, comprobante.archivo);
    setGuardando(false);
    if (falla) setErrorGeneral(falla);
  }

  const resumen = (
    <div className="ps-resumen">
      <div className="ps-resumen-head">
        <div>
          <strong>{sueldo.empleado}</strong>
          <span>{sueldo.cargo} · {conceptoSueldo(sueldo.periodo)}</span>
        </div>
        <small>Fecha de pago: {fechaCorta(hoy)} · hoy</small>
      </div>
      <div className="ps-linea">
        <span>Sueldo del mes</span>
        <b>{formatoBs(sueldo.bruto)}</b>
      </div>
      {sueldo.anticipos.map((a) => (
        <div key={a.id} className="ps-linea descuento">
          <span>Anticipo del {fechaCorta(a.fecha)}</span>
          <b>− {formatoBs(a.monto)}</b>
        </div>
      ))}
      <div className="ps-neto">
        <span>Neto a pagar</span>
        <strong>{formatoBs(sueldo.neto)}</strong>
      </div>
    </div>
  );

  if (paso === "confirmar" && metodo && comprobante.archivo) {
    return (
      <div className="modal-form">
        <p className="field-hint" style={{ marginTop: 0 }}>Revisa los datos antes de confirmar el pago.</p>
        {resumen}
        <div className="confirm-box" style={{ marginTop: 12 }}>
          <div><span>Método de pago</span><strong>{metodo}</strong></div>
          <div><span>Comprobante</span><strong>{comprobante.archivo.name}</strong></div>
        </div>
        {errorGeneral && <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>{errorGeneral}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" style={{ marginRight: "auto" }} onClick={() => setPaso("datos")} disabled={guardando}>
            Volver a editar
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={confirmar} disabled={guardando}>
            {guardando ? "Pagando..." : `Pagar ${formatoBs(sueldo.neto)}`}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={continuar} className="modal-form" noValidate>
      {resumen}
      <p className="field-hint" style={{ margin: "8px 0 0" }}>
        El monto no se puede modificar: es el sueldo del mes menos los anticipos que aún no se descontaron.
      </p>
      <div className="form-grid" style={{ marginTop: 14 }}>
        <CampoMetodo valor={metodo} error={errorMetodo} onChange={(v) => { setMetodo(v); setErrorMetodo(""); setErrorGeneral(""); }} />
        <CampoComprobante c={comprobante} />
      </div>
      {errorGeneral && <div className="alert alert-error" role="alert">{errorGeneral}</div>}
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="btn btn-primary">Continuar</button>
      </div>
    </form>
  );
}

// =====================================================================
// Pago anticipado: el único monto que se escribe
// =====================================================================

type ErroresAnticipo = Partial<Record<"empleadoId" | "monto" | "metodo", string>>;

function AnticipoFormulario({
  empleados,
  movimientos,
  pendientes,
  hoy,
  onGuardar,
  onCancel,
}: {
  empleados: Empleado[];
  movimientos: MovimientoPago[];
  pendientes: SueldoPendiente[];
  hoy: string;
  onGuardar: (datos: NuevoMovimientoPago) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [empleadoId, setEmpleadoId] = useState("");
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState<MetodoPago | "">("");
  const comprobante = useComprobante();
  const [errores, setErrores] = useState<ErroresAnticipo>({});
  const [errorGeneral, setErrorGeneral] = useState("");
  const [paso, setPaso] = useState<"datos" | "confirmar">("datos");
  const [guardando, setGuardando] = useState(false);

  const empleado = empleados.find((e) => String(e.id) === empleadoId);
  const limite = empleado ? limiteAnticipo(empleado.sueldo) : 0;
  const yaAnticipado = empleado
    ? movimientos
        .filter((m) => m.empleadoId === empleado.id && m.tipo === "Anticipo" && m.estado === "Por descontar")
        .reduce((t, m) => t + m.monto, 0)
    : 0;
  const disponible = Math.max(0, Math.round((limite - yaAnticipado) * 100) / 100);
  // Se descuenta del siguiente sueldo pendiente del empleado (o del próximo que se genere)
  const siguienteSueldo = empleado ? pendientes.find((p) => p.idPersonal === String(empleado.id)) : undefined;
  const dondeSeDescuenta = siguienteSueldo
    ? capitalizar(conceptoSueldo(siguienteSueldo.periodo).toLowerCase())
    : "El próximo sueldo que se genere";

  function validar(): ErroresAnticipo {
    const e: ErroresAnticipo = {};
    if (!empleado) e.empleadoId = "Selecciona al empleado.";
    const n = Number(monto);
    if (!monto.trim()) e.monto = "El monto es obligatorio.";
    else if (!Number.isFinite(n) || n <= 0) e.monto = "El monto debe ser mayor a 0.";
    else if (empleado && Math.round(n * 100) > Math.round(disponible * 100))
      e.monto = `Puede anticipar hasta ${formatoBs(disponible)} (50% del sueldo menos los anticipos pendientes).`;
    if (!metodo) e.metodo = "Selecciona el método de pago.";
    return e;
  }

  function continuar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const encontrados = validar();
    setErrores(encontrados);
    const sinArchivo = !comprobante.archivo;
    if (sinArchivo) comprobante.setError(comprobante.error || "El comprobante de pago es obligatorio.");
    if (Object.keys(encontrados).length > 0 || sinArchivo) {
      setErrorGeneral("Completa los datos obligatorios antes de continuar.");
      return;
    }
    setErrorGeneral("");
    setPaso("confirmar");
  }

  async function confirmar() {
    if (!empleado || !comprobante.archivo || !metodo) return;
    setGuardando(true);
    const falla = await onGuardar({ empleadoId: empleado.id, tipo: "Anticipo", monto: Number(monto), metodo, archivo: comprobante.archivo });
    setGuardando(false);
    if (falla) setErrorGeneral(falla);
  }

  if (paso === "confirmar" && empleado && comprobante.archivo) {
    return (
      <div className="modal-form">
        <div className="confirm-body" style={{ padding: 0 }}>
          Vas a registrar el siguiente pago anticipado. Revisa los datos antes de confirmar.
          <div className="confirm-box">
            <div><span>Empleado</span><strong>{empleado.nombre}</strong></div>
            <div><span>Fecha</span><strong>{fechaCorta(hoy)}</strong></div>
            <div><span>Se descontará de</span><strong>{dondeSeDescuenta}</strong></div>
            <div><span>Método de pago</span><strong>{metodo}</strong></div>
            <div><span>Comprobante</span><strong>{comprobante.archivo.name}</strong></div>
            <div><span>Monto del anticipo</span><span>{formatoBs(Number(monto))}</span></div>
          </div>
        </div>
        {errorGeneral && <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>{errorGeneral}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" style={{ marginRight: "auto" }} onClick={() => setPaso("datos")} disabled={guardando}>
            Volver a editar
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={confirmar} disabled={guardando}>
            {guardando ? "Guardando..." : "Confirmar"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={continuar} className="modal-form" noValidate>
      <div className="form-grid">
        <Campo label="Empleado" error={errores.empleadoId} className="span-2">
          <select
            value={empleadoId}
            onChange={(e) => { setEmpleadoId(e.target.value); setMonto(""); setErrores({}); setErrorGeneral(""); }}
          >
            <option value="">{empleados.length === 0 ? "No hay empleados activos" : "Selecciona un empleado"}</option>
            {empleados.map((e) => (
              <option key={e.id} value={e.id}>{e.nombre} — {e.cargo}</option>
            ))}
          </select>
        </Campo>

        {empleado && (
          <>
            <Campo label="Sueldo mensual registrado" required={false}>
              <input value={formatoBs(empleado.sueldo)} disabled readOnly />
            </Campo>
            <Campo label="Disponible para anticipar" required={false}>
              <input value={formatoBs(disponible)} disabled readOnly />
            </Campo>
            <div className="span-2">
              <div className="alert alert-info">
                Se descontará de: <strong>{dondeSeDescuenta}</strong>
                {yaAnticipado > 0 && <> · ya tiene {formatoBs(yaAnticipado)} en anticipos por descontar</>}.
              </div>
            </div>
          </>
        )}

        <Campo label="Monto del anticipo (Bs)" error={errores.monto} hint={empleado ? `Máximo permitido: ${formatoBs(disponible)}` : undefined}>
          <input
            inputMode="decimal"
            value={monto}
            onChange={(e) => { setMonto(soloDecimal(e.target.value)); setErrores((a) => ({ ...a, monto: undefined })); setErrorGeneral(""); }}
            placeholder="Ej. 500.00"
            autoComplete="off"
          />
        </Campo>

        {/* La fecha no se elige: es la de hoy según el reloj del sistema */}
        <Campo label="Fecha de pago" required={false}>
          <input value={`${fechaCorta(hoy)} · hoy`} disabled readOnly />
        </Campo>

        <CampoMetodo
          valor={metodo}
          error={errores.metodo}
          onChange={(v) => { setMetodo(v); setErrores((a) => ({ ...a, metodo: undefined })); setErrorGeneral(""); }}
        />
        <CampoComprobante c={comprobante} />
      </div>

      {errorGeneral && <div className="alert alert-error" role="alert">{errorGeneral}</div>}

      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="btn btn-primary">Continuar</button>
      </div>
    </form>
  );
}

function Campo({
  label,
  error,
  hint,
  required = true,
  className = "",
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`field ${error ? "has-error" : ""} ${className}`}>
      <span>{label} {required && <b>*</b>}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}
