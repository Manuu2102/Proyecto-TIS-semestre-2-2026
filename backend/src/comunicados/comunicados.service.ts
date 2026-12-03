import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ActualizarComunicadoDto,
  CargoComunicado,
  CrearComunicadoDto,
  DestinatariosComunicadoDto,
  ModoDestinatarios,
} from './dto/crear-comunicado.dto.js';
import { registrarAuditoria } from '../lib/auditoria.js';
import { MailService } from '../mail/mail.service.js';
import { descifrar } from '../lib/cifrado.js';

// Roles que reciben comunicados por correo
const ID_ROL_COPROPIETARIO = BigInt(4);
const ID_ROL_INQUILINO = BigInt(5);

// Correos que se envían a la vez (para no saturar el proveedor)
const ENVIOS_EN_PARALELO = 5;

type Contacto = {
  id: string;
  nombre: string;
  rol: CargoComunicado;
  email: string;
};

type Destinatarios = { modo: ModoDestinatarios; cargos: CargoComunicado[]; personas: string[] };

type ResumenCorreos = { destinatarios: number; enviados: number; fallidos: number; sinCorreo: number };

// Lo que se lee de un comunicado para responder a la pantalla
const SELECT_COMUNICADO = {
  id: true,
  titulo: true,
  asunto: true,
  contenido: true,
  tipo: true,
  estado: true,
  estatus: true,
  fecha_publicacion: true,
  fecha_envio: true,
  destinatarios_modo: true,
  destinatarios_cargos: true,
  total_destinatarios: true,
  correos_enviados: true,
  correos_fallidos: true,
  sin_correo: true,
  comunicado_destinatario: { select: { id_usuario: true } },
} as const;

type ComunicadoLeido = {
  id: bigint;
  titulo: string;
  asunto: string | null;
  contenido: string;
  tipo: string;
  estado: string;
  estatus: boolean;
  fecha_publicacion: Date;
  fecha_envio: Date | null;
  destinatarios_modo: string;
  destinatarios_cargos: string[];
  total_destinatarios: number;
  correos_enviados: number;
  correos_fallidos: number;
  sin_correo: number;
  comunicado_destinatario: { id_usuario: string }[];
};

/** Respuesta para la pantalla de comunicados. */
function formatear(c: ComunicadoLeido) {
  return {
    id: c.id.toString(),
    titulo: c.titulo,
    asunto: c.asunto,
    contenido: c.contenido,
    tipo: c.tipo,
    estado: c.estado === 'borrador' ? 'borrador' : 'enviado',
    fecha_publicacion: c.fecha_publicacion,
    fecha_envio: c.fecha_envio,
    destinatarios: {
      modo: c.destinatarios_modo as ModoDestinatarios,
      cargos: c.destinatarios_cargos as CargoComunicado[],
      personas: c.comunicado_destinatario.map((d) => d.id_usuario),
    },
    correos: {
      destinatarios: c.total_destinatarios,
      enviados: c.correos_enviados,
      fallidos: c.correos_fallidos,
      sinCorreo: c.sin_correo,
    },
  };
}

/** Normaliza lo que llega de la pantalla: solo se guarda lo que corresponde al modo. */
function normalizarDestinatarios(d: DestinatariosComunicadoDto | undefined): Destinatarios {
  const modo = d?.modo ?? 'todos';
  return {
    modo,
    cargos: modo === 'cargo' ? [...new Set(d?.cargos ?? [])] : [],
    personas: modo === 'especificas' ? [...new Set(d?.personas ?? [])] : [],
  };
}

/** Descifra un dato; si está dañado devuelve vacío en vez de romper el listado. */
const descifrarSeguro = (valor: string | null) => {
  try {
    return descifrar(valor) ?? '';
  } catch {
    return '';
  }
};

const escaparHtml = (texto: string) =>
  texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Correo del comunicado: el mensaje se escapa y los saltos de línea se respetan. */
function correoComunicado(asunto: string, titulo: string, contenido: string) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#2E2927">
  <h2 style="color:#C83A3A;margin:0 0 16px">${escaparHtml(titulo)}</h2>
  <p style="font-size:14px;line-height:1.6;margin:0 0 24px">${escaparHtml(contenido).replace(/\r?\n/g, '<br>')}</p>
  <p style="font-size:12px;color:#8A817B;margin:0">Comunicado oficial de la administración del edificio.</p>
</div>`;
  const texto = `${titulo}\n\n${contenido}\n\nComunicado oficial de la administración del edificio.`;
  return { asunto, html, texto };
}

@Injectable()
export class ComunicadosService {
  private readonly logger = new Logger(ComunicadosService.name);

  constructor(
    private prisma: PrismaService,
    private mail: MailService,
  ) {}

  /** Copropietarios e inquilinos activos, con su correo descifrado. */
  async contactos(): Promise<Contacto[]> {
    const usuarios = await this.prisma.usuario.findMany({
      where: {
        estatus: true,
        rol_usuario: { some: { id_rol: { in: [ID_ROL_COPROPIETARIO, ID_ROL_INQUILINO] } } },
      },
      select: {
        id: true,
        nombres: true,
        apellido_paterno: true,
        apellido_materno: true,
        email: true,
        rol_usuario: { select: { id_rol: true } },
      },
      orderBy: [{ nombres: 'asc' }, { apellido_paterno: 'asc' }],
    });

    return usuarios.map((u) => ({
      id: u.id,
      nombre: [u.nombres, u.apellido_paterno, u.apellido_materno].filter(Boolean).join(' '),
      rol: u.rol_usuario.some((r) => r.id_rol === ID_ROL_COPROPIETARIO) ? 'Copropietario' : 'Inquilino',
      email: descifrarSeguro(u.email),
    }));
  }

  /** Contactos a los que va el correo según lo elegido en la pantalla. */
  private async resolverDestinatarios(d: Destinatarios) {
    const todos = await this.contactos();
    if (d.modo === 'todos') return todos;
    if (d.modo === 'cargo') return todos.filter((c) => d.cargos.includes(c.rol));
    const elegidos = new Set(d.personas);
    return todos.filter((c) => elegidos.has(c.id));
  }

  /** Antes de enviar: mensaje y destinatarios completos. */
  private validarEnvio(contenido: string, d: Destinatarios) {
    if (!contenido.trim()) throw new BadRequestException('Escribe el mensaje del comunicado.');
    if (d.modo === 'cargo' && d.cargos.length === 0) throw new BadRequestException('Elige al menos un cargo.');
    if (d.modo === 'especificas' && d.personas.length === 0) {
      throw new BadRequestException('Elige al menos una persona.');
    }
  }

  /** Envía el comunicado por correo. Nunca lanza: un correo que falla solo se cuenta. */
  private async enviarCorreos(
    datos: { titulo: string; asunto: string | null; contenido: string },
    d: Destinatarios,
  ): Promise<ResumenCorreos> {
    const destinatarios = await this.resolverDestinatarios(d);
    const conCorreo = destinatarios.filter((c) => c.email.includes('@'));
    const correo = correoComunicado(datos.asunto?.trim() || datos.titulo, datos.titulo, datos.contenido);

    let enviados = 0;
    for (let i = 0; i < conCorreo.length; i += ENVIOS_EN_PARALELO) {
      const lote = conCorreo.slice(i, i + ENVIOS_EN_PARALELO);
      const resultados = await Promise.all(lote.map((c) => this.mail.enviar(c.email, correo)));
      enviados += resultados.filter(Boolean).length;
    }

    const resumen = {
      destinatarios: destinatarios.length,
      enviados,
      fallidos: conCorreo.length - enviados,
      sinCorreo: destinatarios.length - conCorreo.length,
    };
    this.logger.log(`Comunicado "${datos.titulo}" por correo: ${JSON.stringify(resumen)}`);
    return resumen;
  }

  /**
   * Envía un comunicado ya guardado y deja registrado el resultado: queda como "enviado"
   * con la fecha y los conteos de correos. Si nadie lo recibiría, no se envía.
   */
  private async enviarGuardado(id: bigint, adminId: string) {
    const c = await this.prisma.comunicado.findUniqueOrThrow({ where: { id }, select: SELECT_COMUNICADO });
    const d = formatear(c).destinatarios;
    this.validarEnvio(c.contenido, d);

    const alcance = await this.resolverDestinatarios(d);
    if (alcance.length === 0) {
      throw new BadRequestException('Nadie recibiría el comunicado: revisa los destinatarios.');
    }

    // El correo va después de guardar: si falla, el comunicado igual queda registrado
    const correos = await this.enviarCorreos(c, d);

    return this.prisma.$transaction(async (tx) => {
      const enviado = await tx.comunicado.update({
        where: { id },
        data: {
          estado: 'enviado',
          fecha_envio: new Date(),
          total_destinatarios: correos.destinatarios,
          correos_enviados: correos.enviados,
          correos_fallidos: correos.fallidos,
          sin_correo: correos.sinCorreo,
        },
        select: SELECT_COMUNICADO,
      });
      await registrarAuditoria(tx, {
        tabla: 'comunicado',
        registroId: enviado.id,
        accion: 'ACTUALIZAR',
        usuarioId: adminId,
        antes: c,
        despues: enviado,
      });
      return { comunicado: formatear(enviado), correos };
    });
  }

  /** Guarda un comunicado como borrador; con enviar: true además lo envía por correo. */
  async crear(data: CrearComunicadoDto, adminId: string) {
    const d = normalizarDestinatarios(data.destinatarios);
    const contenido = data.contenido ?? '';
    if (data.enviar) this.validarEnvio(contenido, d);

    const comunicado = await this.prisma.$transaction(async (tx) => {
      const creado = await tx.comunicado.create({
        data: {
          titulo: data.titulo.trim(),
          contenido,
          asunto: data.asunto?.trim() || null,
          tipo: 'Correo', // Los comunicados solo se envían por correo
          estado: 'borrador',
          id_usuario: adminId,
          destinatarios_modo: d.modo,
          destinatarios_cargos: d.cargos,
          comunicado_destinatario: d.personas.length
            ? { createMany: { data: d.personas.map((id_usuario) => ({ id_usuario })) } }
            : undefined,
        },
        select: SELECT_COMUNICADO,
      });

      await registrarAuditoria(tx, {
        tabla: 'comunicado',
        registroId: creado.id,
        accion: 'CREAR',
        usuarioId: adminId,
        despues: creado,
      });
      return creado;
    });

    if (!data.enviar) return { comunicado: formatear(comunicado), correos: null };
    return this.enviarGuardado(comunicado.id, adminId);
  }

  async listar(adminId: string) {
    return this.prisma.$transaction(async (tx) => {
      const comunicados = await tx.comunicado.findMany({
        where: { estatus: true },
        select: SELECT_COMUNICADO,
        orderBy: { fecha_publicacion: 'desc' },
      });

      // Registramos la consulta en auditoría (Cumple SAE-389)
      await registrarAuditoria(tx, {
        tabla: 'comunicado',
        registroId: '0', // No es un registro específico, es una consulta general
        accion: 'ACTUALIZAR', // Usamos ACTUALIZAR porque el tipo 'CONSULTAR' no existe en tu función
        usuarioId: adminId,
        despues: { mensaje: 'El administrador consultó el historial de comunicados' },
      });

      return comunicados.map(formatear);
    });
  }

  /**
   * Un borrador se puede cambiar por completo y enviarse (enviar: true). De uno ya enviado
   * solo se corrige el texto guardado: el correo no se vuelve a mandar y los destinatarios
   * no cambian.
   */
  async actualizar(id: bigint, data: ActualizarComunicadoDto, adminId: string) {
    const actual = await this.prisma.comunicado.findUnique({ where: { id }, select: SELECT_COMUNICADO });
    if (!actual || !actual.estatus) throw new NotFoundException('Comunicado no encontrado');

    const esBorrador = actual.estado === 'borrador';
    if (!esBorrador && data.enviar) throw new ConflictException('Este comunicado ya fue enviado.');

    const d = data.destinatarios ? normalizarDestinatarios(data.destinatarios) : null;

    const actualizado = await this.prisma.$transaction(async (tx) => {
      const nuevo = await tx.comunicado.update({
        where: { id },
        data: {
          ...(data.titulo !== undefined && { titulo: data.titulo.trim() }),
          ...(data.contenido !== undefined && { contenido: data.contenido }),
          ...(data.asunto !== undefined && { asunto: data.asunto.trim() || null }),
          // Solo un borrador cambia de destinatarios
          ...(esBorrador &&
            d && {
              destinatarios_modo: d.modo,
              destinatarios_cargos: d.cargos,
              comunicado_destinatario: {
                deleteMany: {},
                ...(d.personas.length > 0 && {
                  createMany: { data: d.personas.map((id_usuario) => ({ id_usuario })) },
                }),
              },
            }),
        },
        select: SELECT_COMUNICADO,
      });

      await registrarAuditoria(tx, {
        tabla: 'comunicado',
        registroId: nuevo.id,
        accion: 'ACTUALIZAR',
        usuarioId: adminId,
        antes: actual,
        despues: nuevo,
      });
      return nuevo;
    });

    if (!data.enviar) return { comunicado: formatear(actualizado), correos: null };
    return this.enviarGuardado(id, adminId);
  }

  async eliminar(id: bigint, adminId: string) {
    return this.prisma.$transaction(async (tx) => {
      const comunicado = await tx.comunicado.findUnique({ where: { id } });
      if (!comunicado) throw new NotFoundException('Comunicado no encontrado');

      const eliminado = await tx.comunicado.update({
        where: { id },
        data: { estatus: false },
      });

      await registrarAuditoria(tx, {
        tabla: 'comunicado',
        registroId: eliminado.id,
        accion: 'DESACTIVAR',
        usuarioId: adminId,
        antes: comunicado,
        despues: eliminado,
      });

      return eliminado;
    });
  }
}
