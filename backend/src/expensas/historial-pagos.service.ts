import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { descifrar } from '../lib/cifrado.js';
import { MESES } from '../lib/formato.js';
import { codigoDepartamento } from '../ocupaciones/asignacion.js';
import { ExpensasService } from './expensas.service.js';

const ROLES_RESIDENTE = [4, 5]; // COPROPIETARIO, INQUILINO

type Ocupacion = {
  id_usuario: string;
  nombre: string;
  rol: string; // Copropietario | Inquilino
  id_departamento: bigint;
  desde: string; // YYYY-MM-DD
  hasta: string | null;
  actual: boolean;
};

type Pago = {
  id: string;
  fecha: string; // YYYY-MM-DD
  idDepartamento: bigint;
  departamento: string;
  tipo: 'Pago de expensa' | 'Pago anticipado';
  concepto: string;
  monto: number;
  mora: number;
  metodo: string;
  referencia: string;
  registradoPor: string;
  // Quien envió el comprobante (pago por QR desde su cuenta), si lo hubo
  idEnviadoPor: string | null;
  enviadoPor: string | null;
};

const dia = (d: Date) => d.toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const nombreDe = (u: {
  nombres: string;
  apellido_paterno: string;
  apellido_materno?: string | null;
}) =>
  [u.nombres, u.apellido_paterno, u.apellido_materno].filter(Boolean).join(' ');

/** Ids de rol (4 copropietario, 5 inquilino) → nombres, copropietario primero. */
const rolesDe = (ids: bigint[]) => [
  ...(ids.some((r) => Number(r) === 4) ? ['Copropietario'] : []),
  ...(ids.some((r) => Number(r) === 5) ? ['Inquilino'] : []),
];

/**
 * Historial de pagos por usuario (copropietarios e inquilinos) y por departamento,
 * solo lectura.
 *
 * Los pagos se guardan por departamento, no por persona. A cada usuario le
 * corresponden los pagos de los departamentos que ocupaba en la fecha del pago
 * (según departamento_usuario), más los que él mismo envió con comprobante.
 */
@Injectable()
export class HistorialPagosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expensas: ExpensasService,
  ) {}

  /** Todos los pagos (expensas y anticipos) y las ocupaciones de los residentes. */
  private async datos() {
    // En paralelo: la base está lejos (~200 ms por viaje) y en fila sumaban casi 3 s
    // Consultas planas (sin relaciones anidadas): Prisma hace un viaje por cada nivel
    const [
      facturas,
      depositos,
      peticiones,
      ocupaciones,
      departamentos,
      usuarios,
    ] = await Promise.all([
      this.prisma.factura_pago_expensa.findMany({
        select: {
          id: true,
          fecha_pago: true,
          fecha_cubierta: true,
          monto: true,
          metodo: true,
          referencia: true,
          usuario: { select: { nombres: true, apellido_paterno: true } },
          pago_expensa: {
            select: {
              id_departamento: true,
              concepto: true,
              monto_mora: true,
            },
          },
        },
      }),
      this.prisma.movimiento_fondo.findMany({
        where: { tipo: 'deposito' },
        select: {
          id: true,
          fecha: true,
          monto: true,
          metodo: true,
          referencia: true,
          id_departamento: true,
          usuario: { select: { nombres: true, apellido_paterno: true } },
        },
      }),
      // Comprobantes aprobados: dicen quién pagó por su cuenta
      this.prisma.peticion_pago.findMany({
        where: { estado: 'aprobada' },
        select: {
          id: true,
          id_usuario: true,
          usuario_peticion_pago_id_usuarioTousuario: {
            select: {
              nombres: true,
              apellido_paterno: true,
              apellido_materno: true,
            },
          },
        },
      }),
      this.prisma.departamento_usuario.findMany({
        select: {
          id_usuario: true,
          id_departamento: true,
          fecha_ocupacion: true,
          fecha_fin_ocupacion: true,
          estatus: true,
        },
      }),
      this.prisma.departamento.findMany({
        select: { id: true, numero: true, codigo: true },
      }),
      this.residentes(),
    ]);
    const usuarioPorId = new Map(usuarios.map((u) => [u.id, u]));

    const codigoDe = new Map(
      departamentos.map((d) => [d.id, codigoDepartamento(d)]),
    );
    // La factura de un comprobante lleva la referencia "Petición #<id>"
    const peticionPorReferencia = new Map(
      peticiones.map((p) => [
        `Petición #${p.id}`,
        {
          id: p.id_usuario,
          nombre: nombreDe(p.usuario_peticion_pago_id_usuarioTousuario),
        },
      ]),
    );

    const pagos: Pago[] = [
      ...facturas.map((f): Pago => {
        const [anio, mes] = dia(f.fecha_cubierta).split('-').map(Number);
        const peticion = f.referencia
          ? peticionPorReferencia.get(f.referencia)
          : undefined;
        return {
          id: `P-${f.id}`,
          fecha: dia(f.fecha_pago),
          idDepartamento: f.pago_expensa.id_departamento,
          departamento: codigoDe.get(f.pago_expensa.id_departamento) ?? '—',
          tipo: 'Pago de expensa',
          concepto:
            f.pago_expensa.concepto?.trim() ||
            `Expensa ${MESES[mes - 1]} ${anio}`,
          monto: f.monto.toNumber(),
          mora: f.pago_expensa.monto_mora.toNumber(),
          // Sin usuario = pagada automáticamente con el saldo a favor del departamento
          metodo: f.metodo ?? (f.usuario ? '—' : 'Saldo a favor'),
          referencia: f.referencia ?? '',
          registradoPor: f.usuario
            ? nombreDe(f.usuario)
            : 'Sistema (saldo a favor)',
          idEnviadoPor: peticion?.id ?? null,
          enviadoPor: peticion?.nombre ?? null,
        };
      }),
      ...depositos.map((d): Pago => ({
        id: `D-${d.id}`,
        fecha: dia(d.fecha),
        idDepartamento: d.id_departamento,
        departamento: codigoDe.get(d.id_departamento) ?? '—',
        tipo: 'Pago anticipado',
        concepto: 'Saldo a favor',
        monto: d.monto.toNumber(),
        mora: 0,
        metodo: d.metodo ?? '—',
        referencia: d.referencia ?? '',
        registradoPor: d.usuario ? nombreDe(d.usuario) : 'Sistema',
        idEnviadoPor: null,
        enviadoPor: null,
      })),
    ].sort(
      (a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id),
    );

    return {
      pagos,
      codigoDe,
      usuarios,
      // Solo las ocupaciones de copropietarios e inquilinos
      ocupaciones: ocupaciones.flatMap((o): Ocupacion[] => {
        const u = usuarioPorId.get(o.id_usuario);
        if (!u) return [];
        return [
          {
            id_usuario: o.id_usuario,
            nombre: nombreDe(u),
            // Un usuario con ambos roles cuenta como copropietario
            rol: u.roles[0] ?? 'Residente',
            id_departamento: o.id_departamento,
            desde: dia(o.fecha_ocupacion),
            hasta: o.fecha_fin_ocupacion ? dia(o.fecha_fin_ocupacion) : null,
            actual: o.estatus,
          },
        ];
      }),
    };
  }

  /** ¿La ocupación cubría esa fecha? */
  private static cubre(o: Ocupacion, fecha: string) {
    return o.desde <= fecha && (o.hasta === null || fecha <= o.hasta);
  }

  /** Pagos que le corresponden al usuario según sus ocupaciones. */
  private pagosDe(idUsuario: string, pagos: Pago[], ocupaciones: Ocupacion[]) {
    const suyas = ocupaciones.filter((o) => o.id_usuario === idUsuario);
    return pagos.filter(
      (p) =>
        p.idEnviadoPor === idUsuario ||
        suyas.some(
          (o) =>
            o.id_departamento === p.idDepartamento &&
            HistorialPagosService.cubre(o, p.fecha),
        ),
    );
  }

  private totales(pagos: Pago[]) {
    const suma = (lista: Pago[], campo: 'monto' | 'mora') =>
      r2(lista.reduce((s, p) => s + p[campo], 0));
    return {
      cantidad: pagos.length,
      total: suma(pagos, 'monto'),
      expensas: suma(
        pagos.filter((p) => p.tipo === 'Pago de expensa'),
        'monto',
      ),
      anticipos: suma(
        pagos.filter((p) => p.tipo === 'Pago anticipado'),
        'monto',
      ),
      mora: suma(pagos, 'mora'),
      ultimoPago: pagos[0]?.fecha ?? null,
    };
  }

  /** Copropietarios e inquilinos con sus roles (dos consultas planas en paralelo). */
  private async residentes() {
    const [usuarios, roles] = await Promise.all([
      this.prisma.usuario.findMany({
        where: { rol_usuario: { some: { id_rol: { in: ROLES_RESIDENTE } } } },
        select: {
          id: true,
          email: true,
          estatus: true,
          nombres: true,
          apellido_paterno: true,
          apellido_materno: true,
        },
        orderBy: [{ nombres: 'asc' }, { apellido_paterno: 'asc' }],
      }),
      this.prisma.rol_usuario.findMany({
        where: { id_rol: { in: ROLES_RESIDENTE } },
        select: { id_usuario: true, id_rol: true },
      }),
    ]);
    return usuarios.map((u) => ({
      ...u,
      roles: rolesDe(
        roles.filter((r) => r.id_usuario === u.id).map((r) => BigInt(r.id_rol)),
      ),
    }));
  }

  // =====================================================================
  // Por usuario
  // =====================================================================

  /** Lista de copropietarios e inquilinos con el resumen de sus pagos. */
  async listar() {
    const { usuarios, pagos, ocupaciones, codigoDe } = await this.datos();

    return {
      total: usuarios.length,
      usuarios: usuarios.map((u) => {
        const t = this.totales(this.pagosDe(u.id, pagos, ocupaciones));
        return {
          id: u.id,
          nombre: nombreDe(u),
          roles: u.roles,
          activo: u.estatus,
          departamentos: ocupaciones
            .filter((o) => o.id_usuario === u.id && o.actual)
            .map((o) => codigoDe.get(o.id_departamento) ?? '—'),
          cantidad: t.cantidad,
          total: t.total,
          ultimoPago: t.ultimoPago,
        };
      }),
    };
  }

  /** Historial completo de pagos de un usuario. */
  async detalle(id: string) {
    const { usuarios, pagos, ocupaciones, codigoDe } = await this.datos();
    const u = usuarios.find((x) => x.id === id);
    if (!u)
      throw new NotFoundException('Copropietario o inquilino no encontrado');
    const suyos = this.pagosDe(u.id, pagos, ocupaciones);

    return {
      usuario: {
        id: u.id,
        nombre: nombreDe(u),
        email: descifrar(u.email),
        roles: u.roles,
        activo: u.estatus,
      },
      ocupaciones: ocupaciones
        .filter((o) => o.id_usuario === u.id)
        .sort((a, b) => b.desde.localeCompare(a.desde))
        .map((o) => ({
          departamento: codigoDe.get(o.id_departamento) ?? '—',
          desde: o.desde,
          hasta: o.hasta,
          actual: o.actual,
        })),
      totales: this.totales(suyos),
      pagos: suyos.map(
        ({ idDepartamento: _d, idEnviadoPor, enviadoPor: _e, ...p }) => ({
          ...p,
          enviadoPorUsuario: idEnviadoPor === u.id,
        }),
      ),
    };
  }

  // =====================================================================
  // Por departamento
  // =====================================================================

  private async departamentosActivos(id?: bigint) {
    return this.prisma.departamento.findMany({
      where: { estatus: true, ...(id !== undefined && { id }) },
      select: {
        id: true,
        numero: true,
        codigo: true,
        piso: true,
        libre: true,
        tipo_departamento_departamento_tipo_departamentoTotipo_departamento: {
          select: { nombre: true },
        },
      },
      orderBy: [{ piso: 'asc' }, { codigo: 'asc' }, { numero: 'asc' }],
    });
  }

  /** Deuda pendiente (sin la mora que siga corriendo) y saldo a favor, por número de departamento. */
  private async pendientes() {
    const resumen = await this.expensas.resumenPagos();
    const deuda = new Map<number, { cantidad: number; monto: number }>();
    for (const d of resumen.deudas) {
      const actual = deuda.get(d.departamento) ?? { cantidad: 0, monto: 0 };
      deuda.set(d.departamento, {
        cantidad: actual.cantidad + 1,
        monto: r2(actual.monto + d.monto + d.mora),
      });
    }
    return { deuda, aFavor: resumen.aFavor };
  }

  /** Lista de departamentos con el resumen de sus pagos. */
  async listarDepartamentos() {
    const [departamentos, { pagos, ocupaciones }, { deuda, aFavor }] =
      await Promise.all([
        this.departamentosActivos(),
        this.datos(),
        this.pendientes(),
      ]);

    return {
      total: departamentos.length,
      departamentos: departamentos.map((d) => {
        const t = this.totales(pagos.filter((p) => p.idDepartamento === d.id));
        return {
          id: d.id.toString(),
          codigo: codigoDepartamento(d),
          piso: d.piso,
          tipo:
            d.tipo_departamento_departamento_tipo_departamentoTotipo_departamento?.nombre?.trim() ??
            null,
          ocupantes: ocupaciones
            .filter((o) => o.id_departamento === d.id && o.actual)
            .map((o) => ({ nombre: o.nombre, rol: o.rol })),
          cantidad: t.cantidad,
          total: t.total,
          ultimoPago: t.ultimoPago,
          deudasPendientes: deuda.get(d.numero)?.cantidad ?? 0,
          aFavor: r2(aFavor[d.numero] ?? 0),
        };
      }),
    };
  }

  /** Historial completo de pagos de un departamento. */
  async detalleDepartamento(id: bigint) {
    const departamento = this.departamentosActivos(id);
    // Saldo como lo muestra Estado de cuenta (negativo = a favor del departamento).
    // Arranca apenas se conoce el número, en paralelo con lo demás.
    const saldoCuenta = departamento.then(([dep]) =>
      dep
        ? this.expensas
            .estadoCuenta(dep.numero)
            .then((r): number | null => r.totales.saldo)
            .catch(() => null) // p. ej. número de departamento repetido
        : null,
    );
    const [[d], { pagos, ocupaciones }, { deuda, aFavor }, saldo] =
      await Promise.all([
        departamento,
        this.datos(),
        this.pendientes(),
        saldoCuenta,
      ]);
    if (!d) throw new NotFoundException('Departamento no encontrado');

    const suyas = ocupaciones.filter((o) => o.id_departamento === d.id);
    const suyos = pagos.filter((p) => p.idDepartamento === d.id);

    return {
      departamento: {
        id: d.id.toString(),
        codigo: codigoDepartamento(d),
        piso: d.piso,
        numero: d.numero,
        tipo:
          d.tipo_departamento_departamento_tipo_departamentoTotipo_departamento?.nombre?.trim() ??
          null,
        libre: d.libre,
      },
      estado: {
        saldo,
        deudasPendientes: deuda.get(d.numero)?.cantidad ?? 0,
        montoPendiente: deuda.get(d.numero)?.monto ?? 0,
        aFavor: r2(aFavor[d.numero] ?? 0),
      },
      ocupantes: suyas
        .sort(
          (a, b) =>
            Number(b.actual) - Number(a.actual) ||
            b.desde.localeCompare(a.desde),
        )
        .map((o) => ({
          id: o.id_usuario,
          nombre: o.nombre,
          rol: o.rol,
          desde: o.desde,
          hasta: o.hasta,
          actual: o.actual,
        })),
      totales: this.totales(suyos),
      pagos: suyos.map(({ idDepartamento: _d, idEnviadoPor: _i, ...p }) => ({
        ...p,
        // Quiénes ocupaban el departamento en la fecha del pago
        ocupantes: suyas
          .filter((o) => HistorialPagosService.cubre(o, p.fecha))
          .map((o) => o.nombre),
      })),
    };
  }
}
