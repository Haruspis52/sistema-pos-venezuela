import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeRemoteEstado,
  addOneCalendarMonth,
  calculateNextRenewalDate,
  isLicenseDateExpired,
  hasLicenseCompleteBusinessData,
  verifyLicenseOnline,
} from "../src/services/licenseService";
import {
  parseFlexibleDate,
  checkClientLicenseStatus,
  DEFAULT_REMOTE_LICENSE,
  recordVerifiedCloudLicenseSync,
  touchLicenseClockGuard,
  resetLicenseClockGuard,
} from "../src/mockDb";
import type { RemoteClientLicense, LicenseClockGuard } from "../src/types";

describe("Ciclo de Vida de Licencias (ACTIVO / RENOVAR / SUSPENDIDO)", () => {
  describe("normalizeRemoteEstado", () => {
    it("normaliza variantes de texto a ACTIVO, RENOVAR o SUSPENDIDO", () => {
      expect(normalizeRemoteEstado("ACTIVO")).toBe("ACTIVO");
      expect(normalizeRemoteEstado(" activo ")).toBe("ACTIVO");
      expect(normalizeRemoteEstado("RENOVAR")).toBe("RENOVAR");
      expect(normalizeRemoteEstado("renovar_mes")).toBe("RENOVAR");
      expect(normalizeRemoteEstado("SUSPENDIDO")).toBe("SUSPENDIDO");
      expect(normalizeRemoteEstado("suspendida")).toBe("SUSPENDIDO");
      expect(normalizeRemoteEstado(undefined)).toBe("ACTIVO");
      expect(normalizeRemoteEstado("")).toBe("ACTIVO");
    });
  });

  describe("addOneCalendarMonth y calculateNextRenewalDate", () => {
    it("suma 1 mes calendario correctamente incluyendo cambio de año y fin de mes", () => {
      expect(addOneCalendarMonth(new Date(2026, 4, 15))).toBe("2026-06-15");
      expect(addOneCalendarMonth(new Date(2026, 11, 20))).toBe("2027-01-20");
      // 31 de enero -> 28 de febrero (año no bisiesto)
      expect(addOneCalendarMonth(new Date(2026, 0, 31))).toBe("2026-02-28");
      // 31 de enero -> 29 de febrero (año bisiesto 2028)
      expect(addOneCalendarMonth(new Date(2028, 0, 31))).toBe("2028-02-29");
      // 31 de marzo -> 30 de abril
      expect(addOneCalendarMonth(new Date(2026, 2, 31))).toBe("2026-04-30");
    });

    it("si la licencia aún está vigente, suma +1 mes a partir de la fecha de vencimiento actual", () => {
      const ref = new Date(2026, 5, 10, 12, 0, 0); // 2026-06-10
      expect(calculateNextRenewalDate("2026-06-25", ref)).toBe("2026-07-25");
    });

    it("si la licencia ya estaba vencida, suma +1 mes a partir de hoy (no de la fecha vencida)", () => {
      const ref = new Date(2026, 5, 10, 12, 0, 0); // 2026-06-10
      expect(calculateNextRenewalDate("2026-04-01", ref)).toBe("2026-07-10");
    });
  });

  describe("parseFlexibleDate e isLicenseDateExpired", () => {
    it("interpreta formatos YYYY-MM-DD y DD/MM/YYYY", () => {
      const iso = parseFlexibleDate("2026-12-31");
      expect(iso?.getFullYear()).toBe(2026);
      expect(iso?.getMonth()).toBe(11);
      expect(iso?.getDate()).toBe(31);

      const ve = parseFlexibleDate("25/08/2026");
      expect(ve?.getFullYear()).toBe(2026);
      expect(ve?.getMonth()).toBe(7);
      expect(ve?.getDate()).toBe(25);

      expect(parseFlexibleDate("fecha-invalida")).toBeNull();
      expect(parseFlexibleDate("")).toBeNull();
    });

    it("detecta correctamente fechas vencidas vs vigentes", () => {
      const ref = new Date(2026, 5, 15, 10, 0, 0); // 2026-06-15
      expect(isLicenseDateExpired("2026-06-14", ref)).toBe(true);
      expect(isLicenseDateExpired("2026-06-15", ref)).toBe(false); // válido hasta las 23:59:59 del día de corte
      expect(isLicenseDateExpired("2026-07-01", ref)).toBe(false);
      expect(isLicenseDateExpired("", ref)).toBe(false);
    });
  });

  describe("checkClientLicenseStatus", () => {
    const buildLicense = (overrides: Partial<RemoteClientLicense>): RemoteClientLicense => ({
      ...DEFAULT_REMOTE_LICENSE,
      estado_remoto: "ACTIVO",
      ...overrides,
    });

    it("permite acceso y marca ACTIVO cuando faltan más de 7 días", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0)); // 2026-06-01
      try {
        const res = checkClientLicenseStatus(
          buildLicense({ fecha_vencimiento_actual: "2026-06-20" }),
          null
        );
        expect(res.status).toBe("ACTIVO");
        expect(res.permitirAcceso).toBe(true);
        expect(res.bloqueante).toBe(false);
        expect(res.diasRestantes).toBeGreaterThan(7);
      } finally {
        vi.useRealTimers();
      }
    });

    it("marca POR_VENCER sin bloquear cuando faltan 7 días o menos", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0)); // 2026-06-01
      try {
        const res = checkClientLicenseStatus(
          buildLicense({ fecha_vencimiento_actual: "2026-06-05" }),
          null
        );
        expect(res.status).toBe("POR_VENCER");
        expect(res.permitirAcceso).toBe(true);
        expect(res.bloqueante).toBe(false);
        expect(res.diasRestantes).toBeLessThanOrEqual(7);
      } finally {
        vi.useRealTimers();
      }
    });

    it("bloquea el sistema cuando la fecha ya venció", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0)); // 2026-06-10
      try {
        const res = checkClientLicenseStatus(
          buildLicense({ fecha_vencimiento_actual: "2026-06-01" }),
          null
        );
        expect(res.status).toBe("SUSPENDIDO");
        expect(res.permitirAcceso).toBe(false);
        expect(res.bloqueante).toBe(true);
        expect(res.diasRestantes).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("bloquea inmediatamente si estado_remoto es SUSPENDIDO aunque la fecha sea futura", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0));
      try {
        const res = checkClientLicenseStatus(
          buildLicense({
            estado_remoto: "SUSPENDIDO",
            fecha_vencimiento_actual: "2026-12-31",
            motivo_bloqueo: "Pago pendiente de verificación",
          }),
          null
        );
        expect(res.status).toBe("SUSPENDIDO");
        expect(res.permitirAcceso).toBe(false);
        expect(res.bloqueante).toBe(true);
        expect(res.mensajeAlerta).toContain("Pago pendiente");
      } finally {
        vi.useRealTimers();
      }
    });

    it("bloquea si detecta retroceso del reloj de Windows (>2h) e impide revivir una licencia vencida", () => {
      vi.useFakeTimers();
      const observedDate = new Date(2026, 6, 15, 12, 0, 0); // 2026-07-15 (ya venció el 2026-07-10)
      const rolledBackDate = new Date(2026, 6, 1, 12, 0, 0); // Usuario atrasa Windows al 2026-07-01
      vi.setSystemTime(rolledBackDate);
      try {
        const guard: LicenseClockGuard = {
          maxObservedUtcMs: observedDate.getTime(),
          lastCloudSyncUtcMs: observedDate.getTime(),
        };

        // Caso A: Licencia que ya venció el 10/07 -> atrasar reloj al 01/07 NO la revive
        const expiredRes = checkClientLicenseStatus(
          buildLicense({
            fecha_vencimiento_actual: "2026-07-10",
            ultimo_contacto_servidor: observedDate.toISOString(),
          }),
          guard
        );
        expect(expiredRes.permitirAcceso).toBe(false);
        expect(expiredRes.bloqueante).toBe(true);
        expect(expiredRes.clockTampered).toBe(true);

        // Caso B: Licencia aún vigente hasta 30/07 -> igual bloquea por reloj alterado
        const tamperedRes = checkClientLicenseStatus(
          buildLicense({
            fecha_vencimiento_actual: "2026-07-30",
            ultimo_contacto_servidor: observedDate.toISOString(),
          }),
          guard
        );
        expect(tamperedRes.permitirAcceso).toBe(false);
        expect(tamperedRes.bloqueante).toBe(true);
        expect(tamperedRes.clockTampered).toBe(true);
        expect(tamperedRes.mensajeAlerta).toContain("retroceso en la fecha u hora");
      } finally {
        vi.useRealTimers();
      }
    });

    it("tolera pequeños ajustes normales del reloj (<2 horas) sin falsos positivos", () => {
      vi.useFakeTimers();
      const observed = new Date(2026, 5, 10, 12, 0, 0);
      const slightAdjust = new Date(2026, 5, 10, 11, 0, 0); // 1 hora atrás (ajuste NTP / zona horaria)
      vi.setSystemTime(slightAdjust);
      try {
        const guard: LicenseClockGuard = {
          maxObservedUtcMs: observed.getTime(),
          lastCloudSyncUtcMs: observed.getTime(),
        };
        const res = checkClientLicenseStatus(
          buildLicense({
            fecha_vencimiento_actual: "2026-06-30",
            ultimo_contacto_servidor: observed.toISOString(),
          }),
          guard
        );
        expect(res.permitirAcceso).toBe(true);
        expect(res.bloqueante).toBe(false);
        expect(res.clockTampered).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("avisa antes y bloquea con DESCONECTADO_GRACIA al superar el límite de días sin internet", () => {
      vi.useFakeTimers();
      const lastSync = new Date(2026, 5, 1, 12, 0, 0); // 1 de junio
      try {
        const guard: LicenseClockGuard = {
          maxObservedUtcMs: lastSync.getTime(),
          lastCloudSyncUtcMs: lastSync.getTime(),
        };

        // Día 6 sin internet (límite 7 días): advierte sin bloquear todavía
        vi.setSystemTime(new Date(2026, 5, 7, 10, 0, 0));
        const warnRes = checkClientLicenseStatus(
          buildLicense({
            fecha_vencimiento_actual: "2026-07-01",
            dias_gracia_offline_max: 7,
            ultimo_contacto_servidor: lastSync.toISOString(),
          }),
          guard
        );
        expect(warnRes.permitirAcceso).toBe(true);
        expect(warnRes.bloqueante).toBe(false);
        expect(warnRes.status).toBe("POR_VENCER");
        expect(warnRes.offlineExpired).toBe(false);

        // Día 8 sin internet (supera límite de 7 días): bloquea pidiendo conexión
        vi.setSystemTime(new Date(2026, 5, 9, 13, 0, 0));
        const blockedRes = checkClientLicenseStatus(
          buildLicense({
            fecha_vencimiento_actual: "2026-07-01",
            dias_gracia_offline_max: 7,
            ultimo_contacto_servidor: lastSync.toISOString(),
          }),
          guard
        );
        expect(blockedRes.permitirAcceso).toBe(false);
        expect(blockedRes.bloqueante).toBe(true);
        expect(blockedRes.status).toBe("DESCONECTADO_GRACIA");
        expect(blockedRes.offlineExpired).toBe(true);
        expect(blockedRes.daysOffline).toBeGreaterThanOrEqual(8);
      } finally {
        vi.useRealTimers();
      }
    });

    it("detecta reloj atrasado frente a la hora real de internet al sincronizar y desbloquea al corregirlo", () => {
      resetLicenseClockGuard();
      const realInternetMs = Date.UTC(2026, 6, 20, 15, 0, 0);
      const fakeWindowsMs = Date.UTC(2026, 5, 1, 15, 0, 0); // Windows atrasado 49 días

      const mismatch = recordVerifiedCloudLicenseSync(realInternetMs, fakeWindowsMs);
      expect(mismatch.serverClockMismatch).toBe(true);
      expect(mismatch.effectiveUtcMs).toBe(realInternetMs);
      expect(mismatch.guard.rollbackDetectedAt).toBeTruthy();

      // Cuando el usuario corrige el reloj de Windows a la hora real, la verificación limpia el bloqueo
      const fixed = recordVerifiedCloudLicenseSync(realInternetMs + 60_000, realInternetMs + 60_000);
      expect(fixed.serverClockMismatch).toBe(false);
      expect(fixed.guard.rollbackDetectedAt).toBeUndefined();

      // touchLicenseClockGuard mantiene el avance normal
      const touched = touchLicenseClockGuard(realInternetMs + 3_600_000);
      expect(touched.maxObservedUtcMs).toBe(realInternetMs + 3_600_000);
      resetLicenseClockGuard();
    });
  });

  describe("hasLicenseCompleteBusinessData", () => {
    it("rechaza datos de ejemplo/placeholder y acepta datos reales del comercio", () => {
      expect(
        hasLicenseCompleteBusinessData({
          nombre_negocio: "Mi Negocio Comercial, C.A.",
          rif_cedula: "J-00000000-0",
          telefono_contacto: "+58 412-5551234",
        })
      ).toBe(false);

      expect(
        hasLicenseCompleteBusinessData({
          nombre_negocio: "Abasto La Esperanza",
          rif_cedula: "J-50123456-7",
          telefono_contacto: "0414-7654321",
        })
      ).toBe(true);
    });
  });

  describe("Activación estricta únicamente desde Firebase (sin DEMO ni prefijos inventados)", () => {
    it("rechaza Client IDs vacíos o con formato inválido sin consultar la nube", async () => {
      const emptyRes = await verifyLicenseOnline("   ");
      expect(emptyRes.valid).toBe(false);
      expect(emptyRes.success).toBe(false);

      const shortRes = await verifyLicenseOnline("AB");
      expect(shortRes.valid).toBe(false);
      expect(shortRes.success).toBe(false);

      const traversalRes = await verifyLicenseOnline("../licenses/admin");
      expect(traversalRes.valid).toBe(false);
      expect(traversalRes.success).toBe(false);

      const spacesRes = await verifyLicenseOnline("CLI 1234");
      expect(spacesRes.valid).toBe(false);
      expect(spacesRes.success).toBe(false);
    });

    it("licenseService no contiene bypass DEMO, catálogos locales ni auto-creación setDoc", () => {
      const servicePath = path.resolve(process.cwd(), "src/services/licenseService.ts");
      const content = fs.readFileSync(servicePath, "utf8");

      expect(content).not.toContain("CLI-DEMO");
      expect(content).not.toContain("POS-DEMO");
      expect(content).not.toContain("CLI-001");
      expect(content).not.toContain("getStoredRegisteredLicenses");
      expect(content).not.toMatch(/\bsetDoc\s*\(/);
    });

    it("firestore.rules bloquea la auto-creación de licencias y la escalada de edición por clientes", () => {
      const rulesPath = path.resolve(process.cwd(), "firestore.rules");
      const rules = fs.readFileSync(rulesPath, "utf8");

      // Default deny global
      expect(rules).toContain("match /{document=**}");
      expect(rules).toContain("allow read, write: if false;");

      // Solo el admin puede listar, crear o eliminar licencias
      expect(rules).toContain("allow list, create, delete: if isAdmin();");

      // Action 4 (perfil del comercio post-activación) no permite cambiar edición, cuota, estado ni vencimiento
      const profileFnMatch = rules.match(/function isValidBusinessProfileUpdate\(\)[\s\S]*?\n    \}/);
      expect(profileFnMatch).toBeTruthy();
      const profileFn = profileFnMatch![0];
      expect(profileFn).not.toContain("edicion_contratada");
      expect(profileFn).not.toContain("cuota_mensual_usd");
      expect(profileFn).not.toContain("fecha_vencimiento_actual");
      expect(profileFn).not.toContain("estado_remoto");

      // Action 5 (activación inicial única) solo permite asignar 'bodega' si el admin dejó la edición vacía
      expect(rules).toContain("function isValidInitialEditionAssignment()");
      expect(rules).toContain("incoming().edicion_contratada == 'bodega'");
    });
  });
});
