import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { ahora } from './reloj.js';

/**
 * Hora del sistema para el frontend (cualquier usuario con sesión): la real o, en pruebas,
 * la que se fijó en Ajustes. Así las pantallas calculan "hoy" igual que el backend.
 */
@Controller('reloj')
@UseGuards(JwtAuthGuard)
export class RelojPublicoController {
  @Get()
  ver() {
    return { ahoraMs: ahora().getTime() };
  }
}
