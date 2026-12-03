import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'El correo no es válido' })
  email: string;

  @IsString()
  @MinLength(6, { message: 'La contraseña debe tener al menos 6 caracteres' })
  password: string;
}
/** Renovar la sesión con el refresh_token que devolvió el login. */
export class RefrescarSesionDto {
  @IsString()
  @IsNotEmpty({ message: 'Falta el refresh_token' })
  refresh_token: string;
}
