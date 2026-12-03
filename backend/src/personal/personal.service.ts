import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CrearPersonalDto } from './dto/crear-personal.dto.js';
import { RegistrarPagoDto } from './dto/registrar-pago.dto.js';
import { ConsultarPagosDto } from './dto/consultar-pagos.dto.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { Prisma } from '../generated/prisma/client.js';
import { ESTADO_POR_DESCONTAR, hoyLaPaz, validarMetodoYComprobante } from './sueldos.service.js';
import { CajaService } from '../caja/caja.service.js';
import { nombreEmpleado, registrarPagoPersonalComoGasto } from './egreso-personal.js';

@Injectable()
export class PersonalService {
  constructor(
    private prisma: PrismaService,
    private readonly caja: CajaService,
  ) {}

  async listar() {
    return this.prisma.personal.findMany({
      include: {
        historial_personal: {
          orderBy: { fecha_inicio: 'desc' },
        },
      },
      orderBy: { id: 'desc' },
    });
  }

  async crear(data: CrearPersonalDto) {
    const existe = await this.prisma.personal.findUnique({ 
      where: { ci: BigInt(data.ci) } 
    });
    if (existe) throw new BadRequestException('El CI ya está registrado');

    return this.prisma.personal.create({
      data: {
        nombre: data.nombre,
        apellido_paterno: data.apellido_paterno,
        apellido_materno: data.apellido_materno ?? null,
        cargo: data.cargo, 
        ci: BigInt(data.ci),
        telefono: data.telefono,
        email: data.email,
        salario: data.sueldo, // Traducción de sueldo a salario
        fecha_inicio: new Date(data.fecha_inicio),
        fecha_nacimiento: new Date(data.fecha_nacimiento),
        sexo: data.sexo,
        estatus: true,
      },
    });
  }

  // 🚨 NUEVA FUNCIÓN: Actualizar empleado
  async actualizar(id: bigint, data: any) {
    const empleado = await this.prisma.personal.findUnique({ where: { id } });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    return this.prisma.personal.update({
      where: { id },
      data: {
        nombre: data.nombre,
        apellido_paterno: data.apellido_paterno,
        apellido_materno: data.apellido_materno ?? null,
        cargo: data.cargo,
        telefono: data.telefono,
        email: data.email,
        salario: data.sueldo, // Traducción de sueldo a salario
      },
    });
  }

  // =====================================================================
  // PAGOS (sueldos y anticipos)
  // =====================================================================

  async listarPagos(filtros: ConsultarPagosDto) {
    const pagos = await this.prisma.pago_personal.findMany({
      where: {
        ...(filtros.id_personal && { id_personal: BigInt(filtros.id_personal) }),
        ...(filtros.tipo && { tipo_pago: { nombre: filtros.tipo } }),
        ...((filtros.desde || filtros.hasta) && {
          fecha: {
            ...(filtros.desde && { gte: new Date(filtros.desde) }),
            ...(filtros.hasta && { lte: new Date(filtros.hasta) }),
          },
        }),
      },
      // El contenido del comprobante no se devuelve en el listado
      omit: { comprobante_contenido: true },
      include: {
        tipo_pago: { select: { nombre: true } },
        personal: { select: { nombre: true, apellido_paterno: true, cargo: true } },
      },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
    });

    // Anticipos descontados en cada sueldo (id_sueldo no está en schema.prisma)
    const enlaces = await this.prisma.$queryRaw<{ id: bigint; id_sueldo: bigint; monto: Prisma.Decimal }[]>`
      SELECT id, id_sueldo, monto FROM public.pago_personal WHERE id_sueldo IS NOT NULL`;
    const descuentoDe = new Map<bigint, number>();
    const sueldoDe = new Map<bigint, bigint>();
    for (const e of enlaces) {
      descuentoDe.set(e.id_sueldo, (descuentoDe.get(e.id_sueldo) ?? 0) + Number(e.monto));
      sueldoDe.set(e.id, e.id_sueldo);
    }

    return pagos.map((p) => {
      const descuento = Math.round((descuentoDe.get(p.id) ?? 0) * 100) / 100;
      return {
        ...p,
        tiene_comprobante: p.comprobante_nombre !== null,
        // Sueldo pagado: monto = neto; bruto = neto + anticipos descontados
        descuento,
        bruto: Math.round((Number(p.monto) + descuento) * 100) / 100,
        // Anticipo: sueldo en el que se descontó
        id_sueldo: sueldoDe.get(p.id)?.toString() ?? null,
      };
    });
  }

  /**
   * Registra un pago anticipado. Los sueldos ya no se registran aquí: se generan cada mes
   * y se pagan desde /personal/sueldos (SueldosService).
   * La suma de anticipos por descontar no puede pasar el 50% del salario; se descuentan
   * del siguiente sueldo pendiente del empleado.
   */
  async registrarPago(
    dto: RegistrarPagoDto,
    archivo: Express.Multer.File | undefined,
    idUsuario: string,
  ) {
    // ---- Validación de campos ----
    const idPersonal = Number(dto.id_personal);
    if (!Number.isInteger(idPersonal) || idPersonal <= 0) {
      throw new BadRequestException('Selecciona al empleado.');
    }

    const tipoTexto = dto.tipo_pago === 'Pago' ? 'Sueldo' : dto.tipo_pago;
    if (tipoTexto === 'Sueldo') {
      throw new BadRequestException(
        'Los sueldos se generan cada mes y se pagan desde la lista de sueldos pendientes.',
      );
    }
    if (tipoTexto !== 'Anticipo') {
      throw new BadRequestException('El tipo de pago debe ser Anticipo.');
    }

    const monto = Math.round(Number(dto.monto) * 100) / 100;
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new BadRequestException('El monto debe ser mayor a 0.');
    }

    // La fecha no se elige: hoy según el reloj (dto.fecha se ignora)
    const hoy = hoyLaPaz();
    const fecha = new Date(hoy);
    const periodo = new Date(`${hoy.slice(0, 7)}-01`);

    const comprobante = validarMetodoYComprobante(dto.metodo, archivo);

    // ---- Reglas de negocio ----
    const empleado = await this.prisma.personal.findUnique({ where: { id: BigInt(idPersonal) } });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');
    if (!empleado.estatus) throw new BadRequestException('El empleado está inactivo.');

    const tipo = await this.prisma.tipo_pago.upsert({
      where: { nombre: 'Anticipo' },
      update: {},
      create: { nombre: 'Anticipo' },
    });

    return this.prisma.$transaction(async (tx) => {
      // Todos los anticipos aún no descontados cuentan para el tope
      const pendientes = await tx.pago_personal.aggregate({
        _sum: { monto: true },
        where: { id_personal: empleado.id, id_tipo_pago: tipo.id, estado: ESTADO_POR_DESCONTAR },
      });
      const yaAnticipado = Number(pendientes._sum.monto ?? 0);
      const limite = Math.round(Number(empleado.salario) * 0.5 * 100) / 100;
      if (yaAnticipado + monto > limite) {
        const disponible = Math.max(0, limite - yaAnticipado).toFixed(2);
        throw new BadRequestException(
          `Los anticipos por descontar no pueden superar el 50% del salario (Bs ${limite.toFixed(2)}). Disponible: Bs ${disponible}.`,
        );
      }

      const nuevo = await tx.pago_personal.create({
        data: {
          id_personal: empleado.id,
          id_tipo_pago: tipo.id,
          monto,
          fecha,
          periodo,
          metodo: dto.metodo!,
          referencia: dto.referencia?.trim() || null,
          estado: ESTADO_POR_DESCONTAR,
          comprobante_nombre: comprobante.originalname,
          comprobante_contenido: Buffer.from(comprobante.buffer),
          comprobante_mime: comprobante.mimetype,
          comprobante_peso: BigInt(comprobante.size),
        },
        omit: { comprobante_contenido: true },
        include: { tipo_pago: { select: { nombre: true } } },
      });

      await registrarAuditoria(tx, {
        tabla: 'pago_personal',
        registroId: nuevo.id,
        accion: 'CREAR',
        despues: nuevo,
        usuarioId: idUsuario,
      });

      // El anticipo sale de caja y queda como egreso
      await registrarPagoPersonalComoGasto(tx, this.caja, {
        fecha: hoy,
        monto,
        metodo: dto.metodo!,
        descripcion: `Anticipo de sueldo - ${nombreEmpleado(empleado)}`,
        idUsuario,
      });

      return { ...nuevo, tiene_comprobante: true, descuento: 0, bruto: monto, id_sueldo: null };
    }, { maxWait: 15000, timeout: 30000 });
  }

  async obtenerComprobante(id: bigint) {
    const pago = await this.prisma.pago_personal.findUnique({
      where: { id },
      select: { comprobante_nombre: true, comprobante_contenido: true, comprobante_mime: true },
    });
    if (!pago) throw new NotFoundException('Pago no encontrado');
    if (!pago.comprobante_contenido) throw new NotFoundException('Este pago no tiene comprobante');
    return {
      nombre: pago.comprobante_nombre ?? 'comprobante',
      tipo: pago.comprobante_mime ?? 'application/octet-stream',
      contenido: Buffer.from(pago.comprobante_contenido),
    };
  }

  async registrarHistorial(idPersonal: bigint, data: { fecha_inicio: string, fecha_fin?: string }) {
    const empleado = await this.prisma.personal.findUnique({
      where: { id: idPersonal },
    });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    return this.prisma.historial_personal.create({
      data: {
        id_personal: idPersonal,
        fecha_inicio: new Date(data.fecha_inicio),
        fecha_fin: data.fecha_fin ? new Date(data.fecha_fin) : null,
      },
    });
  }
}