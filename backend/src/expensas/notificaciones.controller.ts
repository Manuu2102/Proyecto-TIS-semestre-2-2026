import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { NotificacionesService } from './notificaciones.service.js';

@Controller('notificaciones')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMINISTRADOR', 'COPROPIETARIO', 'INQUILINO')
export class NotificacionesController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  /** Notificaciones de la campana según el rol de quien consulta. */
  @Get()
  listar(@CurrentUser() usuario: { id: string; roles?: string[] }) {
    return this.notificaciones.deUsuario(usuario);
  }
}
