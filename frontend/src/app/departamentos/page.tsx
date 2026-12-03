"use client";

import { useEffect, useMemo, useState } from "react";
import { hoyISO } from "../../../lib/formato";

import { DashboardLayout } from "../../../components/DashboardLayout";
import { useConfirm } from "../../../components/ConfirmModal";
import { api } from "../../../lib/api";

type EstadoDepartamento = "Ocupado" | "Disponible";

type Departamento = {
  id: number;
  codigo: string; // "A-101"
  numero: number; // 101
  piso: number;
  tipo: string;
  superficie: number;
  ocupante: string;
  expensa: number;
  estado: EstadoDepartamento;
};

// ============================================================
// LLAMADAS AL BACKEND
// ============================================================

type TipoApi = { id: string; nombre: string }; // A, B, C

type DepartamentoApi = {
  id: string;
  numero: number;
  numeroCompleto: string; // "A-101"
  piso: number;
  superficie_m2: number;
  libre: boolean;
  tipo: string | null;
  ocupante: string | null;
  expensa: number;
};

// BACKEND: GET /departamentos/tipos
const cargarTiposApi = () => api<TipoApi[]>("/departamentos/tipos");

// BACKEND: GET /departamentos
async function cargarDepartamentosApi(): Promise<Departamento[]> {
  const { departamentos } = await api<{ departamentos: DepartamentoApi[] }>(
    "/departamentos"
  );
  return departamentos.map((d) => ({
    id: Number(d.id),
    codigo: d.numeroCompleto,
    numero: d.numero,
    piso: d.piso,
    tipo: d.tipo ?? "-",
    superficie: d.superficie_m2,
    ocupante: d.libre ? "Disponible" : d.ocupante ?? "Sin ocupante",
    expensa: d.expensa,
    estado: d.libre ? "Disponible" : "Ocupado",
  }));
}

type DepartamentoEntrada = {
  numero: number;
  piso: number;
  superficie_m2: number;
  id_tipo_departamento: number;
};

// BACKEND: POST /departamentos y PATCH /departamentos/{id}
// El código (A, B o C) lo pone el backend según el tipo.
const guardarDepartamentoApi = (datos: DepartamentoEntrada, id?: number) =>
  api<{ departamento: { id: string } }>(id ? `/departamentos/${id}` : "/departamentos", {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify(datos),
  });

// Ocupantes reales: propietario (copropietario) e inquilinos de cada departamento.
// Se cambian con las mismas ocupaciones que usa Asociaciones.
type PersonaApi = {
  id: string;
  nombres: string;
  apellido_paterno?: string;
  apellido_materno?: string | null;
  estatus?: boolean;
};
type CopropietarioApi = PersonaApi & { departamentos?: { id: string }[] };
type InquilinoApi = PersonaApi & { id_departamento?: string | null; ocupacion_activa?: boolean };

type Persona = { id: string; nombre: string };
type Ocupantes = {
  copropietarios: Persona[]; // para elegir propietario
  propietarioDe: Record<string, Persona>; // id departamento → propietario actual
  inquilinosDe: Record<string, Persona[]>; // id departamento → inquilinos actuales
};

const nombreCompleto = (p: PersonaApi) =>
  [p.nombres, p.apellido_paterno, p.apellido_materno].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

// BACKEND: GET /copropietarios y GET /inquilinos
async function cargarOcupantesApi(): Promise<Ocupantes> {
  const [{ copropietarios }, { inquilinos }] = await Promise.all([
    api<{ copropietarios: CopropietarioApi[] }>("/copropietarios"),
    api<{ inquilinos: InquilinoApi[] }>("/inquilinos"),
  ]);
  const propietarioDe: Record<string, Persona> = {};
  for (const c of copropietarios) {
    for (const d of c.departamentos ?? []) propietarioDe[d.id] = { id: c.id, nombre: nombreCompleto(c) };
  }
  const inquilinosDe: Record<string, Persona[]> = {};
  for (const i of inquilinos) {
    if (!i.estatus || !i.ocupacion_activa || !i.id_departamento) continue;
    (inquilinosDe[i.id_departamento] ??= []).push({ id: i.id, nombre: nombreCompleto(i) });
  }
  return {
    copropietarios: copropietarios
      .filter((c) => c.estatus !== false)
      .map((c) => ({ id: c.id, nombre: nombreCompleto(c) })),
    propietarioDe,
    inquilinosDe,
  };
}

// BACKEND: POST /ocupaciones (asocia a un usuario con el departamento desde hoy)
const ocuparApi = (idUsuario: string, idDepartamento: number) =>
  api("/ocupaciones", {
    method: "POST",
    body: JSON.stringify({
      id_copropietario: idUsuario,
      id_departamento: idDepartamento,
      fecha_ocupacion: hoyISO(),
    }),
  });

// BACKEND: PATCH /ocupaciones/cerrar/{usuario}/{departamento} (el historial se conserva)
const cerrarOcupacionApi = (idUsuario: string, idDepartamento: number) =>
  api(`/ocupaciones/cerrar/${idUsuario}/${idDepartamento}`, { method: "PATCH" });

// BACKEND: DELETE /departamentos/{id}
const eliminarDepartamentoApi = (id: number) =>
  api(`/departamentos/${id}`, { method: "DELETE" });

export default function DepartamentosPage() {
  const [confirmar, modalConfirmar] = useConfirm();
  const [departamentos, setDepartamentos] =
    useState<Departamento[]>([]);

  // Tipos A, B, C de la base (para el formulario de unidades)
  const [tiposApi, setTiposApi] = useState<TipoApi[]>([]);
  const [ocupantes, setOcupantes] = useState<Ocupantes>({
    copropietarios: [],
    propietarioDe: {},
    inquilinosDe: {},
  });
  const [guardando, setGuardando] = useState(false);

  const recargarDepartamentos = () =>
    Promise.all([
      cargarDepartamentosApi().then(setDepartamentos),
      cargarOcupantesApi().then(setOcupantes),
    ]).catch((e) =>
      alert(e instanceof Error ? e.message : "No se pudieron cargar los departamentos.")
    );

  useEffect(() => {
    cargarDepartamentosApi()
      .then(setDepartamentos)
      .catch((e) =>
        alert(e instanceof Error ? e.message : "No se pudieron cargar los departamentos.")
      );
    cargarTiposApi()
      .then(setTiposApi)
      .catch((e) =>
        alert(e instanceof Error ? e.message : "No se pudieron cargar los tipos.")
      );
    cargarOcupantesApi()
      .then(setOcupantes)
      .catch((e) =>
        alert(e instanceof Error ? e.message : "No se pudieron cargar los propietarios.")
      );
  }, []);

  const [busqueda, setBusqueda] = useState("");

  const [modalDepartamento, setModalDepartamento] =
    useState(false);

  const [editandoDepartamento, setEditandoDepartamento] =
    useState<Departamento | null>(null);

  const [formDepartamento, setFormDepartamento] = useState({
    numero: "",
    piso: "",
    tipo: "", // "A", "B" o "C"
    estado: "Disponible" as EstadoDepartamento,
    ocupante: "", // id del copropietario (propietario)
    ocupanteRespaldo: "",
    superficie: "",
  });

  const totalUnidades = departamentos.length;

  const ocupadas = departamentos.filter(
    (d) => d.estado === "Ocupado"
  ).length;

  const disponibles = departamentos.filter(
    (d) => d.estado === "Disponible"
  ).length;

  const superficieTotal = departamentos.reduce(
    (total, d) => total + d.superficie,
    0
  );

  const departamentosFiltrados = useMemo(() => {
    const texto = busqueda.toLowerCase().trim();

    if (!texto) return departamentos;

    return departamentos.filter((d) => {
      return (
        d.codigo.toLowerCase().includes(texto) ||
        d.tipo.toLowerCase().includes(texto) ||
        d.ocupante.toLowerCase().includes(texto) ||
        d.estado.toLowerCase().includes(texto) ||
        d.piso.toString().includes(texto)
      );
    });
  }, [busqueda, departamentos]);

  const abrirNuevoDepartamento = () => {
    setEditandoDepartamento(null);

    // Un departamento nuevo se registra libre (el ocupante se asigna en Asociaciones)
    setFormDepartamento({
      numero: "",
      piso: "",
      tipo: "",
      estado: "Disponible",
      ocupante: "",
      ocupanteRespaldo: "",
      superficie: "",
    });

    setModalDepartamento(true);
  };

  const editarDepartamento = (d: Departamento) => {
    setEditandoDepartamento(d);

    // Propietario real del departamento (el que muestra Asociaciones)
    const ocupanteReal = ocupantes.propietarioDe[String(d.id)]?.id ?? "";

    setFormDepartamento({
      numero: d.numero.toString(),
      piso: d.piso.toString(),
      tipo: d.tipo,
      estado: d.estado,
      ocupante: ocupanteReal,
      ocupanteRespaldo: ocupanteReal,
      superficie: d.superficie.toString(),
    });

    setModalDepartamento(true);
  };

  const guardarDepartamento = async () => {
    if (
      !formDepartamento.numero ||
      !formDepartamento.piso ||
      !formDepartamento.tipo ||
      !formDepartamento.superficie
    ) {
      alert("Completa todos los campos obligatorios.");
      return;
    }

    const idActual = editandoDepartamento ? String(editandoDepartamento.id) : "";
    const propietarioActual = idActual ? ocupantes.propietarioDe[idActual] : undefined;
    const inquilinosActuales = idActual ? ocupantes.inquilinosDe[idActual] ?? [] : [];
    const ocupado = formDepartamento.estado === "Ocupado";

    // Ocupado sin nadie viviendo: hay que elegir el propietario
    if (ocupado && !formDepartamento.ocupante && inquilinosActuales.length === 0) {
      alert("Selecciona el propietario de la unidad, o marca la unidad como Disponible.");
      return;
    }

    const tipo = tiposApi.find((t) => t.nombre === formDepartamento.tipo);
    if (!tipo) {
      alert("Selecciona un tipo de departamento válido.");
      return;
    }

    // Qué cambia en los ocupantes
    const nuevoPropietario = ocupado ? formDepartamento.ocupante : "";
    const cambiaPropietario = nuevoPropietario !== (propietarioActual?.id ?? "");
    const liberaInquilinos = !ocupado && inquilinosActuales.length > 0;

    const avisos: string[] = [];
    if (cambiaPropietario && propietarioActual) {
      avisos.push(`${propietarioActual.nombre} dejará de ser el propietario.`);
    }
    if (liberaInquilinos) {
      avisos.push(
        `${inquilinosActuales.map((i) => i.nombre).join(", ")} dejará${inquilinosActuales.length > 1 ? "n" : ""} de vivir aquí (inquilino).`
      );
    }
    if (avisos.length > 0) {
      const ok = await confirmar({
        title: "Cambiar ocupantes",
        message: `¿Guardar los cambios en el departamento ${editandoDepartamento?.codigo ?? ""}?`,
        warning: (
          <>
            {avisos.map((a) => (
              <div key={a}>• {a}</div>
            ))}
            <div style={{ marginTop: 6 }}>Se cerrarán sus ocupaciones (el historial se conserva).</div>
          </>
        ),
        confirmText: "Sí, guardar",
        tone: "primary",
      });
      if (!ok) return;
    }

    setGuardando(true);
    let paso = "los datos del departamento";
    try {
      // El duplicado (A-101) lo valida el backend
      const { departamento } = await guardarDepartamentoApi(
        {
          numero: Number(formDepartamento.numero),
          piso: Number(formDepartamento.piso),
          superficie_m2: Number(formDepartamento.superficie),
          id_tipo_departamento: Number(tipo.id),
        },
        editandoDepartamento?.id
      );
      const idDepto = Number(editandoDepartamento?.id ?? departamento.id);

      // Propietario: se cierra el anterior y se asocia el nuevo
      paso = "el propietario";
      if (cambiaPropietario) {
        if (propietarioActual) await cerrarOcupacionApi(propietarioActual.id, idDepto);
        if (nuevoPropietario) await ocuparApi(nuevoPropietario, idDepto);
      }
      // Disponible: también dejan la unidad los inquilinos
      paso = "los inquilinos";
      if (liberaInquilinos) {
        for (const i of inquilinosActuales) await cerrarOcupacionApi(i.id, idDepto);
      }
    } catch (e) {
      await recargarDepartamentos();
      alert(
        `No se pudo guardar ${paso}: ${e instanceof Error ? e.message : "error de conexión"}`
      );
      return;
    } finally {
      setGuardando(false);
    }

    await recargarDepartamentos();

    alert(
      editandoDepartamento
        ? "Los datos del departamento se actualizaron correctamente."
        : "El departamento se registró correctamente."
    );

    setModalDepartamento(false);
    setEditandoDepartamento(null);
  };

  const eliminarDepartamento = async (id: number) => {
    const ok = await confirmar({
      title: "Eliminar departamento",
      message: "¿Deseas eliminar este departamento?",
      warning: "Esta acción no se puede deshacer. Revisa antes que no tenga ocupantes, parqueos, bauleras ni expensas asociadas.",
      confirmText: "Sí, eliminar",
    });
    if (!ok) return;

    try {
      await eliminarDepartamentoApi(id);
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo eliminar el departamento.");
      return;
    }

    await recargarDepartamentos();

    alert("El departamento se eliminó correctamente.");
  };

  return (
    <DashboardLayout active="departamentos">
      <div className="min-h-screen bg-[#f7f4ef]">
        <main className="mx-auto max-w-[1250px] px-0 py-0 sm:px-7 sm:py-7">

          {/* HEADER */}
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="mb-2 flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#c83232]" />

                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#c83232]">
                  Administración
                </span>
              </div>

              <h1 className="text-[30px] font-bold tracking-[-0.8px] text-[#302d2b]">
                Departamentos
              </h1>

              <p className="mt-1.5 text-[11px] text-[#8b8580]">
                Administra las unidades habitacionales,
                sus tipos y la expensa de cada una.
              </p>
            </div>

            <button
              onClick={abrirNuevoDepartamento}
              className="flex h-10 items-center gap-2 rounded-lg bg-[#c93232] px-5 text-[11px] font-semibold text-white shadow-[0_4px_12px_rgba(201,50,50,0.18)] transition hover:-translate-y-[1px] hover:bg-[#b82b2b]"
            >
              <span className="text-[17px] font-light">
                +
              </span>

              Registrar departamento
            </button>
          </div>

          {/* ESTADÍSTICAS */}
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard
              icon={<BuildingIcon />}
              title="Total unidades"
              value={totalUnidades.toString()}
            />

            <StatCard
              icon={<HomeIcon />}
              title="Ocupadas"
              value={ocupadas.toString()}
            />

            <StatCard
              icon={<CheckIcon />}
              title="Disponibles"
              value={disponibles.toString()}
            />

            <StatCard
              icon={<RulerIcon />}
              title="Superficie total"
              value={`${superficieTotal.toLocaleString(
                "es-BO"
              )} m²`}
            />
          </div>

          {/* ==================================================
              UNIDADES
          ================================================== */}

          <div className="overflow-hidden rounded-xl border border-[#e7e0d9] bg-white shadow-[0_2px_8px_rgba(0,0,0,0.035)]">

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eee9e4] px-5 py-4">
              <div>
                <h2 className="text-[13px] font-bold text-[#36322f]">
                  Unidades del edificio
                </h2>

                <p className="mt-1 text-[9px] text-[#99918b]">
                  {departamentosFiltrados.length} departamentos encontrados
                </p>
              </div>

              <SearchInput
                value={busqueda}
                onChange={setBusqueda}
                placeholder="Buscar por número, piso o estado..."
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-[#fbfaf8]">
                    <HeaderCell>DEPARTAMENTO</HeaderCell>
                    <HeaderCell>PISO</HeaderCell>
                    <HeaderCell>TIPO</HeaderCell>
                    <HeaderCell>SUPERFICIE</HeaderCell>
                    <HeaderCell>OCUPANTE</HeaderCell>
                    <HeaderCell>EXPENSA</HeaderCell>
                    <HeaderCell>ESTADO</HeaderCell>
                    <HeaderCell>ACCIONES</HeaderCell>
                  </tr>
                </thead>

                <tbody>
                  {departamentosFiltrados.map((d) => (
                    <tr
                      key={d.id}
                      className="border-t border-[#eeeae6] transition hover:bg-[#fdfbf9]"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#fff0eb] text-[#c83232]">
                            <BuildingIcon />
                          </div>

                          <span className="text-[10px] font-bold text-[#3b3734]">
                            {d.codigo}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-4 text-[10px] text-[#68615c]">
                        {d.piso}
                      </td>

                      <td className="px-5 py-4 text-[10px] text-[#68615c]">
                        {d.tipo}
                      </td>

                      <td className="px-5 py-4 text-[10px] text-[#68615c]">
                        {d.superficie} m²
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#f1ece7] text-[8px] font-bold text-[#746c66]">
                            {d.ocupante === "Disponible"
                              ? "—"
                              : d.ocupante.charAt(0)}
                          </div>

                          <span className="text-[10px] text-[#68615c]">
                            {d.ocupante}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-4 text-[10px] font-medium text-[#5d5752]">
                        Bs. {d.expensa}
                      </td>

                      <td className="px-5 py-4">
                        <StatusBadge estado={d.estado} />
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex gap-1.5">
                          <IconButton
                            title="Editar"
                            onClick={() =>
                              editarDepartamento(d)
                            }
                          >
                            <EditIcon />
                          </IconButton>

                          <IconButton
                            title="Eliminar"
                            danger
                            onClick={() =>
                              eliminarDepartamento(d.id)
                            }
                          >
                            <TrashIcon />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {departamentosFiltrados.length === 0 && (
              <EmptyState texto="No se encontraron departamentos." />
            )}
          </div>
        </main>

        {/* ==================================================
            MODAL DEPARTAMENTO
        ================================================== */}

        {modalDepartamento && (
          <ModalOverlay>
            <div className="anim-modal w-full max-w-[570px] max-h-[92vh] overflow-y-auto rounded-[18px] border border-[#e4dcd5] bg-white shadow-[0_30px_90px_rgba(38,29,24,0.25)]">

              {/* CABECERA */}
              <div className="relative border-b border-[#eee8e2] px-8 pb-6 pt-7">
                <div className="absolute left-0 top-0 h-[3px] w-full bg-[#c83232]" />

                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff0eb] text-[#c83232]">
                      <BuildingIcon />
                    </div>

                    <div>
                      <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#c83232]">
                        {editandoDepartamento
                          ? "Edición"
                          : "Nuevo registro"}
                      </p>

                      <h2 className="mt-1 text-[20px] font-bold tracking-[-0.4px] text-[#302d2b]">
                        {editandoDepartamento
                          ? "Editar departamento"
                          : "Registrar departamento"}
                      </h2>

                      <p className="mt-1 text-[10px] text-[#948c86]">
                        Ingresa los datos de la unidad habitacional.
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() =>
                      setModalDepartamento(false)
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#948c86] transition hover:bg-[#f7f2ee] hover:text-[#3e3935]"
                  >
                    <CloseIcon />
                  </button>
                </div>
              </div>

              {/* FORMULARIO */}
              <div className="px-8 py-7">
                <div className="mb-5">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#c83232]" />

                    <span className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#665e58]">
                      Información de la unidad
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">

                    <ElegantInput
                      label="Número"
                      required
                      placeholder="Ej. 101"
                      type="number"
                      value={formDepartamento.numero}
                      onChange={(value) =>
                        setFormDepartamento({
                          ...formDepartamento,
                          numero: value,
                        })
                      }
                    />

                    <ElegantInput
                      label="Piso"
                      required
                      placeholder="Ej. 1"
                      type="number"
                      value={formDepartamento.piso}
                      onChange={(value) =>
                        setFormDepartamento({
                          ...formDepartamento,
                          piso: value,
                        })
                      }
                    />

                    <ElegantSelect
                      label="Tipo de departamento"
                      required
                      value={formDepartamento.tipo}
                      placeholder="Seleccionar tipo"
                      // Tipos A, B, C de la base: el departamento queda como A-101
                      options={tiposApi.map((t) => t.nombre)}
                      onChange={(value) =>
                        setFormDepartamento({
                          ...formDepartamento,
                          tipo: value,
                        })
                      }
                    />

                    <ElegantSelect
                      label="Estado de ocupación"
                      required
                      value={formDepartamento.estado}
                      options={[
                        "Ocupado",
                        "Disponible",
                      ]}
                      onChange={(value) => {
                        const nuevoEstado =
                          value as EstadoDepartamento;

                        if (
                          nuevoEstado === "Disponible"
                        ) {
                          setFormDepartamento({
                            ...formDepartamento,
                            estado: nuevoEstado,
                            ocupanteRespaldo:
                              formDepartamento.ocupante ||
                              formDepartamento.ocupanteRespaldo,
                            ocupante: "",
                          });
                        } else {
                          setFormDepartamento({
                            ...formDepartamento,
                            estado: nuevoEstado,
                            ocupante:
                              formDepartamento.ocupante ||
                              formDepartamento.ocupanteRespaldo,
                          });
                        }
                      }}
                    />

                    <ElegantSelect
                      label="Propietario"
                      required={
                        formDepartamento.estado ===
                        "Ocupado"
                      }
                      disabled={
                        formDepartamento.estado ===
                        "Disponible"
                      }
                      placeholder={
                        formDepartamento.estado ===
                        "Disponible"
                          ? "No aplica: unidad disponible"
                          : "Seleccionar copropietario"
                      }
                      value={formDepartamento.ocupante}
                      options={ocupantes.copropietarios.map((c) => ({ value: c.id, label: c.nombre }))}
                      onChange={(value) =>
                        setFormDepartamento({
                          ...formDepartamento,
                          ocupante: value,
                        })
                      }
                    />

                    <ElegantInput
                      label="Superficie"
                      required
                      placeholder="Ej. 85"
                      type="number"
                      value={formDepartamento.superficie}
                      suffix="m²"
                      onChange={(value) =>
                        setFormDepartamento({
                          ...formDepartamento,
                          superficie: value,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-[#eee5df] bg-[#fcfaf8] p-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 text-[#c83232]">
                      <InfoIcon />
                    </div>

                    <div>
                      <p className="text-[9px] font-semibold text-[#5b544f]">
                        Información importante
                      </p>

                      <p className="mt-1 text-[9px] leading-4 text-[#99908a]">
                        El código del departamento debe ser único
                        dentro del edificio.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* BOTONES */}
              <div className="flex items-center justify-between border-t border-[#eee8e2] bg-[#fcfaf8] px-8 py-4">
                <span className="text-[9px] text-[#a09891]">
                  Los campos marcados son obligatorios
                </span>

                <div className="flex gap-3">
                  <button
                    onClick={() =>
                      setModalDepartamento(false)
                    }
                    className="h-9 rounded-lg border border-[#e5dbd3] bg-white px-5 text-[10px] font-semibold text-[#756d67] transition hover:bg-[#f8f3ef]"
                  >
                    Cancelar
                  </button>

                  <button
                    onClick={guardarDepartamento}
                    disabled={guardando}
                    className="h-9 rounded-lg bg-[#c83232] px-6 disabled:opacity-60 text-[10px] font-semibold text-white shadow-[0_4px_10px_rgba(200,50,50,0.2)] transition hover:bg-[#b72b2b]"
                  >
                    {guardando
                      ? "Guardando…"
                      : editandoDepartamento
                      ? "Guardar cambios"
                      : "Registrar departamento"}
                  </button>
                </div>
              </div>
            </div>
          </ModalOverlay>
        )}
      </div>
      {modalConfirmar}
    </DashboardLayout>
  );
}

/* ============================================================
   COMPONENTES
============================================================ */

function StatCard({
  icon,
  title,
  value,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
}) {
  return (
    <div className="group flex h-[82px] items-center gap-3 rounded-xl border border-[#e7e0d9] bg-white px-4 shadow-[0_2px_8px_rgba(0,0,0,0.025)] transition hover:-translate-y-[1px]">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#fff0eb] text-[#c83232] transition group-hover:bg-[#c83232] group-hover:text-white">
        {icon}
      </div>

      <div>
        <p className="text-[9px] text-[#99918b]">
          {title}
        </p>

        <p className="mt-1 text-[20px] font-bold leading-none text-[#36322f]">
          {value}
        </p>
      </div>
    </div>
  );
}

function HeaderCell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <th className="px-5 py-3 text-left text-[8px] font-bold tracking-[0.06em] text-[#9b938d]">
      {children}
    </th>
  );
}

function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative w-full sm:w-auto">
      <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[#aaa19a]">
        <SearchIcon />
      </div>

      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full sm:w-[245px] rounded-lg border border-[#e5ded7] bg-white pl-9 pr-3 text-[9px] outline-none transition placeholder:text-[#aaa19a] focus:border-[#d5aaa4] focus:ring-2 focus:ring-[#c83232]/5"
      />
    </div>
  );
}

function ElegantInput({
  label,
  placeholder,
  value,
  onChange,
  type = "text",
  prefix,
  suffix,
  required = false,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  prefix?: string;
  suffix?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="mb-2 block text-[9px] font-semibold text-[#514b46]">
        {label}

        {required && (
          <span className="ml-1 text-[#c83232]">
            *
          </span>
        )}
      </label>

      <div className="relative">
        {prefix && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[9px] font-medium text-[#8c837c]">
            {prefix}
          </span>
        )}

        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`h-[42px] w-full rounded-[9px] border border-[#ded6cf] bg-[#fffdfc] text-[10px] text-[#3f3a36] shadow-[inset_0_1px_2px_rgba(0,0,0,0.015)] outline-none transition placeholder:text-[#aaa19a] hover:border-[#d2c8c0] focus:border-[#c83232] focus:bg-white focus:ring-[3px] focus:ring-[#c83232]/10 ${
            prefix ? "pl-10 pr-3" : "px-3"
          } ${suffix ? "pr-10" : ""}`}
        />

        {suffix && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[9px] font-medium text-[#8c837c]">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

function ElegantSelect({
  label,
  value,
  placeholder,
  options,
  onChange,
  required = false,
  disabled = false,
}: {
  label: string;
  value: string;
  placeholder?: string;
  options: (string | { value: string; label: string })[];
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  return (
    <div>
      <label className="mb-2 block text-[9px] font-semibold text-[#514b46]">
        {label}

        {required && (
          <span className="ml-1 text-[#c83232]">
            *
          </span>
        )}
      </label>

      <div className="relative">
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className={`h-[42px] w-full appearance-none rounded-[9px] border border-[#ded6cf] bg-[#fffdfc] px-3 pr-9 text-[10px] text-[#4d4742] shadow-[inset_0_1px_2px_rgba(0,0,0,0.015)] outline-none transition hover:border-[#d2c8c0] focus:border-[#c83232] focus:bg-white focus:ring-[3px] focus:ring-[#c83232]/10 ${
            disabled
              ? "cursor-not-allowed opacity-50"
              : ""
          }`}
        >
          {placeholder && (
            <option value="">
              {placeholder}
            </option>
          )}

          {options.map((option) => {
            const { value: valor, label: texto } =
              typeof option === "string" ? { value: option, label: option } : option;
            return (
              <option key={valor} value={valor}>
                {texto}
              </option>
            );
          })}
        </select>

        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#8f867f]">
          <ChevronIcon />
        </span>
      </div>
    </div>
  );
}

function IconButton({
  children,
  title,
  onClick,
  danger = false,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
        danger
          ? "bg-[#faf8f6] text-[#958b84] hover:bg-[#fff0eb] hover:text-[#c83232]"
          : "bg-[#faf8f6] text-[#958b84] hover:bg-[#f1ece8] hover:text-[#4f4945]"
      }`}
    >
      {children}
    </button>
  );
}

function StatusBadge({
  estado,
}: {
  estado: EstadoDepartamento;
}) {
  const ocupado = estado === "Ocupado";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[8px] font-semibold ${
        ocupado
          ? "bg-[#eaf4e7] text-[#5c8956]"
          : "bg-[#fff0eb] text-[#c56a50]"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          ocupado
            ? "bg-[#70a566]"
            : "bg-[#e77c5d]"
        }`}
      />

      {estado}
    </span>
  );
}

function EmptyState({
  texto,
}: {
  texto: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-14">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#fff0eb] text-[#c83232]">
        <BuildingIcon />
      </div>

      <p className="text-[11px] font-semibold text-[#514b47]">
        Sin resultados
      </p>

      <p className="mt-1 text-[9px] text-[#99918b]">
        {texto}
      </p>
    </div>
  );
}

function ModalOverlay({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="anim-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-[#241d19]/50 p-3 sm:p-5 backdrop-blur-[2px]">
      {children}
    </div>
  );
}

/* ============================================================
   ICONOS
============================================================ */

function BuildingIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
      <path d="M2 21h20" />
      <path d="M8 7h2M12 7h2M8 11h2M12 11h2M8 15h2M12 15h2" />
      <path d="M18 21V9h2a2 2 0 0 1 2 2v10" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="m3 10 9-7 9 7" />
      <path d="M5 9v11h14V9" />
      <path d="M9 20v-6h6v6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function RulerIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="m3 21 18-18" />
      <path d="m5 17 2 2M8 14l2 2M11 11l2 2M14 8l2 2M17 5l2 2" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 15H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10v6" />
      <path d="M12 7h.01" />
    </svg>
  );
}