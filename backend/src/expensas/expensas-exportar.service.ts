import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ExpensasService } from './expensas.service.js';
import { ExportarSaldosDto } from './dto/exportar.dto.js';
import { generarPdf, filaTabla, ANCHO_TABLA, type LineaPdf } from '../lib/exportar.js';
import { generarExcel } from '../lib/excel.js';
import { datosEmision } from '../lib/emision.js';
import { MESES, TIPO_XLSX, bs, fechaCorta, hoyISO } from '../lib/formato.js';

type Formato = 'pdf' | 'excel';
type Archivo = { contenido: Buffer; nombre: string; tipo: string };
type EstadoDepto = 'Al día' | 'En mora' | 'Pendiente' | 'En revisión';

type FilaSaldo = {
  numero: number;
  responsable: string;
  categoria: string;
  sinPagar: number;
  adeudado: number;
  mora: number;
  aFavor: number; // pagos anticipados aún sin usar
  saldoTotal: number; // puede ser negativo si lo pagado por adelantado supera la deuda
  estado: EstadoDepto;
};

type EstadoCuenta = Awaited<ReturnType<ExpensasService['estadoCuenta']>>;
type MovimientoCuenta = EstadoCuenta['movimientos'][number];

const r2 = (n: number) => Math.round(n * 100) / 100;

// Igual que el buscador de la pantalla: sin mayúsculas ni tildes
const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const nombrePeriodo = (periodo: string) => {
  const [anio, mes] = periodo.split('-').map(Number);
  return `${MESES[mes - 1]} ${anio}`;
};

/**
 * Exportación a PDF y Excel de las pantallas de expensas: Saldos pendientes (Pagos y
 * mora) y Estado de cuenta. Usa los mismos cálculos que el backend ya entrega a esas
 * pantallas, así el archivo muestra lo mismo que se ve.
 */
@Injectable()
export class ExpensasExportarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expensas: ExpensasService,
  ) {}

  // =====================================================================
  // Saldos pendientes (pantalla Pagos y mora)
  // =====================================================================

  /**
   * Filas de saldos con los filtros y el orden de la pantalla. Por departamento:
   * deudas sin pagar (del período, si se filtra), monto, mora, saldo descontando lo
   * que tiene a favor y estado.
   */
  private async filasSaldos(f: ExportarSaldosDto): Promise<FilaSaldo[]> {
    const resumen = await this.expensas.resumenPagos();

    const filas = resumen.departamentos.map((d): FilaSaldo => {
      const pendientes = resumen.deudas.filter(
        (x) =>
          x.departamento === d.numero &&
          x.monto + x.mora > 0 &&
          (!f.periodo || x.periodo === f.periodo),
      );
      const adeudado = r2(pendientes.reduce((s, x) => s + x.monto, 0));
      const mora = r2(pendientes.reduce((s, x) => s + x.mora, 0));
      const aFavor = r2(resumen.aFavor[d.numero] ?? 0);
      return {
        numero: d.numero,
        responsable: d.responsable,
        categoria: d.categoria,
        sinPagar: pendientes.length,
        adeudado,
        mora,
        aFavor,
        saldoTotal: r2(adeudado + mora - aFavor),
        estado:
          pendientes.length === 0
            ? 'Al día'
            : pendientes.some((x) => x.vencida)
              ? 'En mora'
              : pendientes.every((x) => x.en_revision)
                ? 'En revisión'
                : 'Pendiente',
      };
    });

    const q = normalizar(f.busqueda ?? '');
    const campo = (f.orden ?? 'departamento') as keyof FilaSaldo | 'departamento';
    const valor = (fila: FilaSaldo) =>
      campo === 'departamento' ? fila.numero : campo === 'responsable' ? normalizar(fila.responsable) : fila[campo];

    return filas
      .filter(
        (fila) =>
          (!f.categoria || fila.categoria === f.categoria) &&
          (!f.estado || fila.estado === f.estado) &&
          (q === '' || String(fila.numero).includes(q) || normalizar(fila.responsable).includes(q)),
      )
      .sort((a, b) => {
        const x = valor(a);
        const y = valor(b);
        const comparacion =
          typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return f.dir === 'desc' ? -comparacion : comparacion;
      });
  }

  private async textoRegla() {
    const r = await this.expensas.obtenerReglaMora();
    if (!r.configurada) return 'se usa la mora definida en cada expensa';
    const frecuencia = r.frecuencia === 'dia' ? 'por cada día de atraso' : 'por cada mes de atraso';
    const monto =
      r.tipo === 'porcentaje'
        ? r.tope !== null
          ? `el menor valor entre ${r.valor}% de la expensa y ${bs(r.tope)}`
          : `${r.valor}% de la expensa`
        : bs(r.valor);
    return `sin mora antes del día ${r.dia}; desde ese día, ${monto}, ${frecuencia}`;
  }

  async exportarSaldos(f: ExportarSaldosDto, idUsuario: string): Promise<Archivo> {
    const filas = await this.filasSaldos(f);
    if (filas.length === 0) throw new BadRequestException('No hay datos para exportar.');

    const { edificio, emisor, emitido } = await datosEmision(this.prisma, idUsuario);
    const filtros =
      [
        f.periodo && `Período: ${nombrePeriodo(f.periodo)}`,
        f.categoria && `Categoría: ${f.categoria}`,
        f.estado && `Estado: ${f.estado}`,
        f.busqueda?.trim() && `Búsqueda: "${f.busqueda.trim()}"`,
      ]
        .filter(Boolean)
        .join(' · ') || 'Sin filtros';
    const suma = (campo: 'adeudado' | 'mora' | 'aFavor') => r2(filas.reduce((s, x) => s + x[campo], 0));
    // Monto total = lo que falta pagar; el saldo a favor va en su propia columna y el de
    // un departamento no descuenta la deuda de otro
    const pendiente = (n: number) => Math.max(n, 0);
    const sumaPendiente = r2(filas.reduce((s, x) => s + pendiente(x.saldoTotal), 0));
    const cabecera = [
      `Filtros aplicados: ${filtros}`,
      `Regla de mora vigente: ${await this.textoRegla()}`,
      `Emitido por: ${emisor}   ·   Fecha y hora de emisión: ${emitido}`,
    ];
    const totales: [string, number][] = [
      ['Total adeudado', suma('adeudado')],
      ['Mora acumulada', suma('mora')],
      ['Saldo a favor', suma('aFavor')],
      ['Monto total', sumaPendiente],
    ];
    const nombre = `saldos-pendientes-${hoyISO()}`;

    if (f.formato === 'excel') {
      const contenido = await generarExcel({
        hoja: 'Saldos pendientes',
        edificio,
        titulo: 'Saldos pendientes',
        cabecera,
        totales,
        columnas: [
          { titulo: 'Departamento', ancho: 14 },
          { titulo: 'Responsable', ancho: 30 },
          { titulo: 'Categoría', ancho: 11 },
          { titulo: 'Expensas sin pagar', ancho: 18 },
          { titulo: 'Monto adeudado (Bs)', ancho: 20, tipo: 'monto' },
          { titulo: 'Mora acumulada (Bs)', ancho: 20, tipo: 'monto' },
          { titulo: 'Saldo a favor (Bs)', ancho: 18, tipo: 'monto' },
          { titulo: 'Monto total (Bs)', ancho: 18, tipo: 'monto' },
          { titulo: 'Estado', ancho: 12 },
        ],
        filas: filas.map((x) => [x.numero, x.responsable, x.categoria, x.sinPagar, x.adeudado, x.mora, x.aFavor, pendiente(x.saldoTotal), x.estado]),
      });
      return { contenido, nombre: `${nombre}.xlsx`, tipo: TIPO_XLSX };
    }

    // Suma de anchos + separadores = ANCHO_TABLA
    const anchos = [6, 25, 4, 9, 12, 12, 12, 13, 11];
    const derecha = [3, 4, 5, 6, 7];
    const lineas: LineaPdf[] = [
      { texto: edificio, estilo: 'titulo' },
      { texto: 'Saldos pendientes', estilo: 'subtitulo' },
      ...cabecera.map((texto) => ({ texto })),
      { texto: '' },
      ...totales.map(([etiqueta, valor], i) => ({
        texto: `${etiqueta}: ${bs(valor)}`,
        estilo: (i === totales.length - 1 ? 'subtitulo' : 'normal') as LineaPdf['estilo'],
      })),
      { texto: '' },
      {
        texto: filaTabla(['Dpto.', 'Responsable', 'Cat.', 'Sin pagar', 'Adeudado', 'Mora', 'A favor', 'Monto total', 'Estado'], anchos, derecha),
        estilo: 'tabla-encabezado',
      },
      { texto: '-'.repeat(ANCHO_TABLA), estilo: 'tabla' },
      ...filas.map((x) => ({
        texto: filaTabla(
          [x.numero, x.responsable, x.categoria, x.sinPagar, bs(x.adeudado), bs(x.mora), bs(x.aFavor), bs(pendiente(x.saldoTotal)), x.estado],
          anchos,
          derecha,
        ),
        estilo: 'tabla' as const,
      })),
    ];
    return { contenido: generarPdf(lineas), nombre: `${nombre}.pdf`, tipo: 'application/pdf' };
  }

  // =====================================================================
  // Lista de morosos (pantalla Pagos y mora)
  // =====================================================================

  /**
   * PDF de los departamentos con al menos una expensa vencida sin pagar, de mayor a
   * menor deuda. Es la misma lista que muestra la ventana "Lista de morosos".
   */
  async exportarMorosos(idUsuario: string): Promise<Archivo> {
    const resumen = await this.expensas.resumenPagos();

    const morosos = resumen.departamentos
      .map((d) => {
        const vencidas = resumen.deudas
          .filter((x) => x.departamento === d.numero && x.vencida && x.monto + x.mora > 0)
          .sort((a, b) => a.periodo.localeCompare(b.periodo));
        const adeudado = r2(vencidas.reduce((s, x) => s + x.monto, 0));
        const mora = r2(vencidas.reduce((s, x) => s + x.mora, 0));
        return {
          numero: d.numero,
          responsable: d.responsable,
          categoria: d.categoria,
          // "2026-03" → "03/2026", corto para que quepa en la columna
          meses: vencidas.map((x) => x.periodo.split('-').reverse().join('/')),
          adeudado,
          mora,
          total: r2(adeudado + mora),
        };
      })
      .filter((m) => m.meses.length > 0)
      .sort((a, b) => b.total - a.total || a.numero - b.numero);

    if (morosos.length === 0) throw new BadRequestException('No hay departamentos en mora.');

    const { edificio, emisor, emitido } = await datosEmision(this.prisma, idUsuario);
    const suma = (campo: 'adeudado' | 'mora' | 'total') => r2(morosos.reduce((s, x) => s + x[campo], 0));

    // Suma de anchos + separadores = ANCHO_TABLA
    const anchos = [6, 25, 4, 8, 25, 12, 12, 13];
    const derecha = [3, 5, 6, 7];
    const lineas: LineaPdf[] = [
      { texto: edificio, estilo: 'titulo' },
      { texto: 'Lista de morosos', estilo: 'subtitulo' },
      { texto: `Regla de mora vigente: ${await this.textoRegla()}` },
      { texto: `Emitido por: ${emisor}   ·   Fecha y hora de emisión: ${emitido}` },
      { texto: '' },
      { texto: `Departamentos en mora: ${morosos.length}` },
      { texto: `Total adeudado: ${bs(suma('adeudado'))}` },
      { texto: `Mora acumulada: ${bs(suma('mora'))}` },
      { texto: `Monto total: ${bs(suma('total'))}`, estilo: 'subtitulo' },
      { texto: '' },
      {
        texto: filaTabla(['Dpto.', 'Responsable', 'Cat.', 'Vencidas', 'Meses', 'Adeudado', 'Mora', 'Total'], anchos, derecha),
        estilo: 'tabla-encabezado',
      },
      { texto: '-'.repeat(ANCHO_TABLA), estilo: 'tabla' },
      ...morosos.map((x) => ({
        texto: filaTabla(
          [x.numero, x.responsable, x.categoria, x.meses.length, x.meses.join(', '), bs(x.adeudado), bs(x.mora), bs(x.total)],
          anchos,
          derecha,
        ),
        estilo: 'tabla' as const,
      })),
    ];
    return {
      contenido: generarPdf(lineas),
      nombre: `lista-morosos-${hoyISO()}.pdf`,
      tipo: 'application/pdf',
    };
  }

  // =====================================================================
  // Estado de cuenta de un departamento
  // =====================================================================

  async exportarEstadoCuenta(numero: number, formato: Formato, idUsuario: string): Promise<Archivo> {
    const estado = await this.expensas.estadoCuenta(numero);
    if (estado.movimientos.length === 0) throw new BadRequestException('No hay datos para exportar.');

    const { edificio, emisor, emitido } = await datosEmision(this.prisma, idUsuario);
    const { depto, totales: t } = estado;
    const cabecera = [
      `Departamento: ${depto.numero}   ·   Categoría: ${depto.categoria}   ·   Responsable: ${depto.responsable}`,
      `Emitido por: ${emisor}   ·   Fecha y hora de emisión: ${emitido}`,
    ];
    const totales: [string, number][] = [
      ['Expensas emitidas', t.expensas],
      ['Pagos realizados', t.pagos],
      ['Anticipos pagados', t.anticipos],
      ['Moras generadas', t.moras],
      ['Saldo', t.saldo],
    ];
    const monto = (m: MovimientoCuenta, tipo: MovimientoCuenta['tipo']) => (m.tipo === tipo ? m.monto : '');
    const desglose = (m: MovimientoCuenta) =>
      'desglose' in m && m.desglose ? m.desglose.map((c) => `${c.concepto}: ${bs(c.monto)}`).join(' | ') : '';
    const vencimiento = (m: MovimientoCuenta) =>
      'vencimiento' in m && m.vencimiento ? fechaCorta(m.vencimiento) : '';
    const nombre = `estado-de-cuenta-dpto-${depto.numero}`;

    if (formato === 'excel') {
      const contenido = await generarExcel({
        hoja: `Dpto ${depto.numero}`,
        edificio,
        titulo: 'Estado de cuenta',
        cabecera,
        totales,
        columnas: [
          { titulo: 'Fecha', ancho: 12 },
          { titulo: 'Detalle', ancho: 36 },
          { titulo: 'Expensas emitidas (Bs)', ancho: 22, tipo: 'monto' },
          { titulo: 'Pagos realizados (Bs)', ancho: 21, tipo: 'monto' },
          { titulo: 'Anticipos pagados (Bs)', ancho: 22, tipo: 'monto' },
          { titulo: 'Moras generadas (Bs)', ancho: 21, tipo: 'monto' },
          { titulo: 'Desglose por concepto', ancho: 45 },
          { titulo: 'Fecha límite', ancho: 13 },
        ],
        filas: estado.movimientos.map((m) => [
          fechaCorta(m.fecha),
          m.detalle,
          monto(m, 'expensa'),
          monto(m, 'pago'),
          monto(m, 'anticipo'),
          monto(m, 'mora'),
          desglose(m),
          vencimiento(m),
        ]),
      });
      return { contenido, nombre: `${nombre}.xlsx`, tipo: TIPO_XLSX };
    }

    // Suma de anchos + separadores = ANCHO_TABLA
    const anchos = [10, 37, 15, 15, 15, 15];
    const derecha = [2, 3, 4, 5];
    const celda = (m: MovimientoCuenta, tipo: MovimientoCuenta['tipo']) => (m.tipo === tipo ? bs(m.monto) : '');
    const lineas: LineaPdf[] = [
      { texto: edificio, estilo: 'titulo' },
      { texto: 'Estado de cuenta', estilo: 'subtitulo' },
      ...cabecera.map((texto) => ({ texto })),
      { texto: '' },
      {
        texto: filaTabla(['Fecha', 'Detalle', 'Expensas', 'Pagos', 'Anticipos', 'Moras'], anchos, derecha),
        estilo: 'tabla-encabezado',
      },
      { texto: '-'.repeat(ANCHO_TABLA), estilo: 'tabla' },
      ...estado.movimientos.flatMap((m) => [
        {
          texto: filaTabla(
            [fechaCorta(m.fecha), m.detalle, celda(m, 'expensa'), celda(m, 'pago'), celda(m, 'anticipo'), celda(m, 'mora')],
            anchos,
            derecha,
          ),
          estilo: 'tabla' as const,
        },
        // Las expensas emitidas muestran su desglose y fecha límite debajo
        ...(desglose(m)
          ? [{ texto: filaTabla(['', `  ${desglose(m)}`], [10, 101]), estilo: 'tabla' as const }]
          : []),
        ...(vencimiento(m)
          ? [{ texto: filaTabla(['', `  Fecha límite: ${vencimiento(m)}`], [10, 101]), estilo: 'tabla' as const }]
          : []),
      ]),
      { texto: '-'.repeat(ANCHO_TABLA), estilo: 'tabla' },
      {
        texto: filaTabla(['', 'Totales', bs(t.expensas), bs(t.pagos), bs(t.anticipos), bs(t.moras)], anchos, derecha),
        estilo: 'tabla-encabezado',
      },
      { texto: '' },
      { texto: `Saldo: ${t.saldo < 0 ? `A favor ${bs(-t.saldo)}` : bs(t.saldo)}`, estilo: 'subtitulo' },
    ];
    return { contenido: generarPdf(lineas), nombre: `${nombre}.pdf`, tipo: 'application/pdf' };
  }
}
