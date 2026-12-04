import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.4.0";
export const RELEASE_DATE = "2026-12-03";
export const DEFAULT_GITHUB_REPO = "Haruspis52/sistema-pos-venezuela";

export interface VersionInfo {
  version: string;
  releaseDate: string;
  changelog: string[];
}

export const CURRENT_VERSION_INFO: VersionInfo = {
  version: APP_VERSION,
  releaseDate: RELEASE_DATE,
  changelog: [
    "Nuevo módulo de Venta por Peso / Granel (Kg, g, Lt, ml, m, cm) en Edición Bodega y Edición Fiscal con configuración directa desde el inventario.",
    "Calculadora rápida en caja para despachar por peso/subunidad con botones rápidos o por monto en Dólares ($) / Bolívares (Bs) calculando el peso exacto y descontando del stock.",
    "Soporte automático para etiquetas de balanza comercial (EAN-13 con prefijos 20–29) en el lector de códigos de barras.",
    "Precisión de hasta 3 decimales en ambos POS, tickets térmicos (58mm/80mm), facturas fiscales, Libro de Ventas y Kardex sin errores de redondeo.",
    "Batería ampliada a 43 pruebas automatizadas (Vitest) validando ventas por peso, conversión por monto, etiquetas de balanza, cálculos fiscales SENIAT y licencias.",
  ],
};
