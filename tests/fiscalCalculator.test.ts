import { describe, it, expect } from "vitest";
import { calculateFiscalTotals } from "../src/utils/fiscalCalculator";

describe("Calculadora Fiscal SENIAT (IVA 16%, Exento, IGTF 3% y BCV)", () => {
  it("calcula correctamente productos 100% exentos en Bolívares sin IVA ni IGTF", () => {
    const res = calculateFiscalTotals({
      cart: [
        { alicuota_iva: 0, subtotal: 10, cantidad: 2 },
        { alicuota_iva: 0, subtotal: 5.5, cantidad: 1 },
      ],
      aplicaIgtf: false,
      bcvRate: 50,
      paymentMethod: "Pago Móvil",
    });

    expect(res.baseExentaUsd).toBe(15.5);
    expect(res.baseImponibleUsd).toBe(0);
    expect(res.ivaUsd).toBe(0);
    expect(res.igtfUsd).toBe(0);
    expect(res.totalUsd).toBe(15.5);
    expect(res.baseExentaVes).toBe(775);
    expect(res.totalVes).toBe(775);
    expect(res.totalItems).toBe(3);
  });

  it("calcula correctamente productos gravados con IVA 16% y conversión BCV", () => {
    const res = calculateFiscalTotals({
      cart: [{ alicuota_iva: 16, subtotal: 100, cantidad: 4 }],
      aplicaIgtf: false,
      bcvRate: 45.25,
      paymentMethod: "Punto de Venta",
    });

    expect(res.baseExentaUsd).toBe(0);
    expect(res.baseImponibleUsd).toBe(100);
    expect(res.ivaUsd).toBe(16);
    expect(res.subtotalConIvaUsd).toBe(116);
    expect(res.igtfUsd).toBe(0);
    expect(res.totalUsd).toBe(116);
    expect(res.baseImponibleVes).toBe(4525);
    expect(res.ivaVes).toBe(724);
    expect(res.totalVes).toBe(5249);
  });

  it("separa base exenta y base imponible en un carrito mixto y aplica IGTF 3% en divisas", () => {
    const res = calculateFiscalTotals({
      cart: [
        { alicuota_iva: 0, subtotal: 20, cantidad: 2 },
        { alicuota_iva: 16, subtotal: 50, cantidad: 1 },
      ],
      aplicaIgtf: true,
      bcvRate: 40,
      paymentMethod: "Efectivo Divisas ($)",
    });

    // Base exenta: 20, Base imponible: 50, IVA 16% de 50 = 8 -> Subtotal con IVA = 78
    // IGTF 3% de 78 = 2.34 -> Total = 80.34
    expect(res.baseExentaUsd).toBe(20);
    expect(res.baseImponibleUsd).toBe(50);
    expect(res.ivaUsd).toBe(8);
    expect(res.subtotalConIvaUsd).toBe(78);
    expect(res.igtfUsd).toBe(2.34);
    expect(res.totalUsd).toBe(80.34);
    expect(res.igtfVes).toBe(93.6);
    expect(res.totalVes).toBe(3213.6);
  });

  it("en Pago Mixto ($ + Bs) aplica IGTF 3% únicamente sobre el monto pagado en divisas", () => {
    const res = calculateFiscalTotals({
      cart: [{ alicuota_iva: 16, subtotal: 100, cantidad: 1 }], // subtotalConIvaUsd = 116
      aplicaIgtf: true,
      bcvRate: 50,
      paymentMethod: "Pago Mixto ($ + Bs)",
      mixtoUsdInput: "50",
    });

    // Solo $50 pagan IGTF 3% ($1.50). Los $66 restantes se pagan en Bs sin IGTF (Bs 3300).
    expect(res.subtotalConIvaUsd).toBe(116);
    expect(res.mixtoBaseUsd).toBe(50);
    expect(res.igtfUsd).toBe(1.5);
    expect(res.mixtoTotalUsdToDeliver).toBe(51.5);
    expect(res.mixtoRemainingUsd).toBe(66);
    expect(res.mixtoRemainingVes).toBe(3300);
    expect(res.totalUsd).toBe(117.5);
  });

  it("en Pago Mixto limita la base de IGTF al subtotal de la factura si el cliente entrega billetes de mayor denominación", () => {
    const res = calculateFiscalTotals({
      cart: [{ alicuota_iva: 0, subtotal: 30, cantidad: 1 }],
      aplicaIgtf: true,
      bcvRate: 50,
      paymentMethod: "Pago Mixto ($ + Bs)",
      mixtoUsdInput: "100",
    });

    expect(res.mixtoBaseUsd).toBe(30);
    expect(res.igtfUsd).toBe(0.9);
    expect(res.mixtoRemainingUsd).toBe(0);
    expect(res.mixtoRemainingVes).toBe(0);
  });

  it("maneja carrito vacío y entradas inválidas sin producir NaN", () => {
    const res = calculateFiscalTotals({
      cart: [],
      aplicaIgtf: true,
      bcvRate: 60.5,
      paymentMethod: "Pago Mixto ($ + Bs)",
      mixtoUsdInput: "no-es-numero",
    });

    expect(res.totalUsd).toBe(0);
    expect(res.totalVes).toBe(0);
    expect(res.igtfUsd).toBe(0);
    expect(res.totalItems).toBe(0);
    expect(Number.isNaN(res.mixtoRemainingVes)).toBe(false);
  });
});
