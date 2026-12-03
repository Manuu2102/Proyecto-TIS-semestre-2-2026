import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export const TAMANO_MAXIMO_FOTO_DEPTO = 5 * 1024 * 1024;
export const MAXIMO_FOTOS_DEPTO = 10;
const TIPOS_IMAGEN = ['image/png', 'image/jpeg', 'image/webp'];

type Sesion = { id: string; roles?: string[] };

const esAdmin = (sesion: Sesion) =>
  (sesion.roles ?? []).some((r) => r.toUpperCase() === 'ADMINISTRADOR');
const esCopropietario = (sesion: Sesion) =>
  (sesion.roles ?? []).some((r) => r.toUpperCase() === 'COPROPIETARIO');

/**
 * Fotos de un departamento (tabla departamento_foto).
 * - El copropietario que lo ocupa sube y quita fotos.
 * - El inquilino que lo ocupa solo las ve.
 * - El administrador las ve todas.
 */
@Injectable()
export class FotosDepartamentoService {
  constructor(private prisma: PrismaService) {}

  /** ¿El usuario ocupa (activo) este departamento? */
  private async ocupa(idUsuario: string, idDepartamento: bigint) {
    const ocupacion = await this.prisma.departamento_usuario.findFirst({
      where: { id_usuario: idUsuario, id_departamento: idDepartamento, estatus: true },
      select: { id: true },
    });
    return !!ocupacion;
  }

  private async exigirVer(sesion: Sesion, idDepartamento: bigint) {
    if (esAdmin(sesion)) return;
    if (!(await this.ocupa(sesion.id, idDepartamento))) {
      throw new ForbiddenException('No ocupas este departamento');
    }
  }

  private async exigirEditar(sesion: Sesion, idDepartamento: bigint) {
    if (!esCopropietario(sesion) || !(await this.ocupa(sesion.id, idDepartamento))) {
      throw new ForbiddenException('Solo el copropietario del departamento puede cambiar sus fotos');
    }
  }

  /** Lista de fotos activas, sin el contenido (la imagen se pide aparte). */
  async listar(idDepartamento: bigint, sesion: Sesion) {
    await this.exigirVer(sesion, idDepartamento);
    const fotos = await this.prisma.departamento_foto.findMany({
      where: { id_departamento: idDepartamento, estatus: true },
      orderBy: { fecha_subida: 'asc' },
      select: { id: true, mime_type: true, peso_bytes: true, fecha_subida: true },
    });
    return fotos.map((f) => ({
      id: f.id.toString(),
      mime_type: f.mime_type,
      peso_bytes: Number(f.peso_bytes),
      fecha_subida: f.fecha_subida,
    }));
  }

  /** Contenido de una foto, para mostrarla. */
  async obtener(idFoto: bigint, sesion: Sesion) {
    const foto = await this.prisma.departamento_foto.findFirst({
      where: { id: idFoto, estatus: true },
      select: { id_departamento: true, contenido: true, mime_type: true },
    });
    if (!foto) throw new NotFoundException('Foto no encontrada');
    await this.exigirVer(sesion, foto.id_departamento);
    return { contenido: Buffer.from(foto.contenido), tipo: foto.mime_type };
  }

  async subir(idDepartamento: bigint, archivo: Express.Multer.File | undefined, sesion: Sesion) {
    if (!archivo) throw new BadRequestException('Falta la imagen (campo "foto")');
    if (!TIPOS_IMAGEN.includes(archivo.mimetype)) {
      throw new BadRequestException('La imagen debe ser PNG, JPG o WEBP');
    }
    if (archivo.size > TAMANO_MAXIMO_FOTO_DEPTO) {
      throw new BadRequestException('La imagen supera los 5 MB');
    }
    await this.exigirEditar(sesion, idDepartamento);

    const cantidad = await this.prisma.departamento_foto.count({
      where: { id_departamento: idDepartamento, estatus: true },
    });
    if (cantidad >= MAXIMO_FOTOS_DEPTO) {
      throw new BadRequestException(`El departamento ya tiene ${MAXIMO_FOTOS_DEPTO} fotos; quita alguna antes de subir otra`);
    }

    const foto = await this.prisma.conUsuario(sesion.id, (tx) =>
      tx.departamento_foto.create({
        data: {
          id_departamento: idDepartamento,
          id_usuario_subio: sesion.id,
          contenido: Buffer.from(archivo.buffer),
          mime_type: archivo.mimetype,
          peso_bytes: BigInt(archivo.size),
        },
        select: { id: true, mime_type: true, peso_bytes: true, fecha_subida: true },
      }),
    );
    return {
      id: foto.id.toString(),
      mime_type: foto.mime_type,
      peso_bytes: Number(foto.peso_bytes),
      fecha_subida: foto.fecha_subida,
    };
  }

  /** Quitar una foto: queda con estatus = false (no se borra de la BD). */
  async quitar(idFoto: bigint, sesion: Sesion) {
    const foto = await this.prisma.departamento_foto.findFirst({
      where: { id: idFoto, estatus: true },
      select: { id_departamento: true },
    });
    if (!foto) throw new NotFoundException('Foto no encontrada');
    await this.exigirEditar(sesion, foto.id_departamento);

    await this.prisma.conUsuario(sesion.id, (tx) =>
      tx.departamento_foto.update({ where: { id: idFoto }, data: { estatus: false } }),
    );
    return { message: 'Foto quitada' };
  }
}
