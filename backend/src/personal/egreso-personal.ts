import { Prisma } from '../generated/prisma/client.js';
import type { CajaService } from '../caja/caja.service.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { aFecha } from '../lib/formato.js';
import { conContexto, registrarFlujoEnTx, type DatosRegistro } from '../lib/flujo-fondos.js';

/**
 * Todo dinero que se paga a un empleado (sueldo o anticipo) queda como un gasto con su
 * movimiento de caja (SALIDA), en la misma transacción que el pago: se ve en Ingresos y
 * egresos y en Caja. Si la caja no está abierta o no alcanza el saldo, el pago no se registra.
 */
export async function registrarPagoPersonalComoGasto(
  tx: Prisma.TransactionClient,
  caja: CajaService,
  d: { fecha: string; monto: number; metodo: string; descripcion: string; idUsuario: string },
) {
  if (d.monto <= 0) return; // un sueldo cubierto entero por anticipos no mueve dinero

  const datos: DatosRegistro = {
    fecha: d.fecha,
    monto: new Prisma.Decimal(d.monto.toFixed(2)),
    descripcion: d.descripcion.slice(0, 255),
    proveedor: null,
    // Los pagos a empleados son 'Efectivo' o 'Transferencia'
    metodo: d.metodo.toLowerCase().startsWith('transf') ? 'transferencia' : 'efectivo',
  };
  const gasto = await tx.gasto.create({
    data: {
      fecha: aFecha(datos.fecha),
      monto: datos.monto,
      descripcion: datos.descripcion,
      metodo: datos.metodo,
      id_usuario: d.idUsuario,
    },
  });
  try {
    await registrarFlujoEnTx(tx, caja, { tipo: 'gasto', id: gasto.id, datos, idUsuario: d.idUsuario });
  } catch (e) {
    conContexto(e, 'El pago no pudo registrarse en caja');
  }
  await registrarAuditoria(tx, {
    tabla: 'gasto',
    registroId: gasto.id,
    accion: 'CREAR',
    despues: gasto,
    usuarioId: d.idUsuario,
  });
}

export const nombreEmpleado = (e: { nombre: string; apellido_paterno: string | null }) =>
  `${e.nombre} ${e.apellido_paterno ?? ''}`.trim();
