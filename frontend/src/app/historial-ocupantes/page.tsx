"use client";

import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { SearchIcon } from "../../../components/Icons";

type Departamento = {
  id: string;
  codigo: string; // "A-101" para mostrar
  piso: number;
  tipo: string | null;
  libre: boolean;
};

type DepartamentoAPI = {
  id: string | number;
  numeroCompleto: string;
  piso: number;
  tipo?: string | null;
  libre?: boolean;
};

type HistorialItemAPI = {
  id: string;
  id_copropietario: string; // id del usuario
  estatus: boolean;
  fecha_ocupacion: string;
  fecha_fin_ocupacion?: string | null;
  rol?: string;
  usuario?: {
    nombres?: string;
    apellido_paterno?: string;
    apellido_materno?: string | null;
  };
};

type DetalleAPI = {
  departamento_usuario?: { id_usuario: string; usuario?: { email?: string | null } }[];
  departamento_parqueo?: { parqueo: { numero: number; piso: number; discapacitados: boolean } }[];
  departamento_baulera?: { baulera: { numero: number; piso: number } }[];
};

type Ocupante = {
  id: string;
  nombre: string;
  email: string;
  rol: string;
  desde: string;
  hasta: string;
  actual: boolean;
};

type Espacio = { id: string; titulo: string; detalle: string; letra: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
const getToken = () => sessionStorage.getItem("token") ?? "";

async function pedir<T>(url: string): Promise<T> {
  const res = await fetch(`${API_URL}${url}`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// "2024-03-15" → "15/03/2024"
const fechaDe = (fecha: string | null | undefined) => {
  if (!fecha) return "";
  const [anio, mes, dia] = String(fecha).slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
};

const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

const periodo = (o: Ocupante) => {
  if (o.actual) {
    // Una ocupación activa puede tener una fecha de fin prevista (p. ej. un contrato)
    return o.hasta ? `Desde ${o.desde} · hasta ${o.hasta} (previsto)` : `Desde ${o.desde}`;
  }
  return `${o.desde} — ${o.hasta || "sin fecha de salida"}`;
};

function TarjetaPersona({
  avatar,
  titulo,
  subtitulo,
  badge,
  apagada,
}: {
  avatar: string;
  titulo: string;
  subtitulo: string;
  badge?: React.ReactNode;
  apagada?: boolean;
}) {
  return (
    <div className={apagada ? "ho-card ho-card-past" : "ho-card"}>
      <div className="ho-avatar">{avatar}</div>
      <div className="ho-card-body">
        <strong>{titulo}</strong>
        <span>{subtitulo}</span>
      </div>
      {badge}
    </div>
  );
}

export default function Historial() {
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [seleccionado, setSeleccionado] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [ocupantes, setOcupantes] = useState<Ocupante[]>([]);
  const [espacios, setEspacios] = useState<Espacio[]>([]);
  const [cargandoDeptos, setCargandoDeptos] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [error, setError] = useState("");

  // 1. Cargar todos los departamentos al montar
  useEffect(() => {
    const cargar = async () => {
      try {
        const data = await pedir<{ departamentos: DepartamentoAPI[] }>("/departamentos");
        const lista = data.departamentos.map((d) => ({
          id: String(d.id),
          codigo: d.numeroCompleto,
          piso: d.piso,
          tipo: d.tipo ?? null,
          libre: d.libre ?? true,
        }));
        setDepartamentos(lista);
        if (lista.length > 0) setSeleccionado(lista[0].id);
      } catch (e) {
        console.error("Error cargando departamentos:", e);
        setError("No se pudieron cargar los departamentos.");
      } finally {
        setCargandoDeptos(false);
      }
    };
    cargar();
  }, []);

  // 2. Al elegir un departamento: su historial de ocupantes y sus parqueos/bauleras
  useEffect(() => {
    if (!seleccionado) return;

    // Si se cambia de departamento antes de que lleguen las respuestas, se descartan
    let vigente = true;

    const cargarDetalle = async () => {
      try {
        setCargandoDetalle(true);
        setError("");

        const [hist, detalle] = await Promise.all([
          pedir<{ historial?: HistorialItemAPI[] }>(`/ocupaciones/departamento/${seleccionado}`),
          pedir<DetalleAPI>(`/departamentos/${seleccionado}`),
        ]);
        if (!vigente) return;

        const emailPorUsuario = new Map(
          (detalle.departamento_usuario ?? []).map((du) => [du.id_usuario, du.usuario?.email ?? ""])
        );

        setOcupantes(
          (hist.historial ?? []).map((h) => {
            const nombre = `${h.usuario?.nombres ?? ""} ${h.usuario?.apellido_paterno ?? ""} ${h.usuario?.apellido_materno ?? ""}`
              .replace(/\s+/g, " ")
              .trim();
            return {
              id: h.id,
              nombre: nombre || "Sin nombre",
              email: emailPorUsuario.get(h.id_copropietario) ?? "",
              rol: h.rol ?? "Ocupante",
              desde: fechaDe(h.fecha_ocupacion),
              hasta: fechaDe(h.fecha_fin_ocupacion),
              actual: h.estatus === true,
            };
          })
        );

        setEspacios([
          ...(detalle.departamento_parqueo ?? []).map(({ parqueo: p }, i) => ({
            id: `p${i}`,
            letra: "P",
            titulo: `Parqueo ${p.numero}`,
            detalle: `Piso ${p.piso}${p.discapacitados ? " · Para personas con discapacidad" : ""}`,
          })),
          ...(detalle.departamento_baulera ?? []).map(({ baulera: b }, i) => ({
            id: `b${i}`,
            letra: "B",
            titulo: `Baulera ${b.numero}`,
            detalle: `Piso ${b.piso}`,
          })),
        ]);
      } catch (e) {
        if (!vigente) return;
        console.error("Error cargando historial:", e);
        setOcupantes([]);
        setEspacios([]);
        setError("No se pudo cargar el historial. Intenta de nuevo.");
      } finally {
        if (vigente) setCargandoDetalle(false);
      }
    };

    cargarDetalle();
    return () => {
      vigente = false;
    };
  }, [seleccionado]);

  const filtrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    if (!texto) return departamentos;
    return departamentos.filter((d) =>
      `${d.codigo} ${d.tipo ?? ""} piso ${d.piso}`.toLowerCase().includes(texto)
    );
  }, [departamentos, busqueda]);

  const depto = departamentos.find((d) => d.id === seleccionado);
  const propietarios = ocupantes.filter((o) => o.actual && o.rol === "Copropietario");
  const residentes = ocupantes.filter((o) => o.actual && o.rol !== "Copropietario");
  const anteriores = ocupantes.filter((o) => !o.actual);

  return (
    <DashboardLayout active="ocupantes">
      <div className="page-header">
        <div>
          <p className="eyebrow">EP-01 · TRAZABILIDAD</p>
          <h1>Historial de ocupantes</h1>
          <p>Consulta quién ocupa cada departamento y quién lo ocupó antes.</p>
        </div>
      </div>

      <div className="ho-layout">
        {/* Lista de departamentos */}
        <aside className="panel ho-side">
          <div className="ho-side-head">
            <h3>Departamentos</h3>
            <span>
              {departamentos.length} {departamentos.length === 1 ? "departamento" : "departamentos"}
            </span>
          </div>
          <div className="ho-search">
            <div className="search-box">
              <SearchIcon size={16} />
              <input
                placeholder="Buscar departamento"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
            </div>
          </div>
          <div className="ho-list">
            {cargandoDeptos && <div className="empty-state">Cargando...</div>}
            {!cargandoDeptos && filtrados.length === 0 && (
              <div className="empty-state">
                {departamentos.length === 0 ? "No hay departamentos." : "Sin resultados."}
              </div>
            )}
            {filtrados.map((d) => (
              <button
                key={d.id}
                className={d.id === seleccionado ? "ho-item active" : "ho-item"}
                onClick={() => setSeleccionado(d.id)}
              >
                <span className="ho-floor">{d.piso}</span>
                <span className="ho-item-text">
                  <strong>{d.codigo}</strong>
                  <small>{d.tipo ? `Departamento tipo ${d.tipo}` : `Piso ${d.piso}`}</small>
                </span>
              </button>
            ))}
          </div>
        </aside>

        {/* Detalle del departamento elegido */}
        <section className="panel ho-detail">
          {!depto ? (
            <div className="empty-state">
              {cargandoDeptos ? "Cargando..." : error || "Selecciona un departamento."}
            </div>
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

              {cargandoDetalle ? (
                <div className="empty-state">Cargando historial...</div>
              ) : error ? (
                <div className="empty-state">{error}</div>
              ) : (
                <div className="ho-sections">
                  <div className="ho-section">
                    <h4>Copropietario</h4>
                    {propietarios.length === 0 ? (
                      <p className="ho-empty">Sin copropietario asignado.</p>
                    ) : (
                      propietarios.map((o) => (
                        <TarjetaPersona
                          key={o.id}
                          avatar={iniciales(o.nombre)}
                          titulo={o.nombre}
                          subtitulo={o.email || "Copropietario"}
                          badge={
                            <span className="status status-success">
                              <i />
                              Desde {o.desde}
                            </span>
                          }
                        />
                      ))
                    )}
                  </div>

                  <div className="ho-section">
                    <h4>Inquilinos</h4>
                    {residentes.length === 0 ? (
                      <p className="ho-empty">No hay inquilinos registrados en este departamento.</p>
                    ) : (
                      residentes.map((o) => (
                        <TarjetaPersona
                          key={o.id}
                          avatar={iniciales(o.nombre)}
                          titulo={o.nombre}
                          subtitulo={`${o.rol} · ${periodo(o)}`}
                        />
                      ))
                    )}
                  </div>

                  <div className="ho-section">
                    <h4>Parqueo y baulera</h4>
                    {espacios.length === 0 ? (
                      <p className="ho-empty">Este departamento no tiene parqueo ni baulera asignados.</p>
                    ) : (
                      espacios.map((e) => (
                        <TarjetaPersona key={e.id} avatar={e.letra} titulo={e.titulo} subtitulo={e.detalle} />
                      ))
                    )}
                  </div>

                  <div className="ho-section">
                    <h4>Ocupantes anteriores</h4>
                    {anteriores.length === 0 ? (
                      <p className="ho-empty">No hay ocupantes anteriores.</p>
                    ) : (
                      anteriores.map((o) => (
                        <TarjetaPersona
                          key={o.id}
                          apagada
                          avatar={iniciales(o.nombre)}
                          titulo={o.nombre}
                          subtitulo={`${o.rol} · ${periodo(o)}`}
                        />
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}
