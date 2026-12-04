import packageJson from "../package.json";

export const APP_VERSION = packageJson.version || "3.5.0";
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
    "Motor de base de datos local migrado a SQLite real (datos_locales/pos.db) con migración automática desde db_snapshot.json, escrituras atómicas resistentes a cortes de luz y respaldo/restauración directa de archivos .db y .json.",
    "Activación estricta de licencias exclusivamente contra Firebase Firestore (sin atajos DEMO ni prefijos locales) y reglas de seguridad reforzadas que impiden crear licencias o escalar ediciones desde el equipo cliente.",
    "Protección anti-retroceso de reloj de Windows con verificación de hora real de internet (NTP/HTTP) y control real de días de gracia sin conexión (DESCONECTADO_GRACIA).",
    "Soporte para alta rápida de licencias en Firebase creando únicamente el Client ID (y edición opcional), completando el resto de datos automáticamente en el primer registro del comercio.",
    "Batería ampliada a 55 pruebas automatizadas (Vitest) validando motor SQLite, seguridad de licencias, anti-manipulación de reloj, ventas por peso y cálculos fiscales SENIAT.",
  ],
};
