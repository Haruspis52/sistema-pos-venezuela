import { describe, it, expect } from "vitest";
import { Producto } from "../src/types";
import {
  calculateAmountFromWeight,
  calculateWeightFromAmount,
  formatQuantity,
  formatTicketQtyPrice,
  getUnitMetadata,
  isBulkUnit,
  isProductSoldByWeight,
  parseScaleBarcode,
  roundMoney,
  roundQuantity,
} from "../src/utils/weightUtils";
import { calculateFiscalTotals } from "../src/utils/fiscalCalculator";

const sampleProducts: Producto[] = [
  {
    id: 101,
    codigo_barras: "00125",
    codigo_interno: "PLU-125",
    nombre: "Queso Blanco Duro Llanero",
    categoria_id: 1,
    stock_actual: 15.5,
    stock_minimo: 2,
    precio_costo: 4.2,
    precio_venta: 6.0,
    alicuota_iva: 0,
    unidad_medida: "Kg",
    venta_por_peso: true,
  },
  {
    id: 102,
    codigo_barras: "2000250",
    nombre: "Jamón de Pierna Rebanado",
    categoria_id: 1,
    stock_actual: 8.25,
    stock_minimo: 1.5,
    precio_costo: 7.0,
    precio_venta: 10.0,
    alicuota_iva: 16,
    unidad_medida: "Kg",
    venta_por_peso: true,
  },
  {
    id: 103,
    codigo_barras: "7591234567890",
    nombre: "Harina de Maíz 1Kg (Paquete)",
    categoria_id: 2,
    stock_actual: 40,
    stock_minimo: 10,
    precio_costo: 0.9,
    precio_venta: 1.25,
    alicuota_iva: 0,
    unidad_medida: "Pza",
    venta_por_peso: false,
  },
];

describe("Venta por Peso / Granel y Precisión Decimal", () => {
  it("detecta unidades fraccionadas y respeta el flag explícito venta_por_peso", () => {
    expect(isBulkUnit("Kg")).toBe(true);
    expect(isBulkUnit("Lt")).toBe(true);
    expect(isBulkUnit("Metro")).toBe(true);
    expect(isBulkUnit("Pza")).toBe(false);
    expect(isBulkUnit("Caja")).toBe(false);

    // Flag explícito tiene prioridad sobre la unidad
    expect(isProductSoldByWeight({ unidad_medida: "Pza", venta_por_peso: true })).toBe(true);
    expect(isProductSoldByWeight({ unidad_medida: "Kg", venta_por_peso: false })).toBe(false);
    // Sin flag explícito, infiere desde unidad_medida
    expect(isProductSoldByWeight({ unidad_medida: "Kg" })).toBe(true);
    expect(isProductSoldByWeight({ unidad_medida: "Pza" })).toBe(false);
  });

  it("ofrece subunidades y botones rápidos correctos según la unidad", () => {
    const kgMeta = getUnitMetadata("Kg");
    expect(kgMeta.baseLabel).toBe("Kg");
    expect(kgMeta.subUnitLabel).toBe("g");
    expect(kgMeta.subUnitFactor).toBe(1000);
    expect(kgMeta.presets.some((p) => p.quantity === 0.25)).toBe(true);

    const ltMeta = getUnitMetadata("Litro");
    expect(ltMeta.baseLabel).toBe("Lt");
    expect(ltMeta.subUnitLabel).toBe("ml");
    expect(ltMeta.subUnitFactor).toBe(1000);

    const mMeta = getUnitMetadata("Metro");
    expect(mMeta.baseLabel).toBe("m");
    expect(mMeta.subUnitLabel).toBe("cm");
    expect(mMeta.subUnitFactor).toBe(100);
  });

  it("calcula peso exacto a partir de monto en USD o Bolívares", () => {
    // "$2 de queso" a $6.00/Kg -> 0.333 Kg
    const byUsd = calculateWeightFromAmount({
      amount: 2,
      currency: "USD",
      unitPriceUsd: 6.0,
      bcvRate: 50,
    });
    expect(byUsd.quantity).toBe(0.333);
    expect(byUsd.amountUsd).toBe(2);
    expect(byUsd.amountVes).toBe(100);

    // "150 Bs de queso" a tasa 50 Bs/$ ($3) y $6.00/Kg -> 0.500 Kg exacto
    const byVes = calculateWeightFromAmount({
      amount: 150,
      currency: "VES",
      unitPriceUsd: 6.0,
      bcvRate: 50,
    });
    expect(byVes.quantity).toBe(0.5);
    expect(byVes.amountUsd).toBe(3);
    expect(byVes.amountVes).toBe(150);
  });

  it("evita errores de punto flotante IEEE-754 al redondear pesos y montos", () => {
    expect(roundQuantity(0.1 + 0.2)).toBe(0.3);
    expect(roundQuantity(10 - 0.35)).toBe(9.65);
    expect(roundMoney(0.35 * 6.0)).toBe(2.1);

    const res = calculateAmountFromWeight({
      quantity: 0.35,
      unitPriceUsd: 6.0,
      bcvRate: 52.4,
    });
    expect(res.amountUsd).toBe(2.1);
    expect(res.amountVes).toBe(110.04);
  });

  it("formatea cantidades y renglones de ticket claramente para peso y unidad", () => {
    expect(formatQuantity(2, "Pza")).toBe("2");
    expect(formatQuantity(0.35, "Kg", { includeUnit: true })).toBe("0.350 Kg");
    expect(formatQuantity(1.25, "Kg", { includeUnit: true })).toBe("1.250 Kg");
    expect(formatQuantity(2, "Kg", { includeUnit: true, forceDecimalsForBulk: true })).toBe("2.000 Kg");

    expect(formatTicketQtyPrice(0.35, "Kg", 6.0)).toBe("0.350 Kg x $6.00/Kg");
    expect(formatTicketQtyPrice(2, "Pza", 1.25)).toBe("2 x $1.25");
  });

  it("decodifica etiquetas de balanza EAN-13 por peso (prefijo 20) y por precio (prefijo 25)", () => {
    // Prefijo 20 + PLU 00125 (Queso) + 00350 gramos (0.350 Kg) + dígito verificador 7
    const weightScan = parseScaleBarcode("2000125003507", sampleProducts);
    expect(weightScan).not.toBeNull();
    expect(weightScan?.product.id).toBe(101);
    expect(weightScan?.mode).toBe("weight");
    expect(weightScan?.quantity).toBe(0.35);

    // Prefijo 20 + PLU 00250 (Jamón con código 2000250) + 01250 gramos (1.250 Kg) + check 9
    const hamScan = parseScaleBarcode("2000250012509", sampleProducts);
    expect(hamScan).not.toBeNull();
    expect(hamScan?.product.id).toBe(102);
    expect(hamScan?.quantity).toBe(1.25);

    // Prefijo 25 (precio en centavos) + PLU 00125 (Queso a $6/Kg) + 00300 ($3.00 -> 0.500 Kg) + check 1
    const priceScan = parseScaleBarcode("2500125003001", sampleProducts);
    expect(priceScan).not.toBeNull();
    expect(priceScan?.product.id).toBe(101);
    expect(priceScan?.mode).toBe("price");
    expect(priceScan?.quantity).toBe(0.5);

    // Código normal EAN-13 (prefijo 75) NO se interpreta como etiqueta de balanza
    expect(parseScaleBarcode("7591234567890", sampleProducts)).toBeNull();
  });

  it("calcula el desglose fiscal SENIAT (IVA 16% + Exento + IGTF 3%) con cantidades decimales sin desajuste", () => {
    const totals = calculateFiscalTotals({
      cart: [
        // 0.350 Kg Queso Exento a $6.00/Kg = $2.10
        { alicuota_iva: 0, cantidad: 0.35, subtotal: 2.1 },
        // 0.250 Kg Jamón Gravado 16% a $10.00/Kg = $2.50
        { alicuota_iva: 16, cantidad: 0.25, subtotal: 2.5 },
      ],
      aplicaIgtf: true,
      bcvRate: 50,
      paymentMethod: "Divisas en Efectivo",
    });

    expect(totals.totalItems).toBe(0.6);
    expect(totals.baseExentaUsd).toBe(2.1);
    expect(totals.baseImponibleUsd).toBe(2.5);
    expect(totals.ivaUsd).toBe(0.4); // 16% de 2.50
    expect(totals.subtotalConIvaUsd).toBe(5.0);
    expect(totals.igtfUsd).toBe(0.15); // 3% de 5.00
    expect(totals.totalUsd).toBe(5.15);
    expect(totals.totalVes).toBe(257.5);
  });
});
