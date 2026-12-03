"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { ahora } from "../../../lib/reloj";
import { hoyISO } from "../../../lib/formato";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { api, apiArchivoUrl, apiDelete, apiPostForm } from "../../../lib/api";
import { ESTADOS, bs, cargarDeudasApi, fechaLarga, nombrePeriodo, type Deuda } from "../../../lib/mi-cuenta";
import {
  BuildingIcon, CameraIcon, CheckIcon, FileIcon,
  HomeIcon, ShieldIcon, UsersIcon, WalletIcon, WrenchIcon,
} from "../../../components/Icons";

type Role = "ADMINISTRADOR" | "COPROPIETARIO" | "INQUILINO";
type IconType = React.ComponentType<{ size?: number }>;
type Action = [string, string, string, IconType];

const adminActions: Action[] = [
  ["Copropietarios", "Administración de propietarios", "/copropietarios", UsersIcon],
  ["Inquilinos", "Gestión de ocupantes", "/inquilinos", HomeIcon],
  ["Departamentos", "Unidades del edificio", "/departamentos", BuildingIcon],
  ["Parqueos y bauleras", "Espacios y asignaciones", "/espacios", BuildingIcon],
  ["Asociaciones", "Comités y relaciones", "/asociaciones", UsersIcon],
  ["Historial de ocupantes", "Trazabilidad de unidades", "/historial-ocupantes", HomeIcon],
  ["Empleados", "Registro y datos del personal", "/personal", UsersIcon], // NUEVA
  ["Pagos a empleados", "Sueldos, anticipos e historial", "/pagos-personal", WalletIcon], // NUEVA
  ["Expensas y finanzas", "Pagos, saldos y movimientos", "/finanzas", WalletIcon],
  ["Mantenimiento", "Solicitudes y tareas", "/mantenimiento", WrenchIcon],
  ["Comunicados", "Avisos por correo electrónico", "/comunicados", FileIcon], // NUEVA
  ["Gestión documental", "Actas, reglamentos y archivos", "/documentos", FileIcon],
  ["Seguridad y auditoría", "Accesos y actividad", "/seguridad", ShieldIcon],
];

// Cifras reales del edificio, leídas de la API
type ResumenEdificio = {
  copropietarios: number;
  departamentos: number;
  recaudacionMes: number;
  documentos: number;
  inquilinos: number;
  deptosConDeudaVencida: number;
  espaciosSinAsignar: number;
};

// null = esa cifra no se pudo cargar (p. ej. el rol no tiene acceso)
type Resumen = { [K in keyof ResumenEdificio]: number | null };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const formatoBs = (monto: number) =>
  `Bs. ${monto.toLocaleString("es-BO", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

// "…" mientras carga, "—" si no se pudo obtener
const mostrar = (valor: number | null | undefined, formato: (n: number) => string = String) =>
  valor === undefined ? "…" : valor === null ? "—" : formato(valor);

/**
 * Lee las cifras del panel. Las consultas van una tras otra para no ocupar varias
 * conexiones del pooler de Supabase a la vez, y si una falla las demás se muestran igual.
 */
function useResumenEdificio() {
  const [resumen, setResumen] = useState<Partial<Resumen>>({});

  useEffect(() => {
    const cargar = async () => {
      const mesActual = hoyISO().slice(0, 7);
      const activos = (lista: { estatus?: boolean }[]) => lista.filter((x) => x.estatus !== false).length;

      // Cada consulta pide su ruta y calcula una cifra
      const consulta = <T,>(ruta: string, calcular: (data: T) => number) =>
        async () => calcular(await api<T>(ruta));

      const consultas: [keyof ResumenEdificio, string, () => Promise<number>][] = [
        ["copropietarios", "/copropietarios",
          consulta<{ copropietarios: { estatus?: boolean }[] }>("/copropietarios", (d) => activos(d.copropietarios))],
        ["departamentos", "/departamentos",
          consulta<{ total: number }>("/departamentos", (d) => d.total)],
        // Pagos de expensas y pagos anticipados registrados este mes
        ["recaudacionMes", "/expensas/pagos/historial",
          consulta<{ fecha: string; monto: number }[]>("/expensas/pagos/historial", (d) =>
            d.filter((m) => m.fecha.startsWith(mesActual)).reduce((total, m) => total + m.monto, 0))],
        ["documentos", "/documentos",
          consulta<{ total: number }>("/documentos", (d) => d.total)],
        ["inquilinos", "/inquilinos",
          consulta<{ inquilinos: { estatus?: boolean }[] }>("/inquilinos", (d) => activos(d.inquilinos))],
        ["deptosConDeudaVencida", "/expensas/pagos/resumen",
          consulta<{ deudas: { vencida: boolean; departamento: number }[] }>("/expensas/pagos/resumen", (d) =>
            new Set(d.deudas.filter((x) => x.vencida).map((x) => x.departamento)).size)],
        ["espaciosSinAsignar", "/espacios",
          consulta<{ total: number; asignados: number }>("/espacios", (d) => d.total - d.asignados)],
      ];

      for (const [clave, ruta, obtener] of consultas) {
        let valor: number | null;
        try {
          valor = await obtener();
        } catch (e) {
          console.error(`Dashboard: no se pudo cargar ${ruta}`, e);
          valor = null;
        }
        setResumen((actual) => ({ ...actual, [clave]: valor }));
      }
    };
    cargar();
  }, []);

  return resumen;
}

function normalizeRole(value: string | null): Role | null {
  const role = (value || "").toUpperCase();
  if (["ADMINISTRADOR", "COPROPIETARIO", "INQUILINO"].includes(role)) return role as Role;
  return null;
}

function Metric({ icon: Icon, label, value, note }: { icon: IconType; label: string; value: string; note: string }) {
  return <div className="metric-card"><div className="metric-icon"><Icon size={20} /></div><span>{label}</span><strong>{value}</strong><small>{note}</small></div>;
}

function RoleHero({ eyebrow, title, text, icon = BuildingIcon }: { eyebrow: string; title: React.ReactNode; text: string; icon?: IconType }) {
  const Icon = icon;
  return <section className="role-hero"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2><p>{text}</p></div><div className="role-hero-icon"><Icon size={52} /></div></section>;
}

function AdminDashboard({ name }: { name: string }) {
  const r = useResumenEdificio();
  const mes = MESES[ahora().getMonth()];
  const adminCards = [
    ["Copropietarios", mostrar(r.copropietarios), "Registros activos", UsersIcon],
    ["Departamentos", mostrar(r.departamentos), "Unidades registradas", BuildingIcon],
    ["Expensas", mostrar(r.recaudacionMes, formatoBs), `Recaudación de ${mes}`, WalletIcon],
    ["Documentos", mostrar(r.documentos), "Archivos almacenados", FileIcon],
  ] as const;
  const alDia = r.deptosConDeudaVencida === 0;

  return <>
    <div className="page-heading"><div><span className="eyebrow">ADMINISTRACIÓN</span><h1>Panel administrativo</h1><p>Gestiona de forma centralizada la administración del edificio.</p></div></div>
    <section className="welcome-banner"><div><span className="eyebrow">RESUMEN GENERAL</span><h2>Hola, {name.split(" ")[0]} 👋</h2><p>Supervisa personas, unidades, finanzas, documentos, mantenimiento y seguridad desde un solo lugar.</p></div><div className="banner-orb"><BuildingIcon size={54} /></div></section>
    <div className="metric-grid">{adminCards.map(([label, value, note, Icon]) => <Metric key={label} icon={Icon} label={label} value={value} note={note} />)}</div>
    <section className="dashboard-modules"><div className="section-heading"><div><h2>Módulos de administración</h2><p>Todos los módulos administrativos están disponibles directamente en la barra lateral.</p></div></div><div className="admin-action-grid">{adminActions.map(([label, description, href, Icon]) => <Link href={href} className="admin-action-card" key={label}><div className="admin-action-icon"><Icon size={24} /></div><div><strong>{label}</strong><span>{description}</span></div><b>→</b></Link>)}</div></section>
    <section className="dashboard-bottom"><div className="panel"><div className="panel-heading"><div><h3>Actividad del edificio</h3><p>Indicadores que requieren seguimiento administrativo.</p></div></div><div className="role-list"><div><CheckIcon size={18}/><span>{alDia ? "Expensas del edificio al día" : "Departamentos con expensas vencidas"}</span><b>{alDia ? "Al día" : mostrar(r.deptosConDeudaVencida)}</b></div><div><HomeIcon size={18}/><span>Inquilinos activos</span><b>{mostrar(r.inquilinos)}</b></div><div><BuildingIcon size={18}/><span>Parqueos y bauleras sin asignar</span><b>{mostrar(r.espaciosSinAsignar)}</b></div></div></div><div className="panel"><div className="panel-heading"><div><h3>Seguridad y auditoría</h3><p>Control de accesos y actividad reciente.</p></div></div><div className="audit-highlight"><ShieldIcon size={26}/><div><strong>Sesión administrativa activa</strong><p>Rol con acceso completo a los módulos de gestión.</p></div></div></div></section>
  </>;
}

// =====================================================================
// Mi departamento (copropietario e inquilino; el inquilino no ve documentos)
// =====================================================================

type Espacio = { numero: number; piso: number; discapacitados?: boolean };
type MiDepartamento = {
  id: string;
  numero: number;
  codigo: string;
  piso: number;
  tipo: string | null;
  superficie_m2: number;
  dormitorios: number;
  banos: number;
  salas: number;
  amueblado: boolean;
  descripcion: string | null;
  desde: string;
  parqueos: Espacio[];
  bauleras: Espacio[];
  ocupantes: { nombre: string; rol: string | null; desde: string }[];
};
type MisDepartamentos = {
  departamentos: MiDepartamento[];
  actividad: { eventos30Dias: number; ultimos: { accion: string; tabla: string; fecha: string }[] };
};

// BACKEND: GET /departamentos/mios → mis departamentos y mi actividad reciente
const cargarMisDepartamentosApi = () => api<MisDepartamentos>("/departamentos/mios");
// BACKEND: GET /documentos → documentos visibles para mí (solo se usa el total)
const contarDocumentosApi = () => api<{ total: number }>("/documentos").then((r) => r.total);

const ACCIONES: Record<string, string> = { INSERT: "Registro", UPDATE: "Cambio", DELETE: "Eliminación" };
const textoActividad = (a: { accion: string; tabla: string }) =>
  `${ACCIONES[a.accion] ?? a.accion} en ${a.tabla.replace(/_/g, " ")}`;
const fechaCortaLocal = (iso: string) =>
  new Date(iso).toLocaleDateString("es-BO", { day: "numeric", month: "short" });
const espacios = (lista: Espacio[]) => (lista.length ? lista.map((e) => `N° ${e.numero}`).join(", ") : "—");

// Fotos del departamento (tabla departamento_foto). El copropietario sube y quita;
// el inquilino solo las ve. Las imágenes se piden con el token y se muestran como blob.
type FotoDepto = { id: string; url: string };

function FotosDepartamento({ idDepto, etiqueta, soloVer }: { idDepto: string; etiqueta: string; soloVer: boolean }) {
  const [fotos, setFotos] = useState<FotoDepto[] | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vivo = true;
    let urls: string[] = [];
    api<{ id: string }[]>(`/departamentos/${idDepto}/fotos`)
      .then((lista) => Promise.all(lista.map(async (f) => ({ id: f.id, url: await apiArchivoUrl(`/departamentos/fotos/${f.id}`) }))))
      .then((cargadas) => {
        urls = cargadas.map((f) => f.url);
        if (vivo) setFotos(cargadas);
        else urls.forEach((u) => URL.revokeObjectURL(u));
      })
      .catch((e) => { if (vivo) setError(e instanceof Error ? e.message : "No se pudieron cargar las fotos."); });
    return () => { vivo = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [idDepto, version]);

  async function subir(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setOcupado(true);
    try {
      const form = new FormData();
      form.append("foto", file);
      await apiPostForm(`/departamentos/${idDepto}/fotos`, form);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir la foto.");
    } finally {
      setOcupado(false);
    }
  }

  async function quitar(id: string) {
    if (!confirm("¿Quitar esta foto del departamento?")) return;
    setError("");
    setOcupado(true);
    try {
      await apiDelete(`/departamentos/fotos/${id}`);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo quitar la foto.");
    } finally {
      setOcupado(false);
    }
  }

  return <>
    {!soloVer && (
      <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 18px" }}>
        <label className="upload-photo-btn" style={ocupado ? { opacity: 0.6, pointerEvents: "none" } : undefined}><CameraIcon size={17}/> {ocupado ? "Guardando…" : "Subir foto"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={subir} disabled={ocupado}/></label>
      </div>
    )}
    {error && <div className="alert alert-error" style={{ margin: "12px 18px 0" }}>{error}</div>}
    <div className="owner-photo-grid">
      {fotos === null
        ? !error && <div className="photo-empty"><span>Cargando fotos…</span></div>
        : fotos.length
          ? fotos.map((foto, index) => (
            <div key={foto.id} style={{ position: "relative" }}>
              <img src={foto.url} alt={`Foto de ${etiqueta} ${index + 1}`} />
              {!soloVer && (
                <button type="button" className="btn btn-secondary" onClick={() => quitar(foto.id)} disabled={ocupado} style={{ position: "absolute", top: 8, right: 8, padding: "4px 8px", fontSize: 10 }}>Quitar</button>
              )}
            </div>
          ))
          : <div className="photo-empty"><CameraIcon size={26}/><strong>Aún no hay fotografías</strong><span>{soloVer ? "El copropietario todavía no subió fotos de esta unidad." : "Sube imágenes del departamento (PNG, JPG o WEBP, hasta 5 MB, máximo 10) para que el inquilino pueda conocerlo."}</span></div>}
    </div>
  </>;
}

function OwnerDashboard({ name, inquilino = false }: { name: string; inquilino?: boolean }) {
  const [datos, setDatos] = useState<MisDepartamentos | null>(null);
  const [deudas, setDeudas] = useState<Deuda[] | null>(null);
  const [documentos, setDocumentos] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    cargarMisDepartamentosApi()
      .then(setDatos)
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar tu departamento."));
    // Si alguna de estas falla, solo esa cifra queda sin dato
    cargarDeudasApi().then(setDeudas).catch(() => setDeudas(null));
    if (!inquilino) contarDocumentosApi().then(setDocumentos).catch(() => setDocumentos(null));
  }, [inquilino]);

  const depto = datos?.departamentos[0] ?? null;
  const otros = (datos?.departamentos.length ?? 0) - 1;
  const etiqueta = depto ? `Dpto. ${depto.numero}` : datos ? "Sin departamento" : "…";
  const deudaTotal = deudas?.reduce((t, d) => t + d.total, 0) ?? 0;
  const actual = deudas && deudas.length ? deudas[deudas.length - 1] : null;
  const vencidas = deudas?.filter((d) => d.estado === "vencida").length ?? 0;

  const notaDepto = depto
    ? `Piso ${depto.piso}${depto.tipo ? ` · Tipo ${depto.tipo}` : ""}${otros > 0 ? ` · y ${otros} más` : ""}`
    : inquilino ? "Unidad donde habitas" : "Unidad de tu propiedad";
  const notaExpensas = !deudas
    ? "Sin dato"
    : deudas.length === 0
      ? "Al día"
      : vencidas > 0
        ? `${vencidas} vencida${vencidas > 1 ? "s" : ""}`
        : `${deudas.length} pendiente${deudas.length > 1 ? "s" : ""}`;

  return <>
    <div className="page-heading"><div><span className="eyebrow">{inquilino ? "INQUILINO" : "COPROPIETARIO"}</span><h1>Mi espacio y mis finanzas</h1><p>Hola, {name.split(" ")[0]}. Aquí tienes la información exclusiva de {inquilino ? "tu vivienda" : "tu propiedad"}.</p></div></div>
    {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
    <RoleHero eyebrow={inquilino ? "MI VIVIENDA" : "MI PROPIEDAD"} title={<>Tu departamento,<br/><span>a tu manera.</span></>} text={`Administra ${etiqueta}, comparte fotografías con tus ocupantes y controla tus obligaciones financieras.`} />
    <div className="metric-grid">
      <Metric icon={BuildingIcon} label="Mi departamento" value={etiqueta} note={notaDepto}/>
      <Metric icon={WalletIcon} label="Expensas" value={deudas ? bs(deudaTotal) : "—"} note={notaExpensas}/>
      <Metric icon={ShieldIcon} label="Actividad" value={datos ? String(datos.actividad.eventos30Dias) : "…"} note="Eventos en los últimos 30 días"/>
      {!inquilino && <Metric icon={FileIcon} label="Documentos" value={documentos === null ? "—" : String(documentos)} note="Disponibles para ti"/>}
    </div>

    <section className="owner-grid">
      <div className="panel owner-property-panel">
        <div className="panel-heading"><div><h3>Mi departamento {depto ? depto.numero : ""}</h3><p>{inquilino ? "Fotografías de la unidad subidas por el copropietario." : "Las fotografías que subas aquí podrán ser visualizadas por el inquilino de esta unidad."}</p></div></div>
        {depto && (
          <div className="role-list">
            <div><BuildingIcon size={18}/><span>Piso {depto.piso} · {depto.superficie_m2} m² · {depto.dormitorios} dormitorios · {depto.banos} baños{depto.amueblado ? " · Amueblado" : ""}</span><b>Código {depto.codigo}</b></div>
            <div><HomeIcon size={18}/><span>Parqueos: {espacios(depto.parqueos)} · Bauleras: {espacios(depto.bauleras)}</span><b>Desde {fechaLarga(depto.desde)}</b></div>
            <div><UsersIcon size={18}/><span>{depto.ocupantes.length ? depto.ocupantes.map((o) => `${o.nombre}${o.rol ? ` (${o.rol.toLowerCase()})` : ""}`).join(", ") : "Sin otros ocupantes"}</span><b>Ocupantes</b></div>
          </div>
        )}
        {depto && <FotosDepartamento key={depto.id} idDepto={depto.id} etiqueta={etiqueta} soloVer={inquilino} />}
        {datos && !depto && <div className="empty-state">No tienes un departamento asignado. Consulta con la administración.</div>}
      </div>
      <div className="panel">
        <div className="panel-heading"><div><h3>Mis finanzas</h3><p>Resumen de tus obligaciones como {inquilino ? "inquilino" : "copropietario"}.</p></div></div>
        <div className="finance-summary">
          <span className="eyebrow">{actual ? `EXPENSAS ${nombrePeriodo(actual.periodo).toUpperCase()}` : "EXPENSAS"}</span>
          <strong>{deudas ? bs(actual ? actual.total : 0) : "—"}</strong>
          {deudas && (actual
            ? <span className={ESTADOS[actual.estado].clase}><i/> {ESTADOS[actual.estado].texto}</span>
            : <span className="status status-success"><i/> Al día</span>)}
          <Link href="/mis-expensas" className="btn btn-primary">Ver expensas</Link>
        </div>
      </div>
    </section>

    <section className="dashboard-bottom">
      <div className="panel">
        <div className="panel-heading"><div><h3>Mi actividad reciente</h3><p>Acciones realizadas recientemente con tu cuenta.</p></div></div>
        <div className="role-list">
          {datos && datos.actividad.ultimos.length
            ? datos.actividad.ultimos.map((a, i) => <div key={i}><ShieldIcon size={18}/><span>{textoActividad(a)}</span><b>{fechaCortaLocal(a.fecha)}</b></div>)
            : <div><ShieldIcon size={18}/><span>{datos ? "Sin actividad registrada" : "Cargando…"}</span><b>—</b></div>}
        </div>
      </div>
      <div className="panel"><div className="panel-heading"><div><h3>Accesos de {inquilino ? "inquilino" : "copropietario"}</h3><p>Funciones que puedes utilizar.</p></div></div><div className="quick-grid"><Link href="/mis-expensas" className="quick-action"><WalletIcon size={19}/><span>Expensas</span><b>→</b></Link><Link href="/mi-estado-cuenta" className="quick-action"><WalletIcon size={19}/><span>Estado de cuenta</span><b>→</b></Link>{!inquilino && <Link href="/mis-documentos" className="quick-action"><FileIcon size={19}/><span>Documentos del edificio</span><b>→</b></Link>}</div></div>
    </section>
  </>;
}

function SinAcceso() {
  return <div className="panel"><div className="empty-state">Tu rol no tiene acceso al sistema. Consulta con la administración.</div></div>;
}

type DashboardSession = { role: Role | null; name: string };

function readDashboardSession(): DashboardSession | null {
  if (typeof window === "undefined") return null;
  const activa = sessionStorage.getItem("sesionActiva");
  if (!activa) return null;
  return {
    role: normalizeRole(sessionStorage.getItem("rolUsuario")),
    name: sessionStorage.getItem("nombreUsuario") || "Usuario",
  };
}

export default function DashboardPage() {
  const router = useRouter();
  const [session] = useState<DashboardSession | null>(() => readDashboardSession());

  useEffect(() => {
    if (!session) router.replace("/login");
  }, [session, router]);

  const content = useMemo(() => {
    if (!session) return null;
    const { role, name } = session;
    if (role === "ADMINISTRADOR") return <AdminDashboard name={name} />;
    if (role === "COPROPIETARIO") return <OwnerDashboard name={name} />;
    if (role === "INQUILINO") return <OwnerDashboard name={name} inquilino />;
    return <SinAcceso />;
  }, [session]);

  if (!session) return <div className="auth-loading">Cargando tu panel…</div>;
  return <DashboardLayout active="dashboard">{content}</DashboardLayout>;
}