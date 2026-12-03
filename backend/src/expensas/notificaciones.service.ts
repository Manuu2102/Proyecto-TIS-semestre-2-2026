import { ahora } from './reloj.js';
import { Injectable } from '@nestjs/common';
import { ExpensasService } from './expensas.service.js';
import { PeticionesService } from './peticiones.service.js';
import { nombrePeriodo } from './correos-peticion.js';
import { bs } from '../lib/formato.js';
import { normalizarRol } from '../lib/roles-sistema.js';

/**
 * Notificaciones de la campana. No hay tabla propia: se arman en el momento con lo que ya
 * está guardado (peticiones de pago y deudas). Lo "ya leído" lo recuerda el navegador por id,
 * por eso cada id es estable (mismo evento → mismo id).
 */
export type Notificacion = {
  id: string;
  tipo: 'comprobante' | 'deuda' | 'vencida' | 'aprobado' | 'rechazado';
  titulo: string;
  detalle: string;
  fecha: string; // ISO, para ordenar y mostrar
  href: string; // pantalla donde se atiende
};

// Las respuestas a comprobantes se avisan durante este tiempo
const DIAS_RESPUESTAS = 30;
const MAXIMO = 30;

const iso = (fecha: Date | string | null | undefined) => (fecha ? new Date(fecha).toISOString() : ahora().toISOString());

@Injectable()
export class NotificacionesService {
  constructor(
    private readonly expensas: ExpensasService,
    private readonly peticiones: PeticionesService,
  ) {}

  async deUsuario(usuario: { id: string; roles?: string[] }): Promise<Notificacion[]> {
    const roles = (usuario.roles ?? []).map(normalizarRol);
    const lista: Notificacion[] = [];

    if (roles.includes('ADMINISTRADOR')) lista.push(...(await this.paraAdmin()));
    if (roles.includes('COPROPIETARIO') || roles.includes('INQUILINO')) {
      lista.push(...(await this.paraResidente(usuario.id)));
    }

    return lista.sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, MAXIMO);
  }

  /** Admin: comprobantes de pago que esperan su revisión. */
  private async paraAdmin(): Promise<Notificacion[]> {
    const pendientes = await this.peticiones.listar({ estado: 'en_revision' });
    return pendientes.map((p) => ({
      id: `comprobante-${p.id}`,
      tipo: 'comprobante' as const,
      titulo: p.deuda ? 'Nueva petición de pago de expensa' : 'Nueva petición de pago anticipado',
      detalle: `${p.copropietario.nombre} · Dpto. ${p.departamento ?? '—'} · ${
        p.deuda ? `${nombrePeriodo(p.deuda.periodo)} · ` : ''
      }${bs(p.total)}`,
      fecha: iso(p.enviada),
      href: '/peticiones-pago',
    }));
  }

  /** Copropietario e inquilino: deudas de sus departamentos y respuestas a sus comprobantes. */
  private async paraResidente(idUsuario: string): Promise<Notificacion[]> {
    const [deudas, deExpensas, deAnticipos] = await Promise.all([
      this.expensas.deudasDeUsuario(idUsuario),
      this.peticiones.listarMias(idUsuario),
      this.peticiones.listarMisAnticipos(idUsuario),
    ]);
    const mias = [...deExpensas, ...deAnticipos];
    const lista: Notificacion[] = [];

    // Las que están en revisión no se avisan: el usuario ya envió el comprobante
    for (const d of deudas) {
      if (d.estado === 'en_revision') continue;
      const vencida = d.estado === 'vencida';
      const concepto = d.soloExtras ? 'Cobro adicional' : 'Expensa';
      lista.push({
        // La vencida lleva otro id: se vuelve a avisar aunque la nueva ya se haya leído
        id: `${vencida ? 'vencida' : 'deuda'}-${d.id}`,
        tipo: vencida ? 'vencida' : 'deuda',
        titulo: vencida ? `${concepto} vencida` : `Nueva deuda: ${concepto.toLowerCase()} de ${nombrePeriodo(d.periodo)}`,
        detalle: `Dpto. ${d.departamento} · ${nombrePeriodo(d.periodo)} · ${bs(d.total)}${d.mora > 0 ? ` (incluye mora ${bs(d.mora)})` : ''}`,
        fecha: iso(d.vence),
        href: '/mis-expensas',
      });
    }

    const desde = ahora().getTime() - DIAS_RESPUESTAS * 24 * 60 * 60 * 1000;
    for (const p of mias) {
      if (p.estado === 'en_revision' || !p.fecha_revision) continue;
      if (new Date(p.fecha_revision).getTime() < desde) continue;
      const aprobada = p.estado === 'aprobada';
      lista.push({
        id: `${aprobada ? 'aprobado' : 'rechazado'}-${p.id}`,
        tipo: aprobada ? 'aprobado' : 'rechazado',
        titulo: p.deuda
          ? aprobada ? 'Tu pago fue aprobado' : 'Tu comprobante fue rechazado'
          : aprobada ? 'Tu pago anticipado fue aprobado' : 'Tu pago anticipado fue rechazado',
        detalle: aprobada
          ? `Dpto. ${p.departamento ?? '—'} · ${p.deuda ? `${nombrePeriodo(p.deuda.periodo)} · ` : ''}${bs(p.total)}`
          : `${p.deuda ? nombrePeriodo(p.deuda.periodo) : 'Pago anticipado'} · Motivo: ${p.motivo_rechazo ?? 'sin motivo'}`,
        fecha: iso(p.fecha_revision),
        href: p.deuda ? '/mis-expensas' : '/mis-anticipos',
      });
    }

    return lista;
  }
}
