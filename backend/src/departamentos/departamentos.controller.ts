import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DepartamentosService } from './departamentos.service.js';
import {
  FotosDepartamentoService,
  TAMANO_MAXIMO_FOTO_DEPTO,
} from './fotos-departamento.service.js';
import { CrearDepartamentoDto } from './dto/crear-departamento.dto.js';
import { ActualizarDepartamentoDto } from './dto/actualizar-departamento.dto.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../auth/current-user.decorator.js';

@Controller('departamentos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DepartamentosController {
  constructor(
    private departamentosService: DepartamentosService,
    private fotosService: FotosDepartamentoService,
  ) {}

  @Post()
  @Roles('ADMINISTRADOR')
  crear(@Body() dto: CrearDepartamentoDto, @CurrentUser('id') adminId: string) {
    return this.departamentosService.crear(dto, adminId);
  }

  @Get()
  @Roles('ADMINISTRADOR')
  listar() {
    return this.departamentosService.listar();
  }

  /** Tipos de departamento (A, B, C). Va antes de ':id'. */
  @Get('tipos')
  @Roles('ADMINISTRADOR')
  listarTipos() {
    return this.departamentosService.listarTipos();
  }

  /** Mis departamentos (copropietario o inquilino) y mi actividad reciente. Va antes de ':id'. */
  @Get('mios')
  @Roles('COPROPIETARIO', 'INQUILINO')
  misDepartamentos(@CurrentUser('id') idUsuario: string) {
    return this.departamentosService.misDepartamentos(idUsuario);
  }

  // ---- Fotos del departamento (van antes de ':id')

  /** Imagen de una foto (para <img src>). */
  @Get('fotos/:idFoto')
  @Roles('ADMINISTRADOR', 'COPROPIETARIO', 'INQUILINO')
  async verFoto(
    @Param('idFoto', ParseIntPipe) idFoto: number,
    @CurrentUser() sesion: { id: string; roles?: string[] },
  ) {
    const foto = await this.fotosService.obtener(BigInt(idFoto), sesion);
    return new StreamableFile(foto.contenido, { type: foto.tipo, disposition: 'inline' });
  }

  /** Quitar una foto (solo el copropietario que ocupa el departamento). */
  @Delete('fotos/:idFoto')
  @Roles('COPROPIETARIO')
  quitarFoto(
    @Param('idFoto', ParseIntPipe) idFoto: number,
    @CurrentUser() sesion: { id: string; roles?: string[] },
  ) {
    return this.fotosService.quitar(BigInt(idFoto), sesion);
  }

  /** Fotos de un departamento (sin el contenido). */
  @Get(':id/fotos')
  @Roles('ADMINISTRADOR', 'COPROPIETARIO', 'INQUILINO')
  listarFotos(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() sesion: { id: string; roles?: string[] },
  ) {
    return this.fotosService.listar(BigInt(id), sesion);
  }

  /** Subir una foto (multipart, campo "foto"; PNG/JPG/WEBP hasta 5 MB). */
  @Post(':id/fotos')
  @Roles('COPROPIETARIO')
  @UseInterceptors(FileInterceptor('foto', { limits: { fileSize: TAMANO_MAXIMO_FOTO_DEPTO + 1 } }))
  subirFoto(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @CurrentUser() sesion: { id: string; roles?: string[] },
  ) {
    return this.fotosService.subir(BigInt(id), archivo, sesion);
  }

  @Get(':id')
  @Roles('ADMINISTRADOR')
  buscarPorId(@Param('id', ParseIntPipe) id: number) {
    return this.departamentosService.buscarPorId(BigInt(id));
  }

  @Patch(':id')
  @Roles('ADMINISTRADOR')
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarDepartamentoDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.departamentosService.actualizar(BigInt(id), dto, adminId);
  }

  @Delete(':id')
  @Roles('ADMINISTRADOR')
  eliminar(@Param('id', ParseIntPipe) id: number, @CurrentUser('id') adminId: string) {
    return this.departamentosService.eliminar(BigInt(id), adminId);
  }
}