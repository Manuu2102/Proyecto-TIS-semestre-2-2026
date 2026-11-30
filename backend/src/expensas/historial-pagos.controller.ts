import { Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { HistorialPagosService } from './historial-pagos.service.js';

/** Historial de pagos por usuario y por departamento (solo lectura). */
@Controller('historial-pagos')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMINISTRADOR', 'CONSULTA', 'DIRECTORIO')
export class HistorialPagosController {
  constructor(private readonly historial: HistorialPagosService) {}

  // Las rutas de departamentos van antes de ':id'
  @Get('departamentos')
  listarDepartamentos() {
    return this.historial.listarDepartamentos();
  }

  @Get('departamentos/:id')
  detalleDepartamento(@Param('id', ParseIntPipe) id: number) {
    return this.historial.detalleDepartamento(BigInt(id));
  }

  @Get()
  listar() {
    return this.historial.listar();
  }

  @Get(':id')
  detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.historial.detalle(id);
  }
}
