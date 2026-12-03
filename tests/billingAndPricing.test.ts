import { describe, it, expect } from "vitest";
import {
  DEFAULT_GLOBAL_BILLING_CONFIG,
  normalizeGlobalBillingConfig,
  saveGlobalBillingConfig,
  getStoredGlobalBillingConfig,
  parseContractedEdition,
  getCuotaMensualPorEdicion,
  getEffectiveMonthlyFeeUsd,
} from "../src/mockDb";

describe("Tarifas Dinámicas Globales y Ediciones (Firebase config/global)", () => {
  it("normaliza claves con espacios accidentales o mayúsculas desde Firestore (regresión 'precio_bodega_usd ')", () => {
    const cfg = normalizeGlobalBillingConfig({
      "precio_bodega_usd ": 10,
      " PRECIO_FISCAL_USD ": "22.5",
      "precio_ambas_usd": "$30",
      "telefono_pago_movil": "0414-1234567",
      "whatsapp_soporte": "0414-1234567",
      "banco": "Mercantil (0105)",
    });

    expect(cfg.precio_bodega_usd).toBe(10);
    expect(cfg.precio_fiscal_usd).toBe(22.5);
    expect(cfg.precio_ambas_usd).toBe(30);
    expect(cfg.codigo_banco).toBe("0105");
    expect(cfg.whatsapp_digits).toBe("584141234567");
  });

  it("usa los valores por defecto cuando llegan precios inválidos, cero o negativos", () => {
    const cfg = normalizeGlobalBillingConfig({
      precio_bodega_usd: -5,
      precio_fiscal_usd: 0,
      precio_ambas_usd: "abc",
    });

    expect(cfg.precio_bodega_usd).toBe(DEFAULT_GLOBAL_BILLING_CONFIG.precio_bodega_usd);
    expect(cfg.precio_fiscal_usd).toBe(DEFAULT_GLOBAL_BILLING_CONFIG.precio_fiscal_usd);
    expect(cfg.precio_ambas_usd).toBe(DEFAULT_GLOBAL_BILLING_CONFIG.precio_ambas_usd);
  });

  it("persiste y recupera la configuración global de cobro en caché local", () => {
    const updated = normalizeGlobalBillingConfig({
      precio_bodega_usd: 12,
      precio_fiscal_usd: 20,
      precio_ambas_usd: 28,
      banco: "Banco de Venezuela (0102)",
    });
    saveGlobalBillingConfig(updated);

    const loaded = getStoredGlobalBillingConfig();
    expect(loaded.precio_bodega_usd).toBe(12);
    expect(loaded.precio_fiscal_usd).toBe(20);
    expect(loaded.precio_ambas_usd).toBe(28);
    expect(loaded.codigo_banco).toBe("0102");
  });

  it("reconoce todas las variantes de edición contratada", () => {
    expect(parseContractedEdition("bodega")).toBe("bodega");
    expect(parseContractedEdition("fiscal")).toBe("fiscal");
    expect(parseContractedEdition("ambas")).toBe("ambas");
    expect(parseContractedEdition("full")).toBe("ambas");
    expect(parseContractedEdition("dual")).toBe("ambas");
    expect(parseContractedEdition(["bodega", "fiscal"])).toBe("ambas");
    expect(parseContractedEdition("bodega y fiscal")).toBe("ambas");
  });

  it("calcula la tarifa mensual efectiva aplicando tarifa global y respetando cuota personalizada", () => {
    const customGlobal = normalizeGlobalBillingConfig({
      precio_bodega_usd: 10,
      precio_fiscal_usd: 20,
      precio_ambas_usd: 30,
    });

    expect(getCuotaMensualPorEdicion("bodega", customGlobal)).toBe(10);
    expect(getCuotaMensualPorEdicion("fiscal", customGlobal)).toBe(20);
    expect(getCuotaMensualPorEdicion("ambas", customGlobal)).toBe(30);

    // Sin tarifa personalizada -> usa el precio dinámico global
    expect(
      getEffectiveMonthlyFeeUsd({ edicion_contratada: "bodega" }, customGlobal)
    ).toBe(10);

    // Con tarifa personalizada > 0 -> respeta el acuerdo especial del cliente
    expect(
      getEffectiveMonthlyFeeUsd(
        { edicion_contratada: "bodega", cuota_personalizada_usd: 8 },
        customGlobal
      )
    ).toBe(8);

    // Si cuota_personalizada_usd es 0 -> cae al precio global
    expect(
      getEffectiveMonthlyFeeUsd(
        { edicion_contratada: "fiscal", cuota_personalizada_usd: 0 },
        customGlobal
      )
    ).toBe(20);
  });
});
