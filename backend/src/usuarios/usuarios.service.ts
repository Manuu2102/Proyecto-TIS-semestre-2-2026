import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { olvidarUsuario } from '../auth/usuario-cache.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { cifrarCi, cifrarEmail, cifrarTelefono, descifrar, descifrarUsuario } from '../lib/cifrado.js';
import { esRolSistema, normalizarRol, ROLES_SISTEMA } from '../lib/roles-sistema.js';
// Fechas del día en hora de Bolivia (new Date() da el día UTC: después de las 20:00 ya es mañana)
import { aFecha, hoyISO } from '../lib/formato.js';

/** Descifra un dato; si está dañado devuelve vacío en vez de romper el listado. */
const descifrarSeguro = (valor: string | null) => {
  try {
    return descifrar(valor) ?? '';
  } catch {
    return '';
  }
};

@Injectable()
export class UsuariosService {
  constructor(
    private prisma: PrismaService,
    private supabase: SupabaseService,
  ) {}

  async crearUsuario(data: {
    password: string;
    ci: string;
    nombres: string;
    apellido_paterno: string;
    apellido_materno?: string;
    sexo: string;
    fecha_de_nacimiento: Date;
    email: string;
    telefono: string;
  }) {
    // ci, email y telefono se guardan cifrados (lib/cifrado.ts)
    const existeCi = await this.prisma.usuario.findUnique({
      where: { ci: cifrarCi(data.ci) },
    });
    if (existeCi) {
      throw new ConflictException('El CI ya está registrado');
    }

    const existeEmail = await this.prisma.usuario.findUnique({
      where: { email: cifrarEmail(data.email) },
    });
    if (existeEmail) {
      throw new ConflictException('El email ya está registrado');
    }

    const { data: authData, error } = await this.supabase.client.auth.signUp({
      email: data.email,
      password: data.password,
    });

    if (error || !authData.user) {
      throw new ConflictException(error?.message ?? 'No se pudo registrar el usuario');
    }
    try {
      const usuario = await this.prisma.usuario.create({
        data: {
          id: authData.user.id,
          ci: cifrarCi(data.ci),
          nombres: data.nombres,
          apellido_paterno: data.apellido_paterno,
          apellido_materno: data.apellido_materno,
          sexo: data.sexo,
          fecha_de_nacimiento: data.fecha_de_nacimiento,
          email: cifrarEmail(data.email),
          estatus: true,
          fecha_de_registro: aFecha(hoyISO()),
          telefono: cifrarTelefono(data.telefono),
        },
      });

      return {
        message: 'Usuario registrado correctamente',
        usuario: descifrarUsuario(usuario),
      };
    } catch (dbError) {
      await this.supabase.client.auth.admin.deleteUser(authData.user.id);
      throw dbError;
    }
  }

  /**
   * Cambia el rol de un usuario. Solo se asignan los roles con acceso al sistema
   * (administrador, copropietario, inquilino); el rol anterior se reemplaza.
   */
  async assignRole(adminId: string, idUsuario: string, idRol: number) {
    if (adminId === idUsuario) {
      throw new ConflictException('No puedes cambiar tu propio rol');
    }

    const usuario = await this.prisma.usuario.findUnique({ where: { id: idUsuario } });
    if (!usuario || !usuario.estatus) throw new NotFoundException('Usuario no encontrado');

    const rol = await this.prisma.rol.findUnique({ where: { id: idRol } });
    if (!rol) throw new NotFoundException('Rol no encontrado');
    if (!esRolSistema(rol.nombre_rol)) {
      throw new BadRequestException(`Solo se pueden asignar los roles: ${ROLES_SISTEMA.join(', ')}`);
    }

    const actuales = await this.prisma.rol_usuario.findMany({ where: { id_usuario: idUsuario } });
    if (actuales.length === 1 && actuales[0].id_rol === BigInt(idRol)) {
      throw new ConflictException('El usuario ya tiene ese rol asignado');
    }

    // Un rol por usuario: se quitan los anteriores y se pone el nuevo en la misma transacción
    const resultado = await this.prisma.conUsuario(adminId, async (tx) => {
      await tx.rol_usuario.deleteMany({ where: { id_usuario: idUsuario } });
      return tx.rol_usuario.create({ data: { id_rol: idRol, id_usuario: idUsuario } });
    });

    olvidarUsuario(idUsuario);

    return {
      message: 'Rol asignado correctamente',
      asignacion: {
        id_rol: resultado.id_rol.toString(),
        id_usuario: resultado.id_usuario,
      },
    };
  }

  /** Usuarios activos con su rol. Si tiene un rol sin acceso al sistema se muestra tal cual. */
  async listarUsuarios() {
    const usuarios = await this.prisma.usuario.findMany({
      where: { estatus: true },
      select: {
        id: true,
        nombres: true,
        apellido_paterno: true,
        apellido_materno: true,
        email: true,
        estatus: true,
        rol_usuario: {
          select: {
            rol: { select: { id: true, nombre_rol: true } },
          },
        },
      },
      orderBy: { nombres: 'asc' },
    });

    return usuarios.map((u) => {
      const roles = u.rol_usuario.map((r) => r.rol);
      // Se prefiere el rol con acceso al sistema; si no tiene ninguno se muestra el que tenga
      const rol = roles.find((r) => esRolSistema(r.nombre_rol)) ?? roles[0];
      return {
        id: u.id,
        nombre: `${u.nombres} ${u.apellido_paterno}${u.apellido_materno ? ' ' + u.apellido_materno : ''}`,
        email: descifrarSeguro(u.email),
        estatus: u.estatus,
        role: rol ? normalizarRol(rol.nombre_rol) : 'SIN ROL',
        idRol: rol ? Number(rol.id) : null,
        tieneAcceso: roles.some((r) => esRolSistema(r.nombre_rol)),
      };
    });
  }

  /**
   * "Eliminar" un usuario lo desactiva (estatus = false): ya no puede entrar y deja de
   * aparecer en la lista. No se borra la fila porque sus pagos, documentos, movimientos y
   * la auditoría la siguen referenciando (un borrado real fallaba por esas relaciones).
   */
  async desactivarUsuario(adminId: string, idUsuario: string) {
    if (adminId === idUsuario) {
      throw new ConflictException('No puedes eliminar tu propia cuenta');
    }

    const usuario = await this.prisma.usuario.findUnique({ where: { id: idUsuario } });
    if (!usuario || !usuario.estatus) throw new NotFoundException('Usuario no encontrado');

    await this.prisma.conUsuario(adminId, (tx) =>
      tx.usuario.update({ where: { id: idUsuario }, data: { estatus: false } }),
    );
    // Su sesión deja de valer: el JWT se vuelve a validar contra la BD sin caché
    olvidarUsuario(idUsuario);

    return { message: `Usuario ${usuario.nombres} eliminado correctamente` };
  }
}
