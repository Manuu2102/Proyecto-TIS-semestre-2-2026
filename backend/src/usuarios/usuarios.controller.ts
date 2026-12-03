import { Body, Controller, Get, Delete, Param, Post, UseGuards } from '@nestjs/common';
import { UsuariosService } from './usuarios.service.js';
import { AssignRoleDto } from './dto/assign-role.dto.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../auth/current-user.decorator.js';

@Controller('usuarios')
export class UsuariosController {
  constructor(private usuariosService: UsuariosService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR') // Antes no tenía guard: cualquiera podía crear usuarios
  crearUsuario(
    @Body()
    body: {
      password: string;
      ci: string;
      nombres: string;
      apellido_paterno: string;
      apellido_materno?: string;
      sexo: string;
      fecha_de_nacimiento: string;
      email: string;
      telefono: string;
    },
  ) {
    return this.usuariosService.crearUsuario({
      ...body,
      fecha_de_nacimiento: new Date(body.fecha_de_nacimiento),
    });
  }

  @Post('assign-role')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR')
  assignRole(
    @Body() dto: AssignRoleDto,
    @CurrentUser('id') adminId: string, 
  ) {
    return this.usuariosService.assignRole(adminId, dto.id_usuario, dto.id_rol); 
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR')
  listarUsuarios() {
    return this.usuariosService.listarUsuarios();
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR')
  eliminarUsuario(
    @Param('id') id: string,
    @CurrentUser('id') adminId: string,
  ) {
    return this.usuariosService.desactivarUsuario(adminId, id);
  }
}