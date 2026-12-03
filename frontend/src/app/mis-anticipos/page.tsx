"use client";
import { ChangeEvent, useEffect, useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { bs, cargarQrApi, fechaLarga } from "../../../lib/mi-cuenta";
import {
  ESTADOS_ANTICIPO,
  armarHistorial,
  cargarMisAnticiposApi,
  cargarMisDepartamentosApi,
  enviarAnticipoApi,
  type FilaHistorial,
} from "../../../lib/anticipos";

const MONTO_REGEX = /^\d+(\.\d{1,2})?$/;
const NOTA: React.CSSProperties = { color: "#9a918b", fontSize: 11 };

// Pagos anticipados: el residente paga por QR un monto a cuenta de sus expensas y envía
// la foto del comprobante. Cuando la administración lo aprueba queda como saldo a favor.
export default function MisAnticiposPage() {
  const [qr, setQr] = useState<string | null>(null);
  const [errorQr, setErrorQr] = useState("");
  const [departamentos, setDepartamentos] = useState<{ id: string; numero: number }[]>([]);
  const [saldo, setSaldo] = useState<number | null>(null);
  const [historial, setHistorial] = useState<FilaHistorial[] | null>(null);
  const [errorCarga, setErrorCarga] = useState("");
  const [version, setVersion] = useState(0);

  const [idDepartamento, setIdDepartamento] = useState("");
  const [monto, setMonto] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  // QR del edificio y mis departamentos (una vez)
  useEffect(() => {
    let url: string | null = null;
    cargarQrApi()
      .then((u) => {
        url = u;
        setQr(u);
      })
      .catch((e) => setErrorQr(e instanceof Error ? e.message : "No se pudo cargar el QR."));
    cargarMisDepartamentosApi()
      .then((lista) => {
        setDepartamentos(lista);
        if (lista.length === 1) setIdDepartamento(lista[0].id);
      })
      .catch(() => setDepartamentos([]));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  // Saldo e historial (se recarga después de enviar)
  useEffect(() => {
    cargarMisAnticiposApi()
      .then((d) => {
        setSaldo(d.saldo);
        setHistorial(armarHistorial(d));
        setErrorCarga("");
      })
      .catch((e) => setErrorCarga(e instanceof Error ? e.message : "No se pudo cargar el historial."));
  }, [version]);

  function elegirFoto(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0] ?? null;
    setError("");
    if (archivo && !["image/png", "image/jpeg", "image/webp"].includes(archivo.type)) {
      setError("La foto debe ser PNG, JPG o WEBP.");
      e.target.value = "";
      return;
    }
    if (archivo && archivo.size > 5 * 1024 * 1024) {
      setError("La foto supera los 5 MB.");
      e.target.value = "";
      return;
    }
    setFoto(archivo);
  }

  async function enviar() {
    setError("");
    setAviso("");
    if (!idDepartamento) return setError("Elige el departamento.");
    const texto = monto.trim().replace(",", ".");
    if (!MONTO_REGEX.test(texto) || Number(texto) <= 0) {
      return setError("Ingresa un monto mayor a 0, con máximo 2 decimales.");
    }
    if (!foto) return setError("Adjunta la foto del comprobante.");

    setEnviando(true);
    try {
      await enviarAnticipoApi(idDepartamento, Number(texto), foto);
      setAviso(`Petición de pago anticipado por ${bs(Number(texto))} enviada. La administración la revisará.`);
      setMonto("");
      setFoto(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar la petición.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <DashboardLayout active="mis-anticipos">
      <div className="page-header">
        <div>
          <h1>Pagos anticipados</h1>
          <p>Paga por adelantado con el QR del edificio. Lo aprobado queda como saldo a favor y se usa para tus expensas.</p>
        </div>
      </div>

      {errorCarga && <div className="alert alert-error" style={{ marginBottom: 16 }}>{errorCarga}</div>}

      <div className="metric-row">
        <div className="metric-card">
          <div><span>Saldo a favor</span><strong>{saldo === null ? "…" : bs(saldo)}</strong></div>
        </div>
        <div className="metric-card">
          <div>
            <span>En revisión</span>
            <strong>{historial ? historial.filter((f) => f.estado === "en_revision").length : "…"}</strong>
          </div>
        </div>
      </div>

      <section className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-toolbar">
          <div>
            <h3>Solicitar pago anticipado</h3>
            <p>1. Paga el monto con el QR. 2. Sube la foto del comprobante. 3. Espera la aprobación.</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", padding: "0 20px 20px" }}>
          <div style={{ flex: "0 0 220px", textAlign: "center" }}>
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- blob: del QR, no lo optimiza Next
              <img src={qr} alt="QR de cobro del edificio" style={{ width: 220, height: 220, objectFit: "contain", borderRadius: 12, border: "1px solid var(--border)" }} />
            ) : (
              <div className="empty-state" style={{ width: 220, height: 220, display: "grid", placeItems: "center" }}>
                {errorQr || "Cargando QR…"}
              </div>
            )}
          </div>

          <div style={{ flex: "1 1 280px", display: "grid", gap: 14, alignContent: "start" }}>
            {error && <div className="alert alert-error">{error}</div>}
            {aviso && <div className="alert alert-success">{aviso}</div>}

            <label className="field">
              <span>Departamento <b>*</b></span>
              <select value={idDepartamento} onChange={(e) => setIdDepartamento(e.target.value)} disabled={departamentos.length <= 1}>
                {departamentos.length !== 1 && <option value="">{departamentos.length ? "Elige el departamento" : "No tienes departamentos asignados"}</option>}
                {departamentos.map((d) => (
                  <option key={d.id} value={d.id}>Dpto. {d.numero}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Monto pagado (Bs.) <b>*</b></span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                placeholder="0.00"
              />
            </label>

            <label className="field">
              <span>Foto del comprobante <b>*</b></span>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={elegirFoto} key={version} />
              <small style={NOTA}>{foto ? foto.name : "PNG, JPG o WEBP, máximo 5 MB."}</small>
            </label>

            <div>
              <button className="btn btn-primary" onClick={enviar} disabled={enviando || departamentos.length === 0}>
                {enviando ? "Enviando…" : "Enviar petición"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-toolbar">
          <div>
            <h3>Historial de pagos anticipados</h3>
            <p>Tus peticiones por QR y los anticipos que registró la administración.</p>
          </div>
        </div>
        {historial === null ? (
          <div className="empty-state">{errorCarga ? "—" : "Cargando…"}</div>
        ) : historial.length === 0 ? (
          <div className="empty-state">Todavía no hiciste pagos anticipados.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Departamento</th>
                  <th>Origen</th>
                  <th>Monto</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {historial.map((f) => (
                  <tr key={f.id}>
                    <td>{fechaLarga(f.fecha)}</td>
                    <td>{f.departamento ? `Dpto. ${f.departamento}` : "—"}</td>
                    <td>{f.origen}</td>
                    <td>{bs(f.monto)}</td>
                    <td>
                      <span className={ESTADOS_ANTICIPO[f.estado].clase}><i />{ESTADOS_ANTICIPO[f.estado].texto}</span>
                      {f.estado === "rechazada" && f.motivo && (
                        <div style={NOTA}>Motivo: {f.motivo}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </DashboardLayout>
  );
}
