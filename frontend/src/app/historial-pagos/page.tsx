"use client";

import { useState } from "react";
import { DashboardLayout } from "../../../components/DashboardLayout";
import { BuildingIcon, UsersIcon } from "../../../components/Icons";
import { VistaDepartamentos } from "./vista-departamentos";
import { VistaUsuarios } from "./vista-usuarios";

type Vista = "departamentos" | "usuarios";

export default function HistorialPagos() {
  const [vista, setVista] = useState<Vista>("departamentos");

  return (
    <DashboardLayout active="historial-pagos">
      <div className="page-header">
        <div>
          <p className="eyebrow">FINANZAS · TRAZABILIDAD</p>
          <h1>Historial de pagos</h1>
          <p>Consulta los pagos de expensas y los pagos anticipados por departamento o por usuario.</p>
        </div>
      </div>

      <div className="hp-tabs" role="tablist" aria-label="Tipo de historial">
        <button
          role="tab"
          aria-selected={vista === "departamentos"}
          className={vista === "departamentos" ? "hp-tab active" : "hp-tab"}
          onClick={() => setVista("departamentos")}
        >
          <BuildingIcon size={17} />
          Departamentos
        </button>
        <button
          role="tab"
          aria-selected={vista === "usuarios"}
          className={vista === "usuarios" ? "hp-tab active" : "hp-tab"}
          onClick={() => setVista("usuarios")}
        >
          <UsersIcon size={17} />
          Usuarios
        </button>
      </div>

      {vista === "departamentos" ? <VistaDepartamentos /> : <VistaUsuarios />}
    </DashboardLayout>
  );
}
