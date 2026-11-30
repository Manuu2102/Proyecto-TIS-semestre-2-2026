"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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

type UsuarioResumen = {
  id: string;
  nombre: string;
  roles: string[];
  activo: boolean;
  departamentos: string[];
  cantidad: number;
  total: number;
  ultimoPago: string | null;
};

type PagoUsuario = PagoBase & { enviadoPorUsuario: boolean };

type DetalleUsuario = {
  usuario: { id: string; nombre: string; email: string; roles: string[]; activo: boolean };
  ocupaciones: { departamento: string; desde: string; hasta: string | null; actual: boolean }[];
  totales: Totales;
  pagos: PagoUsuario[];
};

/** Historial de pagos por copropietario o inquilino. */
export function VistaUsuarios() {
  const [usuarios, setUsuarios] = useState<UsuarioResumen[]>([]);
  const [seleccionado, setSeleccionado] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [rolF, setRolF] = useState("");
  const [deptoF, setDeptoF] = useState("");
  const [detalle, setDetalle] = useState<DetalleUsuario | null>(null);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [error, setError] = useState("");
  const filtro = useFiltroPagos(detalle?.pagos ?? []);

  // Si se elige otro usuario antes de que llegue la respuesta, se descarta la anterior
  const pedidoActual = useRef("");

  const elegir = (id: string) => {
    setSeleccionado(id);
    setCargandoDetalle(true);
    setError("");
    filtro.limpiar();
    pedidoActual.current = id;
    api<DetalleUsuario>(`/historial-pagos/${id}`)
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

  // Copropietarios e inquilinos con el resumen de sus pagos; se abre el primero
  useEffect(() => {
    api<{ usuarios: UsuarioResumen[] }>("/historial-pagos")
      .then((data) => {
        setUsuarios(data.usuarios);
        if (data.usuarios.length > 0) elegir(data.usuarios[0].id);
      })
      .catch((e: Error) => setError(e.message || "No se pudo cargar la lista de usuarios."))
      .finally(() => setCargandoLista(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda);
    return usuarios.filter(
      (u) =>
        (!rolF || u.roles.includes(rolF)) &&
        (!deptoF || u.departamentos.includes(deptoF)) &&
        (q === "" || normalizar(`${u.nombre} ${u.departamentos.join(" ")}`).includes(q))
    );
  }, [usuarios, busqueda, rolF, deptoF]);

  // Departamentos con algún copropietario o inquilino actual, para el filtro
  const departamentosFiltro = useMemo(
    () => [...new Set(usuarios.flatMap((u) => u.departamentos))].sort(porCodigo),
    [usuarios]
  );

  const usuario = detalle?.usuario;

  return (
    <div className="ho-layout hp-layout">
      <aside className="panel ho-side">
        <div className="ho-side-head">
          <h3>Usuarios</h3>
          <span>
            {filtrados.length} {filtrados.length === 1 ? "usuario" : "usuarios"}
          </span>
        </div>
        <div className="ho-search hp-filtros">
          <div className="search-box">
            <SearchIcon size={16} />
            <input
              placeholder="Buscar por nombre o departamento"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
          <Chips
            opciones={[
              ["", "Todos"],
              ["Copropietario", "Copropietarios"],
              ["Inquilino", "Inquilinos"],
            ]}
            valor={rolF}
            onChange={setRolF}
          />
          <select
            className="hp-select-depto"
            value={deptoF}
            onChange={(e) => setDeptoF(e.target.value)}
            aria-label="Departamento"
          >
            <option value="">Todos los departamentos</option>
            {departamentosFiltro.map((d) => (
              <option key={d} value={d}>
                Departamento {d}
              </option>
            ))}
          </select>
        </div>
        <div className="ho-list">
          {cargandoLista && <div className="empty-state">Cargando...</div>}
          {!cargandoLista && filtrados.length === 0 && (
            <div className="empty-state">
              {usuarios.length === 0 ? "No hay copropietarios ni inquilinos." : "Sin resultados."}
            </div>
          )}
          {filtrados.map((u) => (
            <button
              key={u.id}
              className={u.id === seleccionado ? "ho-item active" : "ho-item"}
              onClick={() => elegir(u.id)}
            >
              <span className="ho-avatar">{iniciales(u.nombre)}</span>
              <span className="ho-item-text hp-item-text">
                <strong>{u.nombre}</strong>
                <small>
                  {u.roles.join(" y ") || "Residente"}
                  {u.departamentos.length > 0 && ` · ${u.departamentos.join(", ")}`}
                </small>
              </span>
              <span className="hp-item-total">
                <b>{bs(u.total)}</b>
                <small>
                  {u.cantidad} {u.cantidad === 1 ? "pago" : "pagos"}
                </small>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="panel ho-detail">
        {cargandoDetalle && !detalle ? (
          <div className="empty-state">Cargando historial...</div>
        ) : !usuario || !detalle ? (
          <div className="empty-state">{cargandoLista ? "Cargando..." : error || "Selecciona un usuario."}</div>
        ) : (
          <>
            <div className="ho-detail-head">
              <div className="ho-floor ho-floor-lg">{iniciales(usuario.nombre)}</div>
              <div>
                <h2>{usuario.nombre}</h2>
                <div className="ho-tags">
                  {usuario.roles.map((r) => (
                    <span key={r} className="tag">
                      {r}
                    </span>
                  ))}
                  <span className={usuario.activo ? "status status-success" : "status status-warning"}>
                    <i />
                    {usuario.activo ? "Activo" : "Inactivo"}
                  </span>
                  {usuario.email && <span className="hp-email">{usuario.email}</span>}
                </div>
              </div>
            </div>

            <div className="ho-sections">
              <ResumenPagos t={detalle.totales} />

              <div className="ho-section">
                <h4>Departamentos</h4>
                {detalle.ocupaciones.length === 0 ? (
                  <p className="ho-empty">No tiene departamentos asignados.</p>
                ) : (
                  <div className="hp-deptos">
                    {detalle.ocupaciones.map((o, i) => (
                      <div key={`${o.departamento}-${i}`} className={o.actual ? "hp-depto actual" : "hp-depto"}>
                        <strong>{o.departamento}</strong>
                        <span>
                          {o.actual
                            ? `Desde ${fechaDe(o.desde)}`
                            : `${fechaDe(o.desde)} — ${o.hasta ? fechaDe(o.hasta) : "sin fecha"}`}
                        </span>
                      </div>
                    ))}
                  </div>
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
                      ? "Este usuario todavía no tiene pagos registrados."
                      : "No hay pagos con el filtro seleccionado."}
                  </p>
                ) : (
                  <TablaPagos
                    pagos={filtro.visibles}
                    columna={{
                      titulo: "Departamento",
                      celda: (p) => <span className="tag">{p.departamento}</span>,
                    }}
                    detalleConcepto={(p) => (p.enviadoPorUsuario ? " · comprobante enviado por el usuario" : "")}
                  />
                )}
                <p className="hp-nota">
                  Los pagos se registran por departamento: aquí aparecen los de los departamentos que el usuario
                  ocupaba en la fecha de cada pago, más los que envió él mismo con comprobante.
                </p>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
