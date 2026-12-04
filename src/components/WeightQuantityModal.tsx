import React, { useEffect, useMemo, useRef, useState } from "react";
import { Scale, DollarSign, X, AlertTriangle, Check } from "lucide-react";
import { Producto } from "../types";
import {
  calculateAmountFromWeight,
  calculateWeightFromAmount,
  formatQuantity,
  getUnitMetadata,
  roundMoney,
  roundQuantity,
} from "../utils/weightUtils";

export interface WeightQuantityModalProps {
  isOpen: boolean;
  product: Producto | null;
  bcvRate: number;
  /** Cantidad inicial al editar un renglón ya existente en el carrito (en unidad base del producto) */
  initialQuantity?: number;
  /** Cantidad ya existente en el carrito cuando se está sumando un nuevo pesaje */
  existingCartQuantity?: number;
  /** Si true, reemplaza la cantidad en el carrito; si false, suma al carrito o crea renglón */
  isEditingExisting?: boolean;
  theme?: "dark" | "bodega";
  onConfirm: (quantity: number) => void;
  onCancel: () => void;
}

type EntryMode = "weight" | "amount";
type AmountCurrency = "USD" | "VES";

export const WeightQuantityModal: React.FC<WeightQuantityModalProps> = ({
  isOpen,
  product,
  bcvRate,
  initialQuantity,
  existingCartQuantity = 0,
  isEditingExisting = false,
  theme = "dark",
  onConfirm,
  onCancel,
}) => {
  const [entryMode, setEntryMode] = useState<EntryMode>("weight");
  const [useSubUnit, setUseSubUnit] = useState<boolean>(false);
  const [weightInput, setWeightInput] = useState<string>("");
  const [amountCurrency, setAmountCurrency] = useState<AmountCurrency>("USD");
  const [amountInput, setAmountInput] = useState<string>("");

  const inputRef = useRef<HTMLInputElement>(null);

  const unitMeta = useMemo(
    () => getUnitMetadata(product?.unidad_medida),
    [product?.unidad_medida]
  );

  // Stock máximo disponible para esta operación
  const maxAllowedQty = useMemo(() => {
    if (!product) return 0;
    if (isEditingExisting) {
      return roundQuantity(Math.max(0, product.stock_actual));
    }
    return roundQuantity(Math.max(0, product.stock_actual - existingCartQuantity));
  }, [product, isEditingExisting, existingCartQuantity]);

  // Inicializar estado cada vez que se abre el modal para un producto
  useEffect(() => {
    if (!isOpen || !product) return;
    setEntryMode("weight");
    setUseSubUnit(false);
    setAmountCurrency("USD");
    setAmountInput("");

    if (initialQuantity && initialQuantity > 0) {
      setWeightInput(String(roundQuantity(initialQuantity)));
    } else {
      setWeightInput("");
    }

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen, product, initialQuantity]);

  // Enfocar el campo principal al cambiar entre modo peso y modo monto
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [entryMode, useSubUnit, amountCurrency, isOpen]);

  // Atajo Escape para cerrar rápidamente
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onCancel]);

  const parsedCalculation = useMemo(() => {
    if (!product) {
      return { quantity: 0, amountUsd: 0, amountVes: 0 };
    }

    if (entryMode === "weight") {
      const cleaned = weightInput.trim().replace(",", ".");
      const rawNum = parseFloat(cleaned);
      if (!Number.isFinite(rawNum) || rawNum <= 0) {
        return { quantity: 0, amountUsd: 0, amountVes: 0 };
      }
      const baseQty =
        useSubUnit && unitMeta.subUnitFactor > 1
          ? roundQuantity(rawNum / unitMeta.subUnitFactor)
          : roundQuantity(rawNum);
      const amounts = calculateAmountFromWeight({
        quantity: baseQty,
        unitPriceUsd: product.precio_venta,
        bcvRate,
      });
      return {
        quantity: baseQty,
        amountUsd: amounts.amountUsd,
        amountVes: amounts.amountVes,
      };
    }

    // Modo por monto ($ o Bs)
    const cleaned = amountInput.trim().replace(",", ".");
    const rawAmount = parseFloat(cleaned);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return { quantity: 0, amountUsd: 0, amountVes: 0 };
    }
    return calculateWeightFromAmount({
      amount: rawAmount,
      currency: amountCurrency,
      unitPriceUsd: product.precio_venta,
      bcvRate,
    });
  }, [product, entryMode, weightInput, useSubUnit, unitMeta.subUnitFactor, amountInput, amountCurrency, bcvRate]);

  if (!isOpen || !product) return null;

  const { quantity, amountUsd, amountVes } = parsedCalculation;
  const exceedsStock = quantity > maxAllowedQty + 0.0001;
  const canConfirm = quantity > 0 && !exceedsStock;
  const remainingStockAfter = roundQuantity(Math.max(0, maxAllowedQty - quantity));

  const subUnitEquivalent =
    unitMeta.subUnitLabel && unitMeta.subUnitFactor > 1 && quantity > 0
      ? `${Math.round(quantity * unitMeta.subUnitFactor).toLocaleString("es-VE")} ${unitMeta.subUnitLabel}`
      : null;

  const handleToggleSubUnit = (nextSub: boolean) => {
    if (nextSub === useSubUnit) return;
    // Convertir valor actual en el input para que no se pierda lo que escribió el cajero
    const cleaned = weightInput.trim().replace(",", ".");
    const currentNum = parseFloat(cleaned);
    if (Number.isFinite(currentNum) && currentNum > 0 && unitMeta.subUnitFactor > 1) {
      if (nextSub) {
        setWeightInput(String(Math.round(currentNum * unitMeta.subUnitFactor)));
      } else {
        setWeightInput(String(roundQuantity(currentNum / unitMeta.subUnitFactor)));
      }
    }
    setUseSubUnit(nextSub);
  };

  const handleApplyWeightPreset = (presetQty: number) => {
    setEntryMode("weight");
    if (useSubUnit && unitMeta.subUnitFactor > 1) {
      setWeightInput(String(Math.round(presetQty * unitMeta.subUnitFactor)));
    } else {
      setWeightInput(String(roundQuantity(presetQty)));
    }
  };

  const handleApplyAmountPreset = (presetAmount: number) => {
    setEntryMode("amount");
    setAmountInput(String(presetAmount));
  };

  const handleUseMaxStock = () => {
    if (maxAllowedQty <= 0) return;
    setEntryMode("weight");
    setUseSubUnit(false);
    setWeightInput(String(maxAllowedQty));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    onConfirm(quantity);
  };

  const amountPresets =
    amountCurrency === "USD" ? [0.5, 1, 2, 5, 10] : [50, 100, 200, 500, 1000];

  const isBodega = theme === "bodega";

  const surfaceClass = isBodega
    ? "bg-[#FBF9F4] border border-[#D8D0BE] text-[#222629]"
    : "bg-[#181b22] border border-slate-700/80 text-white";
  const dividerClass = isBodega ? "border-[#E4DDD0]" : "border-slate-800";
  const mutedTextClass = isBodega ? "text-[#5C646D]" : "text-slate-400";
  const subSurfaceClass = isBodega
    ? "bg-[#F1ECE1] border border-[#DFD7C6]"
    : "bg-[#11141a] border border-slate-800";
  const inputClass = isBodega
    ? "bg-white border border-[#CFC6B4] text-[#1A1D21] focus:border-[#D98A1E]"
    : "bg-[#0e1116] border border-slate-700 text-white focus:border-blue-500";
  const presetBtnClass = isBodega
    ? "bg-white hover:bg-[#EEE6D5] border border-[#D8D0BE] text-[#222629]"
    : "bg-[#12151c] hover:bg-slate-800 border border-slate-700 text-slate-200";
  const activeTabClass = isBodega
    ? "bg-[#222629] text-white shadow-xs"
    : "bg-blue-600 text-white shadow-xs";
  const inactiveTabClass = isBodega
    ? "text-[#5C646D] hover:text-[#222629]"
    : "text-slate-400 hover:text-white";

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className={`w-full max-w-md rounded-2xl shadow-2xl overflow-hidden ${surfaceClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${dividerClass}`}>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Scale className={`w-4 h-4 shrink-0 ${isBodega ? "text-[#C07A16]" : "text-blue-400"}`} />
              <h3 className="text-base font-bold truncate">{product.nombre}</h3>
            </div>
            <div className={`mt-1 text-xs font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 ${mutedTextClass}`}>
              <span>
                Precio: ${product.precio_venta.toFixed(2)}/{unitMeta.baseLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Bs. {roundMoney(product.precio_venta * bcvRate).toFixed(2)}/{unitMeta.baseLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Disponible: {formatQuantity(maxAllowedQty, unitMeta.baseLabel, { includeUnit: true, forceDecimalsForBulk: true })}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isBodega
                ? "text-[#5C646D] hover:bg-[#EAE3D4] hover:text-[#222629]"
                : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
            aria-label="Cerrar calculadora de peso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Segmented Mode Control */}
          <div className={`grid grid-cols-2 gap-1 p-1 rounded-xl ${subSurfaceClass}`}>
            <button
              type="button"
              onClick={() => setEntryMode("weight")}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                entryMode === "weight" ? activeTabClass : inactiveTabClass
              }`}
            >
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span>Por Peso / Medida</span>
            </button>
            <button
              type="button"
              onClick={() => setEntryMode("amount")}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                entryMode === "amount" ? activeTabClass : inactiveTabClass
              }`}
            >
              <DollarSign className="w-3.5 h-3.5 shrink-0" />
              <span>Por Monto ($ / Bs)</span>
            </button>
          </div>

          {entryMode === "weight" ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className={`text-xs font-semibold ${mutedTextClass}`}>
                  Cantidad en {useSubUnit && unitMeta.subUnitLabel ? unitMeta.subUnitLabel : unitMeta.baseLabel}
                </label>

                {unitMeta.subUnitLabel && (
                  <div className={`inline-flex items-center p-0.5 rounded-lg text-xs ${subSurfaceClass}`}>
                    <button
                      type="button"
                      onClick={() => handleToggleSubUnit(false)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        !useSubUnit ? activeTabClass : inactiveTabClass
                      }`}
                    >
                      {unitMeta.baseLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleSubUnit(true)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        useSubUnit ? activeTabClass : inactiveTabClass
                      }`}
                    >
                      {unitMeta.subUnitLabel}
                    </button>
                  </div>
                )}
              </div>

              <div className="relative">
                <input
                  ref={inputRef}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={useSubUnit && unitMeta.subUnitLabel ? "Ej: 350" : "Ej: 0.350"}
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  className={`w-full rounded-xl px-4 py-3 pr-16 text-2xl font-mono tabular-nums font-bold focus:outline-none ${inputClass}`}
                />
                <span
                  className={`absolute right-4 top-1/2 -translate-y-1/2 text-sm font-mono font-bold ${mutedTextClass}`}
                >
                  {useSubUnit && unitMeta.subUnitLabel ? unitMeta.subUnitLabel : unitMeta.baseLabel}
                </span>
              </div>

              {/* Quick Weight Presets */}
              <div className="flex flex-wrap gap-1.5">
                {unitMeta.presets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleApplyWeightPreset(preset.quantity)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer whitespace-nowrap ${presetBtnClass}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className={`text-xs font-semibold ${mutedTextClass}`}>
                  Monto que pide el cliente
                </label>

                <div className={`inline-flex items-center p-0.5 rounded-lg text-xs ${subSurfaceClass}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setAmountCurrency("USD");
                      setAmountInput("");
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      amountCurrency === "USD" ? activeTabClass : inactiveTabClass
                    }`}
                  >
                    USD ($)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAmountCurrency("VES");
                      setAmountInput("");
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      amountCurrency === "VES" ? activeTabClass : inactiveTabClass
                    }`}
                  >
                    Bolívares (Bs)
                  </button>
                </div>
              </div>

              <div className="relative">
                <span
                  className={`absolute left-4 top-1/2 -translate-y-1/2 text-lg font-mono font-bold ${mutedTextClass}`}
                >
                  {amountCurrency === "USD" ? "$" : "Bs."}
                </span>
                <input
                  ref={inputRef}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={amountCurrency === "USD" ? "Ej: 2.00" : "Ej: 150.00"}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className={`w-full rounded-xl pl-12 pr-4 py-3 text-2xl font-mono tabular-nums font-bold focus:outline-none ${inputClass}`}
                />
              </div>

              {/* Quick Money Presets */}
              <div className="flex flex-wrap gap-1.5">
                {amountPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleApplyAmountPreset(preset)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer whitespace-nowrap ${presetBtnClass}`}
                  >
                    {amountCurrency === "USD" ? `$${preset}` : `Bs. ${preset}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Live Calculation Summary */}
          <div className={`rounded-xl p-3.5 space-y-2 ${subSurfaceClass}`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-xs font-medium ${mutedTextClass}`}>Peso / Cantidad a despachar</span>
              <div className="text-right font-mono tabular-nums">
                <span className="text-base font-bold">
                  {formatQuantity(quantity, unitMeta.baseLabel, {
                    includeUnit: true,
                    forceDecimalsForBulk: true,
                  })}
                </span>
                {subUnitEquivalent && (
                  <span className={`ml-2 text-xs ${mutedTextClass}`}>({subUnitEquivalent})</span>
                )}
              </div>
            </div>

            <div className={`flex items-baseline justify-between gap-2 pt-2 border-t ${dividerClass}`}>
              <span className={`text-xs font-medium ${mutedTextClass}`}>Total a cobrar</span>
              <div className="text-right font-mono tabular-nums">
                <span
                  className={`text-lg font-extrabold ${
                    isBodega ? "text-[#9A6310]" : "text-emerald-400"
                  }`}
                >
                  ${amountUsd.toFixed(2)}
                </span>
                <span className={`ml-2 text-xs ${mutedTextClass}`}>
                  Bs. {amountVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            {quantity > 0 && !exceedsStock && (
              <div className={`flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 ${mutedTextClass}`}>
                <span>Existencia restante tras despacho</span>
                <span>
                  {formatQuantity(remainingStockAfter, unitMeta.baseLabel, {
                    includeUnit: true,
                    forceDecimalsForBulk: true,
                  })}
                </span>
              </div>
            )}
          </div>

          {/* Stock Warning (Art. 177 LISLR) */}
          {exceedsStock && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start justify-between gap-3 border ${
                isBodega
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-rose-950/50 border-rose-800/80 text-rose-200"
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                <div>
                  <div className="font-semibold">Stock insuficiente</div>
                  <div className="mt-0.5 opacity-90">
                    Disponible:{" "}
                    {formatQuantity(maxAllowedQty, unitMeta.baseLabel, {
                      includeUnit: true,
                      forceDecimalsForBulk: true,
                    })}
                    . No se permiten existencias negativas.
                  </div>
                </div>
              </div>
              {maxAllowedQty > 0 && (
                <button
                  type="button"
                  onClick={handleUseMaxStock}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition-colors whitespace-nowrap ${
                    isBodega
                      ? "bg-rose-600 text-white hover:bg-rose-700"
                      : "bg-rose-600 text-white hover:bg-rose-500"
                  }`}
                >
                  Usar máx.
                </button>
              )}
            </div>
          )}

          {/* Actions */}
          <div className={`flex items-center justify-end gap-2.5 pt-2 border-t ${dividerClass}`}>
            <button
              type="button"
              onClick={onCancel}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isBodega
                  ? "bg-[#ECE6D8] hover:bg-[#E1D9C7] text-[#222629]"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200"
              }`}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canConfirm}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                isBodega
                  ? "bg-[#222629] hover:bg-[#353B40] text-white"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white"
              }`}
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{isEditingExisting ? "Actualizar Cantidad" : "Agregar al Carrito"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
