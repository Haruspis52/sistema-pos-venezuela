import { describe, it, expect, vi } from "vitest";
import {
  normalizeRemoteEstado,
  addOneCalendarMonth,
  calculateNextRenewalDate,
  isLicenseDateExpired,
  hasLicenseCompleteBusinessData,
} from "../src/services/licenseService";
import {
  parseFlexibleDate,
  checkClientLicenseStatus,
  DEFAULT_REMOTE_LICENSE,
} from "../src/mockDb";
import type { RemoteClientLicense } from "../src/types";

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
          buildLicense({ fecha_vencimiento_actual: "2026-06-20" })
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
          buildLicense({ fecha_vencimiento_actual: "2026-06-05" })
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
          buildLicense({ fecha_vencimiento_actual: "2026-06-01" })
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
          })
        );
        expect(res.status).toBe("SUSPENDIDO");
        expect(res.permitirAcceso).toBe(false);
        expect(res.bloqueante).toBe(true);
        expect(res.mensajeAlerta).toContain("Pago pendiente");
      } finally {
        vi.useRealTimers();
      }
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
});
