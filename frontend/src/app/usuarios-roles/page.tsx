"use client";

import { useEffect, useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { Modal } from "../../../components/Modal";
import { useConfirm } from "../../../components/ConfirmModal";
import { ShieldIcon, UsersIcon } from "../../../components/Icons";
import { api, apiDelete, apiPost } from "../../../lib/api";

// Solo estos tres roles entran al sistema; sus id vienen del backend (GET /roles)
type RolSistema = { id: number; nombre: string };

type UserRecord = {
  id: string;
  nombre: string;
  email: string;
  role: string;
  idRol: number | null;
  tieneAcceso: boolean;
  estatus: boolean;
};

type Aviso = { tipo: "ok" | "error"; texto: string } | null;

const ETIQUETA_ROL: Record<string, string> = {
  ADMINISTRADOR: "Administradores",
  COPROPIETARIO: "Copropietarios",
  INQUILINO: "Inquilinos",
};

// BACKEND: GET /usuarios (solo activos) y GET /roles (administrador, copropietario, inquilino)
const cargarUsuariosApi = () => api<UserRecord[]>("/usuarios");
const cargarRolesApi = () => api<RolSistema[]>("/roles");
// BACKEND: POST /usuarios/assign-role → reemplaza el rol del usuario
const asignarRolApi = (idUsuario: string, idRol: number) =>
  apiPost("/usuarios/assign-role", { id_usuario: idUsuario, id_rol: idRol });
// BACKEND: DELETE /usuarios/:id → desactiva al usuario (ya no puede entrar)
const eliminarUsuarioApi = (idUsuario: string) => apiDelete(`/usuarios/${idUsuario}`);

export default function UsuariosRolesPage() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RolSistema[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  /** Vuelve a pedir los usuarios para mostrar el estado real tras cada cambio. */
  async function loadUsers() {
    try {
      setUsers(await cargarUsuariosApi());
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar la lista de usuarios.");
    }
  }

  useEffect(() => {
    let vigente = true;
    Promise.all([cargarUsuariosApi(), cargarRolesApi()])
      .then(([us, rs]) => {
        if (!vigente) return;
        setUsers(us);
        setRoles(rs);
      })
      .catch((err) => vigente && setError(err instanceof Error ? err.message : "No se pudo cargar la lista de usuarios."))
      .finally(() => vigente && setLoading(false));
    return () => {
      vigente = false;
    };
  }, []);

  const roleCount = (nombre: string) => users.filter((u) => u.role === nombre).length;
  const sinAcceso = users.filter((u) => !u.tieneAcceso).length;

  return (
    <DashboardLayout active="usuarios-roles">
      <div className="page-heading">
        <div>
          <span className="eyebrow">SEGURIDAD</span>
          <h1>Usuarios y roles</h1>
          <p>Administra los usuarios del sistema y el rol de cada uno: administrador, copropietario o inquilino.</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <section className="panel usuarios-roles-card">
        <div className="usuarios-roles-icon"><UsersIcon size={30} /></div>
        <div className="usuarios-roles-copy">
          <span className="eyebrow">GESTIÓN DE ROLES</span>
          <h2>Control de usuarios y permisos</h2>
          <p>Desde este módulo puedes asignar roles y eliminar usuarios. Los cambios quedan registrados automáticamente en auditoría.</p>
          <div className="hu48-role-chips">
            {roles.map((rol) => (
              <span key={rol.id}><b>{loading ? "…" : roleCount(rol.nombre)}</b>{ETIQUETA_ROL[rol.nombre] ?? rol.nombre}</span>
            ))}
            {!loading && sinAcceso > 0 && <span><b>{sinAcceso}</b>Sin acceso</span>}
          </div>
        </div>
        <button className="btn btn-primary usuarios-roles-open" onClick={() => setOpen(true)} disabled={loading || roles.length === 0}>
          <UsersIcon size={17} /> Gestionar roles
        </button>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Administración de usuarios</h3>
            <p>El administrador es el único rol autorizado para modificar estos permisos.</p>
          </div>
        </div>
        <div className="hu48-summary">
          <div className="hu48-info">
            <ShieldIcon size={20} />
            <div>
              <strong>Auditoría activa</strong>
              <span>Los cambios de rol y eliminaciones quedan registrados con fecha y hora.</span>
            </div>
          </div>
        </div>
      </section>

      <RoleManagerModal
        open={open}
        users={users}
        roles={roles}
        onUsersReload={loadUsers}
        onClose={() => setOpen(false)}
      />
    </DashboardLayout>
  );
}

function RoleManagerModal({
  open,
  users,
  roles,
  onUsersReload,
  onClose,
}: {
  open: boolean;
  users: UserRecord[];
  roles: RolSistema[];
  onUsersReload: () => Promise<void>;
  onClose: () => void;
}) {
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [confirmar, modalConfirmar] = useConfirm();

  function handleClose() {
    setAviso(null);
    onClose();
  }

  async function changeRole(user: UserRecord, idRol: number) {
    const nuevo = roles.find((r) => r.id === idRol);
    if (!nuevo) return;
    const ok = await confirmar({
      title: "Cambiar rol",
      message: <>¿Cambiar el rol de <strong>{user.nombre}</strong> de {user.role} a <strong>{nuevo.nombre}</strong>?</>,
      warning: "Sus permisos cambiarán de inmediato.",
      confirmText: "Sí, cambiar rol",
      tone: "primary",
    });
    if (!ok) return;

    setSavingId(user.id);
    setAviso(null);
    try {
      await asignarRolApi(user.id, idRol);
      await onUsersReload();
      setAviso({ tipo: "ok", texto: `Rol de ${user.nombre} actualizado a ${nuevo.nombre}.` });
    } catch (err) {
      setAviso({ tipo: "error", texto: err instanceof Error ? err.message : "No se pudo actualizar el rol." });
    } finally {
      setSavingId(null);
    }
  }

  async function deleteUser(user: UserRecord) {
    const ok = await confirmar({
      title: "Eliminar usuario",
      message: <>¿Seguro que deseas eliminar a <strong>{user.nombre}</strong>?</>,
      warning: "Perderá el acceso al sistema. Sus pagos y registros se conservan en el historial.",
      confirmText: "Sí, eliminar",
    });
    if (!ok) return;

    setDeletingId(user.id);
    setAviso(null);
    try {
      await eliminarUsuarioApi(user.id);
      await onUsersReload();
      setAviso({ tipo: "ok", texto: `Usuario eliminado: ${user.nombre}.` });
    } catch (err) {
      setAviso({ tipo: "error", texto: err instanceof Error ? err.message : "No se pudo eliminar el usuario." });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
    <Modal open={open} title="Gestionar roles" onClose={handleClose}>
      <div className="hu48-modal-body">
        <div className="hu48-modal-intro">
          <p>Selecciona el rol que determinará los permisos de cada usuario. Los cambios se registran automáticamente en auditoría.</p>
        </div>
        {aviso && (
          <div className={`alert ${aviso.tipo === "ok" ? "alert-success" : "alert-error"} hu48-message`} role={aviso.tipo === "ok" ? "status" : "alert"}>
            {aviso.texto}
          </div>
        )}
        <div className="hu48-role-table">
          <div className="hu48-role-row hu48-role-header">
            <span>USUARIO</span><span>ROL ACTUAL</span><span>ASIGNAR ROL</span><span>ACCIÓN</span>
          </div>
          {users.length === 0 && <div className="empty-state">No hay usuarios activos.</div>}
          {users.map((user) => {
            const ocupado = savingId === user.id || deletingId === user.id;
            const actual = user.tieneAcceso && user.idRol !== null ? String(user.idRol) : "";
            return (
              <div className="hu48-role-row" key={user.id}>
                <div><strong>{user.nombre}</strong><small>{user.email || "Sin correo"}</small></div>
                <span className="role-badge">{user.tieneAcceso ? user.role : `${user.role} · sin acceso`}</span>
                <select
                  value={actual}
                  disabled={ocupado}
                  onChange={(e) => e.target.value && changeRole(user, Number(e.target.value))}
                  aria-label={`Rol de ${user.nombre}`}
                >
                  {actual === "" && <option value="">Elegir rol…</option>}
                  {roles.map((rol) => (
                    <option key={rol.id} value={rol.id}>{rol.nombre}</option>
                  ))}
                </select>
                <button
                  className="btn btn-danger hu48-delete-btn"
                  type="button"
                  disabled={ocupado}
                  onClick={() => deleteUser(user)}
                  aria-label={`Eliminar a ${user.nombre}`}
                >
                  {deletingId === user.id ? "Eliminando..." : "Eliminar"}
                </button>
              </div>
            );
          })}
        </div>
        <div className="hu48-audit-note">
          <ShieldIcon size={18} />
          <div><strong>Registro de auditoría</strong><span>Cada cambio guarda usuario, fecha, rol anterior y nuevo rol.</span></div>
        </div>
        <div className="modal-actions"><button className="btn btn-secondary" onClick={handleClose}>Cerrar</button></div>
      </div>
    </Modal>
    {modalConfirmar}
    </>
  );
}
