import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.3.4";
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
    "Corrección definitiva del enlace de escritorio (INICIAR_EN_SEGUNDO_PLANO.vbs), arranque instantáneo sin PowerShell y eliminación total del bucle de recarga cada 2 segundos.",
    "Arranque confiable en Windows a la primera: los lanzadores esperan confirmación real de /api/health antes de abrir la ventana y evitan conflictos de puerto duplicado.",
    "Batería de pruebas automatizadas (Vitest) para validar cálculos fiscales SENIAT (IVA 16%, IGTF 3% y pago mixto), licencias, tarifas dinámicas, respaldos e integridad de producción.",
    "Corrección crítica del actualizador automático en modo producción (evita pantalla 'Not Found' instalando dependencias completas con --include=dev y respaldando dist/ antes de compilar).",
    "Gestión automática de licencias en 3 estados (ACTIVO, RENOVAR y SUSPENDIDO) y tarifas/datos de cobro dinámicos desde Firebase.",
  ],
};
