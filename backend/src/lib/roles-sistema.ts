/** Únicos roles que pueden entrar al sistema. Cualquier otro rol de la tabla `rol` no tiene acceso. */
export const ROLES_SISTEMA = ['ADMINISTRADOR', 'COPROPIETARIO', 'INQUILINO'] as const;

export type RolSistema = (typeof ROLES_SISTEMA)[number];

/** Normaliza el nombre del rol tal como está en la BD (mayúsculas, sin espacios a los lados). */
export const normalizarRol = (nombre: string | null | undefined) => (nombre ?? '').trim().toUpperCase();

export const esRolSistema = (nombre: string | null | undefined): nombre is RolSistema =>
  (ROLES_SISTEMA as readonly string[]).includes(normalizarRol(nombre));

/** ¿Tiene el usuario al menos un rol con acceso al sistema? */
export const tieneRolSistema = (roles: (string | null | undefined)[]) => roles.some(esRolSistema);
