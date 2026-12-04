export interface FiscalCartItemInput {
  alicuota_iva: number;
  subtotal: number;
  cantidad: number;
}

export interface FiscalTotalsResult {
  baseExentaUsd: number;
  baseImponibleUsd: number;
  ivaUsd: number;
  subtotalConIvaUsd: number;
  igtfUsd: number;
  totalUsd: number;
  baseExentaVes: number;
  baseImponibleVes: number;
  ivaVes: number;
  igtfVes: number;
  totalVes: number;
  totalItems: number;
  mixtoBaseUsd: number;
  mixtoRemainingUsd: number;
  mixtoRemainingVes: number;
  mixtoTotalUsdToDeliver: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Calcula el desglose fiscal SENIAT (Base Exenta, Base Imponible, IVA 16%, IGTF 3% y Pago Mixto)
 * con equivalencias en Bolívares (VES) redondeadas al céntimo según la tasa oficial BCV.
 */
export function calculateFiscalTotals(params: {
  cart: FiscalCartItemInput[];
  aplicaIgtf: boolean;
  bcvRate: number;
  paymentMethod: string;
  mixtoUsdInput?: string | number;
}): FiscalTotalsResult {
  const { cart, aplicaIgtf, bcvRate, paymentMethod, mixtoUsdInput = "" } = params;

  let rawBaseExentaUsd = 0;
  let rawBaseImponibleUsd = 0;

  for (const item of cart) {
    if (item.alicuota_iva === 0) {
      rawBaseExentaUsd += item.subtotal;
    } else {
      rawBaseImponibleUsd += item.subtotal;
    }
  }

  const baseExentaUsd = round2(rawBaseExentaUsd);
  const baseImponibleUsd = round2(rawBaseImponibleUsd);
  const ivaUsd = round2(baseImponibleUsd * 0.16); // 16% IVA General
  const subtotalConIvaUsd = round2(baseExentaUsd + baseImponibleUsd + ivaUsd);

  // En modo Pago Mixto, el IGTF 3% se calcula únicamente sobre el monto abonado en divisas ($)
  const isMixto = paymentMethod === "Pago Mixto ($ + Bs)";
  const parsedMixto =
    typeof mixtoUsdInput === "number" ? mixtoUsdInput : parseFloat(String(mixtoUsdInput));
  const rawMixtoUsd = Math.max(0, Number.isFinite(parsedMixto) ? parsedMixto : 0);
  const mixtoBaseUsd = isMixto ? Math.min(subtotalConIvaUsd, rawMixtoUsd) : subtotalConIvaUsd;

  const igtfUsd = aplicaIgtf && mixtoBaseUsd > 0 ? round2(mixtoBaseUsd * 0.03) : 0;
  const totalUsd = round2(subtotalConIvaUsd + igtfUsd);

  // Restante en Bs cuando es Pago Mixto
  const mixtoRemainingUsd = isMixto ? Math.max(0, round2(subtotalConIvaUsd - mixtoBaseUsd)) : 0;
  const mixtoRemainingVes = round2(mixtoRemainingUsd * bcvRate);
  const mixtoTotalUsdToDeliver = round2(mixtoBaseUsd + igtfUsd);

  // Equivalencias en Bolívares (VES) a Tasa BCV redondeadas al céntimo (Reglamento Ley IVA)
  const baseExentaVes = round2(baseExentaUsd * bcvRate);
  const baseImponibleVes = round2(baseImponibleUsd * bcvRate);
  const ivaVes = round2(ivaUsd * bcvRate);
  const igtfVes = round2(igtfUsd * bcvRate);
  const totalVes = round2(totalUsd * bcvRate);

  const totalItems =
    Math.round((cart.reduce((sum, item) => sum + item.cantidad, 0) + Number.EPSILON) * 1000) / 1000;

  return {
    baseExentaUsd,
    baseImponibleUsd,
    ivaUsd,
    subtotalConIvaUsd,
    igtfUsd,
    totalUsd,
    baseExentaVes,
    baseImponibleVes,
    ivaVes,
    igtfVes,
    totalVes,
    totalItems,
    mixtoBaseUsd,
    mixtoRemainingUsd,
    mixtoRemainingVes,
    mixtoTotalUsdToDeliver,
  };
}
