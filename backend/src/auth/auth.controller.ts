import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { LoginDto, RefrescarSesionDto } from './dto/login.dto.js'; // <-- Deja el DTO, que es útil
import { CambiarContrasenaDto, SolicitarCodigoDto } from './dto/cambiar-contrasena.dto.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { Roles } from './roles.decorator.js';
import { CurrentUser } from './current-user.decorator.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  /** Renueva el access_token antes de que venza: { refresh_token } → tokens nuevos. */
  @Post('refresh')
  refrescar(@Body() dto: RefrescarSesionDto) {
    return this.authService.refrescarSesion(dto.refresh_token);
  }

  /** Paso 1: comprueba la contraseña actual y envía un código al correo: { actual }. */
  @Post('cambiar-contrasena/codigo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COPROPIETARIO', 'INQUILINO')
  solicitarCodigo(@Body() dto: SolicitarCodigoDto, @CurrentUser('id') idUsuario: string) {
    return this.authService.solicitarCodigoContrasena(idUsuario, dto.actual);
  }

  /** Paso 2: cambia la contraseña con el código recibido por correo: { codigo, nueva }. */
  @Post('cambiar-contrasena')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('COPROPIETARIO', 'INQUILINO')
  cambiarContrasena(@Body() dto: CambiarContrasenaDto, @CurrentUser('id') idUsuario: string) {
    return this.authService.cambiarContrasena(idUsuario, dto.codigo, dto.nueva);
  }
}