"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BellIcon, BuildingIcon, FileIcon, HomeIcon, LayoutIcon, LockIcon, MenuIcon, ShieldIcon, UsersIcon, WalletIcon, WrenchIcon } from "./Icons";
import { supabase } from "@/lib/supabase";
import { irAlLoginPorExpiracion, renovarSesion, vencimientoToken } from "@/lib/api";
import { borrarSesion } from "@/lib/sesion";
import { sincronizarReloj } from "@/lib/reloj";
import { Notificaciones } from "./Notificaciones";

type NavigationItem = {
  key: string;
  label: string;
  href: string;
  icon: typeof LayoutIcon;
};

type NavigationSection = {
  title: string;
  items: NavigationItem[];
};

const adminSections: NavigationSection[] = [
  { title: "Principal", items: [{ key: "dashboard", label: "Home", href: "/dashboard", icon: LayoutIcon }] },
  { title: "Administración", items: [
    { key: "copropietarios", label: "Copropietarios", href: "/copropietarios", icon: UsersIcon },
    { key: "inquilinos", label: "Inquilinos", href: "/inquilinos", icon: HomeIcon },
    { key: "departamentos", label: "Departamentos", href: "/departamentos", icon: BuildingIcon },
    { key: "espacios", label: "Parqueos y bauleras", href: "/espacios", icon: BuildingIcon },
    { key: "asociaciones", label: "Asociaciones", href: "/asociaciones", icon: UsersIcon },
    { key: "ocupantes", label: "Historial de ocupantes", href: "/historial-ocupantes", icon: HomeIcon },
  ] },
  { title: "Personal", items: [
    { key: "personal", label: "Empleados", href: "/personal", icon: UsersIcon },
    { key: "pagos-personal", label: "Pagos a empleados", href: "/pagos-personal", icon: WalletIcon },
  ] },
  { title: "Finanzas", items: [
    { key: "finanzas", label: "Resumen financiero", href: "/finanzas", icon: WalletIcon },
    { key: "expensas", label: "Expensas", href: "/expensas", icon: WalletIcon },
    { key: "pagos", label: "Pagos y mora", href: "/pagos", icon: WalletIcon },
    { key: "historial-pagos", label: "Historial de pagos", href: "/historial-pagos", icon: WalletIcon },
    { key: "peticiones-pago", label: "Peticiones de pago", href: "/peticiones-pago", icon: WalletIcon },
    { key: "estado-cuenta", label: "Estado de cuenta", href: "/estado-cuenta", icon: WalletIcon },
    { key: "ingresos-egresos", label: "Ingresos y egresos", href: "/ingresos-egresos", icon: WalletIcon },
    { key: "caja", label: "Caja", href: "/caja", icon: WalletIcon },
  ] },
  { title: "Operaciones", items: [
    { key: "mantenimiento", label: "Ajustes", href: "/mantenimiento", icon: WrenchIcon },
    { key: "comunicados", label: "Comunicados", href: "/comunicados", icon: BellIcon },
  ] },
  { title: "Documentos", items: [{ key: "documentos", label: "Gestión documental", href: "/documentos", icon: FileIcon }] },
  { title: "Seguridad", items: [
    { key: "seguridad", label: "Seguridad y auditoría", href: "/seguridad", icon: ShieldIcon },
  ] },
  { title: "Sistema", items: [
    { key: "usuarios-roles", label: "Usuarios y roles", href: "/usuarios-roles", icon: UsersIcon },
  ] },
];

const ownerSections: NavigationSection[] = [
  { title: "Mi vivienda", items: [{ key: "departamentos", label: "Mi departamento", href: "/dashboard", icon: BuildingIcon }] },
  { title: "Finanzas", items: [
    { key: "mis-expensas", label: "Expensas", href: "/mis-expensas", icon: WalletIcon },
    { key: "mis-anticipos", label: "Pagos anticipados", href: "/mis-anticipos", icon: WalletIcon },
    { key: "mi-estado-cuenta", label: "Estado de cuenta", href: "/mi-estado-cuenta", icon: WalletIcon },
  ] },
  { title: "Documentos", items: [{ key: "mis-documentos", label: "Documentos", href: "/mis-documentos", icon: FileIcon }] },
  { title: "Mi cuenta", items: [{ key: "mi-contrasena", label: "Cambiar contraseña", href: "/mi-contrasena", icon: LockIcon }] },
];

// El inquilino tiene lo mismo que el copropietario, menos los documentos
const tenantSections: NavigationSection[] = ownerSections.filter((section) => section.title !== "Documentos");


function sectionsForRole(role: string): NavigationSection[] {
  const normalized = role.trim().toUpperCase();
  if (normalized.startsWith("ADMIN")) return adminSections;
  if (normalized.startsWith("COPROPIETARIO")) return ownerSections;
  if (normalized.startsWith("INQUILINO")) return tenantSections;
  // Solo administrador, copropietario e inquilino entran al sistema
  return [];
}

const allNavigation = [...adminSections, ...ownerSections, ...tenantSections].flatMap(section => section.items);
const titles: Record<string, string> = Object.fromEntries(allNavigation.map(item => [item.key, item.label]));

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "US";
}

const sinSuscripcion = () => () => {};

function readSession(): { nombre: string; rol: string } | null {
  if (typeof window === "undefined") return null;
  const activa = sessionStorage.getItem("sesionActiva");
  if (!activa) return null;
  return {
    nombre: sessionStorage.getItem("nombreUsuario") || "Usuario",
    rol: sessionStorage.getItem("rolUsuario") || "",
  };
}

export function DashboardLayout({ children, active }: { children: React.ReactNode; active: string }) {
  const [mobile, setMobile] = useState(false);
  const enNavegador = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  const session = useMemo(() => (enNavegador ? readSession() : undefined), [enNavegador]);
  const [loggingOut, setLoggingOut] = useState(false);
  // En la APK (trailingSlash) la ruta llega como "/copropietarios/": sin la barra final
  // coincide con los href del menú y no se manda a /dashboard por error.
  const rutaActual = usePathname();
  const pathname = rutaActual.length > 1 ? rutaActual.replace(/\/+$/, "") : rutaActual;
  const router = useRouter();

  const navSections = useMemo(() => sectionsForRole(session?.rol ?? ""), [session]);
  const allowedPaths = useMemo(
    () => new Set(navSections.flatMap(section => section.items.map(item => item.href))),
    [navSections]
  );

  useEffect(() => {
    if (session === null) router.replace("/login");
  }, [session, router]);

  // Un minuto antes de que venza el token se pide uno nuevo; si no se puede, al login.
  // Cada renovación cambia `renovaciones` y vuelve a programar el siguiente aviso.
  const [renovaciones, setRenovaciones] = useState(0);
  useEffect(() => {
    if (!session) return;
    const vence = vencimientoToken();
    if (vence === null) return;
    const espera = Math.max(0, vence - Date.now() - 60_000);
    const temporizador = setTimeout(async () => {
      if (await renovarSesion()) setRenovaciones((n) => n + 1);
      else irAlLoginPorExpiracion();
    }, espera);
    return () => clearTimeout(temporizador);
  }, [session, renovaciones]);

  // Hora del sistema (la de Ajustes si está simulada). Si cambió, la pantalla calculó "hoy"
  // con otra hora: se recarga una vez para usar la correcta.
  useEffect(() => {
    if (!session) return;
    sincronizarReloj()
      .then((cambio) => {
        if (cambio) window.location.reload();
      })
      .catch(() => {});
  }, [session]);

  useEffect(() => {
    if (!session || pathname === "/dashboard" || pathname === "/login") return;
    if (!allowedPaths.has(pathname)) router.replace("/dashboard");
  }, [session, pathname, router, allowedPaths]);

  async function logout() {
    setLoggingOut(true);
    setMobile(false);

    try {
      const { error } = await supabase.auth.signOut();
      if (error) console.error("Error al cerrar sesión:", error.message);
    } finally {
      borrarSesion();
      router.replace("/login");
      router.refresh();
    }
  }

  if (loggingOut) {
    return <div className="auth-loading">Cerrando sesión…</div>;
  }

  const currentTitle = titles[active] || "Home";
  const name = session?.nombre || "Usuario";
  const roleLabel = session?.rol || "Consulta";

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <div className="sidebar-brand">
          <span className="brand-mark"><BuildingIcon size={21} /></span>
          <span>Edificio <strong>Central</strong></span>
        </div>

        <nav className="sidebar-navigation" aria-label="Navegación principal">
          {navSections.map(section => (
            <div className="sidebar-nav-section" key={section.title}>
              <p className="sidebar-nav-title">{section.title}</p>
              {section.items.map(item => {
                const I = item.icon;
                const isActive = active === item.key || pathname === item.href;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    className={`nav-item ${isActive ? "active" : ""}`}
                    onClick={() => setMobile(false)}
                  >
                    <I size={17} />
                    <span>{item.label}</span>
                    {isActive && <span className="nav-dot" />}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-mini">
            <div className="avatar">{initials(name)}</div>
            <div>
              <strong>{name}</strong>
              <span>{roleLabel}</span>
            </div>
          </div>
        </div>
      </aside>

      {mobile && <button className="mobile-overlay" onClick={() => setMobile(false)} aria-label="Cerrar menú" />}

      <div className="main-shell">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMobile(true)} aria-label="Abrir menú">
            <MenuIcon size={21} />
          </button>
          <div className="breadcrumb">
            <span>Edificio Central</span><b>/</b><strong>{currentTitle}</strong>
          </div>
          <div className="topbar-actions">
            <Notificaciones />
            <div className="top-user">
              <div className="avatar">{initials(name)}</div>
              <div><strong>{name}</strong><span>{roleLabel}</span></div>
            </div>
            <button className="btn btn-secondary top-logout" onClick={logout}>Cerrar sesión</button>
          </div>
        </header>
        {/* El contenido se arma solo en el navegador: ahí "hoy" sigue el reloj de Ajustes,
            y en el servidor no (evita que no coincidan si la hora está simulada) */}
        <main className="content">{enNavegador ? children : null}</main>
      </div>
    </div>
  );
}