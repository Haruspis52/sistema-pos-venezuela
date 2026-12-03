import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.3.3";
export const RELEASE_DATE = "2026-12-02";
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
    "Arranque confiable en Windows a la primera: los lanzadores ahora esperan confirmación real de /api/health antes de abrir la ventana, evitan conflictos de puerto duplicado y registran diagnóstico en datos_locales/server_startup.log.",
    "Batería de pruebas automatizadas (Vitest) para validar cálculos fiscales SENIAT (IVA 16%, IGTF 3% y pago mixto), licencias, tarifas dinámicas, respaldos e integridad de producción.",
    "Corrección crítica del actualizador automático en modo producción (evita pantalla 'Not Found' instalando dependencias completas con --include=dev y respaldando dist/ antes de compilar).",
    "Gestión automática de licencias en 3 estados (ACTIVO, RENOVAR y SUSPENDIDO) con renovación atómica de +1 mes y suspensión automática al vencer en Firebase.",
    "Tarifas mensuales y datos de cobro (Pago Móvil y WhatsApp) dinámicos y centralizados en tiempo real desde la nube para todos los equipos.",
  ],
};
