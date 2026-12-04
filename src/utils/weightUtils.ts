import { Producto } from "../types";

export interface BulkUnitMeta {
  baseLabel: string;
  subUnitLabel: string | null;
  subUnitFactor: number;
  presets: { label: string; quantity: number }[];
  step: number;
}

export interface ScaleBarcodeParseResult {
  product: Producto;
  quantity: number;
  mode: "weight" | "price";
  plu: string;
  rawValue: number;
}

const WEIGHT_UNIT_PATTERNS = [
  /^kg\.?$/i,
  /^kilo(s|gramo|gramos)?$/i,
  /^gr?\.?$/i,
  /^gramo(s)?$/i,
  /^lb\.?$/i,
  /^libra(s)?$/i,
  /^granel$/i,
];

const VOLUME_UNIT_PATTERNS = [
  /^lt?\.?$/i,
  /^litro(s)?$/i,
  /^ml\.?$/i,
  /^mililitro(s)?$/i,
];

const LENGTH_UNIT_PATTERNS = [
  /^mt?s?\.?$/i,
  /^metro(s)?$/i,
  /^cm\.?$/i,
];

/**
 * Redondeo seguro a 3 decimales para cantidades y pesos (Kg, L, m)
 * evitando errores de punto flotante IEEE-754 (ej. 0.1 + 0.2 = 0.30000000000000004).
 */
export function roundQuantity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Redondeo seguro a 2 decimales para montos monetarios (USD / VES).
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Determina si una cadena de unidad de medida corresponde típicamente a venta fraccionada/peso.
 */
export function isBulkUnit(unidad?: string): boolean {
  const clean = (unidad || "").trim();
  if (!clean) return false;
  return (
    WEIGHT_UNIT_PATTERNS.some((rx) => rx.test(clean)) ||
    VOLUME_UNIT_PATTERNS.some((rx) => rx.test(clean)) ||
    LENGTH_UNIT_PATTERNS.some((rx) => rx.test(clean))
  );
}

/**
 * Determina si un producto debe usar el flujo de venta por peso / granel.
 * Respeta el flag explícito `venta_por_peso` cuando existe; de lo contrario infiere desde `unidad_medida`.
 */
export function isProductSoldByWeight(
  producto: Pick<Producto, "unidad_medida" | "venta_por_peso">
): boolean {
  if (typeof producto.venta_por_peso === "boolean") {
    return producto.venta_por_peso;
  }
  return isBulkUnit(producto.unidad_medida);
}

/**
 * Devuelve metadatos de conversión (unidad base, subunidad y botones rápidos) según la unidad del producto.
 */
export function getUnitMetadata(unidad?: string): BulkUnitMeta {
  const clean = (unidad || "Kg").trim();

  if (/^(kg\.?|kilo(s|gramo|gramos)?|granel)$/i.test(clean)) {
    return {
      baseLabel: "Kg",
      subUnitLabel: "g",
      subUnitFactor: 1000,
      step: 0.05,
      presets: [
        { label: "100 g", quantity: 0.1 },
        { label: "250 g", quantity: 0.25 },
        { label: "500 g", quantity: 0.5 },
        { label: "750 g", quantity: 0.75 },
        { label: "1 Kg", quantity: 1 },
      ],
    };
  }

  if (/^(gr?\.?|gramo(s)?)$/i.test(clean)) {
    return {
      baseLabel: "g",
      subUnitLabel: null,
      subUnitFactor: 1,
      step: 50,
      presets: [
        { label: "100 g", quantity: 100 },
        { label: "250 g", quantity: 250 },
        { label: "500 g", quantity: 500 },
        { label: "1000 g", quantity: 1000 },
      ],
    };
  }

  if (/^(lt?\.?|litro(s)?)$/i.test(clean)) {
    return {
      baseLabel: "Lt",
      subUnitLabel: "ml",
      subUnitFactor: 1000,
      step: 0.1,
      presets: [
        { label: "250 ml", quantity: 0.25 },
        { label: "500 ml", quantity: 0.5 },
        { label: "1 Lt", quantity: 1 },
        { label: "2 Lt", quantity: 2 },
        { label: "5 Lt", quantity: 5 },
      ],
    };
  }

  if (/^(mt?s?\.?|metro(s)?)$/i.test(clean)) {
    return {
      baseLabel: "m",
      subUnitLabel: "cm",
      subUnitFactor: 100,
      step: 0.1,
      presets: [
        { label: "50 cm", quantity: 0.5 },
        { label: "1 m", quantity: 1 },
        { label: "2 m", quantity: 2 },
        { label: "5 m", quantity: 5 },
      ],
    };
  }

  if (/^(lb\.?|libra(s)?)$/i.test(clean)) {
    return {
      baseLabel: "Lb",
      subUnitLabel: null,
      subUnitFactor: 1,
      step: 0.25,
      presets: [
        { label: "0.25 Lb", quantity: 0.25 },
        { label: "0.50 Lb", quantity: 0.5 },
        { label: "1 Lb", quantity: 1 },
        { label: "2 Lb", quantity: 2 },
      ],
    };
  }

  return {
    baseLabel: clean || "Und",
    subUnitLabel: null,
    subUnitFactor: 1,
    step: 0.25,
    presets: [
      { label: `0.25 ${clean || "Und"}`, quantity: 0.25 },
      { label: `0.50 ${clean || "Und"}`, quantity: 0.5 },
      { label: `1 ${clean || "Und"}`, quantity: 1 },
      { label: `2 ${clean || "Und"}`, quantity: 2 },
    ],
  };
}

/**
 * Calcula peso/cantidad a despachar a partir de un monto solicitado en USD o Bolívares.
 * Ejemplo: cliente pide "$2 de queso" a $6.00/Kg -> 0.333 Kg.
 */
export function calculateWeightFromAmount(params: {
  amount: number;
  currency: "USD" | "VES";
  unitPriceUsd: number;
  bcvRate: number;
}): { quantity: number; amountUsd: number; amountVes: number } {
  const { amount, currency, unitPriceUsd, bcvRate } = params;
  if (!Number.isFinite(amount) || amount <= 0 || unitPriceUsd <= 0 || bcvRate <= 0) {
    return { quantity: 0, amountUsd: 0, amountVes: 0 };
  }

  const targetUsd = currency === "USD" ? amount : amount / bcvRate;
  const quantity = roundQuantity(targetUsd / unitPriceUsd);
  const effectiveUsd = roundMoney(quantity * unitPriceUsd);
  const effectiveVes = roundMoney(effectiveUsd * bcvRate);

  return {
    quantity,
    amountUsd: effectiveUsd,
    amountVes: effectiveVes,
  };
}

/**
 * Calcula el total en USD y Bs a partir de una cantidad/peso.
 */
export function calculateAmountFromWeight(params: {
  quantity: number;
  unitPriceUsd: number;
  bcvRate: number;
}): { amountUsd: number; amountVes: number } {
  const { quantity, unitPriceUsd, bcvRate } = params;
  if (!Number.isFinite(quantity) || quantity <= 0 || unitPriceUsd < 0) {
    return { amountUsd: 0, amountVes: 0 };
  }
  const cleanQty = roundQuantity(quantity);
  const amountUsd = roundMoney(cleanQty * unitPriceUsd);
  const amountVes = roundMoney(amountUsd * Math.max(0, bcvRate));
  return { amountUsd, amountVes };
}

/**
 * Formatea una cantidad de manera limpia y legible para pantalla, Kardex y tickets.
 * - Enteros en productos por unidad: "2"
 * - Cantidades decimales o productos por peso: hasta 3 decimales ("0.350 Kg", "1.250 Kg", "2 Kg")
 */
export function formatQuantity(
  qty: number,
  unidad?: string,
  options?: { includeUnit?: boolean; forceDecimalsForBulk?: boolean }
): string {
  const safeQty = roundQuantity(qty);
  const isInteger = Math.abs(safeQty - Math.round(safeQty)) < 0.0005;
  const bulk = isBulkUnit(unidad);
  const includeUnit = options?.includeUnit ?? false;
  const forceDecimalsForBulk = options?.forceDecimalsForBulk ?? false;

  let numStr: string;
  if (isInteger && !forceDecimalsForBulk) {
    numStr = String(Math.round(safeQty));
  } else if (bulk || !isInteger) {
    // Muestra 3 decimales para pesos/fracciones (0.350, 1.250), o sin ceros superfluos si no es bulk
    numStr = bulk ? safeQty.toFixed(3) : Number(safeQty.toFixed(3)).toString();
  } else {
    numStr = String(safeQty);
  }

  if (includeUnit && unidad && unidad.trim()) {
    return `${numStr} ${unidad.trim()}`;
  }
  return numStr;
}

/**
 * Formatea la línea de cantidad x precio unitario para tickets térmicos y comprobantes.
 * Ej: "0.350 Kg x $6.00/Kg" o "2 x $1.50"
 */
export function formatTicketQtyPrice(
  qty: number,
  unidad: string | undefined,
  unitPriceUsd: number
): string {
  const bulk = isBulkUnit(unidad);
  const safeQty = roundQuantity(qty);
  const isInteger = Math.abs(safeQty - Math.round(safeQty)) < 0.0005;

  if (bulk || !isInteger) {
    const unitLabel = (unidad || "Kg").trim();
    const qtyStr = bulk ? safeQty.toFixed(3) : Number(safeQty.toFixed(3)).toString();
    return `${qtyStr} ${unitLabel} x $${unitPriceUsd.toFixed(2)}/${unitLabel}`;
  }

  return `${Math.round(safeQty)} x $${unitPriceUsd.toFixed(2)}`;
}

/**
 * Decodifica etiquetas de balanza comercial estándar EAN-13 con prefijo 20–29.
 * Formato estándar en balanzas Digi, Torrey, Epelsa, Mettler Toledo:
 *   - 2 dígitos de prefijo (20..29)
 *   - 5 dígitos de código PLU del producto
 *   - 5 dígitos de peso en gramos (prefijos 20,21,22,23,24,27,28,29) o precio en centavos (prefijos 25,26)
 *   - 1 dígito verificador
 *
 * Para coincidir el producto, compara el PLU (con o sin ceros a la izquierda, o con el prefijo de 2 dígitos)
 * contra `codigo_barras`, `codigo_interno` o `id` del catálogo.
 */
export function parseScaleBarcode(
  rawCode: string,
  products: Producto[]
): ScaleBarcodeParseResult | null {
  const digits = rawCode.trim();
  if (!/^2[0-9]\d{11}$/.test(digits)) {
    return null;
  }

  const prefix = digits.slice(0, 2);
  const pluRaw = digits.slice(2, 7); // 5 dígitos PLU
  const pluTrimmed = pluRaw.replace(/^0+/, "") || "0";
  const prefixPlusPlu = digits.slice(0, 7); // ej. "2000123"
  const valueDigits = digits.slice(7, 12); // 5 dígitos de peso o precio
  const numericValue = parseInt(valueDigits, 10);

  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return null;
  }

  // Buscar producto cuyo código de barras, código interno o ID coincida con el PLU de la balanza
  const matchedProduct = products.find((p) => {
    const candidates = [
      p.codigo_barras?.trim(),
      p.codigo_interno?.trim(),
      String(p.id),
    ].filter(Boolean) as string[];

    return candidates.some((cand) => {
      const cleanCand = cand.replace(/^0+/, "") || "0";
      return (
        cand === pluRaw ||
        cleanCand === pluTrimmed ||
        cand === prefixPlusPlu ||
        (cand.length === 13 && cand.startsWith(prefixPlusPlu))
      );
    });
  });

  if (!matchedProduct) {
    return null;
  }

  const isPriceEncoded = prefix === "25" || prefix === "26";
  if (isPriceEncoded) {
    const embeddedPrice = numericValue / 100;
    const unitPrice = matchedProduct.precio_venta;
    if (unitPrice <= 0) return null;
    const qty = roundQuantity(embeddedPrice / unitPrice);
    if (qty <= 0) return null;
    return {
      product: matchedProduct,
      quantity: qty,
      mode: "price",
      plu: pluRaw,
      rawValue: embeddedPrice,
    };
  }

  // Peso en gramos -> convertir a Kg (o dejar en gramos si el producto está expresado en gramos)
  const isGramsUnit = /^(gr?\.?|gramo(s)?)$/i.test((matchedProduct.unidad_medida || "").trim());
  const quantity = isGramsUnit ? roundQuantity(numericValue) : roundQuantity(numericValue / 1000);
  if (quantity <= 0) return null;

  return {
    product: matchedProduct,
    quantity,
    mode: "weight",
    plu: pluRaw,
    rawValue: numericValue,
  };
}
