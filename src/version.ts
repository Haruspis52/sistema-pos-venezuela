import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.3.0";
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
    "Gestión automática de licencias en 3 estados (ACTIVO, RENOVAR y SUSPENDIDO) con renovación atómica de +1 mes y suspensión automática al vencer en Firebase.",
    "Tarifas mensuales y datos de cobro (Pago Móvil y WhatsApp) dinámicos y centralizados en tiempo real desde la nube para todos los equipos.",
    "Opción de exportación de inventario (Excel / CSV) directamente desde la pantalla de bloqueo para garantizar la portabilidad de datos del cliente.",
    "Mejoras visuales de contraste y legibilidad en menús desplegables, selector de fechas del Dashboard y pantalla de verificación de licencia.",
    "Interfaz de cliente más limpia al retirar opciones técnicas de instalación que no requiere el usuario final.",
  ],
};
