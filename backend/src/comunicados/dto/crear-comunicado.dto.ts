import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

// Los comunicados van a copropietarios e inquilinos (igual que el CHECK de la columna en la BD)
export const CARGOS_COMUNICADO = ['Copropietario', 'Inquilino'] as const;
export type CargoComunicado = (typeof CARGOS_COMUNICADO)[number];

export const MODOS_DESTINATARIOS = ['todos', 'cargo', 'especificas'] as const;
export type ModoDestinatarios = (typeof MODOS_DESTINATARIOS)[number];

/** A quién va el comunicado (lo mismo que se elige en la pantalla). */
export class DestinatariosComunicadoDto {
  @IsIn(MODOS_DESTINATARIOS)
  modo: ModoDestinatarios;

  @IsOptional()
  @IsArray()
  @IsIn(CARGOS_COMUNICADO, { each: true })
  cargos?: CargoComunicado[];

  // ids (uuid) de los usuarios elegidos uno por uno
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  personas?: string[];
}

export class CrearComunicadoDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  titulo: string;

  // En un borrador el mensaje puede quedar vacío; al enviar se exige
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  contenido?: string;

  // Asunto del correo; si no llega se usa el título
  @IsOptional()
  @IsString()
  @MaxLength(255)
  asunto?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => DestinatariosComunicadoDto)
  destinatarios?: DestinatariosComunicadoDto;

  // true: se envía por correo ahora. false/ausente: queda como borrador
  @IsOptional()
  @IsBoolean()
  enviar?: boolean;
}

/** Editar: los mismos campos, todos opcionales. Un borrador se puede enviar con enviar: true. */
export class ActualizarComunicadoDto extends PartialType(CrearComunicadoDto) {}
