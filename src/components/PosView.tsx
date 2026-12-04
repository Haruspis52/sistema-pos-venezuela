import React, { useState, useMemo, useDeferredValue, Suspense } from "react";
import {
  Producto,
  CartItem,
  Venta,
  MetodoPagoFiscal,
  WizarPosTransactionResult,
  PosOperationalMode,
  PagoMixtoItem,
  DigitalPrinterConfig,
} from "../types";
import { EMISOR_FISCAL_DEFAULT, getStoredEmisorFiscal, getStoredNegocioConfig } from "../mockDb";
import {
  getDigitalPrinterConfig,
  requestDigitalPrinterControlNumber,
} from "../services/digitalPrinterService";

const WizarPosModal = React.lazy(() =>
  import("./WizarPosModal").then((m) => ({ default: m.WizarPosModal }))
);
const WizarPosConfigModal = React.lazy(() =>
  import("./WizarPosConfigModal").then((m) => ({ default: m.WizarPosConfigModal }))
);
const DigitalPrinterConfigModal = React.lazy(() =>
  import("./DigitalPrinterConfigModal").then((m) => ({
    default: m.DigitalPrinterConfigModal,
  }))
);
import {
  printThermalTicket,
  ventaToThermalTicketData,
  getStoredThermalPaperWidth,
  saveThermalPaperWidth,
  ThermalPaperWidth,
} from "../utils/thermalPrinter";
import { calculateFiscalTotals } from "../utils/fiscalCalculator";
import {
  formatQuantity,
  isBulkUnit,
  isProductSoldByWeight,
  roundMoney,
  roundQuantity,
} from "../utils/weightUtils";
import { WeightQuantityModal } from "./WeightQuantityModal";
import {
  useResizableColumns,
  ColumnResizeHandle,
  ColumnConfiguratorToolbar,
  ColumnDef,
} from "./ColumnResizer";
import { useHardwareBarcodeScanner } from "../hooks/useHardwareBarcodeScanner";
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Printer,
  Check,
  CreditCard,
  FileText,
  ShieldAlert,
  DollarSign,
  Receipt,
  Percent,
  CheckCircle2,
  XCircle,
  Smartphone,
  Settings,
  Wifi,
  Barcode,
  Zap,
  Layers,
  Scale,
  ArrowRight,
} from "lucide-react";

interface PosViewProps {
  products: Producto[];
  bcvRate: number;
  correlativos: { facturaNum: number; controlNum: number };
  onCompleteSale: (
    items: CartItem[],
    metodo: MetodoPagoFiscal,
    pagado: number,
    cambio: number,
    clienteRif: string,
    clienteNombre: string,
    clienteDireccion: string,
    numeroFactura: string,
    numeroControl: string,
    aplicaIgtfCustom?: boolean,
    posMetadata?: {
      referencia?: string;
      lote?: string;
      aprobacion?: string;
      terminal?: string;
      pagos_mixtos?: PagoMixtoItem[];
      monto_base_igtf_usd?: number;
      imprenta_digital_proveedor?: string;
      imprenta_digital_rif?: string;
      imprenta_digital_autorizacion?: string;
      imprenta_digital_hash?: string;
      imprenta_digital_url?: string;
      imprenta_digital_fecha_asignacion?: string;
    }
  ) => Venta;
  posMode?: PosOperationalMode;
  onTogglePosMode?: (mode: PosOperationalMode) => void;
  onOpenCatalog?: () => void;
}

export const PosView: React.FC<PosViewProps> = React.memo(({
  products,
  bcvRate,
  correlativos,
  onCompleteSale,
  posMode = "inventory_only",
  onTogglePosMode,
  onOpenCatalog,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<MetodoPagoFiscal>(
    posMode === "smartpos" ? "Punto de Venta" : "Divisas en Efectivo"
  );
  const [tenderedAmount, setTenderedAmount] = useState<string>("");
  const [printTicket, setPrintTicket] = useState(true);
  const [completedSale, setCompletedSale] = useState<Venta | null>(null);
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [showWizarPosModal, setShowWizarPosModal] = useState(false);
  const [showWizarPosConfigModal, setShowWizarPosConfigModal] = useState(false);
  const [showDigitalPrinterModal, setShowDigitalPrinterModal] = useState(false);
  const [digitalPrinterConfig, setDigitalPrinterConfig] = useState<DigitalPrinterConfig>(() =>
    getDigitalPrinterConfig()
  );
  const [isAssigningDigitalControl, setIsAssigningDigitalControl] = useState(false);
  const [thermalPaperWidth, setThermalPaperWidth] = useState<ThermalPaperWidth>(() =>
    getStoredThermalPaperWidth()
  );
  const [weightModalState, setWeightModalState] = useState<{
    product: Producto;
    isEditingExisting: boolean;
    initialQuantity?: number;
  } | null>(null);
  const [editingCartProdId, setEditingCartProdId] = useState<number | null>(null);
  const [editingCartQtyText, setEditingCartQtyText] = useState<string>("");

  const handleSelectThermalWidth = (w: ThermalPaperWidth) => {
    setThermalPaperWidth(w);
    saveThermalPaperWidth(w);
  };

  const posCartColumns = useMemo<ColumnDef[]>(
    () => [
      { key: "idx", label: "#", defaultWidth: 50, minWidth: 40, maxWidth: 110 },
      { key: "articulo", label: "Artículo / Descripción", defaultWidth: 220, minWidth: 120, maxWidth: 480 },
      { key: "alic", label: "Alic.", defaultWidth: 80, minWidth: 60, maxWidth: 160 },
      { key: "unit_usd", label: "P. Unit ($)", defaultWidth: 95, minWidth: 70, maxWidth: 200 },
      { key: "unit_ves", label: "P. Unit (Bs.)", defaultWidth: 105, minWidth: 75, maxWidth: 220 },
      { key: "cant", label: "Cant.", defaultWidth: 105, minWidth: 80, maxWidth: 200 },
      { key: "total_usd", label: "Total ($)", defaultWidth: 95, minWidth: 70, maxWidth: 200 },
      { key: "total_ves", label: "Total (Bs.)", defaultWidth: 105, minWidth: 75, maxWidth: 220 },
      { key: "quitar", label: "Quitar", defaultWidth: 65, minWidth: 50, maxWidth: 130 },
    ],
    []
  );

  const colResizer = useResizableColumns("pos_cart_table", posCartColumns);

  // Estados para Pago Mixto ($ + Bs) (Punto 2)
  const [mixtoUsdInput, setMixtoUsdInput] = useState<string>("");
  const [mixtoMetodoBs, setMixtoMetodoBs] = useState<
    "Pago Móvil" | "Punto de Venta" | "Transferencia Bs" | "Efectivo Bs"
  >("Pago Móvil");
  const [mixtoRefBs, setMixtoRefBs] = useState<string>("");

  // WizarPos cached IP for quick display
  const [wizarPosIp, setWizarPosIp] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("wizarpos_config");
      return saved ? JSON.parse(saved).ip : "192.168.1.45";
    } catch {
      return "192.168.1.45";
    }
  });

  // Client Fiscal Info (Providencia SNAT/00071)
  const [rifPrefix, setRifPrefix] = useState<"V" | "J" | "E" | "G" | "P">("V");
  const [rifNumber, setRifNumber] = useState("00000000-0");
  const [clienteNombre, setClienteNombre] = useState("Consumidor Final");
  const [clienteDireccion, setClienteDireccion] = useState("Caracas, Venezuela");

  // Fiscal Correlatives
  const [customFactura, setCustomFactura] = useState(
    `00-${correlativos.facturaNum.toString().padStart(6, "0")}`
  );
  const [customControl, setCustomControl] = useState(
    `00-${correlativos.controlNum.toString().padStart(6, "0")}`
  );

  // Stock error banner (LISLR Art. 177)
  const [stockError, setStockError] = useState<string | null>(null);

  // User selection for applying IGTF (3%) - button/toggle selectable by user
  const [aplicaIgtf, setAplicaIgtf] = useState<boolean>(false);

  const fullRif = `${rifPrefix}-${rifNumber.trim()}`;

  const handleSelectPaymentMethod = (metodo: MetodoPagoFiscal) => {
    setPaymentMethod(metodo);
    setTenderedAmount("");
    // Sugerencia automática inicial: si es divisa/cripto o pago mixto sugiere IGTF activo
    if (
      metodo === "Divisas en Efectivo" ||
      metodo === "Criptoactivos" ||
      metodo === "Pago Mixto ($ + Bs)"
    ) {
      setAplicaIgtf(true);
    } else {
      setAplicaIgtf(false);
    }
  };

  // Filter products for quick search dropdown using deferredSearchQuery
  const searchResults = useMemo(() => {
    if (!deferredSearchQuery.trim()) return [];
    const q = deferredSearchQuery.toLowerCase().trim();
    return products
      .filter(
        (p) =>
          p.nombre.toLowerCase().includes(q) ||
          (p.codigo_barras && p.codigo_barras.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [products, deferredSearchQuery]);

  // Detailed Fiscal Breakdown
  const fiscalTotals = useMemo(
    () =>
      calculateFiscalTotals({
        cart,
        aplicaIgtf,
        bcvRate,
        paymentMethod,
        mixtoUsdInput,
      }),
    [cart, aplicaIgtf, bcvRate, paymentMethod, mixtoUsdInput]
  );

  // Change Calculation (en USD o Bs. según el método)
  const changeAmount = useMemo(() => {
    if (paymentMethod === "Pago Mixto ($ + Bs)") {
      const rawUsd = parseFloat(mixtoUsdInput) || 0;
      return Math.max(0, Math.round((rawUsd - fiscalTotals.mixtoTotalUsdToDeliver) * 100) / 100);
    }
    const tendered = parseFloat(tenderedAmount) || 0;
    if (paymentMethod === "Divisas en Efectivo") {
      return Math.max(0, tendered - fiscalTotals.totalUsd);
    } else {
      // Bolívares
      return Math.max(0, tendered - fiscalTotals.totalVes);
    }
  }, [paymentMethod, tenderedAmount, fiscalTotals, mixtoUsdInput]);

  // Helper atómico con redondeo de 3 decimales y validación LISLR Art. 177
  const commitProductQuantityToCart = (
    product: Producto,
    qty: number,
    replaceExisting = false
  ): boolean => {
    setStockError(null);
    const cleanQty = roundQuantity(qty);
    if (cleanQty <= 0) {
      if (replaceExisting) {
        handleRemoveItem(product.id);
      }
      return false;
    }

    const existingInCart = cart.find((item) => item.producto.id === product.id);
    const currentQtyInCart = existingInCart ? existingInCart.cantidad : 0;
    const newRequestedQty = replaceExisting
      ? cleanQty
      : roundQuantity(currentQtyInCart + cleanQty);

    // Validación estricta Art. 177 Reglamento LISLR: Stock_Disponible - Cantidad < 0
    if (newRequestedQty > product.stock_actual + 0.0001) {
      const msg = `⚠️ Infracción Art. 177 Reglamento LISLR: Prohibición de existencias negativas. No se puede facturar '${product.nombre}' (Existencia actual: ${formatQuantity(product.stock_actual, product.unidad_medida, { includeUnit: true })}, solicitada: ${formatQuantity(newRequestedQty, product.unidad_medida, { includeUnit: true })}).`;
      setStockError(msg);
      return false;
    }

    setCart((prev) => {
      const existing = prev.find((item) => item.producto.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.producto.id === product.id
            ? {
                ...item,
                cantidad: newRequestedQty,
                subtotal: roundMoney(newRequestedQty * item.precio_unitario),
              }
            : item
        );
      } else {
        return [
          ...prev,
          {
            producto: product,
            cantidad: newRequestedQty,
            precio_unitario: product.precio_venta,
            subtotal: roundMoney(newRequestedQty * product.precio_venta),
            alicuota_iva: product.alicuota_iva,
            es_exento: product.alicuota_iva === 0,
          },
        ];
      }
    });
    setSearchQuery("");
    return true;
  };

  // Stock check strictly forbidding negative inventory (LISLR Art. 177)
  const handleAddToCart = (product: Producto) => {
    setStockError(null);
    if (product.stock_actual <= 0) {
      setStockError(
        `⚠️ Infracción Art. 177 Reglamento LISLR: '${product.nombre}' no tiene existencias disponibles en almacén.`
      );
      return;
    }

    // Si es un producto configurado por peso / granel, abrir calculadora rápida de peso y monto ($ / Bs)
    if (isProductSoldByWeight(product)) {
      setSearchQuery("");
      setWeightModalState({
        product,
        isEditingExisting: false,
      });
      return;
    }

    commitProductQuantityToCart(product, 1, false);
  };

  const handleUpdateQuantity = (prodId: number, delta: number) => {
    setStockError(null);
    const itemInCart = cart.find((item) => item.producto.id === prodId);
    if (!itemInCart) return;

    const newQty = roundQuantity(itemInCart.cantidad + delta);
    if (newQty <= 0) {
      handleRemoveItem(prodId);
      return;
    }

    // Regla de no existencia negativa
    if (newQty > itemInCart.producto.stock_actual + 0.0001) {
      setStockError(
        `⚠️ Infracción Art. 177 LISLR: Existencia insuficiente para '${itemInCart.producto.nombre}'. Stock disponible: ${formatQuantity(itemInCart.producto.stock_actual, itemInCart.producto.unidad_medida, { includeUnit: true })}.`
      );
      return;
    }

    setCart((prev) =>
      prev.map((item) =>
        item.producto.id === prodId
          ? {
              ...item,
              cantidad: newQty,
              subtotal: roundMoney(newQty * item.precio_unitario),
            }
          : item
      )
    );
  };

  const handleCommitInlineQty = (item: CartItem, rawText: string) => {
    setEditingCartProdId(null);
    const cleaned = rawText.trim().replace(",", ".");
    if (!cleaned) return;
    const parsed = parseFloat(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      handleRemoveItem(item.producto.id);
      return;
    }
    commitProductQuantityToCart(item.producto, parsed, true);
  };

  const handleRemoveItem = (prodId: number) => {
    setCart((prev) => prev.filter((item) => item.producto.id !== prodId));
    setStockError(null);
  };

  const handleClearCart = () => {
    setCart([]);
    setTenderedAmount("");
    setStockError(null);
  };

  // Global Hardware Barcode Scanner Listener with O(1) Map lookup + EAN-13 Scale Labels
  const { lastScannedProduct, findProductByCode, findScaleBarcodeMatch } = useHardwareBarcodeScanner({
    products,
    enabled:
      !showTicketModal &&
      !showWizarPosModal &&
      !showWizarPosConfigModal &&
      !showDigitalPrinterModal &&
      !weightModalState,
    onScanMatch: (found) => {
      handleAddToCart(found);
    },
    onScaleScanMatch: (scaleRes) => {
      commitProductQuantityToCart(scaleRes.product, scaleRes.quantity, false);
    },
    onScanNotFound: (scannedCode) => {
      setStockError(`⚠️ Producto no encontrado para el código escaneado: "${scannedCode}"`);
    },
  });

  const handleQuickKeySearch = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      const exactMatch = findProductByCode(searchQuery);
      if (exactMatch) {
        handleAddToCart(exactMatch);
        return;
      }
      const scaleMatch = findScaleBarcodeMatch(searchQuery);
      if (scaleMatch) {
        commitProductQuantityToCart(scaleMatch.product, scaleMatch.quantity, false);
        return;
      }
      if (searchResults.length > 0) {
        handleAddToCart(searchResults[0]);
      }
    }
  };

  const handleCheckout = () => {
    if (cart.length === 0) return;
    setStockError(null);

    // Verificación final de integridad de stock para todo el carrito (Transacción atómica previa)
    for (const it of cart) {
      if (it.cantidad > it.producto.stock_actual) {
        setStockError(
          `❌ ERROR DE INTEGRIDAD FISCAL (LISLR Art. 177): El artículo '${it.producto.nombre}' excede las existencias físicas disponibles en almacén (${it.producto.stock_actual} disp. vs ${it.cantidad} solicitadas). La transacción fue abortada.`
        );
        return;
      }
    }

    // Si la forma de pago es Punto de Venta (total o tramo en Bs. de Pago Mixto) y estamos en modo SmartPOS, abrir modal TCP/IP con el terminal
    const isMixtoPuntoDeVenta =
      paymentMethod === "Pago Mixto ($ + Bs)" &&
      mixtoMetodoBs === "Punto de Venta" &&
      fiscalTotals.mixtoRemainingVes > 0;

    if ((paymentMethod === "Punto de Venta" || isMixtoPuntoDeVenta) && posMode === "smartpos") {
      if (paymentMethod === "Pago Mixto ($ + Bs)" && fiscalTotals.mixtoBaseUsd <= 0 && fiscalTotals.mixtoRemainingUsd <= 0) {
        setStockError("⚠️ Ingrese el monto en divisas ($) para dividir el pago mixto.");
        return;
      }
      setShowWizarPosModal(true);
      return;
    }

    // En Modo Solo Inventario o cualquier método manual, registrar de inmediato descontando stock
    executeSaleCompletion();
  };

  const executeSaleCompletion = async (posData?: {
    referencia?: string;
    lote?: string;
    aprobacion?: string;
    terminal?: string;
  }) => {
    // Si el conector de Imprenta Digital Autorizada (SNAT/2024/000102) está activo, solicitar N° de Control telemático
    let assignedControlNumber = customControl;
    let digitalMetadata: {
      imprenta_digital_proveedor?: string;
      imprenta_digital_rif?: string;
      imprenta_digital_autorizacion?: string;
      imprenta_digital_hash?: string;
      imprenta_digital_url?: string;
      imprenta_digital_fecha_asignacion?: string;
    } = {};

    if (digitalPrinterConfig.enabled) {
      setIsAssigningDigitalControl(true);
      try {
        const emisor = getStoredEmisorFiscal();
        const digitalRes = await requestDigitalPrinterControlNumber(
          {
            emisorRif: emisor.rif,
            emisorRazonSocial: emisor.razon_social,
            clienteRif: fullRif,
            clienteNombre: clienteNombre,
            clienteDireccion: clienteDireccion,
            numeroFactura: customFactura,
            correlativoControlBase: correlativos.controlNum,
            tasaBcv: bcvRate,
            baseExentaVes: fiscalTotals.baseExentaVes,
            baseImponibleVes: fiscalTotals.baseImponibleVes,
            ivaVes: fiscalTotals.ivaVes,
            igtfVes: fiscalTotals.igtfVes,
            totalVes: fiscalTotals.totalVes,
            totalUsd: fiscalTotals.totalUsd,
            items: cart.map((it) => ({
              descripcion: it.producto.nombre,
              cantidad: it.cantidad,
              precioUnitarioVes: Math.round(it.precio_unitario * bcvRate * 100) / 100,
              alicuotaIva: it.alicuota_iva,
              subtotalVes: Math.round(it.subtotal * bcvRate * 100) / 100,
            })),
          },
          digitalPrinterConfig
        );

        if (digitalRes.exito) {
          assignedControlNumber = digitalRes.numeroControlAsignado;
          setCustomControl(assignedControlNumber);
          digitalMetadata = {
            imprenta_digital_proveedor: digitalRes.proveedorImprenta,
            imprenta_digital_rif: digitalRes.rifImprenta,
            imprenta_digital_autorizacion: digitalRes.autorizacionSeniat,
            imprenta_digital_hash: digitalRes.firmaDigitalHash,
            imprenta_digital_url: digitalRes.urlConsultaQr,
            imprenta_digital_fecha_asignacion: digitalRes.fechaHoraAsignacion,
          };
        }
      } catch (err) {
        console.warn("[PosView] Error comunicando con Imprenta Digital:", err);
      } finally {
        setIsAssigningDigitalControl(false);
      }
    }

    if (paymentMethod === "Pago Mixto ($ + Bs)") {
      const usdAmount = fiscalTotals.mixtoBaseUsd;
      const remUsd = fiscalTotals.mixtoRemainingUsd;
      const remVes = fiscalTotals.mixtoRemainingVes;

      if (usdAmount <= 0 && remUsd <= 0) {
        setStockError("⚠️ Ingrese el monto en divisas ($) para dividir el pago mixto.");
        return;
      }

      const pagosMixtos: PagoMixtoItem[] = [];
      if (usdAmount > 0) {
        pagosMixtos.push({
          metodo: "Divisas en Efectivo",
          moneda: "USD",
          monto_usd: usdAmount,
          monto_ves: Math.round(usdAmount * bcvRate * 100) / 100,
          aplica_igtf: aplicaIgtf,
        });
      }
      if (remUsd > 0) {
        pagosMixtos.push({
          metodo: mixtoMetodoBs,
          moneda: "VES",
          monto_usd: remUsd,
          monto_ves: remVes,
          referencia: mixtoRefBs.trim() || posData?.referencia || undefined,
          aplica_igtf: false,
        });
      }

      const sale = onCompleteSale(
        cart,
        paymentMethod,
        fiscalTotals.totalVes,
        changeAmount,
        fullRif,
        clienteNombre,
        clienteDireccion,
        customFactura,
        assignedControlNumber,
        aplicaIgtf,
        {
          ...posData,
          ...digitalMetadata,
          referencia: mixtoRefBs.trim() || posData?.referencia,
          pagos_mixtos: pagosMixtos,
          monto_base_igtf_usd: usdAmount,
        }
      );

      setCompletedSale(sale);
      setCart([]);
      setTenderedAmount("");
      setMixtoUsdInput("");
      setMixtoRefBs("");

      if (printTicket) {
        setShowTicketModal(true);
      }
      return;
    }

    const totalToPay =
      paymentMethod === "Divisas en Efectivo"
        ? fiscalTotals.totalUsd
        : fiscalTotals.totalVes;

    const tendered =
      parseFloat(tenderedAmount) > 0 ? parseFloat(tenderedAmount) : totalToPay;

    if (tendered < totalToPay - 0.01) {
      const monedaSimbolo = paymentMethod === "Divisas en Efectivo" ? "$" : "Bs.";
      setStockError(
        `⚠️ El monto recibido (${monedaSimbolo}${tendered.toFixed(2)}) es menor al total a liquidar (${monedaSimbolo}${totalToPay.toFixed(2)}).`
      );
      return;
    }

    const sale = onCompleteSale(
      cart,
      paymentMethod,
      tendered,
      changeAmount,
      fullRif,
      clienteNombre,
      clienteDireccion,
      customFactura,
      assignedControlNumber,
      aplicaIgtf,
      {
        ...posData,
        ...digitalMetadata,
      }
    );

    setCompletedSale(sale);
    setCart([]);
    setTenderedAmount("");

    if (printTicket) {
      setShowTicketModal(true);
    }
  };

  const handleWizarPosSuccess = (result: WizarPosTransactionResult) => {
    setShowWizarPosModal(false);
    executeSaleCompletion({
      referencia: result.referencia,
      lote: result.lote,
      aprobacion: result.codigo_aprobacion,
      terminal: result.terminal,
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_370px] xl:grid-cols-[1fr_410px] gap-4 items-start">
        {/* Left Area (~70-75%): Fiscal Data + Search Bar + Cart */}
        <div className="min-w-0 space-y-3.5">
        {/* Banner de Validación LISLR Art. 177 si ocurre intento de existencia negativa */}
        {stockError && (
          <div className="bg-rose-950/80 border border-rose-700/90 rounded-xl p-3 text-rose-200 text-xs flex items-start gap-2.5 animate-pulse shadow-lg">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold text-rose-300 uppercase tracking-wide">
                Validación Fiscal Bloqueante:
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed">{stockError}</p>
            </div>
            <button
              onClick={() => setStockError(null)}
              className="text-rose-400 hover:text-white text-xs font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* Formulario de Datos Fiscales del Cliente (Providencia SNAT/00071 & SNAT/2024/000102) */}
        <div className="bg-[#1a1d24] border border-slate-800 rounded-xl p-3 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 font-bold text-slate-200 uppercase tracking-wider text-[11px]">
                <FileText className="w-3.5 h-3.5 text-blue-400" />
                <span>
                  Datos Fiscales ({digitalPrinterConfig.enabled ? "Facturación Digital SNAT/2024/000102" : "Providencia SNAT/2011/00071"})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowDigitalPrinterModal(true)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer border ${
                  digitalPrinterConfig.enabled
                    ? "bg-emerald-950/70 text-emerald-300 border-emerald-600/60 hover:bg-emerald-900/70"
                    : "bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-700 hover:text-white"
                }`}
                title="Configurar Conector de Imprenta Digital Autorizada SENIAT (SNAT/2024/000102)"
              >
                <Settings className="w-3 h-3 text-emerald-400" />
                <span>
                  {digitalPrinterConfig.enabled
                    ? `Imprenta Digital Activa (${digitalPrinterConfig.rifImprenta})`
                    : "Conectar Imprenta Digital (SNAT/2024/000102)"}
                </span>
              </button>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="text-slate-400">
                Factura N°: <strong className="text-amber-400">{customFactura}</strong>
              </span>
              <span className="text-slate-400">
                Control N°: <strong className="text-blue-400">{customControl}</strong>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            {/* RIF / Cédula */}
            <div className="sm:col-span-4">
              <label className="block text-[10px] text-slate-400 font-medium mb-1 uppercase tracking-wider">
                RIF / Cédula Receptor:
              </label>
              <div className="flex items-center">
                <select
                  value={rifPrefix}
                  onChange={(e) => setRifPrefix(e.target.value as any)}
                  className="bg-[#12141a] border border-slate-700 rounded-l-lg px-2 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                >
                  <option value="V">V-</option>
                  <option value="J">J-</option>
                  <option value="E">E-</option>
                  <option value="G">G-</option>
                  <option value="P">P-</option>
                </select>
                <input
                  type="text"
                  value={rifNumber}
                  onChange={(e) => setRifNumber(e.target.value)}
                  placeholder="00000000-0"
                  className="w-full bg-[#12141a] border border-l-0 border-slate-700 rounded-r-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Nombre / Razón Social */}
            <div className="sm:col-span-5">
              <label className="block text-[10px] text-slate-400 font-medium mb-1 uppercase tracking-wider">
                Nombre / Razón Social:
              </label>
              <input
                type="text"
                value={clienteNombre}
                onChange={(e) => setClienteNombre(e.target.value)}
                placeholder="Consumidor Final o Nombre Cliente"
                className="w-full bg-[#12141a] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Correlativo Factura Editable */}
            <div className="sm:col-span-3">
              <label className="block text-[10px] text-slate-400 font-medium mb-1 uppercase tracking-wider">
                N° Factura:
              </label>
              <input
                type="text"
                value={customFactura}
                onChange={(e) => setCustomFactura(e.target.value)}
                className="w-full bg-[#12141a] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-amber-300 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Quick Barcode Scanner / Product Search */}
        <div className="bg-[#1a1d24] border border-slate-800 rounded-xl p-3 relative space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                id="input-search-product"
                placeholder="Escanear código de barras o escribir producto... (Enter para agregar)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleQuickKeySearch}
                className="w-full bg-[#12141a] border border-slate-700/80 rounded-lg pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>

            {/* Barcode Global Scanner Ready Badge */}
            <div className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-medium shrink-0" title="Escaneo fiscal directo activo: Puede pasar cualquier producto por el lector óptico sin hacer clic en la barra">
              <Barcode className="w-3.5 h-3.5 animate-pulse" />
              <span className="hidden sm:inline">Lector Fiscal Activo</span>
            </div>

            {searchResults.length > 0 && (
              <button
                onClick={() => handleAddToCart(searchResults[0])}
                className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-4 py-2 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Agregar</span>
              </button>
            )}
          </div>

          {/* Quick scan feedback banner */}
          {lastScannedProduct && (
            <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 px-3 py-1.5 rounded-lg text-xs flex items-center justify-between animate-fadeIn">
              <div className="flex items-center gap-2">
                <Barcode className="w-4 h-4 text-emerald-400" />
                <span>
                  <strong>¡Escaneado en Facturación!</strong> {lastScannedProduct}
                </span>
              </div>
              <span className="text-[10px] bg-emerald-500/30 px-2 py-0.5 rounded font-mono font-bold">+1 al renglón</span>
            </div>
          )}

          {/* Quick Dropdown results */}
          {searchResults.length > 0 && (
            <div className="absolute left-3 right-3 top-full mt-1 bg-[#181a20] border border-slate-700 rounded-xl shadow-2xl z-20 overflow-hidden divide-y divide-slate-800">
              {searchResults.map((p, idx) => (
                <div
                  key={`search-res-${p.id}-${p.codigo_barras || ""}-${idx}`}
                  onClick={() => handleAddToCart(p)}
                  className="px-4 py-2.5 flex items-center justify-between hover:bg-slate-800/80 cursor-pointer transition-colors text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{p.nombre}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold ${
                        p.alicuota_iva === 0
                          ? "bg-blue-950 text-blue-300 border border-blue-800"
                          : "bg-purple-950 text-purple-300 border border-purple-800"
                      }`}
                    >
                      {p.alicuota_iva === 0 ? "EXENTO (E)" : "IVA 16% (G)"}
                    </span>
                    <span className="text-slate-400 text-[11px] font-mono tabular-nums">
                      Stock:{" "}
                      <strong
                        className={
                          p.stock_actual <= p.stock_minimo
                            ? "text-rose-400"
                            : "text-emerald-400"
                        }
                      >
                        {formatQuantity(p.stock_actual, p.unidad_medida, { includeUnit: true })}
                      </strong>
                      {isProductSoldByWeight(p) && (
                        <span className="ml-1.5 text-blue-300 font-sans">· Por peso</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="font-mono font-bold text-emerald-400 text-xs">
                        ${p.precio_venta.toFixed(2)}
                        {isProductSoldByWeight(p) ? `/${p.unidad_medida || "Kg"}` : ""}
                      </div>
                      <div className="font-mono text-[10px] text-amber-400">
                        Bs. {(p.precio_venta * bcvRate).toFixed(2)}
                      </div>
                    </div>
                    <button className="text-blue-400 bg-blue-950/60 px-2.5 py-1 rounded text-[11px] font-semibold border border-blue-800">
                      + Agregar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cart Table */}
        <div className="bg-[#1a1d24] border border-slate-800 rounded-xl overflow-hidden shadow-sm flex flex-col min-h-[380px]">
          <div className="p-3 border-b border-slate-800 flex items-center justify-between bg-[#14161c]">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-blue-400" />
              <h2 className="text-xs font-bold text-white uppercase tracking-wider">
                Renglones a Facturar ({fiscalTotals.totalItems}{" "}
                {fiscalTotals.totalItems === 1 ? "artículo" : "artículos"})
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                id="btn-clear-cart"
                onClick={handleClearCart}
                className="text-[11px] text-slate-400 hover:text-rose-400 flex items-center gap-1 transition-colors cursor-pointer"
                title="Vaciar carrito (Alt + X)"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Vaciar carrito</span>
              </button>
            )}
          </div>

          <ColumnConfiguratorToolbar
            controller={colResizer}
            title="Configurar Tamaño de Columnas • Renglones de Facturación"
          />

          <div className="flex-1 overflow-x-auto">
            <table
              data-resizable-table={colResizer.tableId}
              className="w-full text-left text-xs text-slate-300"
            >
              <thead className="bg-[#12141a] text-slate-400 border-b border-slate-800 text-[11px] uppercase font-mono">
                <tr>
                  <th data-col="idx" className="py-2.5 px-3 text-center relative">
                    <span className="pr-2">#</span>
                    <ColumnResizeHandle
                      colKey="idx"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="articulo" className="py-2.5 px-3 relative">
                    <span className="pr-2">Artículo / Descripción</span>
                    <ColumnResizeHandle
                      colKey="articulo"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="alic" className="py-2.5 px-2 text-center relative">
                    <span className="pr-2">Alic.</span>
                    <ColumnResizeHandle
                      colKey="alic"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="unit_usd" className="py-2.5 px-3 text-right relative">
                    <span className="pr-2">P. Unit ($)</span>
                    <ColumnResizeHandle
                      colKey="unit_usd"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="unit_ves" className="py-2.5 px-3 text-right relative">
                    <span className="pr-2">P. Unit (Bs.)</span>
                    <ColumnResizeHandle
                      colKey="unit_ves"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="cant" className="py-2.5 px-3 text-center relative">
                    <span className="pr-2">Cant.</span>
                    <ColumnResizeHandle
                      colKey="cant"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="total_usd" className="py-2.5 px-3 text-right relative">
                    <span className="pr-2">Total ($)</span>
                    <ColumnResizeHandle
                      colKey="total_usd"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="total_ves" className="py-2.5 px-3 text-right relative">
                    <span className="pr-2">Total (Bs.)</span>
                    <ColumnResizeHandle
                      colKey="total_ves"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                  <th data-col="quitar" className="py-2.5 px-2 text-center relative">
                    <span className="pr-2">Quitar</span>
                    <ColumnResizeHandle
                      colKey="quitar"
                      resizingCol={colResizer.resizingCol}
                      onStartResize={colResizer.startResize}
                    />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {cart.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-20 text-center text-slate-500">
                      <div className="flex flex-col items-center justify-center gap-2.5">
                        <ShoppingCart className="w-8 h-8 text-slate-600" />
                        <p className="text-sm font-medium text-slate-300">
                          {products.length === 0
                            ? "Tu catálogo de productos está vacío"
                            : "No hay renglones en la factura"}
                        </p>
                        <p className="text-xs text-slate-500 max-w-xs">
                          {products.length === 0
                            ? "Agrega tu primer producto o importa tu inventario desde Excel/CSV para comenzar a facturar."
                            : "Escanee con lector de código de barras o busque productos arriba."}
                        </p>
                        {products.length === 0 && onOpenCatalog && (
                          <button
                            type="button"
                            onClick={onOpenCatalog}
                            className="mt-1 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-colors cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Agregar o Importar Productos (Catálogo)</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  cart.map((item, index) => {
                    const subtotalVes = roundMoney(item.subtotal * bcvRate);
                    const unitVes = roundMoney(item.precio_unitario * bcvRate);
                    const isBulkItem = isProductSoldByWeight(item.producto);
                    const isEditingInline = editingCartProdId === item.producto.id;
                    return (
                      <tr key={item.producto.id} className="hover:bg-slate-800/30">
                        <td data-col="idx" className="py-2 px-3 text-center text-slate-500 font-mono text-[11px]">
                          {index + 1}
                        </td>
                        <td data-col="articulo" className="py-2 px-3 truncate">
                          <span className="font-semibold text-white block truncate">{item.producto.nombre}</span>
                          <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                            Stock disp: {formatQuantity(item.producto.stock_actual, item.producto.unidad_medida, { includeUnit: true })}
                            {isBulkItem ? " · Granel" : ""}
                          </span>
                        </td>
                        <td data-col="alic" className="py-2 px-2 text-center">
                          <span
                            className={`text-[10px] font-mono px-1 py-0.5 rounded font-bold ${
                              item.alicuota_iva === 0
                                ? "bg-blue-950/80 text-blue-300 border border-blue-800"
                                : "bg-purple-950/80 text-purple-300 border border-purple-800"
                            }`}
                          >
                            {item.alicuota_iva === 0 ? "E (0%)" : "G (16%)"}
                          </span>
                        </td>
                        <td data-col="unit_usd" className="py-2 px-3 text-right font-mono tabular-nums text-slate-300 text-xs">
                          ${item.precio_unitario.toFixed(2)}
                          {isBulkItem ? `/${item.producto.unidad_medida || "Kg"}` : ""}
                        </td>
                        <td data-col="unit_ves" className="py-2 px-3 text-right font-mono tabular-nums text-amber-300/80 text-xs">
                          Bs. {unitVes.toFixed(2)}
                        </td>
                        <td data-col="cant" className="py-2 px-3 text-center">
                          {isBulkItem ? (
                            <button
                              type="button"
                              onClick={() =>
                                setWeightModalState({
                                  product: item.producto,
                                  isEditingExisting: true,
                                  initialQuantity: item.cantidad,
                                })
                              }
                              title="Clic para modificar peso o calcular por monto ($ / Bs)"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-500/40 bg-blue-950/40 hover:bg-blue-900/50 text-white font-mono tabular-nums font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Scale className="w-3 h-3 text-blue-400 shrink-0" />
                              <span>
                                {formatQuantity(item.cantidad, item.producto.unidad_medida, {
                                  includeUnit: true,
                                  forceDecimalsForBulk: true,
                                })}
                              </span>
                            </button>
                          ) : (
                            <div className="inline-flex items-center border border-slate-700 rounded-lg bg-[#12141a]">
                              <button
                                type="button"
                                onClick={() => handleUpdateQuantity(item.producto.id, -1)}
                                className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded-l transition-colors cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              {isEditingInline ? (
                                <input
                                  type="number"
                                  step="any"
                                  min="0.001"
                                  autoFocus
                                  value={editingCartQtyText}
                                  onChange={(e) => setEditingCartQtyText(e.target.value)}
                                  onBlur={() => handleCommitInlineQty(item, editingCartQtyText)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      handleCommitInlineQty(item, editingCartQtyText);
                                    } else if (e.key === "Escape") {
                                      setEditingCartProdId(null);
                                    }
                                  }}
                                  className="w-14 px-1 py-0.5 text-center font-mono tabular-nums font-bold text-white text-xs bg-[#0d1016] focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCartProdId(item.producto.id);
                                    setEditingCartQtyText(String(item.cantidad));
                                  }}
                                  title="Clic para escribir cantidad exacta (soporta hasta 3 decimales)"
                                  className="px-2 py-0.5 font-mono tabular-nums font-bold text-white text-xs hover:text-blue-300 cursor-text"
                                >
                                  {formatQuantity(item.cantidad, item.producto.unidad_medida)}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleUpdateQuantity(item.producto.id, 1)}
                                className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white rounded-r transition-colors cursor-pointer"
                                title="Aumentar cantidad (Valida existencias LISLR Art. 177)"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td data-col="total_usd" className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-400 text-xs">
                          ${item.subtotal.toFixed(2)}
                        </td>
                        <td data-col="total_ves" className="py-2 px-3 text-right font-mono tabular-nums font-bold text-amber-300 text-xs">
                          Bs. {subtotalVes.toFixed(2)}
                        </td>
                        <td data-col="quitar" className="py-2 px-2 text-center">
                          <button
                            onClick={() => handleRemoveItem(item.producto.id)}
                            className="p-1 text-slate-500 hover:text-rose-400 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right Column: Sticky Fiscal Summary + Payment & Checkout (Point 1 & Point 5) */}
      <div className="space-y-4 lg:sticky lg:top-20 min-w-0">
        <div className="bg-[#1a1d24] border border-slate-800 rounded-xl p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-emerald-400" />
              <span>Liquidación Fiscal Prov. 00071</span>
            </h3>
          </div>

          {/* Desglose Fiscal Detallado SENIAT */}
          <div className="space-y-2 text-xs divide-y divide-slate-800/60">
            <div className="flex justify-between text-slate-400 pt-1">
              <span>Ventas Exentas (E):</span>
              <div className="text-right font-mono">
                <span className="text-white">${fiscalTotals.baseExentaUsd.toFixed(2)}</span>
                <span className="text-slate-500 text-[11px] ml-1.5">
                  (Bs. {fiscalTotals.baseExentaVes.toFixed(2)})
                </span>
              </div>
            </div>

            <div className="flex justify-between text-slate-400 pt-1.5">
              <span>Base Imponible IVA (16% G):</span>
              <div className="text-right font-mono">
                <span className="text-white">${fiscalTotals.baseImponibleUsd.toFixed(2)}</span>
                <span className="text-slate-500 text-[11px] ml-1.5">
                  (Bs. {fiscalTotals.baseImponibleVes.toFixed(2)})
                </span>
              </div>
            </div>

            <div className="flex justify-between text-slate-400 pt-1.5">
              <span>Impuesto IVA (16%):</span>
              <div className="text-right font-mono">
                <span className="text-purple-300 font-semibold">${fiscalTotals.ivaUsd.toFixed(2)}</span>
                <span className="text-slate-500 text-[11px] ml-1.5">
                  (Bs. {fiscalTotals.ivaVes.toFixed(2)})
                </span>
              </div>
            </div>

            {/* IGTF 3% Condicional o Indicador de Exento */}
            {aplicaIgtf ? (
              <div className="flex justify-between items-center text-amber-300 pt-1.5 bg-amber-950/30 px-2 py-1.5 rounded border border-amber-800/60">
                <div className="flex flex-col">
                  <span className="font-bold text-[11px]">Perc. IGTF Divisas (3%):</span>
                  <span className="text-[9px] text-amber-400/80">Ley IGTF Divisas Efectivo / Cripto</span>
                </div>
                <div className="text-right font-mono">
                  <span className="font-bold">${fiscalTotals.igtfUsd.toFixed(2)}</span>
                  <span className="text-amber-400 text-[11px] ml-1.5">
                    (Bs. {fiscalTotals.igtfVes.toFixed(2)})
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-center text-slate-400 pt-1.5 bg-slate-900/40 px-2 py-1.5 rounded border border-slate-800/80">
                <div className="flex flex-col">
                  <span className="text-[11px] text-slate-300 font-medium">IGTF (3%):</span>
                  <span className="text-[9px] text-slate-500">Exento / Desactivado para esta venta</span>
                </div>
                <div className="text-right font-mono text-[11px] text-slate-400 font-semibold">
                  $0.00 (Bs. 0.00)
                </div>
              </div>
            )}

            {/* Gran Total Dual (Bs. y USD) */}
            <div className="pt-2">
              <div className="p-3 bg-gradient-to-br from-emerald-950/60 to-blue-950/40 border border-emerald-700/60 rounded-xl">
                <div className="text-slate-400 text-[11px] uppercase tracking-wider font-semibold mb-1">
                  Total a Liquidar:
                </div>
                <div className="flex items-baseline justify-between">
                  <div className="text-xs text-amber-400 font-mono">Bolívares:</div>
                  <div className="text-2xl font-black font-mono text-amber-300 tracking-tight">
                    Bs. {fiscalTotals.totalVes.toFixed(2)}
                  </div>
                </div>
                <div className="flex items-baseline justify-between mt-0.5 border-t border-slate-700/60 pt-1">
                  <div className="text-xs text-emerald-400 font-mono">Equivalente USD:</div>
                  <div className="text-lg font-bold font-mono text-emerald-300">
                    ${fiscalTotals.totalUsd.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Botón y Control de Selección del IGTF (3%) */}
          <div className="p-3 bg-[#13151b] border border-slate-800 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div
                  className={`p-1.5 rounded-lg transition-colors ${
                    aplicaIgtf
                      ? "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                      : "bg-slate-800 text-slate-500 border border-slate-700"
                  }`}
                >
                  <Percent className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <span>Impuesto IGTF (3%)</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${
                        aplicaIgtf
                          ? "bg-amber-950 text-amber-300 border border-amber-600/80"
                          : "bg-slate-800 text-slate-400 border border-slate-700"
                      }`}
                    >
                      {aplicaIgtf ? "APLICADO (3%)" : "NO APLICADO (0%)"}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Grandes Transacciones Financieras en divisas / cripto
                  </div>
                </div>
              </div>

              {/* Botón Switch rápido */}
              <button
                type="button"
                id="btn-switch-igtf"
                onClick={() => setAplicaIgtf((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  aplicaIgtf ? "bg-amber-600" : "bg-slate-700"
                }`}
                title={aplicaIgtf ? "Desactivar IGTF" : "Activar IGTF (3%)"}
              >
                <span className="sr-only">Alternar IGTF</span>
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    aplicaIgtf ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {/* Botones de Selección Directa (Aplicar / No Aplicar) */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="btn-opt-aplicar-igtf"
                onClick={() => setAplicaIgtf(true)}
                className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all ${
                  aplicaIgtf
                    ? "bg-amber-950/90 text-amber-300 border-amber-500 shadow-sm ring-1 ring-amber-500/50"
                    : "bg-[#181a22] text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800/60"
                }`}
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    aplicaIgtf ? "text-amber-400" : "text-slate-600"
                  }`}
                />
                <span>Aplicar IGTF (3%)</span>
              </button>

              <button
                type="button"
                id="btn-opt-no-aplicar-igtf"
                onClick={() => setAplicaIgtf(false)}
                className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all ${
                  !aplicaIgtf
                    ? "bg-slate-800 text-white border-slate-600 shadow-sm ring-1 ring-slate-500/50"
                    : "bg-[#181a22] text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800/60"
                }`}
              >
                <XCircle
                  className={`w-3.5 h-3.5 ${
                    !aplicaIgtf ? "text-rose-400" : "text-slate-600"
                  }`}
                />
                <span>No Aplicar IGTF</span>
              </button>
            </div>
          </div>

          {/* Selector de Método de Pago Fiscal */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] text-slate-400 font-bold uppercase tracking-wider">
                Forma de Pago:
              </label>

              {/* Botón rápido Configurar IP del SmartPOS (solo en modo smartpos) */}
              {posMode === "smartpos" ? (
                <button
                  type="button"
                  id="btn-config-wizarpos"
                  onClick={() => setShowWizarPosConfigModal(true)}
                  className="text-[10px] font-bold text-blue-400 hover:text-blue-300 flex items-center gap-1 bg-blue-950/40 hover:bg-blue-900/60 border border-blue-700/60 px-2 py-0.5 rounded-md transition-colors"
                  title="Configurar dirección IP, modelo (PAX, WizarPOS, Sunmi, Verifone) y puerto del terminal SmartPOS"
                >
                  <Smartphone className="w-3 h-3" />
                  <span>⚙️ Configurar IP SmartPOS</span>
                </button>
              ) : (
                <span className="text-[10px] font-mono text-amber-300 bg-amber-950/50 border border-amber-800/40 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <span>🛒 Modo Inventario Directo</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  "Punto de Venta",
                  "Pago Móvil",
                  "Transferencia Bs",
                  "Divisas en Efectivo",
                  "Criptoactivos",
                  "Pago Mixto ($ + Bs)",
                ] as MetodoPagoFiscal[]
              ).map((metodo) => {
                const isDivisa =
                  metodo === "Divisas en Efectivo" || metodo === "Criptoactivos";
                const isMixto = metodo === "Pago Mixto ($ + Bs)";
                const isSelected = paymentMethod === metodo;
                const isPos = metodo === "Punto de Venta";
                return (
                  <div key={metodo} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => handleSelectPaymentMethod(metodo)}
                      className={`w-full px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between border transition-all cursor-pointer ${
                        isSelected
                          ? isMixto
                            ? "bg-emerald-950/90 border-emerald-500 text-emerald-300 shadow"
                            : isDivisa
                            ? "bg-amber-950/80 border-amber-500 text-amber-300 shadow"
                            : "bg-blue-600/90 border-blue-500 text-white shadow"
                          : "bg-[#12141a] border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800/60"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {isMixto ? (
                          <Layers className="w-3.5 h-3.5 text-emerald-400" />
                        ) : isDivisa ? (
                          <DollarSign className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <CreditCard className="w-3.5 h-3.5 text-blue-400" />
                        )}
                        <span>{isPos && posMode === "inventory_only" ? "Punto de Venta Manual" : metodo}</span>
                      </div>

                      {isPos && (
                        posMode === "smartpos" ? (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-950/80 text-blue-200 border border-blue-400/40 flex items-center gap-1">
                            <Wifi className="w-2.5 h-2.5 text-emerald-400 animate-pulse" />
                            <span>{wizarPosIp}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                            Datáfono Externo
                          </span>
                        )
                      )}

                      {isMixto && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-300 border border-emerald-700/60">
                          Multipago $ + Bs.
                        </span>
                      )}

                      {isDivisa && (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            aplicaIgtf
                              ? "bg-amber-900/60 text-amber-300 border-amber-700"
                              : "bg-slate-800 text-slate-400 border-slate-700"
                          }`}
                        >
                          {aplicaIgtf ? "+3% IGTF" : "0% IGTF"}
                        </span>
                      )}
                    </button>

                    {/* Banner informativo interactivo cuando Punto de Venta está seleccionado */}
                    {isPos && isSelected && (
                      posMode === "smartpos" ? (
                        <div className="bg-blue-950/40 border border-blue-800/60 rounded-lg p-2 text-[11px] text-blue-200 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 truncate">
                            <Smartphone className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <span className="truncate">
                              Enlace ECR listo en <strong className="font-mono text-white">{wizarPosIp}</strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowWizarPosConfigModal(true)}
                            className="shrink-0 text-[10px] font-bold text-white bg-blue-600 hover:bg-blue-500 px-2 py-0.5 rounded transition-colors"
                          >
                            Cambiar IP
                          </button>
                        </div>
                      ) : (
                        <div className="bg-amber-950/30 border border-amber-700/50 rounded-lg p-2 text-[11px] text-amber-200 flex items-center gap-2">
                          <CreditCard className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>
                            Cobro por punto manual: pasa la tarjeta en el terminal físico bancario y confirma la venta.
                          </span>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Panel de Pago Mixto ($ + Bs) vs Monto Simple */}
          {paymentMethod === "Pago Mixto ($ + Bs)" ? (
            <div className="p-3 bg-emerald-950/20 border border-emerald-500/40 rounded-xl space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-emerald-800/40 pb-1.5">
                <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Calculadora de Pago Mixto ($ + Bs.)</span>
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  Base: ${fiscalTotals.subtotalConIvaUsd.toFixed(2)}
                </span>
              </div>

              {/* 1. Monto entregado en Divisas ($) */}
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-amber-300 font-semibold">
                    1. Abono en Divisas (USD $):
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={mixtoUsdInput}
                    onChange={(e) => setMixtoUsdInput(e.target.value)}
                    className="w-28 bg-[#12141a] border border-amber-500/60 rounded-lg px-2.5 py-1 text-right text-amber-300 font-mono text-sm font-bold focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[5, 10, 20].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setMixtoUsdInput(val.toString())}
                      className="bg-slate-800/80 hover:bg-slate-700 text-amber-300 rounded py-1 text-[10px] font-mono transition-colors cursor-pointer"
                    >
                      ${val}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setMixtoUsdInput((fiscalTotals.subtotalConIvaUsd / 2).toFixed(2))
                    }
                    className="bg-slate-800/80 hover:bg-slate-700 text-emerald-300 rounded py-1 text-[10px] font-semibold transition-colors cursor-pointer"
                  >
                    50% Mitad
                  </button>
                </div>
                {aplicaIgtf && fiscalTotals.mixtoBaseUsd > 0 && (
                  <div className="flex justify-between text-[10px] text-amber-400/90 font-mono pt-0.5">
                    <span>+3% IGTF (solo sobre ${fiscalTotals.mixtoBaseUsd.toFixed(2)}):</span>
                    <span>
                      +${fiscalTotals.igtfUsd.toFixed(2)} (Bs. {fiscalTotals.igtfVes.toFixed(2)})
                    </span>
                  </div>
                )}
              </div>

              {/* 2. Restante automático en Bolívares */}
              <div className="p-2.5 rounded-lg bg-[#12141a] border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-blue-300 font-semibold">
                    2. Restante a cobrar en Bs.:
                  </span>
                  <div className="text-right font-mono">
                    <div className="text-sm font-black text-white">
                      Bs. {fiscalTotals.mixtoRemainingVes.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      (Equiv. ${fiscalTotals.mixtoRemainingUsd.toFixed(2)} sin IGTF)
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      "Pago Móvil",
                      "Punto de Venta",
                      "Transferencia Bs",
                      "Efectivo Bs",
                    ] as const
                  ).map((mBs) => (
                    <button
                      key={mBs}
                      type="button"
                      onClick={() => setMixtoMetodoBs(mBs)}
                      className={`px-2 py-1 rounded text-[10px] font-semibold border transition-all cursor-pointer ${
                        mixtoMetodoBs === mBs
                          ? "bg-blue-600 text-white border-blue-400"
                          : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
                      }`}
                    >
                      {mBs}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  placeholder="N° Referencia Pago Móvil / POS (Opcional)"
                  value={mixtoRefBs}
                  onChange={(e) => setMixtoRefBs(e.target.value)}
                  className="w-full bg-[#181a22] border border-slate-700/80 rounded-lg px-2.5 py-1 text-[11px] text-white font-mono focus:outline-none focus:border-blue-500"
                />
              </div>

              {changeAmount > 0 && (
                <div className="flex items-center justify-between pt-1 border-t border-emerald-800/40">
                  <span className="text-slate-300 font-semibold">Vuelto a Entregar:</span>
                  <span className="text-xs font-bold font-mono text-emerald-400">
                    ${changeAmount.toFixed(2)} (Bs. {(changeAmount * bcvRate).toFixed(2)})
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 bg-[#14161c] border border-slate-800 rounded-xl space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <label className="text-slate-400 font-semibold">
                  Monto Recibido ({paymentMethod === "Divisas en Efectivo" ? "USD $" : "Bs."}):
                </label>
                <input
                  type="number"
                  step="0.01"
                  placeholder={
                    paymentMethod === "Divisas en Efectivo"
                      ? fiscalTotals.totalUsd.toFixed(2)
                      : fiscalTotals.totalVes.toFixed(2)
                  }
                  value={tenderedAmount}
                  onChange={(e) => setTenderedAmount(e.target.value)}
                  className="w-28 bg-[#181a20] border border-slate-700 rounded-lg px-2.5 py-1 text-right text-white font-mono text-sm font-bold focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Quick Cash Buttons for USD */}
              {paymentMethod === "Divisas en Efectivo" && (
                <div className="grid grid-cols-4 gap-1 pt-1">
                  {[5, 10, 20, 50].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTenderedAmount(val.toString())}
                      className="bg-slate-800 hover:bg-slate-700 text-slate-300 rounded py-1 text-[11px] font-mono transition-colors"
                    >
                      ${val}
                    </button>
                  ))}
                </div>
              )}

              {/* Change Box */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                <span className="text-slate-400 font-semibold">Cambio a Entregar:</span>
                <span className="text-base font-bold font-mono text-emerald-400">
                  {paymentMethod === "Divisas en Efectivo"
                    ? `$${changeAmount.toFixed(2)} (Bs. ${(changeAmount * bcvRate).toFixed(2)})`
                    : `Bs. ${changeAmount.toFixed(2)}`}
                </span>
              </div>
            </div>
          )}

          {/* Print Checkbox */}
          <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 select-none">
            <input
              type="checkbox"
              checked={printTicket}
              onChange={(e) => setPrintTicket(e.target.checked)}
              className="rounded border-slate-700 text-blue-600 focus:ring-blue-500 bg-slate-800"
            />
            <span>Emitir Comprobante Fiscal Impreso (SNAT/00071)</span>
          </label>

          {/* Big Checkout Button */}
          <button
            onClick={handleCheckout}
            id="btn-checkout-sale"
            disabled={cart.length === 0 || isAssigningDigitalControl}
            className={`w-full py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-98 ${
              cart.length === 0 || isAssigningDigitalControl
                ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/40"
            }`}
          >
            <CreditCard className="w-4 h-4" />
            <span>
              {isAssigningDigitalControl
                ? "⏳ TIMBRANDO EN IMPRENTA DIGITAL SENIAT..."
                : digitalPrinterConfig.enabled
                ? "💳 EMITIR FACTURA DIGITAL (SNAT/2024/000102)"
                : "💳 COBRAR / EMITIR FACTURA FISCAL"}
            </span>
          </button>

          {completedSale && (
            <div className="p-3 bg-emerald-950/40 border border-emerald-800/60 rounded-lg text-emerald-300 text-xs flex items-center justify-between">
              <div>
                <p className="font-bold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Factura Procesada:
                </p>
                <p className="font-mono text-[11px] text-emerald-400 mt-0.5">
                  N° {completedSale.numero_factura} • Control {completedSale.numero_control}
                </p>
              </div>
              <button
                onClick={() => setShowTicketModal(true)}
                className="bg-emerald-800 hover:bg-emerald-700 text-white text-[11px] font-semibold px-2.5 py-1 rounded transition-colors"
              >
                Ver Factura
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Venezuelan Fiscal Invoice Modal (Providencia SNAT/00071) */}
      {showTicketModal && completedSale && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#181a20] border border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <Printer className="w-4 h-4 text-emerald-400" />
                <span>Comprobante Fiscal Digital (Providencia SNAT/00071)</span>
              </h3>
              <button
                onClick={() => setShowTicketModal(false)}
                className="text-slate-400 hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>

            {/* Official Venezuelan Thermal Receipt / Free-Format Invoice */}
            <div className="bg-[#fffef7] text-[#111] font-mono text-[10.5px] p-4 rounded-lg shadow-inner border border-amber-300 leading-tight space-y-1 select-all overflow-y-auto max-h-[460px]">
              <div className="text-center font-bold text-xs uppercase tracking-tight">
                {getStoredEmisorFiscal().razon_social}
              </div>
              <div className="text-center font-bold">RIF: {getStoredEmisorFiscal().rif}</div>
              <div className="text-center text-[9.5px]">
                {getStoredEmisorFiscal().direccion_fiscal}
              </div>
              <div className="text-center text-[9.5px]">
                Teléfono: {getStoredEmisorFiscal().telefono}
              </div>
              <div className="text-center font-semibold text-[9.5px]">
                {getStoredEmisorFiscal().providencia_fiscal}
              </div>
              <div className="border-b border-dashed border-gray-500 my-1"></div>

              <div className="flex justify-between font-bold text-[11px]">
                <span>FACTURA FISCAL N°:</span>
                <span>{completedSale.numero_factura}</span>
              </div>
              <div className="flex justify-between font-bold text-[11px]">
                <span>N° DE CONTROL:</span>
                <span>{completedSale.numero_control}</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span>FECHA: {completedSale.fecha_hora.split(" ")[0]}</span>
                <span>HORA: {completedSale.fecha_hora.split(" ")[1]}</span>
              </div>
              <div className="border-b border-dashed border-gray-400 my-1"></div>

              <div className="text-[10px] space-y-0.5">
                <div>
                  <strong>CLIENTE:</strong> {completedSale.cliente_nombre}
                </div>
                <div>
                  <strong>RIF / CI:</strong> {completedSale.cliente_rif}
                </div>
                <div>
                  <strong>DIRECCIÓN:</strong> {completedSale.cliente_direccion || "Caracas"}
                </div>
              </div>
              <div className="border-b border-dashed border-gray-400 my-1"></div>

              {/* Header table */}
              <div className="flex justify-between gap-1 font-bold text-[10px]">
                <span className="w-16 shrink-0">CANT</span>
                <span className="flex-1">DESCRIPCION</span>
                <span className="w-12 text-right">P.U.($)</span>
                <span className="w-14 text-right">TOTAL(Bs.)</span>
                <span className="w-6 text-right">AL</span>
              </div>
              <div className="border-b border-gray-300 my-0.5"></div>

              {/* Items */}
              {completedSale.items.map((it, idx) => {
                const subVes = roundMoney(it.subtotal * completedSale.tasa_bcv);
                const isBulk = isBulkUnit(it.unidad_medida);
                const qtyDisplay = formatQuantity(it.cantidad, it.unidad_medida, {
                  includeUnit: isBulk,
                  forceDecimalsForBulk: isBulk,
                });
                return (
                  <div key={idx} className="flex justify-between gap-1 text-[10px]">
                    <span className="w-16 font-bold shrink-0 tabular-nums">{qtyDisplay}</span>
                    <span className="flex-1 truncate">{it.nombre}</span>
                    <span className="w-12 text-right tabular-nums">${it.precio_unitario.toFixed(2)}</span>
                    <span className="w-14 text-right font-bold tabular-nums">{subVes.toFixed(2)}</span>
                    <span className="w-6 text-right font-bold">
                      {it.es_exento ? "(E)" : "(G)"}
                    </span>
                  </div>
                );
              })}

              <div className="border-b border-dashed border-gray-400 my-1.5"></div>

              {/* Tax totals */}
              <div className="space-y-0.5 text-[10px]">
                <div className="flex justify-between">
                  <span>VENTAS EXENTAS (E):</span>
                  <span>Bs. {completedSale.base_exenta_ves.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>BASE IMPONIBLE (G 16%):</span>
                  <span>Bs. {completedSale.base_imponible_ves.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>IMPUESTO IVA (16.00%):</span>
                  <span>Bs. {completedSale.iva_ves.toFixed(2)}</span>
                </div>

                {completedSale.aplica_igtf && (
                  <>
                    <div className="flex justify-between text-amber-900 font-bold">
                      <span>BASE PERCEPCION IGTF (3%):</span>
                      <span>
                        Bs.{" "}
                        {(completedSale.monto_base_igtf_usd !== undefined
                          ? completedSale.monto_base_igtf_usd * completedSale.tasa_bcv
                          : completedSale.base_imponible_ves +
                            completedSale.base_exenta_ves +
                            completedSale.iva_ves
                        ).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-amber-900 font-bold">
                      <span>PERCEPCIÓN IGTF (3.00%):</span>
                      <span>Bs. {completedSale.igtf_ves.toFixed(2)}</span>
                    </div>
                  </>
                )}

                <div className="border-b border-gray-400 my-1"></div>
                <div className="flex justify-between font-black text-xs">
                  <span>TOTAL A PAGAR (BOLÍVARES):</span>
                  <span>Bs. {completedSale.total_ves.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-[10px] text-emerald-800">
                  <span>EQUIVALENTE EN DIVISAS:</span>
                  <span>USD ${completedSale.total_usd.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-[9.5px] italic text-gray-600">
                  <span>TASA OFICIAL BCV:</span>
                  <span>Bs. {completedSale.tasa_bcv.toFixed(2)} / USD</span>
                </div>
              </div>

              <div className="border-b border-dashed border-gray-400 my-1.5"></div>

              {/* Payment details */}
              <div className="text-[10px] space-y-0.5">
                <div className="flex justify-between">
                  <span>FORMA DE PAGO:</span>
                  <span className="font-bold uppercase">{completedSale.metodo_pago}</span>
                </div>
                {completedSale.pagos_mixtos && completedSale.pagos_mixtos.length > 0 && (
                  <div className="bg-amber-100/70 border border-amber-300 rounded p-1.5 my-1 space-y-0.5 text-[9.5px]">
                    <div className="font-bold text-gray-800">DESGLOSE MULTIPAGO:</div>
                    {completedSale.pagos_mixtos.map((pm, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>
                          • {pm.metodo} {pm.referencia ? `(Ref: ${pm.referencia})` : ""}:
                        </span>
                        <span className="font-bold">
                          ${pm.monto_usd.toFixed(2)} / Bs. {pm.monto_ves.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {completedSale.pos_referencia && (
                  <>
                    <div className="flex justify-between font-mono text-[9.5px] text-blue-900 font-bold">
                      <span>REF. BANCARIA / PAGO:</span>
                      <span>{completedSale.pos_referencia}</span>
                    </div>
                    {completedSale.pos_lote && (
                      <div className="flex justify-between font-mono text-[9px] text-gray-700">
                        <span>LOTE / AUT:</span>
                        <span>{completedSale.pos_lote} / {completedSale.pos_aprobacion || "OK"}</span>
                      </div>
                    )}
                  </>
                )}
                <div className="flex justify-between">
                  <span>MONTO RECIBIDO:</span>
                  <span>
                    {completedSale.metodo_pago === "Divisas en Efectivo"
                      ? `$${completedSale.monto_pagado.toFixed(2)}`
                      : `Bs. ${completedSale.monto_pagado.toFixed(2)}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>CAMBIO:</span>
                  <span>
                    {completedSale.metodo_pago === "Divisas en Efectivo" ||
                    completedSale.metodo_pago === "Pago Mixto ($ + Bs)"
                      ? `$${completedSale.cambio.toFixed(2)}`
                      : `Bs. ${completedSale.cambio.toFixed(2)}`}
                  </span>
                </div>
              </div>

              <div className="border-b border-dashed border-gray-400 my-1.5"></div>
              {completedSale.imprenta_digital_proveedor ? (
                <div className="bg-emerald-50 border border-emerald-300 rounded p-1.5 my-1 text-[8.5px] space-y-0.5 text-gray-900">
                  <div className="font-bold text-center uppercase text-emerald-900">
                    DOCUMENTO EMITIDO BAJO FACTURACIÓN DIGITAL (PROV. SNAT/2024/000102)
                  </div>
                  <div>
                    <strong>IMPRENTA DIGITAL:</strong> {completedSale.imprenta_digital_proveedor}
                  </div>
                  <div className="flex justify-between">
                    <span>
                      <strong>RIF IMPRENTA:</strong> {completedSale.imprenta_digital_rif}
                    </span>
                    <span>
                      <strong>AUT:</strong> {completedSale.imprenta_digital_autorizacion}
                    </span>
                  </div>
                  <div>
                    <strong>FECHA ASIGNACIÓN CONTROL:</strong>{" "}
                    {completedSale.imprenta_digital_fecha_asignacion}
                  </div>
                  <div className="truncate font-mono text-[8px] text-emerald-950 font-bold">
                    SELLO DIGITAL: {completedSale.imprenta_digital_hash}
                  </div>
                </div>
              ) : (
                <div className="text-center text-[9px] font-bold">
                  ESTA FACTURA CUMPLE CON EL ART. 13 DE LA PROVIDENCIA ADMINISTRATIVA SNAT/2011/00071
                </div>
              )}
              <div className="text-center text-[8.5px] italic text-gray-700">
                "{getStoredNegocioConfig().pieTicket || "¡Gracias por su compra!"}"
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <div className="flex items-center bg-slate-900 border border-slate-700 rounded-lg p-0.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => handleSelectThermalWidth("58mm")}
                  className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                    thermalPaperWidth === "58mm"
                      ? "bg-amber-500 text-slate-950 font-extrabold"
                      : "text-slate-400 hover:text-white"
                  }`}
                  title="Rollo Térmico 58mm"
                >
                  58mm
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectThermalWidth("80mm")}
                  className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                    thermalPaperWidth === "80mm"
                      ? "bg-amber-500 text-slate-950 font-extrabold"
                      : "text-slate-400 hover:text-white"
                  }`}
                  title="Rollo Térmico 80mm"
                >
                  80mm
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!completedSale) return;
                    const ticketData = ventaToThermalTicketData(completedSale, bcvRate);
                    printThermalTicket(ticketData, thermalPaperWidth);
                  }}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold px-4 py-2 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir Ticket ({thermalPaperWidth})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTicketModal(false)}
                  className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {/* WizarPOS Q2 Integration Modal */}
        {showWizarPosModal && (
          <WizarPosModal
            isOpen={showWizarPosModal}
            totalVes={
              paymentMethod === "Pago Mixto ($ + Bs)" && fiscalTotals.mixtoRemainingVes > 0
                ? fiscalTotals.mixtoRemainingVes
                : fiscalTotals.totalVes
            }
            totalUsd={
              paymentMethod === "Pago Mixto ($ + Bs)" && fiscalTotals.mixtoRemainingUsd > 0
                ? fiscalTotals.mixtoRemainingUsd
                : fiscalTotals.totalUsd
            }
            facturaNumero={customFactura || `FAC-${new Date().getFullYear()}-0001`}
            clienteNombre={clienteNombre || "CONSUMIDOR FINAL"}
            clienteRif={fullRif}
            onSuccess={handleWizarPosSuccess}
            onCancel={() => setShowWizarPosModal(false)}
          />
        )}

        {/* WizarPOS Q2 Dedicated Configuration Modal */}
        {showWizarPosConfigModal && (
          <WizarPosConfigModal
            isOpen={showWizarPosConfigModal}
            onClose={() => setShowWizarPosConfigModal(false)}
            onSaved={(cfg) => setWizarPosIp(cfg.ip)}
          />
        )}

        {/* Conector de Imprenta Digital Autorizada SENIAT (Providencia SNAT/2024/000102) */}
        {showDigitalPrinterModal && (
          <DigitalPrinterConfigModal
            isOpen={showDigitalPrinterModal}
            onClose={() => setShowDigitalPrinterModal(false)}
            onSaved={(cfg) => {
              setDigitalPrinterConfig(cfg);
              if (cfg.serieControlPrefix) {
                setCustomControl(
                  `${cfg.serieControlPrefix}-${correlativos.controlNum.toString().padStart(6, "0")}`
                );
              }
            }}
          />
        )}
        {/* Calculadora Rápida de Peso / Granel y Monto ($ / Bs) */}
        <WeightQuantityModal
          isOpen={Boolean(weightModalState)}
          product={weightModalState?.product || null}
          bcvRate={bcvRate}
          initialQuantity={weightModalState?.initialQuantity}
          existingCartQuantity={
            weightModalState && !weightModalState.isEditingExisting
              ? cart.find((c) => c.producto.id === weightModalState.product.id)?.cantidad || 0
              : 0
          }
          isEditingExisting={Boolean(weightModalState?.isEditingExisting)}
          theme="dark"
          onConfirm={(qty) => {
            if (!weightModalState) return;
            const ok = commitProductQuantityToCart(
              weightModalState.product,
              qty,
              weightModalState.isEditingExisting
            );
            if (ok) {
              setWeightModalState(null);
            }
          }}
          onCancel={() => setWeightModalState(null)}
        />
      </Suspense>
    </div>
    </div>
  );
});
