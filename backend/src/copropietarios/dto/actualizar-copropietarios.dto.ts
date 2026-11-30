import {
  IsString,
  IsEmail,
  IsOptional,
  IsIn,
  IsDateString,
  IsNumberString,
  IsBoolean,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ActualizarCopropietarioDto {
  @IsOptional()
  @IsNumberString()
  ci?: string;

  @IsOptional()
  @IsString()
  nombres?: string;

  @IsOptional()
  @IsString()
  apellido_paterno?: string;

  @IsOptional()
  @IsString()
  apellido_materno?: string;

  @IsOptional()
  @IsIn(['M', 'F'])
  sexo?: string;

  @IsOptional()
  @IsDateString()
  fecha_de_nacimiento?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsBoolean()
  estatus?: boolean;

  // Cambia el departamento asignado (cierra solo la ocupación reemplazada)
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id_departamento?: number;

  // Departamento que se reemplaza; si no viene, se reemplaza el más reciente.
  // Sus demás departamentos no se tocan.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id_departamento_anterior?: number;
}
