import { 
  Controller, 
  Get, 
  Post, 
  Patch, 
  Body, 
  Param, 
  UseGuards,
  ParseIntPipe,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PersonalService } from './personal.service.js';
import { SueldosService } from './sueldos.service.js';
import { CrearPersonalDto } from './dto/crear-personal.dto.js';
import { RegistrarPagoDto } from './dto/registrar-pago.dto.js';
import { ConsultarPagosDto } from './dto/consultar-pagos.dto.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';

@Controller('personal')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PersonalController {
  constructor(
    private personalService: PersonalService,
    private sueldos: SueldosService,
  ) {}

  @Get()
  @Roles('ADMINISTRADOR')
  listar() {
    return this.personalService.listar();
  }

  @Post()
  @Roles('ADMINISTRADOR')
  crear(@Body() dto: CrearPersonalDto) {
    return this.personalService.crear(dto);
  }

  // 🚨 NUEVA RUTA: Actualizar empleado
  @Patch(':id')
  @Roles('ADMINISTRADOR')
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: any
  ) {
    return this.personalService.actualizar(BigInt(id), body);
  }

  /** ?id_personal=&tipo=Sueldo|Anticipo&desde=&hasta= */
  @Get('pagos')
  @Roles('ADMINISTRADOR')
  listarPagos(@Query() filtros: ConsultarPagosDto) {
    return this.personalService.listarPagos(filtros);
  }

  // ---------------- Sueldos (se generan cada mes, como las expensas) ----------------

  /** Día y mes del reloj, si el mes ya se generó y los sueldos pendientes con sus descuentos. */
  @Get('sueldos')
  @Roles('ADMINISTRADOR')
  estadoSueldos() {
    return this.sueldos.estado();
  }

  /** Genera los sueldos del mes actual para los empleados activos que no lo tengan. */
  @Post('sueldos/generar')
  @Roles('ADMINISTRADOR')
  generarSueldos(@CurrentUser('id') idUsuario: string) {
    return this.sueldos.generar(idUsuario);
  }

  /** multipart/form-data: metodo, comprobante (archivo). El monto es fijo (salario − anticipos). */
  @Post('sueldos/:id/pagar')
  @Roles('ADMINISTRADOR')
  @UseInterceptors(FileInterceptor('comprobante'))
  pagarSueldo(
    @Param('id', ParseIntPipe) id: number,
    @Body('metodo') metodo: string | undefined,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @CurrentUser('id') idUsuario: string,
  ) {
    return this.sueldos.pagar(BigInt(id), metodo, archivo, idUsuario);
  }

  /** Pago anticipado. multipart/form-data: id_personal, tipo_pago=Anticipo, monto, metodo, referencia?, comprobante */
  @Post('pagos')
  @Roles('ADMINISTRADOR')
  @UseInterceptors(FileInterceptor('comprobante'))
  registrarPago(
    @Body() dto: RegistrarPagoDto,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @CurrentUser('id') idUsuario: string,
  ) {
    return this.personalService.registrarPago(dto, archivo, idUsuario);
  }

  @Get('pagos/:id/comprobante')
  @Roles('ADMINISTRADOR')
  async comprobante(@Param('id', ParseIntPipe) id: number) {
    const archivo = await this.personalService.obtenerComprobante(BigInt(id));
    return new StreamableFile(archivo.contenido, {
      type: archivo.tipo,
      disposition: `inline; filename="${encodeURIComponent(archivo.nombre)}"`,
    });
  }

  @Post(':id/historial')
  @Roles('ADMINISTRADOR')
  registrarHistorial(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { fecha_inicio: string, fecha_fin?: string }
  ) {
    return this.personalService.registrarHistorial(BigInt(id), body);
  }
}