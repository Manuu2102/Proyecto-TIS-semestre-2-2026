"use client";
import { useEffect, useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { PagarDeudaModal } from "../../../components/PagarDeudaModal";
import {
  ESTADOS,
  MUTED,
  bs,
  cargarDeudasApi,
  cargarExpensasPagadasApi,
  cargarSaldoFavorApi,
  extrasDe,
  fechaLarga,
  montoExpensa,
  nombrePeriodo,
  pagoConjunto,
  type Deuda,
  type ExpensaPagada,
  type PagoAbierto,
} from "../../../lib/mi-cuenta";

type Fila = ({ tipo: "deuda" } & Deuda) | ({ tipo: "pagada" } & ExpensaPagada);

/** Extras de una expensa con su concepto, debajo del período. */
function ListaExtras({ fila }: { fila: Pick<Deuda, "desglose" | "soloExtras"> }) {
  const extras = extrasDe(fila);
  if (extras.length === 0) return null;
  return (
    <ul className="me-extras">
      {extras.map((e, i) => (
        <li key={`${e.concepto}-${i}`}>
          <span>{e.concepto}</span>
          <b className="money">{bs(e.monto)}</b>
        </li>
      ))}
    </ul>
  );
}

// Expensas del copropietario (con sus extras): la del mes y el historial de pagos
export default function MisExpensasPage() {
  const [deudas, setDeudas] = useState<Deuda[]>([]);
  const [pagadas, setPagadas] = useState<ExpensaPagada[]>([]);
  const [saldoFavor, setSaldoFavor] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [pago, setPago] = useState<PagoAbierto | null>(null);

  // Al cambiar `version` se vuelven a pedir los datos (después de enviar un comprobante)
  const [version, setVersion] = useState(0);

  useEffect(() => {
    Promise.all([cargarDeudasApi(), cargarExpensasPagadasApi(), cargarSaldoFavorApi()])
      .then(([d, p, s]) => {
        setDeudas(d);
        setPagadas(p);
        setSaldoFavor(s);
        setError("");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar tus expensas."))
      .finally(() => setCargando(false));
  }, [version]);

  const variosDeptos = new Set([...deudas, ...pagadas].map((d) => d.departamento)).size > 1;

  // La tarjeta superior muestra la expensa más reciente (o los extras, si solo hay extras)
  const conExpensa = deudas.filter((d) => !d.soloExtras);
  const actual =
    conExpensa.length > 0 ? conExpensa[conExpensa.length - 1] : deudas.length > 0 ? deudas[deudas.length - 1] : null;
  const pagoActual = actual ? pagoConjunto(actual, deudas, variosDeptos) : null;
  const totalActual = pagoActual ? pagoActual.lineas.reduce((s, l) => s + l.monto, 0) + pagoActual.mora : 0;
  const extrasActual = pagoActual ? pagoActual.lineas.filter((l) => l.esExtra) : [];
  // Solo informativo: todo lo que debe (expensas, extras y mora), incluido lo que está en revisión
  const deudaTotal = deudas.reduce((s, d) => s + d.total, 0);

  // Historial: de la más reciente a la más antigua
  const filas: Fila[] = [
    ...deudas.map((d) => ({ tipo: "deuda" as const, ...d })),
    ...pagadas.map((p) => ({ tipo: "pagada" as const, ...p })),
  ].sort((a, b) => b.vence.localeCompare(a.vence));

  const abrirPago = (deuda: Deuda) => setPago(pagoConjunto(deuda, deudas, variosDeptos));

  return (
    <DashboardLayout active="mis-expensas">
      <div className="page-header">
        <div>
          <h1>Expensas</h1>
          <p>Tus expensas con sus extras. Al pagar, se paga todo junto: expensa, extras y mora.</p>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
      {aviso && <div className="alert alert-success" style={{ marginBottom: 16 }}>{aviso}</div>}

      {/* Expensa del mes, con sus extras */}
      <section className="panel me-actual">
        {cargando ? (
          <p style={MUTED}>Cargando…</p>
        ) : actual && pagoActual ? (
          <>
            <div className="me-actual-info">
              <h2>
                {actual.soloExtras ? "Extras pendientes" : nombrePeriodo(actual.periodo)}
                {variosDeptos && <span style={{ ...MUTED, marginLeft: 8 }}>Dpto. {actual.departamento}</span>}
              </h2>
              <p style={{ ...MUTED, margin: 0 }}>Vence el {fechaLarga(actual.vence)}</p>

              <div className="me-desglose">
                {pagoActual.lineas
                  .filter((l) => !l.esExtra)
                  .map((l) => (
                    <div key={l.concepto}>
                      <span>{l.concepto}</span>
                      <b className="money">{bs(l.monto)}</b>
                    </div>
                  ))}
                {extrasActual.map((l, i) => (
                  <div key={`${l.concepto}-${i}`} className="extra">
                    <span>Extra · {l.concepto}</span>
                    <b className="money">{bs(l.monto)}</b>
                  </div>
                ))}
                {pagoActual.mora > 0 && (
                  <div className="mora">
                    <span>Mora</span>
                    <b className="money">{bs(pagoActual.mora)}</b>
                  </div>
                )}
              </div>
            </div>
            <div className="me-actual-total">
              <div style={{ textAlign: "right" }}>
                <p style={{ ...MUTED, margin: "0 0 4px" }}>Deuda total</p>
                <strong className="money" style={{ fontSize: 24 }}>{bs(deudaTotal)}</strong>
                <p style={{ ...MUTED, margin: "4px 0 0" }}>
                  {deudas.length} {deudas.length === 1 ? "pendiente" : "pendientes"} · esta expensa {bs(totalActual)}
                </p>
                <p style={{ ...MUTED, margin: "2px 0 0" }}>Paga cada expensa desde el historial.</p>
              </div>
            </div>
          </>
        ) : (
          <div>
            <h2 style={{ margin: "0 0 8px", fontSize: 19 }}>Estás al día</h2>
            <p style={{ ...MUTED, margin: 0 }}>No tienes expensas ni extras pendientes.</p>
          </div>
        )}
      </section>

      {/* Historial */}
      <section className="panel">
        <div className="panel-toolbar">
          <div>
            <h3>Historial de expensas y extras</h3>
            <p>Las expensas se pagan en orden, de la más antigua a la más reciente. Los extras se pagan junto con la expensa.</p>
          </div>
        </div>

        {!cargando && filas.length === 0 ? (
          <div className="empty-state">Todavía no tienes expensas registradas.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Período y extras</th>
                  <th style={{ textAlign: "right" }}>Monto</th>
                  <th>Vence</th>
                  <th>Pagado el</th>
                  <th>Método</th>
                  <th>Estado</th>
                  <th style={{ textAlign: "right" }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => {
                  const estado = ESTADOS[f.tipo === "pagada" ? "pagada" : f.estado];
                  const extras = extrasDe(f);
                  return (
                    <tr key={`${f.tipo}-${f.id}`}>
                      <td>
                        <strong>
                          {f.soloExtras ? `Extras · ${nombrePeriodo(f.periodo)}` : nombrePeriodo(f.periodo)}
                        </strong>
                        {variosDeptos && <small>Dpto. {f.departamento}</small>}
                        <ListaExtras fila={f} />
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <span className="money" style={{ fontWeight: 600 }}>{bs(f.monto)}</span>
                        {!f.soloExtras && extras.length > 0 && (
                          <small style={{ display: "block", ...MUTED, fontSize: 10 }}>
                            expensa {bs(montoExpensa(f))} + extras {bs(f.monto - montoExpensa(f))}
                          </small>
                        )}
                        {f.mora > 0 && <small style={{ display: "block", ...MUTED, fontSize: 10 }}>+ mora {bs(f.mora)}</small>}
                      </td>
                      <td>{fechaLarga(f.vence)}</td>
                      <td>{f.tipo === "pagada" ? fechaLarga(f.pagadoEl) : "—"}</td>
                      <td>{f.tipo === "pagada" ? f.metodo : "—"}</td>
                      <td>
                        <span className={estado.clase}>{estado.texto}</span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {f.tipo === "deuda" && f.estado !== "en_revision" ? (
                          <button className="btn btn-primary btn-sm" onClick={() => abrirPago(f)}>Pagar</button>
                        ) : (
                          <span style={MUTED}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pago && (
        <PagarDeudaModal
          key={pago.idsDeudas.join()}
          pago={pago}
          saldoFavor={saldoFavor}
          onClose={() => setPago(null)}
          onEnviado={(mensaje) => {
            setAviso(mensaje);
            setPago(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </DashboardLayout>
  );
}
