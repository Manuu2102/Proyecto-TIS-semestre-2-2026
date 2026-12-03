"use client";

/**
 * Caja (EP-04)
 * ----------------------------------------------------------------------------
 * HU-22  Consultar saldo de caja        → pestaña "Saldo de caja"
 * HU-20  Registrar movimiento de caja   → pestaña "Movimientos de caja"
 *
 * Permisos de interfaz:
 *   - Administrador:        consulta y opera.
 *   - Demás roles:           acceso denegado.
 * Los permisos también deben validarse en el backend.
 *
 * Datos: vienen del backend. Las llamadas y la conversión de los datos
 * están en lib/caja.ts.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { Modal } from "../../../components/Modal";
import { BuildingIcon, CheckIcon, FileIcon, PlusIcon, WalletIcon } from "../../../components/Icons";
import {
  cargarTodo,
  abrirCaja as abrirCajaEnServidor,
  anularMovCaja,
  listarMovCaja,
  consultarSaldoCaja,
  exportarSaldoCaja,
} from "@/lib/caja";
import type { Caja, MovCaja, OrigenCaja, TipoCaja } from "@/lib/caja";

// =====================================================================
// 1. TIPOS
// =====================================================================

type Vista = "saldo" | "caja";
type Aviso = { tipo: "ok" | "error"; texto: string };


type PuntoSaldo = { fecha: string; saldo: number };

type ResultadoSaldo = {
  inicial: number;
  entradas: number;
  salidas: number;
  final: number;
  calculadoEn: string;
  periodo: MovCaja[];
  ultimos: MovCaja[];
  serie: PuntoSaldo[]; // evolución del saldo en el período
};

// =====================================================================
// 2. CONSTANTES
// =====================================================================

const POR_PAGINA = 8;
const ORIGENES_CAJA: OrigenCaja[] = ["Manual", "Ingreso", "Gasto", "Anulación"];

/** true → fuerza el estado de error de la consulta de saldo para probar el botón "Reintentar". */
const FALLA_SIMULADA = false;

const MUTED = { fontSize: 11, color: "#766E69" } as const;
const FILA = { display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: "1px solid #F1ECE8", fontSize: 13 } as const;
const BTN_SM = { padding: "6px 10px", fontSize: 11 } as const;
const ERR = { color: "#9F2727", fontSize: 11, marginTop: 4 } as const;
const AVISO = { background: "#fbf1df", color: "#a16d25", border: "1px solid #f0dcb4" };

// =====================================================================
// 4. UTILIDADES
// =====================================================================

function r2(n: number) {
  return Math.round(n * 100) / 100;
}
function bs(n: number) {
  return "Bs. " + n.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fechaCorta(iso: string) {
  return iso.split("-").reverse().join("/");
}
function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function diaAnterior(iso: string) {
  const [a, m, d] = iso.split("-").map(Number);
  const x = new Date(a, m - 1, d - 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
function readRol(): string {
  if (typeof window === "undefined") return "";
  return (sessionStorage.getItem("rolUsuario") || "").toUpperCase();
}

// =====================================================================
// 5. MENSAJES
// =====================================================================

const MENSAJES = {
  cajaSinAbrir: "La caja aún no ha sido abierta.",
  cajaSinAbrirAdmin: "La caja aún no ha sido abierta. Regístrate para empezar a usarla.",
  cajaYaAbierta: (fecha: string) => `La caja ya fue abierta el ${fechaCorta(fecha)}.`,
  campoObligatorio: (campo: string) => `El campo ${campo} es obligatorio.`,
  montoMayorCero: "El monto debe ser mayor a 0.",
  montoNegativo: "El monto inicial no puede ser negativo.",
  montoNoNumerico: "Ingresa un monto numérico válido.",
  montoDecimales: "El monto admite como máximo 2 decimales.",
  motivoLongitud: "El motivo debe tener entre 10 y 255 caracteres.",
  motivoObligatorio: "El motivo de anulación es obligatorio.",
  saldoDespues: (saldo: number) => `Saldo después del movimiento: ${bs(saldo)}`,
  confirmarAnulacion: (numero: string, monto: number, saldo: number) =>
    `¿Anular el movimiento ${numero} de ${bs(monto)}? Se creará un movimiento contrario y el saldo de caja será ${bs(saldo)}.`,
  movimientoAnulado: (numero: string) => `Movimiento ${numero} anulado.`,
  anulacionNegativa: (numero: string, saldo: number) =>
    `No se puede anular el movimiento ${numero}: la caja quedaría en ${bs(saldo)}.`,
  yaAnulado: (numero: string, fecha: string) => `El movimiento ${numero} ya fue anulado el ${fecha}.`,
  sinResultados: "No hay movimientos de caja que coincidan con los filtros aplicados.",
  sinDatosExportar: "No hay datos para exportar.",
  cargandoSaldo: "Cargando saldo de caja…",
  errorSaldo: "No se pudo obtener el saldo de caja. Intenta nuevamente.",
  corteFutura: "La fecha de corte no puede ser posterior a hoy.",
  corteAnterior: (apertura: string) =>
    `La fecha de corte no puede ser anterior a la apertura de caja (${fechaCorta(apertura)}).`,
};

// =====================================================================
// 6. VALIDACIONES
// =====================================================================

function validarMonto(texto: string, campo: string, permitirCero = false): { valor: number | null; error: string } {
  const t = texto.trim().replace(",", ".");
  if (t === "") return { valor: null, error: MENSAJES.campoObligatorio(campo) };
  if (!/^-?\d+(\.\d+)?$/.test(t)) return { valor: null, error: MENSAJES.montoNoNumerico };
  const n = Number(t);
  if (permitirCero ? n < 0 : n <= 0) {
    return { valor: null, error: permitirCero ? MENSAJES.montoNegativo : MENSAJES.montoMayorCero };
  }
  if ((t.split(".")[1]?.length ?? 0) > 2) return { valor: null, error: MENSAJES.montoDecimales };
  return { valor: n, error: "" };
}
function validarMotivo(valor: string) {
  const largo = valor.trim().length;
  if (largo === 0) return MENSAJES.motivoObligatorio;
  return largo < 10 || largo > 255 ? MENSAJES.motivoLongitud : "";
}

// =====================================================================
// 7. LLAMADAS AL BACKEND (las funciones reales están en lib/caja.ts)
// =====================================================================

/** Un movimiento anulado y su contrario no forman parte del saldo. */
const esVigente = (m: MovCaja) => !m.anulado && !m.anulaA;

function saldoVigente(montoInicial: number, movs: MovCaja[], hasta?: string) {
  const suma = movs
    .filter((m) => esVigente(m) && (!hasta || m.fecha <= hasta))
    .reduce((s, m) => s + (m.tipo === "ENTRADA" ? m.monto : -m.monto), 0);
  return r2(montoInicial + suma);
}
const masRecientes = (a: MovCaja, b: MovCaja) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero);
const masAntiguos = (a: MovCaja, b: MovCaja) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero);

async function abrirCajaApi(monto: number, fecha: string, caja: Caja): Promise<Caja> {
  if (caja.abierta) throw new Error(MENSAJES.cajaYaAbierta(caja.fecha));
  return abrirCajaEnServidor(monto, fecha);
}

async function anularMovCajaApi(numero: string, motivo: string, caja: Caja, movs: MovCaja[]) {
  const mov = movs.find((x) => x.numero === numero);
  if (!mov) throw new Error("El movimiento no existe.");
  if (mov.anulado) throw new Error(MENSAJES.yaAnulado(mov.numero, mov.anulado.fecha.slice(0, 10)));
  if (mov.origen !== "Manual") {
    throw new Error(`El movimiento ${mov.numero} fue generado por ${mov.origen}. Anúlalo desde su registro de origen.`);
  }
  const resultante = r2(saldoVigente(caja.monto, movs) + (mov.tipo === "ENTRADA" ? -mov.monto : mov.monto));
  if (resultante < 0) throw new Error(MENSAJES.anulacionNegativa(mov.numero, resultante));

  await anularMovCaja(numero, motivo);

  // Se recarga la lista para obtener el original anulado y su contrario ya adaptados.
  const lista = await listarMovCaja();
  const anulado = lista.find((x) => x.numero === numero)?.anulado;
  const contrario = lista.find((x) => x.anulaA === numero);
  if (!anulado || !contrario) {
    throw new Error("La anulación se registró, pero no se pudo actualizar la lista. Recarga la página.");
  }
  return { anulado, contrario };
}

/** "2026-10-26T04:05:00.000Z" → "26/10/2026 00:05" (hora local del navegador) */
function fechaHoraDe(iso: string) {
  const d = new Date(iso);
  const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${fechaCorta(dia)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

async function consultarSaldoApi(corte: string, desde: string, caja: Caja, movs: MovCaja[]): Promise<ResultadoSaldo> {
  if (FALLA_SIMULADA) throw new Error("Fallo del servicio.");
  // Saldo, totales y últimos movimientos los calcula el backend (GET /caja/saldo)
  const r = await consultarSaldoCaja(corte, desde || undefined);
  const { inicial, entradas, salidas } = r;
  const inicio = r.desde;
  const delPeriodo = movs.filter((m) => m.fecha >= inicio && m.fecha <= corte);
  const vigentes = delPeriodo.filter(esVigente);

  // Los últimos movimientos se toman de la lista ya cargada (mismo formato que la tabla)
  const porNumero = new Map(movs.map((m) => [m.numero, m]));
  const ultimos = r.ultimos.flatMap((numero) => porNumero.get(numero) ?? []);

  // Serie de saldos para el gráfico: un punto por fecha con movimientos vigentes
  const porFecha = new Map<string, number>();
  for (const m of vigentes) {
    porFecha.set(m.fecha, (porFecha.get(m.fecha) ?? 0) + (m.tipo === "ENTRADA" ? m.monto : -m.monto));
  }
  const serie: PuntoSaldo[] = [{ fecha: inicio, saldo: inicial }];
  let acumulado = inicial;
  for (const fecha of Array.from(porFecha.keys()).sort()) {
    acumulado = r2(acumulado + (porFecha.get(fecha) ?? 0));
    serie.push({ fecha, saldo: acumulado });
  }
  if (serie[serie.length - 1].fecha !== corte) serie.push({ fecha: corte, saldo: acumulado });

  return {
    inicial,
    entradas,
    salidas,
    final: r.final,
    calculadoEn: fechaHoraDe(r.calculadoEn),
    periodo: [...delPeriodo].sort(masAntiguos),
    ultimos,
    serie,
  };
}

// =====================================================================
// 8. COMPONENTES DE PRESENTACIÓN
// =====================================================================

function EtiquetaTipo({ tipo }: { tipo: TipoCaja }) {
  return tipo === "ENTRADA" ? (
    <span className="status status-success"><i />Entrada</span>
  ) : (
    <span className="status" style={{ color: "#9F2727", background: "#FFE5E1" }}><i />Salida</span>
  );
}

function ImporteCaja({ mov }: { mov: MovCaja }) {
  const entrada = mov.tipo === "ENTRADA";
  return (
    <span style={{ color: entrada ? "#56704F" : "#9F2727", fontWeight: 600 }}>
      {entrada ? "+" : "−"} {bs(mov.monto)}
    </span>
  );
}

// Los movimientos que no son manuales vienen de un ingreso o un gasto
function EnlaceOrigen() {
  return <Link href="/ingresos-egresos" className="btn btn-secondary" style={BTN_SM}>Ver registro</Link>;
}

function Paginacion({ total, pagina, totalPaginas, onCambiar, singular, plural }: {
  total: number; pagina: number; totalPaginas: number; onCambiar: (p: number) => void; singular: string; plural: string;
}) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 20px", fontSize: 12, color: "#766E69" }}>
      <span>{total} {total === 1 ? singular : plural}</span>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="btn btn-secondary" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>Anterior</button>
        <span>Página {pagina} de {totalPaginas}</span>
        <button className="btn btn-secondary" disabled={pagina >= totalPaginas} onClick={() => onCambiar(pagina + 1)}>Siguiente</button>
      </div>
    </div>
  );
}

/** Tarjeta formal para mostrar un saldo: etiqueta, monto destacado, detalle y acciones. */
function TarjetaSaldo({ etiqueta, monto, detalle, nota, insignia, accion }: {
  etiqueta: string;
  monto: string;
  detalle?: string;
  nota?: string;
  insignia?: React.ReactNode;
  accion?: React.ReactNode;
}) {
  return (
    <section className="panel" style={{ marginBottom: 20, borderLeft: "4px solid #C13333" }}>
      <div style={{ padding: "20px 24px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "#766E69" }}>
            {etiqueta}
          </div>
          <div style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.15, margin: "4px 0", color: "#2B2523", fontVariantNumeric: "tabular-nums" }}>
            {monto}
          </div>
          {detalle && <div style={{ fontSize: 13, color: "#766E69" }}>{detalle}</div>}
          {nota && <small style={MUTED}>{nota}</small>}
        </div>
        {(insignia || accion) && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {insignia}
            {accion}
          </div>
        )}
      </div>
    </section>
  );
}
/** Gráfico de líneas en escalera: cómo cambia el saldo de caja a lo largo del período consultado. */
function GraficoEvolucionSaldo({ serie }: { serie: PuntoSaldo[] }) {
  if (serie.length < 2 || serie[0].fecha === serie[serie.length - 1].fecha) {
    return <div className="empty-state">Elige un período de más de un día para ver la evolución del saldo.</div>;
  }

  const ancho = 640;
  const alto = 230;
  const izq = 62;
  const der = 18;
  const arriba = 16;
  const abajo = 30;

  const dia = (iso: string) => {
    const [a, m, d] = iso.split("-").map(Number);
    return Math.round(Date.UTC(a, m - 1, d) / 86400000);
  };
  const isoDeDia = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);

  const d0 = dia(serie[0].fecha);
  const span = Math.max(dia(serie[serie.length - 1].fecha) - d0, 1);
  const saldos = serie.map((p) => p.saldo);
  const minS = Math.min(...saldos);
  const maxS = Math.max(...saldos);
  const relleno = Math.max((maxS - minS) * 0.15, 50);
  const yMin = Math.max(minS - relleno, 0);
  const yMax = maxS + relleno;

  const x = (iso: string) => izq + ((dia(iso) - d0) / span) * (ancho - izq - der);
  const y = (v: number) => arriba + (1 - (v - yMin) / (yMax - yMin)) * (alto - arriba - abajo);
  const base = alto - abajo;

  let trazo = `M ${x(serie[0].fecha)} ${y(serie[0].saldo)}`;
  for (let i = 1; i < serie.length; i++) {
    trazo += ` L ${x(serie[i].fecha)} ${y(serie[i - 1].saldo)} L ${x(serie[i].fecha)} ${y(serie[i].saldo)}`;
  }
  const area = `${trazo} L ${x(serie[serie.length - 1].fecha)} ${base} L ${x(serie[0].fecha)} ${base} Z`;

  const puntoMin = serie.reduce((a, b) => (b.saldo < a.saldo ? b : a));
  const puntoMax = serie.reduce((a, b) => (b.saldo > a.saldo ? b : a));

  return (
    <>
      <svg viewBox={`0 0 ${ancho} ${alto}`} width="100%" role="img" aria-label="Evolución del saldo de caja">
        {[0, 1, 2, 3].map((i) => {
          const v = yMin + ((yMax - yMin) * i) / 3;
          return (
            <g key={`y-${i}`}>
              <line x1={izq} x2={ancho - der} y1={y(v)} y2={y(v)} stroke="#F0EAE5" />
              <text x={izq - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#9A918B">
                {v.toLocaleString("es-BO", { maximumFractionDigits: 0 })}
              </text>
            </g>
          );
        })}

        <path d={area} fill="rgba(193,51,51,0.08)" />
        <path d={trazo} fill="none" stroke="#C13333" strokeWidth="2" strokeLinejoin="round" />

        {serie.map((p, i) => (
          <circle key={`p-${i}`} cx={x(p.fecha)} cy={y(p.saldo)} r="3.5" fill="#fff" stroke="#C13333" strokeWidth="2">
            <title>{`${fechaCorta(p.fecha)}: ${bs(p.saldo)}`}</title>
          </circle>
        ))}

        {[0, 1, 2, 3].map((i) => {
          const iso = isoDeDia(Math.round(d0 + (span * i) / 3));
          return (
            <text
              key={`x-${i}`}
              x={x(iso)}
              y={alto - 8}
              textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}
              fontSize="11"
              fill="#9A918B"
            >
              {fechaCorta(iso).slice(0, 5)}
            </text>
          );
        })}
      </svg>

      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 12, color: "#766E69", marginTop: 8 }}>
        <span>Saldo más alto: <strong>{bs(puntoMax.saldo)}</strong> ({fechaCorta(puntoMax.fecha)})</span>
        <span>Saldo más bajo: <strong>{bs(puntoMin.saldo)}</strong> ({fechaCorta(puntoMin.fecha)})</span>
      </div>
    </>
  );
}
// =====================================================================
// 9. PESTAÑA "SALDO DE CAJA"
// =====================================================================

type RespuestaSaldo = { clave: string; datos: ResultadoSaldo | null };

function PestanaSaldo({ esAdmin, caja, cajaMovs, irAMovimientos }: {
  esAdmin: boolean; caja: Caja; cajaMovs: MovCaja[]; irAMovimientos: () => void;
}) {
  // Sin el panel de consulta, el corte es siempre hoy y el período arranca en la apertura de caja
  const [corte] = useState(hoyISO());
  const [desde] = useState("");
  const [intento, setIntento] = useState(0);
  const [respuesta, setRespuesta] = useState<RespuestaSaldo | null>(null);

  // La fecha de corte no puede ser futura ni anterior a la apertura de caja
  const errorFecha = !caja.abierta
    ? ""
    : corte === ""
    ? "Selecciona una fecha de corte."
    : corte > hoyISO()
    ? MENSAJES.corteFutura
    : corte < caja.fecha
    ? MENSAJES.corteAnterior(caja.fecha)
    : desde !== "" && desde < caja.fecha
    ? `La fecha inicial no puede ser anterior a la apertura de caja (${fechaCorta(caja.fecha)}).`
    : desde !== "" && desde > corte
    ? "La fecha inicial no puede ser posterior a la fecha de corte."
    : "";

  // La consulta se vuelve a ejecutar cuando cambia cualquiera de estos valores
  const clave = `${corte}|${desde}|${intento}|${cajaMovs.length}|${caja.fecha}|${caja.monto}`;

  useEffect(() => {
    if (!caja.abierta || errorFecha) return;
    let vigente = true;
    consultarSaldoApi(corte, desde, caja, cajaMovs)
      .then((datos) => {
        if (vigente) setRespuesta({ clave, datos });
      })
      .catch(() => {
        if (vigente) setRespuesta({ clave, datos: null });
      });
    return () => {
      vigente = false;
    };
  }, [clave, corte, desde, caja, cajaMovs, errorFecha]);

  const actual = respuesta !== null && respuesta.clave === clave ? respuesta : null;
  const datos = actual?.datos ?? null;
  const cargando = actual === null;

  // El backend genera el archivo (GET /caja/saldo/exportar): PDF con el nombre del
  // edificio, quién lo emite y la fecha de emisión, y Excel (.xlsx)
  const [exportando, setExportando] = useState<"pdf" | "excel" | null>(null);

  async function exportar(formato: "pdf" | "excel", d: ResultadoSaldo) {
    if (exportando) return;
    if (d.periodo.length === 0) {
      alert(MENSAJES.sinDatosExportar);
      return;
    }
    setExportando(formato);
    try {
      await exportarSaldoCaja(formato, corte, desde || undefined);
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo exportar. Intenta nuevamente.");
    } finally {
      setExportando(null);
    }
  }

  // Sin apertura no se muestra ningún saldo
  if (!caja.abierta) {
    return (
      <div className="panel">
        <div className="empty-state">
          {MENSAJES.cajaSinAbrir}
          {esAdmin && (
            <div style={{ marginTop: 12 }}>
              <button className="btn btn-primary" onClick={irAMovimientos}>Abrir caja</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {errorFecha ? (
        <div className="alert alert-error" style={{ marginBottom: 20 }}>{errorFecha}</div>
      ) : cargando ? (
        <div className="panel"><div className="empty-state">{MENSAJES.cargandoSaldo}</div></div>
      ) : datos === null ? (
        <div className="panel">
          <div className="empty-state">
            {MENSAJES.errorSaldo}
            <div style={{ marginTop: 12 }}>
              <button className="btn btn-primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <TarjetaSaldo
            etiqueta="Saldo de caja"
            monto={bs(datos.final)}
            detalle={`Al ${fechaCorta(corte)}`}
            nota={`Actualizado: ${datos.calculadoEn}`}
            insignia={datos.final === 0 ? <span className="tag">Caja sin fondos</span> : undefined}
          />

          <div className="metric-grid">
            <div className="metric-card">
              <div className="metric-icon"><BuildingIcon size={20} /></div>
              <span>Saldo inicial</span>
              <strong>{bs(datos.inicial)}</strong>
              <small>{desde ? `Al ${fechaCorta(diaAnterior(desde))}` : `Apertura del ${fechaCorta(caja.fecha)}`}</small>
            </div>
            <div className="metric-card">
              <div className="metric-icon soft"><PlusIcon size={20} /></div>
              <span>Total de entradas</span>
              <strong>{bs(datos.entradas)}</strong>
              <small>Período consultado</small>
            </div>
            <div className="metric-card">
              <div className="metric-icon attention"><WalletIcon size={20} /></div>
              <span>Total de salidas</span>
              <strong>{bs(datos.salidas)}</strong>
              <small>Período consultado</small>
            </div>
            <div className="metric-card">
              <div className="metric-icon soft"><CheckIcon size={20} /></div>
              <span>Saldo final</span>
              <strong>{bs(datos.final)}</strong>
              <small>Al {fechaCorta(corte)}</small>
            </div>
          </div>

          {/* COMPLEMENTO: flujo de caja del período. Se puede eliminar esta sección. */}
          <section className="panel" style={{ margin: "20px 0" }}>
  <div className="panel-toolbar">
    <div>
      <h3>Evolución del saldo</h3>
      <p>Saldo de caja a lo largo del período consultado, sin contar movimientos anulados.</p>
    </div>
  </div>
  <div style={{ padding: "12px 20px 20px" }}>
    <GraficoEvolucionSaldo serie={datos.serie} />
  </div>
</section>
          <section className="panel" style={{ margin: "20px 0" }}>
            <div className="panel-toolbar">
              <div>
                <h3>Flujo de caja del período</h3>
                <p>Entradas y salidas vigentes, sin contar movimientos anulados.</p>
              </div>
            </div>
            <div style={{ padding: "6px 24px 22px" }}>
              {([["Entradas", datos.entradas, "#6E9B61"], ["Salidas", datos.salidas, "#C13333"]] as const).map(([nombre, valor, color]) => (
                <div key={nombre} style={{ margin: "10px 0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                    <span>{nombre}</span><strong>{bs(valor)}</strong>
                  </div>
                  <div style={{ background: "#F1ECE8", borderRadius: 6, height: 12 }}>
                    <div style={{ width: `${(valor / Math.max(datos.entradas, datos.salidas, 1)) * 100}%`, background: color, height: 12, borderRadius: 6 }} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-toolbar">
              <div>
                <h3>Últimos movimientos</h3>
                <p>Los 10 movimientos más recientes hasta la fecha de corte.</p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn btn-secondary" disabled={exportando !== null} onClick={() => exportar("pdf", datos)}>
                  <FileIcon size={16} /> {exportando === "pdf" ? "Generando…" : "Exportar PDF"}
                </button>
                <button className="btn btn-secondary" disabled={exportando !== null} onClick={() => exportar("excel", datos)}>
                  <FileIcon size={16} /> {exportando === "excel" ? "Generando…" : "Exportar Excel"}
                </button>
              </div>
            </div>
            {datos.ultimos.length === 0 ? (
              <div className="empty-state">No hay movimientos de caja hasta la fecha de corte.</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Fecha</th><th>Tipo</th><th>Origen</th><th>Concepto</th><th>Monto</th></tr>
                  </thead>
                  <tbody>
                    {datos.ultimos.map((m) => (
                      <tr key={m.numero} style={m.anulado ? { opacity: 0.55 } : undefined}>
                        <td>{fechaCorta(m.fecha)}</td>
                        <td><EtiquetaTipo tipo={m.tipo} /></td>
                        <td><span className="tag">{m.origen}</span></td>
                        <td>{m.concepto}</td>
                        <td><ImporteCaja mov={m} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ padding: "12px 20px" }}>
              <button className="btn btn-secondary" onClick={irAMovimientos}>Ver todos los movimientos</button>
            </div>
          </section>
        </>
      )}
    </>
  );
}

// =====================================================================
// 10. PESTAÑA "MOVIMIENTOS DE CAJA"
// =====================================================================

function PestanaMovCaja({ esAdmin, caja, setCaja, cajaMovs, setCajaMovs }: {
  esAdmin: boolean;
  caja: Caja;
  setCaja: React.Dispatch<React.SetStateAction<Caja>>;
  cajaMovs: MovCaja[];
  setCajaMovs: React.Dispatch<React.SetStateAction<MovCaja[]>>;
}) {
  const saldoActual = saldoVigente(caja.monto, cajaMovs);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  // Filtros
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [tipoF, setTipoF] = useState("");
  const [origenF, setOrigenF] = useState("");
  const [pagina, setPagina] = useState(1);

  // Apertura de caja
  const [aMonto, setAMonto] = useState("");
  const [aFecha, setAFecha] = useState(hoyISO());
  const [aIntentado, setAIntentado] = useState(false);
  const [aGuardando, setAGuardando] = useState(false);
  const [aServidor, setAServidor] = useState("");

  // Anulación
  const [objetivo, setObjetivo] = useState<MovCaja | null>(null);
  const [motivo, setMotivo] = useState("");
  const [anulIntentado, setAnulIntentado] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [errorAnulacion, setErrorAnulacion] = useState("");

  // ---------- Apertura ----------
  const montoApertura = validarMonto(aMonto, "monto inicial", true);
  const errorFechaApertura =
    aFecha === "" ? MENSAJES.campoObligatorio("fecha") : aFecha > hoyISO() ? "La fecha de apertura no puede ser futura." : "";

  async function abrirCaja() {
    if (aGuardando) return;
    setAIntentado(true);
    if (montoApertura.valor === null || errorFechaApertura) return;
    setAGuardando(true);
    setAServidor("");
    try {
      const nueva = await abrirCajaApi(montoApertura.valor, aFecha, caja);
      setCaja(nueva);
      setAviso({ tipo: "ok", texto: `Caja abierta el ${fechaCorta(nueva.fecha)} con un saldo inicial de ${bs(nueva.monto)}.` });
    } catch (e) {
      setAServidor(e instanceof Error ? e.message : "No se pudo abrir la caja. Intenta nuevamente.");
    } finally {
      setAGuardando(false);
    }
  }

  // ---------- Anulación ----------
  const saldoTrasAnular = objetivo ? r2(saldoActual + (objetivo.tipo === "ENTRADA" ? -objetivo.monto : objetivo.monto)) : 0;
  const anulacionNegativa = objetivo !== null && saldoTrasAnular < 0;
  const errorMotivo = validarMotivo(motivo);

  function abrirAnulacion(mov: MovCaja) {
    setObjetivo(mov);
    setMotivo("");
    setAnulIntentado(false);
    setErrorAnulacion("");
    setAviso(null);
  }
  async function confirmarAnulacion() {
    if (anulando || !objetivo) return;
    setAnulIntentado(true);
    if (errorMotivo || anulacionNegativa) return;
    const numero = objetivo.numero;
    setAnulando(true);
    setErrorAnulacion("");
    try {
      const res = await anularMovCajaApi(numero, motivo.trim(), caja, cajaMovs);
      setCajaMovs((prev) => [...prev.map((x) => (x.numero === numero ? { ...x, anulado: res.anulado } : x)), res.contrario]);
      setObjetivo(null);
      setAviso({ tipo: "ok", texto: MENSAJES.movimientoAnulado(numero) });
    } catch (e) {
      setErrorAnulacion(e instanceof Error ? e.message : "No se pudo anular el movimiento. Intenta nuevamente.");
    } finally {
      setAnulando(false);
    }
  }

  // ---------- Filtros y paginación ----------
  const filtrados = cajaMovs
    .filter(
      (x) =>
        (desde === "" || x.fecha >= desde) &&
        (hasta === "" || x.fecha <= hasta) &&
        (tipoF === "" || x.tipo === tipoF) &&
        (origenF === "" || x.origen === origenF)
    )
    .sort(masRecientes);
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);
  const rangoInvalido = desde !== "" && hasta !== "" && desde > hasta;

  function limpiarFiltros() {
    setDesde("");
    setHasta("");
    setTipoF("");
    setOrigenF("");
    setPagina(1);
  }

  const bannerAviso = aviso && (
    <div className={aviso.tipo === "ok" ? "alert alert-success" : "alert alert-error"} style={{ marginBottom: 16 }}>
      {aviso.texto}
    </div>
  );

  // ---------- Caja sin abrir ----------
  if (!caja.abierta) {
    return (
      <>
        {bannerAviso}
        {esAdmin ? (
          <section className="panel">
            <div className="panel-toolbar">
              <div>
                <h3>Apertura de caja</h3>
                <p>{MENSAJES.cajaSinAbrirAdmin}</p>
              </div>
            </div>
            <div className="modal-form" style={{ paddingTop: 8 }}>
              <div className="form-grid">
                <label className="field">
                  <span>Monto inicial (Bs.) <b>*</b></span>
                  <input value={aMonto} inputMode="decimal" onChange={(e) => setAMonto(e.target.value)} placeholder="Ej. 2000,00 (puede ser 0)" />
                  {(aIntentado || aMonto !== "") && montoApertura.error && <small style={ERR}>{montoApertura.error}</small>}
                </label>
                <label className="field">
                  <span>Fecha de apertura <b>*</b></span>
                  <input type="date" max={hoyISO()} value={aFecha} onChange={(e) => setAFecha(e.target.value)} />
                  {errorFechaApertura && <small style={ERR}>{errorFechaApertura}</small>}
                </label>
              </div>
              {aServidor && <div className="alert alert-error" style={{ marginTop: 12 }}>{aServidor}</div>}
              <div className="modal-actions">
                <button className="btn btn-primary" disabled={aGuardando} onClick={abrirCaja}>
                  {aGuardando ? "Guardando…" : "Abrir caja"}
                </button>
              </div>
            </div>
          </section>
        ) : (
          <div className="panel"><div className="empty-state">{MENSAJES.cajaSinAbrir}</div></div>
        )}
      </>
    );
  }

  return (
    <>
      {bannerAviso}

      {/* Saldo destacado */}
      <TarjetaSaldo
        etiqueta="Saldo de caja"
        monto={bs(saldoActual)}
        detalle={`Caja abierta el ${fechaCorta(caja.fecha)}`}
      />

      <section className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-toolbar">
          <div>
            <h3>Filtros</h3>
            <p>Combina rango de fechas, tipo y origen.</p>
          </div>
          <button className="btn btn-secondary" onClick={limpiarFiltros}>Limpiar filtros</button>
        </div>
        <div className="modal-form" style={{ paddingTop: 8 }}>
          <div className="form-grid">
            <label className="field">
              <span>Desde</span>
              <input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setPagina(1); }} />
            </label>
            <label className="field">
              <span>Hasta</span>
              <input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); setPagina(1); }} />
            </label>
            <label className="field">
              <span>Tipo</span>
              <select value={tipoF} onChange={(e) => { setTipoF(e.target.value); setPagina(1); }}>
                <option value="">Todos</option>
                <option value="ENTRADA">Entrada</option>
                <option value="SALIDA">Salida</option>
              </select>
            </label>
            <label className="field">
              <span>Origen</span>
              <select value={origenF} onChange={(e) => { setOrigenF(e.target.value); setPagina(1); }}>
                <option value="">Todos</option>
                {ORIGENES_CAJA.map((o) => <option key={o}>{o}</option>)}
              </select>
            </label>
          </div>
          {rangoInvalido && <div className="alert alert-error" style={{ marginTop: 12 }}>La fecha inicial no puede ser posterior a la fecha final.</div>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-toolbar">
          <div>
            <h3>Movimientos de caja</h3>
            <p>Los movimientos no se eliminan: se anulan y permanecen en el historial.</p>
          </div>
        </div>
        {filtrados.length === 0 ? (
          <div className="empty-state">{MENSAJES.sinResultados}</div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Número</th><th>Fecha</th><th>Tipo</th><th>Origen</th><th>Concepto</th><th>Monto</th><th>Saldo posterior</th><th>Estado</th>
                    {esAdmin && <th>Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((x) => (
                    <tr key={x.numero} style={x.anulado ? { opacity: 0.55 } : undefined}>
                      <td>{x.numero}</td>
                      <td>{fechaCorta(x.fecha)}</td>
                      <td><EtiquetaTipo tipo={x.tipo} /></td>
                      <td><span className="tag">{x.origen}</span></td>
                      <td>{x.concepto}</td>
                      <td><ImporteCaja mov={x} /></td>
                      <td>{bs(x.saldoPosterior)}</td>
                      <td>{x.anulado ? <span className="tag">Anulado</span> : "Vigente"}</td>
                      {esAdmin && (
                        <td>
                          {x.anulado ? (
                            <span style={MUTED}>Anulado por {x.anulado.usuario}</span>
                          ) : x.anulaA ? (
                            <span style={MUTED}>Anula a {x.anulaA}</span>
                          ) : x.origen === "Manual" ? (
                            <button className="btn btn-secondary" style={BTN_SM} onClick={() => abrirAnulacion(x)}>Anular</button>
                          ) : (
                            // Los movimientos automáticos no se anulan desde caja
                            <div>
                              <div style={MUTED}>Se anula desde {x.origen}</div>
                              <EnlaceOrigen />
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion
              total={filtrados.length}
              pagina={paginaActual}
              totalPaginas={totalPaginas}
              onCambiar={setPagina}
              singular="movimiento"
              plural="movimientos"
            />
          </>
        )}
      </section>

      {/* ---------- Anulación ---------- */}
      {esAdmin && (
        <Modal open={objetivo !== null} title="Anular movimiento de caja" onClose={() => { if (!anulando) setObjetivo(null); }}>
          {objetivo && (
            <div className="modal-form">
              <div style={FILA}><span>Movimiento</span><strong>{objetivo.numero}</strong></div>
              <div style={FILA}><span>Concepto</span><strong>{objetivo.concepto}</strong></div>
              <div style={FILA}><span>Monto</span><strong>{bs(objetivo.monto)}</strong></div>

              <label className="field" style={{ marginTop: 14 }}>
                <span>Motivo de anulación <b>*</b></span>
                <input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Explica por qué se anula (10 a 255 caracteres)" />
                <small style={MUTED}>{motivo.trim().length}/255 caracteres</small>
                {(anulIntentado || motivo !== "") && errorMotivo && <small style={ERR}>{errorMotivo}</small>}
              </label>

              <div className="alert" style={{ ...AVISO, marginTop: 12 }}>
                {MENSAJES.confirmarAnulacion(objetivo.numero, objetivo.monto, saldoTrasAnular)}
              </div>
              {anulacionNegativa && (
                <p style={{ color: "#9F2727", fontSize: 12, fontWeight: 600, marginTop: 10 }}>
                  {MENSAJES.anulacionNegativa(objetivo.numero, saldoTrasAnular)}
                </p>
              )}
              {errorAnulacion && <div className="alert alert-error" style={{ marginTop: 12 }}>{errorAnulacion}</div>}

              <div className="modal-actions">
                <button className="btn btn-secondary" disabled={anulando} onClick={() => setObjetivo(null)}>Cancelar</button>
                <button className="btn btn-primary" disabled={anulando || anulacionNegativa} onClick={confirmarAnulacion}>
                  {anulando ? "Anulando…" : "Confirmar"}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

// =====================================================================
// 11. PÁGINA
// =====================================================================

const PESTANAS: [Vista, string][] = [
  ["saldo", "Saldo de caja"],
  ["caja", "Movimientos de caja"],
];

export default function CajaPage() {
  const [rol] = useState(readRol);
  const esAdmin = rol.startsWith("ADMIN");
  const puedeConsultar = esAdmin;

  const [vista, setVista] = useState<Vista>("saldo");
  const [caja, setCaja] = useState<Caja>({ abierta: false, fecha: "", monto: 0 });
  const [cajaMovs, setCajaMovs] = useState<MovCaja[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");
  const [recarga, setRecarga] = useState(0);

  // Carga inicial desde el backend (y cada vez que se pulsa "Reintentar")
  useEffect(() => {
    if (!puedeConsultar) return;
    let activo = true;
    cargarTodo()
      .then((d) => {
        if (!activo) return;
        setCaja(d.caja);
        setCajaMovs(d.cajaMovs);
      })
      .catch((e) => {
        if (activo) setErrorCarga(e instanceof Error ? e.message : "No se pudieron cargar los datos.");
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [puedeConsultar, recarga]);

  function reintentar() {
    setCargando(true);
    setErrorCarga("");
    setRecarga((n) => n + 1);
  }

  if (!puedeConsultar) {
    return (
      <DashboardLayout active="caja">
        <div className="panel">
          <div className="empty-state">Acceso denegado. No tienes permiso para consultar la caja.</div>
        </div>
      </DashboardLayout>
    );
  }

  if (cargando) {
    return (
      <DashboardLayout active="caja">
        <div className="panel">
          <div className="empty-state">Cargando caja…</div>
        </div>
      </DashboardLayout>
    );
  }

  if (errorCarga) {
    return (
      <DashboardLayout active="caja">
        <div className="panel">
          <div className="empty-state">
            <p>{errorCarga}</p>
            <button className="btn btn-primary" onClick={reintentar}>Reintentar</button>
          </div>
        </div>
      </DashboardLayout>
    );
  }


  return (
    <DashboardLayout active="caja">
      <div className="page-header">
        <div>
          <p className="eyebrow">EP-04 · CAJA</p>
          <h1>Caja</h1>
          <p>
            Control del efectivo de caja del edificio: saldo, apertura y movimientos.
          </p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {PESTANAS.map(([id, texto]) => (
          <button key={id} className={vista === id ? "filter-chip active" : "filter-chip"} aria-pressed={vista === id} onClick={() => setVista(id)}>
            {texto}
          </button>
        ))}
      </div>

      {vista === "saldo" && (
        <PestanaSaldo esAdmin={esAdmin} caja={caja} cajaMovs={cajaMovs} irAMovimientos={() => setVista("caja")} />
      )}
      {vista === "caja" && (
        <PestanaMovCaja
          esAdmin={esAdmin}
          caja={caja}
          setCaja={setCaja}
          cajaMovs={cajaMovs}
          setCajaMovs={setCajaMovs}
        />
      )}
    </DashboardLayout>
  );
}