"use client";
import { ChangeEvent, useEffect, useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { BuildingIcon, CameraIcon, CheckIcon, CreditCardIcon, FileIcon, LayoutIcon, WalletIcon } from "../../../components/Icons";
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

// Igual que en el pago de expensas: el método solo decide si se muestra el QR (no se envía al backend)
type Metodo = "qr" | "transferencia";
const METODOS: { valor: Metodo; texto: string }[] = [
  { valor: "qr", texto: "Pago con QR" },
  { valor: "transferencia", texto: "Transferencia bancaria" },
];

// Pagos anticipados: el residente paga por QR o transferencia un monto a cuenta de sus expensas y envía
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
  const [metodo, setMetodo] = useState<Metodo | "">("");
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
    if (!metodo) return setError("Elige el método de pago.");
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
          <p>Paga por adelantado con el QR del edificio o por transferencia bancaria. Lo aprobado queda como saldo a favor y se usa para tus expensas.</p>
        </div>
      </div>

      {errorCarga && <div className="alert alert-error" style={{ marginBottom: 16 }}>{errorCarga}</div>}

      <div className="metric-row">
        <div className="metric-card">
          <div className="metric-icon"><WalletIcon size={20} /></div>
          <div><span>Saldo a favor</span><strong>{saldo === null ? "…" : bs(saldo)}</strong></div>
        </div>
        <div className="metric-card">
          <div className="metric-icon soft"><FileIcon size={20} /></div>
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
            <p>Lo que envíes llega a la administración; al aprobarse se suma a tu saldo a favor.</p>
          </div>
        </div>

        <ol className="ant-pasos">
          {["Elige cómo pagar", "Paga y guarda el comprobante", "Envía la foto y espera la aprobación"].map((t, i) => (
            <li key={t}><b>{i + 1}</b><span>{t}</span></li>
          ))}
        </ol>

        <div className="ant-cuerpo">
          {/* Columna izquierda: método y cómo pagar */}
          <div className="ant-col">
            <p className="ant-titulo">Método de pago <b>*</b></p>
            <div className="ant-metodos" role="radiogroup" aria-label="Método de pago">
              {METODOS.map((m) => (
                <button
                  key={m.valor}
                  type="button"
                  role="radio"
                  aria-checked={metodo === m.valor}
                  className={`ant-metodo ${metodo === m.valor ? "activo" : ""}`}
                  onClick={() => setMetodo(m.valor)}
                >
                  <span className="ant-metodo-icono">
                    {m.valor === "qr" ? <LayoutIcon size={20} /> : <BuildingIcon size={20} />}
                  </span>
                  <span className="ant-metodo-texto">
                    <strong>{m.texto}</strong>
                    <small>{m.valor === "qr" ? "Escanea el QR del edificio" : "Desde tu banco o app bancaria"}</small>
                  </span>
                  <span className="ant-metodo-check">{metodo === m.valor && <CheckIcon size={14} />}</span>
                </button>
              ))}
            </div>

            <div className="ant-pago">
              {metodo === "qr" ? (
                qr ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element -- blob: del QR, no lo optimiza Next */}
                    <img src={qr} alt="QR de cobro del edificio" className="ant-qr" />
                    <small>Escanéalo con tu app bancaria y paga el monto que quieras adelantar.</small>
                  </>
                ) : (
                  <small>{errorQr || "Cargando QR…"}</small>
                )
              ) : metodo === "transferencia" ? (
                <>
                  <span className="ant-pago-icono"><BuildingIcon size={26} /></span>
                  <strong>Transferencia bancaria</strong>
                  <small>Haz la transferencia por el monto que quieras adelantar y guarda la foto del comprobante.</small>
                </>
              ) : (
                <>
                  <span className="ant-pago-icono"><CreditCardIcon size={26} /></span>
                  <small>Elige un método de pago para ver cómo pagar.</small>
                </>
              )}
            </div>
          </div>

          {/* Columna derecha: datos del pago */}
          <div className="ant-col ant-form">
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
              <span>Monto pagado <b>*</b></span>
              <div className="ant-monto">
                <em>Bs.</em>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={monto}
                  onChange={(e) => setMonto(e.target.value)}
                  placeholder="0.00"
                />
              </div>
            </label>

            <div className="field">
              <span>Foto del comprobante <b>*</b></span>
              <label className={`ant-archivo ${foto ? "listo" : ""}`}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={elegirFoto} key={version} />
                <span className="ant-archivo-icono">{foto ? <CheckIcon size={18} /> : <CameraIcon size={18} />}</span>
                <span className="ant-archivo-texto">
                  <strong>{foto ? foto.name : "Subir foto del comprobante"}</strong>
                  <small>{foto ? "Toca para cambiarla" : "PNG, JPG o WEBP · máximo 5 MB"}</small>
                </span>
              </label>
            </div>

            <button className="btn btn-primary ant-enviar" onClick={enviar} disabled={enviando || departamentos.length === 0}>
              {enviando ? "Enviando…" : "Enviar petición"}
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-toolbar">
          <div>
            <h3>Historial de pagos anticipados</h3>
            <p>Tus peticiones por QR o transferencia y los anticipos que registró la administración.</p>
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
