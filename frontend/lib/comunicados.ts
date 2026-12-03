import { api, apiPost, apiPatch, apiDelete } from './api';

// =====================================================================
// Tipos de la pantalla de comunicados
// =====================================================================

// Los comunicados solo se envían por correo electrónico
export type Canal = 'Correo';
export type Rol = 'Copropietario' | 'Inquilino';
export type EstadoComunicado = 'Enviado' | 'Borrador';
export type ModoDestinatarios = 'todos' | 'cargo' | 'especificas';

// id = uuid del usuario
export type Contacto = { id: string; nombre: string; rol: Rol; email: string };

export type Destinatarios = {
  modo: ModoDestinatarios;
  cargos: Rol[];
  personas: string[];
};

/** Resultado del envío por correo. */
export type ResumenCorreos = { destinatarios: number; enviados: number; fallidos: number; sinCorreo: number };

export type Comunicado = {
  id: number;
  titulo: string;
  asunto: string;
  mensaje: string;
  canales: Canal[];
  destinatarios: Destinatarios;
  // Personas a las que llegó (enviado). En un borrador la pantalla lo calcula con los contactos.
  personas: number;
  // Fecha de envío (enviado) o de creación (borrador)
  fecha: string;
  estado: EstadoComunicado;
  correos: ResumenCorreos;
};

export type ComunicadoForm = Pick<
  Comunicado,
  'titulo' | 'asunto' | 'mensaje' | 'canales' | 'destinatarios'
>;

export const MENSAJE_MAX = 1000;
// Los comunicados van a copropietarios e inquilinos
export const ROLES: Rol[] = ['Copropietario', 'Inquilino'];
export const ETIQUETA_ROL: Record<Rol, string> = {
  Copropietario: 'Copropietarios',
  Inquilino: 'Inquilinos',
};

export type ErroresComunicado = Partial<
  Record<'titulo' | 'asunto' | 'mensaje' | 'canales' | 'destinatarios', string>
>;

// =====================================================================
// FUNCIONES PURAS (Validaciones y lógica visual)
// =====================================================================

export function resolverDestinatarios(d: Destinatarios, lista: Contacto[]): Contacto[] {
  if (d.modo === 'todos') return lista;
  if (d.modo === 'cargo') return lista.filter((c) => d.cargos.includes(c.rol));
  return lista.filter((c) => d.personas.includes(c.id));
}

export function textoDestinatarios(d: Destinatarios, personas: number) {
  const quien =
    d.modo === 'todos'
      ? 'Todos los usuarios'
      : d.modo === 'cargo'
        ? d.cargos.map((c) => ETIQUETA_ROL[c]).join(', ') || 'Por cargo'
        : 'Personas específicas';
  return `${quien}, ${personas} ${personas === 1 ? 'persona' : 'personas'}`;
}

export function validarComunicado(d: ComunicadoForm, estricto: boolean): ErroresComunicado {
  const e: ErroresComunicado = {};
  if (!d.titulo.trim()) e.titulo = 'Escribe el título del comunicado.';
  if (!estricto) return e;

  if (!d.mensaje.trim()) e.mensaje = 'Escribe el mensaje del comunicado.';
  else if (d.mensaje.length > MENSAJE_MAX)
    e.mensaje = `El mensaje no puede superar los ${MENSAJE_MAX} caracteres.`;
  if (d.canales.length === 0) e.canales = 'Elige al menos un canal de envío.';
  if (d.canales.includes('Correo') && !d.asunto.trim()) e.asunto = 'Escribe el asunto del correo.';

  if (d.destinatarios.modo === 'cargo' && d.destinatarios.cargos.length === 0) {
    e.destinatarios = 'Elige al menos un cargo.';
  }
  if (d.destinatarios.modo === 'especificas' && d.destinatarios.personas.length === 0) {
    e.destinatarios = 'Elige al menos una persona.';
  }

  return e;
}

// =====================================================================
// CONEXIÓN CON EL BACKEND (API)
// =====================================================================

// Lo que responde el backend (GET /comunicados, POST y PATCH)
type ComunicadoBackend = {
  id: string;
  titulo: string;
  asunto: string | null;
  contenido: string;
  estado: 'borrador' | 'enviado';
  fecha_publicacion: string;
  fecha_envio: string | null;
  destinatarios: Destinatarios;
  correos: ResumenCorreos;
};

type RespuestaGuardar = { comunicado: ComunicadoBackend; correos: ResumenCorreos | null };

function adaptarComunicado(c: ComunicadoBackend): Comunicado {
  const enviado = c.estado === 'enviado';
  return {
    id: Number(c.id),
    titulo: c.titulo,
    asunto: c.asunto ?? '',
    mensaje: c.contenido,
    canales: ['Correo'],
    destinatarios: c.destinatarios,
    personas: c.correos.destinatarios,
    fecha: ((enviado && c.fecha_envio) || c.fecha_publicacion).slice(0, 10),
    estado: enviado ? 'Enviado' : 'Borrador',
    correos: c.correos,
  };
}

/** Datos que se mandan al guardar (crear o editar). */
const cuerpo = (d: ComunicadoForm, enviar: boolean) => ({
  titulo: d.titulo.trim(),
  contenido: d.mensaje.trim(),
  asunto: d.asunto.trim(),
  destinatarios: d.destinatarios,
  enviar,
});

// BACKEND: GET /comunicados
export async function listarComunicados(): Promise<Comunicado[]> {
  const res = await api<ComunicadoBackend[]>('/comunicados');
  return res.map(adaptarComunicado);
}

// BACKEND: GET /comunicados/contactos → copropietarios e inquilinos activos (con su correo)
export async function listarContactos(): Promise<Contacto[]> {
  return api<Contacto[]>('/comunicados/contactos');
}

// BACKEND: POST /comunicados → guarda como borrador; con enviar: true además manda el correo
export async function crearComunicado(
  d: ComunicadoForm,
  enviar: boolean,
): Promise<{ comunicado: Comunicado; correos: ResumenCorreos | null }> {
  const errores = validarComunicado(d, enviar);
  if (Object.keys(errores).length > 0) throw new Error(Object.values(errores)[0]);

  const res = await apiPost<RespuestaGuardar>('/comunicados', cuerpo(d, enviar));
  return { comunicado: adaptarComunicado(res.comunicado), correos: res.correos };
}

// BACKEND: PATCH /comunicados/:id → un borrador se edita y se puede enviar (enviar: true);
// de uno enviado solo se corrige el texto (no se reenvía ni cambian los destinatarios)
export async function actualizarComunicado(
  id: number,
  d: ComunicadoForm,
  enviar: boolean,
): Promise<{ comunicado: Comunicado; correos: ResumenCorreos | null }> {
  const errores = validarComunicado(d, enviar);
  if (Object.keys(errores).length > 0) throw new Error(Object.values(errores)[0]);

  const res = await apiPatch<RespuestaGuardar>(`/comunicados/${id}`, cuerpo(d, enviar));
  return { comunicado: adaptarComunicado(res.comunicado), correos: res.correos };
}

/** Texto para el aviso de la pantalla según cómo salió el envío por correo. */
export function textoResumenCorreos(r: ResumenCorreos): string {
  const partes = [`Correo enviado a ${r.enviados} de ${r.destinatarios} ${r.destinatarios === 1 ? 'persona' : 'personas'}.`];
  if (r.sinCorreo > 0) partes.push(`${r.sinCorreo} sin correo registrado.`);
  if (r.fallidos > 0) partes.push(`${r.fallidos} no se pudieron enviar (revisa la configuración de correo del servidor).`);
  return partes.join(' ');
}

// BACKEND: DELETE /comunicados/:id
export async function eliminarComunicado(id: number): Promise<void> {
  await apiDelete(`/comunicados/${id}`);
}
