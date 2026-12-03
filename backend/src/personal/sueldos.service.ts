import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { ahora as relojAhora } from '../expensas/reloj.js';
import { CajaService } from '../caja/caja.service.js';
import { nombreEmpleado, registrarPagoPersonalComoGasto } from './egreso-personal.js';

export const METODOS_PAGO = ['Efectivo', 'Transferencia'];
export const TIPOS_COMPROBANTE = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
export const COMPROBANTE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export const ESTADO_PENDIENTE = 'Pendiente';
export const ESTADO_PAGADO = 'Pagado';
export const ESTADO_POR_DESCONTAR = 'Por descontar';
export const ESTADO_DESCONTADO = 'Descontado';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Hoy en La Paz según el reloj de expensas: la hora real, o la simulada si
 * RELOJ_SIMULADO está activo (se ajusta desde Ajustes), igual que en expensas.
 */
export const hoyLaPaz = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(relojAhora());

/** "2026-11-30" → Date del primer día del mes (columna periodo, @db.Date) */
const periodoDe = (dia: string) => new Date(`${dia.slice(0, 7)}-01`);
const textoPeriodo = (p: Date) => `${MESES[p.getUTCMonth()]} ${p.getUTCFullYear()}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Valida método y comprobante de un pago (sueldo o anticipo). */
export function validarMetodoYComprobante(metodo: string | undefined, archivo: Express.Multer.File | undefined) {
  if (!METODOS_PAGO.includes(metodo ?? '')) {
    throw new BadRequestException('El método de pago debe ser Efectivo o Transferencia.');
  }
  if (!archivo) throw new BadRequestException('El comprobante de pago es obligatorio.');
  if (!TIPOS_COMPROBANTE.includes(archivo.mimetype)) {
    throw new BadRequestException('Formato no permitido. Solo PDF, JPG, JPEG, PNG.');
  }
  if (archivo.size > COMPROBANTE_MAX_BYTES) {
    throw new BadRequestException('El comprobante supera los 5 MB.');
  }
  return archivo;
}

/**
 * Sueldos de los empleados, como las expensas: se generan a mano cada mes (solo el mes
 * actual) y quedan "Pendiente"; al pagarlos el monto es fijo: el salario menos los
 * anticipos "Por descontar", que pasan a "Descontado" enlazados al sueldo (id_sueldo).
 *
 * Un sueldo es una fila de pago_personal con tipo Sueldo. Pendiente: monto = salario
 * (bruto). Pagado: monto = neto que se pagó; el bruto es neto + sus anticipos.
 *
 * id_sueldo no está en schema.prisma: se lee y escribe con SQL directo.
 */
@Injectable()
export class SueldosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly caja: CajaService,
  ) {}

  private async tipoId(nombre: 'Sueldo' | 'Anticipo') {
    const tipo = await this.prisma.tipo_pago.upsert({ where: { nombre }, update: {}, create: { nombre } });
    return tipo.id;
  }

  /** Anticipos por descontar de los empleados (aún sin sueldo que los descuente). */
  private async anticiposPorDescontar(idsPersonal?: bigint[]) {
    const idAnticipo = await this.tipoId('Anticipo');
    return this.prisma.pago_personal.findMany({
      where: {
        id_tipo_pago: idAnticipo,
        estado: ESTADO_POR_DESCONTAR,
        ...(idsPersonal && { id_personal: { in: idsPersonal } }),
      },
      select: { id: true, id_personal: true, monto: true, fecha: true },
      orderBy: [{ fecha: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * Estado de los sueldos: día y mes del reloj, si el mes ya está generado y los sueldos
   * pendientes con lo que se descontará de cada uno.
   */
  async estado() {
    const hoy = hoyLaPaz();
    const periodo = periodoDe(hoy);
    const idSueldo = await this.tipoId('Sueldo');

    const activos = await this.prisma.personal.findMany({
      where: { estatus: true },
      select: { id: true },
    });
    const generados = await this.prisma.pago_personal.findMany({
      where: { id_tipo_pago: idSueldo, periodo },
      select: { id_personal: true },
    });
    const conSueldo = new Set(generados.map((g) => g.id_personal));
    const faltantes = activos.filter((a) => !conSueldo.has(a.id)).length;

    const pendientes = await this.prisma.pago_personal.findMany({
      where: { id_tipo_pago: idSueldo, estado: ESTADO_PENDIENTE },
      select: {
        id: true,
        id_personal: true,
        periodo: true,
        monto: true,
        created_at: true,
        personal: { select: { nombre: true, apellido_paterno: true, apellido_materno: true, cargo: true } },
      },
      orderBy: [{ periodo: 'asc' }, { id: 'asc' }],
    });
    const anticipos = await this.anticiposPorDescontar([...new Set(pendientes.map((p) => p.id_personal))]);

    // Los anticipos se descuentan del sueldo pendiente más antiguo de cada empleado
    const primeroDe = new Map<bigint, bigint>();
    for (const p of pendientes) if (!primeroDe.has(p.id_personal)) primeroDe.set(p.id_personal, p.id);

    return {
      hoy,
      periodo: hoy.slice(0, 7),
      mes: textoPeriodo(periodo),
      empleadosActivos: activos.length,
      faltantes,
      generado: faltantes === 0,
      pendientes: pendientes.map((p) => {
        const esPrimero = primeroDe.get(p.id_personal) === p.id;
        const suyos = esPrimero ? anticipos.filter((a) => a.id_personal === p.id_personal) : [];
        const bruto = p.monto.toNumber();
        const descuento = r2(suyos.reduce((s, a) => s + a.monto.toNumber(), 0));
        const u = p.personal;
        return {
          id: p.id.toString(),
          idPersonal: p.id_personal.toString(),
          empleado: [u.nombre, u.apellido_paterno, u.apellido_materno].filter(Boolean).join(' '),
          cargo: u.cargo,
          periodo: p.periodo ? p.periodo.toISOString().slice(0, 7) : '',
          generado: p.created_at.toISOString(),
          bruto,
          anticipos: suyos.map((a) => ({
            id: a.id.toString(),
            monto: a.monto.toNumber(),
            fecha: a.fecha.toISOString().slice(0, 10),
          })),
          descuento,
          neto: r2(Math.max(bruto - descuento, 0)),
          // Se pagan en orden: primero el más antiguo de cada empleado
          puedePagar: esPrimero,
        };
      }),
    };
  }

  /** Genera los sueldos del mes actual (del reloj) para los empleados activos que no lo tengan. */
  async generar(idUsuario: string) {
    const hoy = hoyLaPaz();
    const periodo = periodoDe(hoy);
    const idSueldo = await this.tipoId('Sueldo');

    const activos = await this.prisma.personal.findMany({
      where: { estatus: true },
      select: { id: true, salario: true },
    });
    const yaTienen = await this.prisma.pago_personal.findMany({
      where: { id_tipo_pago: idSueldo, periodo },
      select: { id_personal: true },
    });
    const conSueldo = new Set(yaTienen.map((y) => y.id_personal));
    const faltan = activos.filter((a) => !conSueldo.has(a.id));
    if (faltan.length === 0) {
      throw new BadRequestException(`Los sueldos de ${textoPeriodo(periodo)} ya están generados.`);
    }

    try {
      const creados = await this.prisma.$transaction(async (tx) => {
        let n = 0;
        for (const e of faltan) {
          const sueldo = await tx.pago_personal.create({
            data: {
              id_personal: e.id,
              id_tipo_pago: idSueldo,
              // Salario de hoy: si después cambia, el sueldo ya generado no cambia
              monto: e.salario,
              periodo,
              // Hasta pagarlo, fecha = día en que se generó; al pagar pasa a ser la fecha de pago
              fecha: new Date(hoy),
              estado: ESTADO_PENDIENTE,
            },
            omit: { comprobante_contenido: true },
          });
          await registrarAuditoria(tx, {
            tabla: 'pago_personal',
            registroId: sueldo.id,
            accion: 'CREAR',
            despues: sueldo,
            usuarioId: idUsuario,
          });
          n++;
        }
        return n;
      });
      return { periodo: hoy.slice(0, 7), mes: textoPeriodo(periodo), creados };
    } catch (e) {
      // uq_sueldo_empleado_mes: alguien lo generó al mismo tiempo
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('Algún sueldo de este mes ya estaba generado. Vuelve a intentarlo.');
      }
      throw e;
    }
  }

  /**
   * Paga un sueldo pendiente. El monto no se elige: salario − anticipos por descontar.
   * Solo se elige el método y se adjunta el comprobante; la fecha es la de hoy.
   */
  async pagar(id: bigint, metodo: string | undefined, archivo: Express.Multer.File | undefined, idUsuario: string) {
    const comprobante = validarMetodoYComprobante(metodo, archivo);
    const idSueldo = await this.tipoId('Sueldo');

    const sueldo = await this.prisma.pago_personal.findUnique({
      where: { id },
      select: { id: true, id_personal: true, id_tipo_pago: true, estado: true, monto: true, periodo: true },
    });
    if (!sueldo || sueldo.id_tipo_pago !== idSueldo) throw new NotFoundException('Sueldo no encontrado');
    if (sueldo.estado !== ESTADO_PENDIENTE) throw new BadRequestException('Este sueldo ya fue pagado.');

    const anterior = await this.prisma.pago_personal.findFirst({
      where: {
        id_personal: sueldo.id_personal,
        id_tipo_pago: idSueldo,
        estado: ESTADO_PENDIENTE,
        OR: [{ periodo: { lt: sueldo.periodo ?? undefined } }, { periodo: sueldo.periodo, id: { lt: sueldo.id } }],
      },
      select: { periodo: true },
    });
    if (anterior?.periodo) {
      throw new BadRequestException(`Primero paga el sueldo de ${textoPeriodo(anterior.periodo)}: se pagan en orden.`);
    }

    const hoy = hoyLaPaz();
    const anticipos = await this.anticiposPorDescontar([sueldo.id_personal]);
    const bruto = sueldo.monto.toNumber();
    const descuento = r2(anticipos.reduce((s, a) => s + a.monto.toNumber(), 0));
    const neto = r2(Math.max(bruto - descuento, 0));

    return this.prisma.$transaction(async (tx) => {
      // El filtro por estado evita pagar dos veces si llegan dos pedidos a la vez
      const { count } = await tx.pago_personal.updateMany({
        where: { id: sueldo.id, estado: ESTADO_PENDIENTE },
        data: {
          estado: ESTADO_PAGADO,
          monto: neto,
          fecha: new Date(hoy),
          metodo: metodo!,
          comprobante_nombre: comprobante.originalname,
          comprobante_contenido: Buffer.from(comprobante.buffer),
          comprobante_mime: comprobante.mimetype,
          comprobante_peso: BigInt(comprobante.size),
        },
      });
      if (count === 0) throw new ConflictException('Este sueldo ya fue pagado.');

      if (anticipos.length > 0) {
        const ids = anticipos.map((a) => a.id);
        await tx.pago_personal.updateMany({
          where: { id: { in: ids }, estado: ESTADO_POR_DESCONTAR },
          data: { estado: ESTADO_DESCONTADO },
        });
        // Qué sueldo descontó cada anticipo
        await tx.$executeRaw`UPDATE public.pago_personal SET id_sueldo = ${sueldo.id} WHERE id IN (${Prisma.join(ids)})`;
      }

      const pagado = await tx.pago_personal.findUniqueOrThrow({
        where: { id: sueldo.id },
        omit: { comprobante_contenido: true },
        include: { tipo_pago: { select: { nombre: true } } },
      });

      // Lo que se paga (el neto) sale de caja y queda como egreso
      const empleado = await tx.personal.findUniqueOrThrow({
        where: { id: sueldo.id_personal },
        select: { nombre: true, apellido_paterno: true },
      });
      await registrarPagoPersonalComoGasto(tx, this.caja, {
        fecha: hoy,
        monto: neto,
        metodo: metodo!,
        descripcion: `Sueldo${sueldo.periodo ? ` de ${textoPeriodo(sueldo.periodo)}` : ''} - ${nombreEmpleado(empleado)}`,
        idUsuario,
      });
      await registrarAuditoria(tx, {
        tabla: 'pago_personal',
        registroId: sueldo.id,
        accion: 'ACTUALIZAR',
        antes: { estado: ESTADO_PENDIENTE, monto: bruto },
        despues: { ...pagado, bruto, descuento, anticipos: anticipos.map((a) => a.id) },
        usuarioId: idUsuario,
      });

      return { ...pagado, bruto, descuento, neto, tiene_comprobante: true };
    }, { maxWait: 15000, timeout: 30000 });
  }
}
