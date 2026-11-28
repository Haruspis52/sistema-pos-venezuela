import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.2.1";
export const RELEASE_DATE = "2026-11-28";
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
    "Corrección completa de los scripts de Windows (.bat) con formato CRLF, detección automática de Node.js y compatibilidad en equipos Windows 64 bits.",
    "Servidor compilado de producción (dist/server.cjs) corregido y desacoplado de Vite/Rollup para evitar cierres y bloqueos de Smart App Control en Windows 11.",
    "Regeneración de favicon.ico en formato .ICO real multiresolución (16px a 256px) para accesos directos de Windows y corrección de rutas de íconos en producción.",
    "Configuración allowScripts en package.json para instalación limpia con versiones recientes de npm.",
    "Cuentas en Espera, Calculadora de Vuelto Mixto (USD + Bs.), semáforo de stock, paleta rápida (Ctrl + K) y sincronización de licencias con Firebase Firestore.",
  ],
};
