import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.3.5";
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
    "Nuevo lanzador silencioso 100% Node.js (scripts/iniciar_silencioso.cjs) para el acceso directo del escritorio, eliminando fallos de WinHTTP/VBScript y registrando diagnóstico real en datos_locales/server_startup.log.",
    "Actualizador scripts/actualizar_sistema.bat universal: funciona tanto en repositorios Git como en instalaciones descargadas en ZIP sin borrar datos_locales.",
    "Protección de datos_locales en .gitignore y actualizador ZIP, bloqueo contra actualizaciones simultáneas y limpieza real del snapshot en disco al restablecer de fábrica.",
    "Arranque instantáneo en Windows sin PowerShell y eliminación total del bucle de recarga automática cada 2 segundos.",
    "Batería de 36 pruebas automatizadas (Vitest) para validar cálculos fiscales SENIAT, licencias, tarifas dinámicas, respaldos e integridad de producción.",
  ],
};
