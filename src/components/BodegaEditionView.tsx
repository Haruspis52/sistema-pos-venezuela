import React, { useState, useMemo, useEffect, useRef, useDeferredValue, Suspense } from "react";
import { Producto, CartItem, FiadoCliente, CierreCajaRecord, WizarPosTransactionResult, Venta, PosOperationalMode, SystemUser } from "../types";

const WizarPosModal = React.lazy(() =>
  import("./WizarPosModal").then((m) => ({ default: m.WizarPosModal }))
);
const WizarPosConfigModal = React.lazy(() =>
  import("./WizarPosConfigModal").then((m) => ({ default: m.WizarPosConfigModal }))
);
import {
  useResizableColumns,
  ColumnResizeHandle,
  ColumnConfiguratorToolbar,
  ColumnDef,
} from "./ColumnResizer";
import { usePagination, TablePagination } from "./TablePagination";
import { useHardwareBarcodeScanner } from "../hooks/useHardwareBarcodeScanner";
import {
  Store,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  DollarSign,
  CreditCard,
  Smartphone,
  Banknote,
  BookOpen,
  Calculator,
  Printer,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  UserPlus,
  ArrowRight,
  TrendingUp,
  Receipt,
  Tag,
  Share2,
  RefreshCw,
  RotateCcw,
  Wallet,
  Wifi,
  Settings,
  Barcode,
  History as HistoryIcon,
  FileDown,
  ArrowUpDown,
  Eye,
  X,
  Check,
  Calendar,
  User,
  FileText,
  Layers,
  Zap,
  KeyRound,
  ShieldCheck,
  Lock,
  EyeOff,
  PauseCircle,
  PlayCircle,
  Scale,
} from "lucide-react";
import { WeightQuantityModal } from "./WeightQuantityModal";
import {
  formatQuantity,
  isBulkUnit,
  isProductSoldByWeight,
  roundMoney,
  roundQuantity,
} from "../utils/weightUtils";
import {
  playScanBeep,
  playErrorBeep,
  playCashRegisterSound,
} from "../utils/soundEffects";
import {
  getStoredFiados,
  saveFiados,
  getStoredCierresCaja,
  saveCierresCaja,
  getStoredUsers,
  getStoredCurrentUser,
  saveStoredCurrentUser,
  authenticateUserByPin,
  getStoredNegocioConfig,
  verifyAdminPin,
  roundCurrency,
} from "../mockDb";
import {
  printThermalTicket,
  ventaToThermalTicketData,
  getStoredThermalPaperWidth,
  saveThermalPaperWidth,
  ThermalPaperWidth,
  ThermalTicketData,
} from "../utils/thermalPrinter";

export interface PausedCartAccount {
  id: string;
  label: string;
  items: CartItem[];
  timestamp: string;
}

interface BodegaEditionViewProps {
  products: Producto[];
  sales?: Venta[];
  bcvRate: number;
  onUpdateProductStock?: (productId: number, newStock: number) => void;
  onBatchDeductStock?: (deductions: Array<{ productId: number; quantity: number }>) => void;
  onRecordSale?: (sale: Venta) => void;
  onVoidSale?: (saleId: number, motivo: string, autorizador?: string) => void;
  showToast: (msg: string) => void;
  posMode?: PosOperationalMode;
  onTogglePosMode?: (mode: PosOperationalMode) => void;
  currentUser?: SystemUser;
  onUserChange?: (user: SystemUser) => void;
  onOpenCatalog?: () => void;
  onOpenInvoiceAi?: () => void;
  activeTab?: "mostrador" | "fiados" | "caja" | "etiquetas";
  onTabChange?: (tab: "mostrador" | "fiados" | "caja" | "etiquetas") => void;
  externalCommandTrigger?: {
    id: number;
    openAvanceModal?: boolean;
    productToSelect?: Producto;
    vecinoSearch?: string;
  } | null;
}

export const BodegaEditionView: React.FC<BodegaEditionViewProps> = React.memo(({
  products,
  sales = [],
  bcvRate,
  onUpdateProductStock,
  onBatchDeductStock,
  onRecordSale,
  onVoidSale,
  showToast,
  posMode = "inventory_only",
  onTogglePosMode,
  currentUser,
  onUserChange,
  onOpenCatalog,
  onOpenInvoiceAi,
  activeTab,
  onTabChange,
  externalCommandTrigger,
}) => {
  // Subtabs within Bodega edition (controlled by parent unified tab bar when activeTab is passed)
  const [internalBodegaTab, setInternalBodegaTab] = useState<
    "mostrador" | "fiados" | "caja" | "etiquetas"
  >("mostrador");
  const bodegaTab = activeTab ?? internalBodegaTab;
  const setBodegaTab = onTabChange ?? setInternalBodegaTab;

  // Cart State
  const [cart, setCart] = useState<CartItem[]>([]);
  const [pausedCarts, setPausedCarts] = useState<PausedCartAccount[]>(() => {
    try {
      const saved = localStorage.getItem("bodega_paused_carts");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [editingCartProductId, setEditingCartProductId] = useState<number | null>(null);
  const [editingCartQtyValue, setEditingCartQtyValue] = useState<string>("");
  const [vueltoMixtoUsdDelivered, setVueltoMixtoUsdDelivered] = useState<number | "">(0);
  const [showLiveSummary, setShowLiveSummary] = useState<boolean>(() => {
    try {
      return localStorage.getItem("bodega_show_live_summary") !== "false";
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("bodega_paused_carts", JSON.stringify(pausedCarts));
    } catch {}
  }, [pausedCarts]);

  const handleToggleLiveSummary = () => {
    setShowLiveSummary((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("bodega_show_live_summary", String(next));
      } catch {}
      return next;
    });
  };

  const [searchProduct, setSearchProduct] = useState("");
  const deferredSearchProduct = useDeferredValue(searchProduct);
  const [selectedCategory, setSelectedCategory] = useState<string>("TODAS");

  // Configuración de tamaño de columnas y vistas en Mostrador, Fiados y Anaquel
  const [mostradorViewMode, setMostradorViewMode] = useState<"grid" | "table">(() => {
    try {
      return (localStorage.getItem("bodega_mostrador_view") as "grid" | "table") || "grid";
    } catch {
      return "grid";
    }
  });
  const [mostradorGridCols, setMostradorGridCols] = useState<2 | 3 | 4 | 5>(() => {
    try {
      const v = Number(localStorage.getItem("bodega_mostrador_cols"));
      if (v === 2 || v === 3 || v === 4 || v === 5) return v;
    } catch {}
    return 4;
  });

  const [fiadosViewMode, setFiadosViewMode] = useState<"grid" | "table">(() => {
    try {
      return (localStorage.getItem("bodega_fiados_view") as "grid" | "table") || "grid";
    } catch {
      return "grid";
    }
  });
  const [fiadosGridCols, setFiadosGridCols] = useState<1 | 2 | 3 | 4>(() => {
    try {
      const v = Number(localStorage.getItem("bodega_fiados_cols"));
      if (v === 1 || v === 2 || v === 3 || v === 4) return v;
    } catch {}
    return 3;
  });

  const [anaquelGridCols, setAnaquelGridCols] = useState<2 | 3 | 4 | 6>(() => {
    try {
      const v = Number(localStorage.getItem("bodega_anaquel_cols"));
      if (v === 2 || v === 3 || v === 4 || v === 6) return v;
    } catch {}
    return 6;
  });

  const mostradorTableCols = useMemo<ColumnDef[]>(
    () => [
      { key: "codigo", label: "Código", defaultWidth: 115, minWidth: 70, maxWidth: 240 },
      { key: "nombre", label: "Producto / Descripción", defaultWidth: 230, minWidth: 130, maxWidth: 500 },
      { key: "stock", label: "Existencia", defaultWidth: 90, minWidth: 65, maxWidth: 180 },
      { key: "precio_usd", label: "Precio ($)", defaultWidth: 95, minWidth: 70, maxWidth: 180 },
      { key: "precio_ves", label: "Precio (Bs.)", defaultWidth: 110, minWidth: 80, maxWidth: 220 },
      { key: "accion", label: "Agregar", defaultWidth: 90, minWidth: 70, maxWidth: 160 },
    ],
    []
  );
  const mostradorColResizer = useResizableColumns("bodega_mostrador_list", mostradorTableCols);

  const fiadosTableCols = useMemo<ColumnDef[]>(
    () => [
      { key: "nombre", label: "Vecino / Cliente", defaultWidth: 200, minWidth: 120, maxWidth: 420 },
      { key: "direccion", label: "Dirección / Casa", defaultWidth: 180, minWidth: 100, maxWidth: 380 },
      { key: "telefono", label: "Teléfono", defaultWidth: 125, minWidth: 85, maxWidth: 220 },
      { key: "estado", label: "Estado", defaultWidth: 95, minWidth: 70, maxWidth: 180 },
      { key: "deuda_usd", label: "Saldo Deuda ($)", defaultWidth: 130, minWidth: 90, maxWidth: 240 },
      { key: "deuda_ves", label: "En Bolívares (Bs.)", defaultWidth: 140, minWidth: 95, maxWidth: 260 },
      { key: "acciones", label: "Acciones", defaultWidth: 210, minWidth: 140, maxWidth: 340 },
    ],
    []
  );
  const fiadosColResizer = useResizableColumns("bodega_fiados_list", fiadosTableCols);

  // Payment Modal
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [customTotalUsd, setCustomTotalUsd] = useState<number | "">("");
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<
    "EFECTIVO_USD" | "EFECTIVO_VES" | "PAGO_MOVIL" | "PUNTO_VENTA" | "ZELLE" | "FIADO"
  >("EFECTIVO_USD");
  const [cashGivenUsd, setCashGivenUsd] = useState<number | "">("");
  const [cashGivenVes, setCashGivenVes] = useState<number | "">("");
  const [pagoMovilRef, setPagoMovilRef] = useState("");
  const [puntoManualRef, setPuntoManualRef] = useState("");
  const [useSmartPosAuto, setUseSmartPosAuto] = useState(posMode === "smartpos");

  useEffect(() => {
    setUseSmartPosAuto(posMode === "smartpos");
  }, [posMode]);
  const [showWizarPosModal, setShowWizarPosModal] = useState(false);
  const [showWizarPosConfigModal, setShowWizarPosConfigModal] = useState(false);
  const [wizarPosIp, setWizarPosIp] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("wizarpos_config");
      return saved ? JSON.parse(saved).ip : "192.168.1.45";
    } catch {
      return "192.168.1.45";
    }
  });
  const [selectedFiadoClienteId, setSelectedFiadoClienteId] = useState("");
  const [isInlineCreatingFiado, setIsInlineCreatingFiado] = useState(false);
  const [inlineFiadoNombre, setInlineFiadoNombre] = useState("");
  const [inlineFiadoTelefono, setInlineFiadoTelefono] = useState("");
  const [inlineFiadoDireccion, setInlineFiadoDireccion] = useState("");

  // Avance de Efectivo (Cobro por Punto de Venta + % Ganancia configurable)
  const [isAvanceModalOpen, setIsAvanceModalOpen] = useState(false);
  const [isAvanceSmartPosPending, setIsAvanceSmartPosPending] = useState(false);
  const [avancePorcentaje, setAvancePorcentaje] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("bodega_avance_porcentaje");
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed) && parsed >= 0) return parsed;
      }
    } catch {}
    return 10;
  });
  const [avanceMonedaInput, setAvanceMonedaInput] = useState<"VES" | "USD">("VES");
  const [avanceMontoInput, setAvanceMontoInput] = useState<number | "">("");
  const [avanceMonedaEntregada, setAvanceMonedaEntregada] = useState<"VES" | "USD">("VES");
  const [avanceRefPunto, setAvanceRefPunto] = useState("");
  const [avanceClienteNombre, setAvanceClienteNombre] = useState("");
  const [avanceUseSmartPos, setAvanceUseSmartPos] = useState<boolean>(posMode === "smartpos");

  useEffect(() => {
    setAvanceUseSmartPos(posMode === "smartpos");
  }, [posMode]);

  const handleUpdateAvancePorcentaje = (newPct: number) => {
    const clean = Math.max(0, Math.min(100, isNaN(newPct) ? 0 : newPct));
    setAvancePorcentaje(clean);
    try {
      localStorage.setItem("bodega_avance_porcentaje", String(clean));
    } catch {}
  };

  const avanceCalc = useMemo(() => {
    const rawMonto =
      typeof avanceMontoInput === "number" && !isNaN(avanceMontoInput) && avanceMontoInput > 0
        ? avanceMontoInput
        : 0;
    const efectivoVes = avanceMonedaInput === "VES" ? rawMonto : rawMonto * bcvRate;
    const efectivoUsd = avanceMonedaInput === "USD" ? rawMonto : bcvRate > 0 ? rawMonto / bcvRate : 0;
    const gananciaVes = efectivoVes * (avancePorcentaje / 100);
    const gananciaUsd = efectivoUsd * (avancePorcentaje / 100);
    const totalPuntoVes = efectivoVes + gananciaVes;
    const totalPuntoUsd = efectivoUsd + gananciaUsd;

    return {
      efectivoVes: Math.round(efectivoVes * 100) / 100,
      efectivoUsd: Math.round(efectivoUsd * 100) / 100,
      gananciaVes: Math.round(gananciaVes * 100) / 100,
      gananciaUsd: Math.round(gananciaUsd * 100) / 100,
      totalPuntoVes: Math.round(totalPuntoVes * 100) / 100,
      totalPuntoUsd: Math.round(totalPuntoUsd * 100) / 100,
    };
  }, [avanceMontoInput, avanceMonedaInput, avancePorcentaje, bcvRate]);
  const [completedSaleTicket, setCompletedSaleTicket] = useState<{
    id: string;
    fecha: string;
    items: CartItem[];
    totalUsd: number;
    totalVes: number;
    subtotalProductosUsd?: number;
    montoAjustado?: boolean;
    metodo: string;
    pagoUsd?: number;
    pagoVes?: number;
    vueltoUsd?: number;
    vueltoVes?: number;
    clienteNombre?: string;
    ref?: string;
    posMetadata?: {
      banco?: string;
      tarjetaTipo?: string;
      ultimos4?: string;
      aprobacion?: string;
      lote?: string;
      terminal?: string;
    };
  } | null>(null);

  // Fiados State
  const [fiadosList, setFiadosList] = useState<FiadoCliente[]>(() =>
    getStoredFiados()
  );
  const [searchFiado, setSearchFiado] = useState("");
  const deferredSearchFiado = useDeferredValue(searchFiado);
  const [selectedFiadoDetail, setSelectedFiadoDetail] = useState<FiadoCliente | null>(
    null
  );
  const [isNewFiadoModalOpen, setIsNewFiadoModalOpen] = useState(false);
  const [newFiadoNombre, setNewFiadoNombre] = useState("");
  const [newFiadoTelefono, setNewFiadoTelefono] = useState("");
  const [newFiadoDireccion, setNewFiadoDireccion] = useState("");
  const [newFiadoDeudaInicial, setNewFiadoDeudaInicial] = useState<number | "">("");
  const [newFiadoLimite, setNewFiadoLimite] = useState(30);

  // Abono Modal
  const [isAbonoModalOpen, setIsAbonoModalOpen] = useState(false);
  const [isAbonoJustCompleted, setIsAbonoJustCompleted] = useState(false);
  const [abonoMontoUsd, setAbonoMontoUsd] = useState<number | "">("");
  const [abonoMetodo, setAbonoMetodo] = useState<string>("Pago Móvil");
  const [abonoConcepto, setAbonoConcepto] = useState("Abono a cuenta");

  // Caja / Cash closure state
  const [cajaSubTab, setCajaSubTab] = useState<"actual" | "historial">("actual");
  const [cierresHistory, setCierresHistory] = useState<CierreCajaRecord[]>(() =>
    getStoredCierresCaja()
  );
  const [cajeroNombre, setCajeroNombre] = useState<string>(currentUser?.nombre_completo || "Cajero Principal");
  const [cierreObservaciones, setCierreObservaciones] = useState<string>("");
  const [countedCashUsd, setCountedCashUsd] = useState<number | "">("");
  const [countedCashVes, setCountedCashVes] = useState<number | "">("");
  const [selectedCierreDetail, setSelectedCierreDetail] = useState<CierreCajaRecord | null>(null);
  const [isClearHistoryConfirmOpen, setIsClearHistoryConfirmOpen] = useState(false);
  const [historialSearchQuery, setHistorialSearchQuery] = useState("");
  const [historialStatusFilter, setHistorialStatusFilter] = useState<"TODOS" | "CUADRADA" | "FALTANTE" | "SOBRANTE">("TODOS");

  // Cash Close -> Next Shift User Authentication Modal State
  const [isCierreAuthModalOpen, setIsCierreAuthModalOpen] = useState(false);
  const [pendingCierreRecord, setPendingCierreRecord] = useState<CierreCajaRecord | null>(null);
  const [nextUserSelectedId, setNextUserSelectedId] = useState<string>(currentUser?.id || "");
  const [nextUserPin, setNextUserPin] = useState<string>("");
  const [authError, setAuthError] = useState<string>("");

  // Thermal Printer Width (58mm / 80mm) & Quick Void Sale Modal in Bodega
  const [thermalPaperWidth, setThermalPaperWidth] = useState<ThermalPaperWidth>(() =>
    getStoredThermalPaperWidth()
  );
  const [saleToVoidInBodega, setSaleToVoidInBodega] = useState<Venta | null>(null);
  const [voidReasonBodega, setVoidReasonBodega] = useState<string>("Devolución de mercancía en mostrador");
  const [voidAdminPinBodega, setVoidAdminPinBodega] = useState<string>("");
  const [voidErrorBodega, setVoidErrorBodega] = useState<string>("");
  const [weightModalState, setWeightModalState] = useState<{
    product: Producto;
    isEditingExisting: boolean;
    initialQuantity?: number;
  } | null>(null);

  const handleSelectThermalWidth = (w: ThermalPaperWidth) => {
    setThermalPaperWidth(w);
    saveThermalPaperWidth(w);
  };

  const canAuthorizeVoidDirect = currentUser
    ? currentUser.rol === "ADMIN" || currentUser.rol === "SUPERVISOR"
    : false;

  const handleConfirmVoidSaleInBodega = (e: React.FormEvent) => {
    e.preventDefault();
    if (!saleToVoidInBodega || !onVoidSale) return;
    if (!voidReasonBodega.trim()) {
      setVoidErrorBodega("Indica el motivo de la anulación o devolución.");
      return;
    }
    if (!canAuthorizeVoidDirect) {
      if (!voidAdminPinBodega.trim()) {
        setVoidErrorBodega("Ingresa el PIN de Administrador o Supervisor para autorizar.");
        return;
      }
      if (!verifyAdminPin(voidAdminPinBodega.trim())) {
        setVoidErrorBodega("PIN de Administrador incorrecto.");
        return;
      }
    }
    onVoidSale(
      saleToVoidInBodega.id,
      voidReasonBodega.trim(),
      canAuthorizeVoidDirect
        ? `${currentUser?.nombre_completo} (${currentUser?.rol})`
        : "Autorizado con PIN Admin"
    );
    // Refresh fiadosList in case a Fiado sale was voided
    setFiadosList(getStoredFiados());
    setSaleToVoidInBodega(null);
    setVoidAdminPinBodega("");
    setVoidErrorBodega("");
  };

  const isProcessingCheckoutRef = useRef(false);

  useEffect(() => {
    if (currentUser) {
      setCajeroNombre(currentUser.nombre_completo);
      setNextUserSelectedId(currentUser.id);
    }
  }, [currentUser]);

  // Sincronizar Cuaderno de Fiados y Cierres de Caja entre múltiples ventanas abiertas
  useEffect(() => {
    const handleExternalSync = () => {
      setFiadosList(getStoredFiados());
      setCierresHistory(getStoredCierresCaja());
    };
    window.addEventListener("faraday:storage-external-sync", handleExternalSync);
    return () => {
      window.removeEventListener("faraday:storage-external-sync", handleExternalSync);
    };
  }, []);

  // Quick categories for bodegas
  const categoriesList = useMemo(() => {
    const set = new Set(
      products.map((p) => p.categoria_nombre || "Víveres").filter(Boolean)
    );
    return ["TODAS", ...Array.from(set)];
  }, [products]);

  // Sort order in Bodega Mostrador
  const [bodegaSort, setBodegaSort] = useState<
    "nombre_asc" | "nombre_desc" | "stock_desc" | "stock_asc" | "precio_desc" | "precio_asc"
  >("nombre_asc");

  // Filter & Sort products using deferredSearchProduct for smooth typing
  const filteredProducts = useMemo(() => {
    const q = deferredSearchProduct.toLowerCase().trim();
    const list = products.filter((p) => {
      const matchCat =
        selectedCategory === "TODAS" ||
        p.categoria_nombre === selectedCategory;
      const matchQuery =
        !q ||
        p.nombre.toLowerCase().includes(q) ||
        p.codigo_barras.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });

    return [...list].sort((a, b) => {
      switch (bodegaSort) {
        case "nombre_asc":
          return a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
        case "nombre_desc":
          return b.nombre.localeCompare(a.nombre, "es", { sensitivity: "base" });
        case "stock_desc":
          return b.stock_actual - a.stock_actual;
        case "stock_asc":
          return a.stock_actual - b.stock_actual;
        case "precio_desc":
          return b.precio_venta - a.precio_venta;
        case "precio_asc":
          return a.precio_venta - b.precio_venta;
        default:
          return 0;
      }
    });
  }, [products, selectedCategory, deferredSearchProduct, bodegaSort]);

  const mostradorPagination = usePagination(filteredProducts, 50, "bodega_mostrador");

  const filteredFiados = useMemo(() => {
    const q = deferredSearchFiado.trim().toLowerCase();
    if (!q) return fiadosList;
    return fiadosList.filter(
      (f) =>
        f.nombre.toLowerCase().includes(q) ||
        f.direccion.toLowerCase().includes(q) ||
        (f.telefono && f.telefono.toLowerCase().includes(q))
    );
  }, [fiadosList, deferredSearchFiado]);

  const fiadosPagination = usePagination(filteredFiados, 50, "bodega_fiados");

  // Índice O(1) del carrito para evitar cart.find() en cada tarjeta de producto
  const cartByProductId = useMemo(() => {
    const map = new Map<number, CartItem>();
    for (const item of cart) {
      map.set(item.producto.id, item);
    }
    return map;
  }, [cart]);

  // Cart Calculations
  const cartTotalUsd = useMemo(() => {
    return roundCurrency(cart.reduce((sum, item) => sum + item.subtotal, 0));
  }, [cart]);

  const cartTotalVes = useMemo(() => {
    return roundCurrency(cartTotalUsd * bcvRate);
  }, [cartTotalUsd, bcvRate]);

  // Effective checkout totals (allows customizing the total to charge, e.g. products + previous debt abono)
  const effectiveTotalUsd = useMemo(() => {
    if (typeof customTotalUsd === "number" && !isNaN(customTotalUsd) && customTotalUsd > 0) {
      return roundCurrency(customTotalUsd);
    }
    return cartTotalUsd;
  }, [customTotalUsd, cartTotalUsd]);

  const effectiveTotalVes = useMemo(() => {
    return roundCurrency(effectiveTotalUsd * bcvRate);
  }, [effectiveTotalUsd, bcvRate]);

  const isTotalCustomized = useMemo(() => {
    return (
      typeof customTotalUsd === "number" &&
      !isNaN(customTotalUsd) &&
      customTotalUsd > 0 &&
      Math.abs(customTotalUsd - cartTotalUsd) > 0.001
    );
  }, [customTotalUsd, cartTotalUsd]);

  // Initialize or reset custom amount when checkout modal opens
  useEffect(() => {
    if (isPayModalOpen) {
      setCustomTotalUsd(cartTotalUsd);
      setVueltoMixtoUsdDelivered(0);
    }
  }, [isPayModalOpen]);

  useEffect(() => {
    setVueltoMixtoUsdDelivered(0);
  }, [cashGivenUsd, effectiveTotalUsd]);

  // Commit exact quantity (supports up to 3 decimals for weight/bulk products)
  const commitProductQuantityToCart = (
    product: Producto,
    qty: number,
    replaceExisting = false
  ): boolean => {
    const cleanQty = roundQuantity(qty);
    if (cleanQty <= 0) {
      if (replaceExisting) {
        handleRemoveFromCart(product.id);
      }
      return false;
    }

    const existing = cart.find((item) => item.producto.id === product.id);
    const currentQty = existing ? existing.cantidad : 0;
    const targetQty = replaceExisting ? cleanQty : roundQuantity(currentQty + cleanQty);

    if (targetQty > product.stock_actual + 0.0001) {
      playErrorBeep();
      showToast(
        `⚠️ No hay suficiente stock disponible (Máx: ${formatQuantity(product.stock_actual, product.unidad_medida, { includeUnit: true })})`
      );
      return false;
    }

    playScanBeep();
    setCart((prev) => {
      const itemInCart = prev.find((item) => item.producto.id === product.id);
      if (itemInCart) {
        return prev.map((item) =>
          item.producto.id === product.id
            ? {
                ...item,
                cantidad: targetQty,
                subtotal: roundMoney(targetQty * item.precio_unitario),
              }
            : item
        );
      }
      return [
        ...prev,
        {
          producto: product,
          cantidad: targetQty,
          precio_unitario: product.precio_venta,
          subtotal: roundMoney(targetQty * product.precio_venta),
          alicuota_iva: product.alicuota_iva,
          es_exento: product.alicuota_iva === 0,
        },
      ];
    });
    return true;
  };

  // Add to cart
  const handleAddToCart = (product: Producto) => {
    if (product.stock_actual <= 0) {
      playErrorBeep();
      showToast(`⚠️ Sin stock disponible de "${product.nombre}"`);
      return;
    }

    // Si el producto se vende por peso / granel, abrir calculadora rápida de peso y monto ($ / Bs)
    if (isProductSoldByWeight(product)) {
      setWeightModalState({
        product,
        isEditingExisting: false,
      });
      return;
    }

    commitProductQuantityToCart(product, 1, false);
  };

  // Handle commands dispatched from Command Palette (Ctrl+K or F2)
  useEffect(() => {
    if (!externalCommandTrigger) return;
    if (externalCommandTrigger.openAvanceModal) {
      setIsAvanceModalOpen(true);
    }
    if (externalCommandTrigger.productToSelect) {
      handleAddToCart(externalCommandTrigger.productToSelect);
      showToast(`🛒 Añadido desde Comandos: ${externalCommandTrigger.productToSelect.nombre}`);
    }
    if (externalCommandTrigger.vecinoSearch !== undefined) {
      setSearchFiado(externalCommandTrigger.vecinoSearch);
      const match = fiadosList.find(
        (f) => f.nombre.toLowerCase() === externalCommandTrigger.vecinoSearch?.toLowerCase()
      );
      if (match) {
        setSelectedFiadoDetail(match);
      }
    }
  }, [externalCommandTrigger]);

  const handleUpdateCartQuantity = (productId: number, delta: number) => {
    const item = cart.find((i) => i.producto.id === productId);
    if (item && delta > 0 && item.cantidad + delta > item.producto.stock_actual) {
      playErrorBeep();
      showToast(`⚠️ Límite de stock: ${item.producto.stock_actual}`);
      return;
    }

    if (delta > 0) {
      playScanBeep();
    }

    setCart((prev) => {
      return prev
        .map((it) => {
          if (it.producto.id === productId) {
            const newQty = Number((it.cantidad + delta).toFixed(3));
            if (newQty <= 0) return null;
            if (newQty > it.producto.stock_actual) {
              return it;
            }
            return {
              ...it,
              cantidad: newQty,
              subtotal: Number((newQty * it.precio_unitario).toFixed(2)),
            };
          }
          return it;
        })
        .filter(Boolean) as CartItem[];
    });
  };

  // Edición Directa de Cantidad en la Canasta y Pesables (Kg / Gramos o Múltiples Unidades)
  const handleCommitDirectCartQuantity = (productId: number, rawValue: string) => {
    setEditingCartProductId(null);
    const cleaned = rawValue.trim().replace(",", ".");
    if (!cleaned) return;
    const parsed = parseFloat(cleaned);
    if (isNaN(parsed) || parsed <= 0) {
      handleRemoveFromCart(productId);
      return;
    }

    const item = cart.find((i) => i.producto.id === productId);
    if (!item) return;

    let finalQty = Number(parsed.toFixed(3));
    if (finalQty > item.producto.stock_actual) {
      playErrorBeep();
      showToast(`⚠️ Límite de existencia: ajustado a máx. ${item.producto.stock_actual}`);
      finalQty = item.producto.stock_actual;
    } else {
      playScanBeep();
    }

    setCart((prev) =>
      prev.map((it) =>
        it.producto.id === productId
          ? {
              ...it,
              cantidad: finalQty,
              subtotal: Number((finalQty * it.precio_unitario).toFixed(2)),
            }
          : it
      )
    );
  };

  // Cuentas en Espera / "Pausar Carrito" (Multi-Cliente)
  const handlePauseCurrentCart = () => {
    if (cart.length === 0) {
      showToast("ℹ️ Agrega al menos un producto antes de pausar la cuenta.");
      return;
    }
    const existingNums = pausedCarts.map((p) => {
      const m = p.label.match(/Cliente\s+(\d+)/i);
      return m ? parseInt(m[1], 10) : 0;
    });
    const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const label = `Cliente ${nextNum}`;
    const newPaused: PausedCartAccount = {
      id: `pause-${Date.now()}`,
      label,
      items: [...cart],
      timestamp: new Date().toLocaleTimeString("es-VE", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
    setPausedCarts((prev) => [...prev, newPaused]);
    setCart([]);
    playScanBeep();
    showToast(`⏸ Venta guardada en espera (${label}). Puedes cobrar al siguiente cliente.`);
  };

  const handleResumePausedCart = (pausedId: string) => {
    const target = pausedCarts.find((p) => p.id === pausedId);
    if (!target) return;

    if (cart.length > 0) {
      // Intercambiar la cuenta activa con la cuenta en espera para no perder ningún artículo
      const existingNums = pausedCarts.map((p) => {
        const m = p.label.match(/Cliente\s+(\d+)/i);
        return m ? parseInt(m[1], 10) : 0;
      });
      const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
      const swappedCurrent: PausedCartAccount = {
        id: `pause-${Date.now()}`,
        label: `Cliente ${nextNum}`,
        items: [...cart],
        timestamp: new Date().toLocaleTimeString("es-VE", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setPausedCarts((prev) =>
        prev.map((p) => (p.id === pausedId ? swappedCurrent : p))
      );
      setCart(target.items);
      playScanBeep();
      showToast(`▶️ Retomada cuenta de ${target.label} (carrito anterior pasó a ${swappedCurrent.label})`);
    } else {
      setPausedCarts((prev) => prev.filter((p) => p.id !== pausedId));
      setCart(target.items);
      playScanBeep();
      showToast(`▶️ Retomada cuenta en espera: ${target.label}`);
    }
  };

  const handleDiscardPausedCart = (pausedId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = pausedCarts.find((p) => p.id === pausedId);
    setPausedCarts((prev) => prev.filter((p) => p.id !== pausedId));
    if (target) {
      showToast(`🗑️ Cuenta en espera (${target.label}) descartada`);
    }
  };

  const handleRemoveFromCart = (productId: number) => {
    setCart((prev) => prev.filter((item) => item.producto.id !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
  };

  const anyModalOpen =
    isPayModalOpen ||
    isAvanceModalOpen ||
    isAbonoModalOpen ||
    isNewFiadoModalOpen ||
    Boolean(selectedFiadoDetail) ||
    Boolean(selectedCierreDetail) ||
    Boolean(saleToVoidInBodega) ||
    isCierreAuthModalOpen ||
    isClearHistoryConfirmOpen ||
    showWizarPosModal ||
    showWizarPosConfigModal ||
    Boolean(weightModalState);

  // Hook unificado con indexación O(1) en Map + decodificador de etiquetas de balanza EAN-13
  const { lastScannedProduct } = useHardwareBarcodeScanner({
    products,
    enabled: !anyModalOpen,
    onScanMatch: (found) => {
      handleAddToCart(found);
      if (!isProductSoldByWeight(found)) {
        showToast(`📦 Escaneado: ${found.nombre} ($${found.precio_venta.toFixed(2)})`);
      }
    },
    onScaleScanMatch: (scaleRes) => {
      const ok = commitProductQuantityToCart(scaleRes.product, scaleRes.quantity, false);
      if (ok) {
        const formatted = formatQuantity(scaleRes.quantity, scaleRes.product.unidad_medida, {
          includeUnit: true,
          forceDecimalsForBulk: true,
        });
        showToast(`⚖️ Etiqueta balanza: ${scaleRes.product.nombre} (${formatted})`);
      }
    },
    onScanNotFound: (scannedCode) => {
      playErrorBeep();
      showToast(`⚠️ Producto no encontrado para código: "${scannedCode}"`);
    },
  });

  // Atajos globales de teclado (Escape y Alt+X)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isPayModalOpen) {
          setIsPayModalOpen(false);
          return;
        }
        if (isAvanceModalOpen) {
          setIsAvanceModalOpen(false);
          return;
        }
        if (isAbonoModalOpen) {
          setIsAbonoModalOpen(false);
          return;
        }
        if (isNewFiadoModalOpen) {
          setIsNewFiadoModalOpen(false);
          return;
        }
        if (selectedFiadoDetail) {
          setSelectedFiadoDetail(null);
          return;
        }
        if (selectedCierreDetail) {
          setSelectedCierreDetail(null);
          return;
        }
        if (isCierreAuthModalOpen) {
          setIsCierreAuthModalOpen(false);
          return;
        }
        if (isClearHistoryConfirmOpen) {
          setIsClearHistoryConfirmOpen(false);
          return;
        }
        if (showWizarPosModal) {
          setShowWizarPosModal(false);
          setIsAvanceSmartPosPending(false);
          return;
        }
        if (showWizarPosConfigModal) {
          setShowWizarPosConfigModal(false);
          return;
        }
        if (searchProduct) {
          setSearchProduct("");
          return;
        }
      }

      if (e.altKey && e.key.toLowerCase() === "x") {
        e.preventDefault();
        handleClearCart();
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => {
      window.removeEventListener("keydown", handleGlobalShortcuts);
    };
  }, [
    searchProduct,
    isPayModalOpen,
    isAvanceModalOpen,
    isAbonoModalOpen,
    isNewFiadoModalOpen,
    selectedFiadoDetail,
    selectedCierreDetail,
    isCierreAuthModalOpen,
    isClearHistoryConfirmOpen,
    showWizarPosModal,
    showWizarPosConfigModal,
  ]);

  // Complete Avance de Efectivo (called either directly on manual Punto or after SmartPOS approval)
  const finalizeAvanceEfectivo = (posResult?: WizarPosTransactionResult) => {
    if (avanceCalc.efectivoVes <= 0) {
      showToast("⚠️ Ingresa el monto de efectivo a entregar al cliente.");
      return;
    }

    const idAvance = `AVA-${Math.floor(1000 + Math.random() * 9000)}`;
    const fechaStr = new Date().toLocaleString("es-VE");
    const entregaLabel =
      avanceMonedaEntregada === "VES"
        ? `Bs. ${avanceCalc.efectivoVes.toFixed(2)}`
        : `$${avanceCalc.efectivoUsd.toFixed(2)} USD`;

    const mockAvanceItems: CartItem[] = [
      {
        producto: {
          id: 999901,
          codigo_barras: "AVANCE-EFECTIVO",
          nombre: `Efectivo Entregado (${entregaLabel})`,
          categoria_id: 0,
          categoria_nombre: "Servicios de Caja",
          precio_costo: avanceCalc.efectivoUsd,
          costo_promedio: avanceCalc.efectivoUsd,
          costo_promedio_ponderado: avanceCalc.efectivoUsd,
          precio_venta: avanceCalc.efectivoUsd,
          stock_actual: 999,
          stock_minimo: 0,
          alicuota_iva: 0,
          unidad_medida: "Servicio",
          fecha_registro: fechaStr,
        },
        cantidad: 1,
        precio_unitario: avanceCalc.efectivoUsd,
        subtotal: avanceCalc.efectivoUsd,
        alicuota_iva: 0,
        es_exento: true,
      },
      {
        producto: {
          id: 999902,
          codigo_barras: "COMISION-AVANCE",
          nombre: `Ganancia / Comisión Avance (${avancePorcentaje}%)`,
          categoria_id: 0,
          categoria_nombre: "Servicios de Caja",
          precio_costo: 0,
          costo_promedio: 0,
          costo_promedio_ponderado: 0,
          precio_venta: avanceCalc.gananciaUsd,
          stock_actual: 999,
          stock_minimo: 0,
          alicuota_iva: 0,
          unidad_medida: "Comisión",
          fecha_registro: fechaStr,
        },
        cantidad: 1,
        precio_unitario: avanceCalc.gananciaUsd,
        subtotal: avanceCalc.gananciaUsd,
        alicuota_iva: 0,
        es_exento: true,
      },
    ];

    const metodoStr = posResult
      ? `Punto de Venta SmartPOS - Avance (${posResult.tipo_tarjeta || "Tarjeta"})`
      : "Punto de Venta (Avance de Efectivo)";

    const ticket = {
      id: idAvance,
      fecha: fechaStr,
      items: mockAvanceItems,
      totalUsd: avanceCalc.totalPuntoUsd,
      totalVes: avanceCalc.totalPuntoVes,
      metodo: metodoStr,
      clienteNombre: avanceClienteNombre.trim() || "Cliente de Mostrador (Avance)",
      ref: posResult?.referencia || avanceRefPunto.trim() || undefined,
      posMetadata: posResult
        ? {
            banco: posResult.banco_emisor,
            tarjetaTipo: posResult.tipo_tarjeta,
            ultimos4: posResult.tarjeta_ultimos4,
            aprobacion: posResult.codigo_aprobacion,
            lote: posResult.lote,
            terminal: posResult.terminal,
          }
        : undefined,
    };

    if (onRecordSale) {
      const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");
      const ventaRecord: Venta = {
        id: Date.now(),
        numero_factura: ticket.id,
        numero_control: `CTRL-${ticket.id}`,
        fecha_hora: nowStr,
        fecha: nowStr.split(" ")[0],
        cliente_rif: "V-00000000-0",
        cliente_nombre: ticket.clienteNombre,
        tasa_bcv: bcvRate,
        metodo_pago: metodoStr,
        moneda_pago: "VES",
        base_imponible_usd: 0,
        base_imponible_ves: 0,
        base_exenta_usd: avanceCalc.totalPuntoUsd,
        base_exenta_ves: avanceCalc.totalPuntoVes,
        iva_usd: 0,
        iva_ves: 0,
        aplica_igtf: false,
        igtf_usd: 0,
        igtf_ves: 0,
        total_usd: avanceCalc.totalPuntoUsd,
        total_ves: avanceCalc.totalPuntoVes,
        total: avanceCalc.totalPuntoUsd,
        monto_pagado: avanceCalc.totalPuntoVes,
        cambio: 0,
        estado: "ACTIVA",
        pos_referencia: ticket.ref,
        pos_lote: posResult?.lote,
        pos_aprobacion: posResult?.codigo_aprobacion,
        pos_terminal: posResult?.terminal,
        usuario: currentUser
          ? `${currentUser.nombre_completo} (${currentUser.rol === "ADMIN" ? "Administrador" : "Cajero"})`
          : "Mostrador Bodega",
        items: mockAvanceItems.map((c) => ({
          producto_id: c.producto.id,
          nombre: c.producto.nombre,
          cantidad: c.cantidad,
          precio_unitario: c.precio_unitario,
          subtotal: c.subtotal,
          alicuota_iva: 0,
          es_exento: true,
        })),
      };
      onRecordSale(ventaRecord);
    }

    setCompletedSaleTicket(ticket);
    setIsAvanceModalOpen(false);
    setIsAvanceSmartPosPending(false);
    setShowWizarPosModal(false);
    setAvanceMontoInput("");
    setAvanceRefPunto("");
    setAvanceClienteNombre("");
    playCashRegisterSound();
    showToast(
      `Avance procesado: Entregar ${entregaLabel} • Cobrado en Punto Bs. ${avanceCalc.totalPuntoVes.toFixed(2)} (+${avancePorcentaje}% ganancia)`
    );
  };

  const handleConfirmAvanceClick = () => {
    if (avanceCalc.efectivoVes <= 0) {
      showToast("⚠️ Ingresa el monto de efectivo que vas a entregar.");
      return;
    }
    if (posMode === "smartpos" && avanceUseSmartPos) {
      setIsAvanceSmartPosPending(true);
      setShowWizarPosModal(true);
      return;
    }
    finalizeAvanceEfectivo();
  };

  // Handle POS / SmartPOS Approved Sale
  const handleSmartPosSuccess = (posResult: WizarPosTransactionResult) => {
    if (isAvanceSmartPosPending) {
      finalizeAvanceEfectivo(posResult);
      return;
    }

    if (isProcessingCheckoutRef.current) return;
    isProcessingCheckoutRef.current = true;

    try {
      // Deduct stock in a single batch update (avoids N re-renders & N localStorage serializations)
      if (onBatchDeductStock) {
        onBatchDeductStock(
          cart.map((item) => ({
            productId: item.producto.id,
            quantity: item.cantidad,
          }))
        );
      } else if (onUpdateProductStock) {
        cart.forEach((item) => {
          onUpdateProductStock(
            item.producto.id,
            Number((item.producto.stock_actual - item.cantidad).toFixed(3))
          );
        });
      }

      const ticket = {
        id: `TKT-${Math.floor(1000 + Math.random() * 9000)}`,
        fecha: new Date().toLocaleString("es-VE"),
        items: [...cart],
        totalUsd: effectiveTotalUsd,
        totalVes: effectiveTotalVes,
        subtotalProductosUsd: cartTotalUsd,
        montoAjustado: isTotalCustomized,
        metodo: `Punto de Venta SmartPOS (${posResult.tipo_tarjeta || "Tarjeta"})`,
        clienteNombre: "Cliente de Mostrador",
        ref: posResult.referencia,
        posMetadata: {
          banco: posResult.banco_emisor,
          tarjetaTipo: posResult.tipo_tarjeta,
          ultimos4: posResult.tarjeta_ultimos4,
          aprobacion: posResult.codigo_aprobacion,
          lote: posResult.lote,
          terminal: posResult.terminal,
        },
      };

      if (onRecordSale) {
        const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");
        const ventaRecord: Venta = {
          id: Date.now(),
          numero_factura: ticket.id,
          numero_control: `CTRL-${ticket.id}`,
          fecha_hora: nowStr,
          fecha: nowStr.split(" ")[0],
          cliente_rif: "V-00000000-0",
          cliente_nombre: ticket.clienteNombre,
          tasa_bcv: bcvRate,
          metodo_pago: ticket.metodo,
          moneda_pago: "VES",
          base_imponible_usd: 0,
          base_imponible_ves: 0,
          base_exenta_usd: ticket.totalUsd,
          base_exenta_ves: ticket.totalVes,
          iva_usd: 0,
          iva_ves: 0,
          aplica_igtf: false,
          igtf_usd: 0,
          igtf_ves: 0,
          total_usd: ticket.totalUsd,
          total_ves: ticket.totalVes,
          total: ticket.totalUsd,
          monto_pagado: ticket.totalVes,
          cambio: 0,
          usuario: currentUser ? `${currentUser.nombre_completo} (${currentUser.rol === "ADMIN" ? "Administrador" : "Cajero"})` : "SmartPOS Bodega",
          items: cart.map((c) => ({
            producto_id: c.producto.id,
            nombre: c.producto.nombre,
            cantidad: roundQuantity(c.cantidad),
            precio_unitario: roundCurrency(c.precio_unitario),
            subtotal: roundCurrency(c.subtotal),
            alicuota_iva: 0,
            es_exento: true,
            unidad_medida: c.producto.unidad_medida,
          })),
        };
        onRecordSale(ventaRecord);
      }

      setCompletedSaleTicket(ticket);
      setCart([]);
      setIsPayModalOpen(false);
      setCustomTotalUsd("");
      setShowWizarPosModal(false);
      playCashRegisterSound();
      showToast(`✅ Cobro SmartPOS APROBADO: Ref #${posResult.referencia}`);
    } finally {
      setTimeout(() => {
        isProcessingCheckoutRef.current = false;
      }, 350);
    }
  };

  // Complete Sale
  const handleConfirmSale = () => {
    if (cart.length === 0) return;

    // If using automated SmartPOS communication via Wi-Fi/IP (only in SmartPOS mode)
    if (selectedPaymentMethod === "PUNTO_VENTA" && posMode === "smartpos" && useSmartPosAuto) {
      setShowWizarPosModal(true);
      return;
    }

    if (isProcessingCheckoutRef.current) return;
    isProcessingCheckoutRef.current = true;

    try {
      let clienteFiadoNombre = "";
      if (selectedPaymentMethod === "FIADO") {
        let targetFiadoId = selectedFiadoClienteId;

        // Si el usuario estaba escribiendo un nuevo vecino y presionó directamente "Confirmar Cobro"
        if (!targetFiadoId && isInlineCreatingFiado && inlineFiadoNombre.trim()) {
          const newFiado: FiadoCliente = {
            id: `fia-${Date.now()}`,
            nombre: inlineFiadoNombre.trim(),
            telefono: inlineFiadoTelefono.trim() || "N/A",
            direccion: inlineFiadoDireccion.trim() || "Sector Local",
            limite_credito_usd: 9999,
            saldo_deuda_usd: 0,
            saldo_deuda_ves: 0,
            ultimo_movimiento: new Date().toLocaleString("es-VE"),
            historial: [],
          };
          targetFiadoId = newFiado.id;
          const updated = [newFiado, ...fiadosList];
          setFiadosList(updated);
          saveFiados(updated);
          setSelectedFiadoClienteId(newFiado.id);
        }

        if (!targetFiadoId) {
          showToast("⚠️ Selecciona o registra el vecino a quien le vas a fiar");
          return;
        }
        const cliente = fiadosList.find((f) => f.id === targetFiadoId) || (inlineFiadoNombre.trim() ? { nombre: inlineFiadoNombre.trim() } : null);
        if (!cliente) return;
        clienteFiadoNombre = cliente.nombre;

        // Update fiado record
        const nuevoMov = {
          id: `mov-${Date.now()}`,
          fecha: new Date().toLocaleString("es-VE"),
          tipo: "CARGO_VENTA" as const,
          concepto:
            cart.map((c) => `${c.cantidad}x ${c.producto.nombre}`).join(", ") +
            (isTotalCustomized ? ` (Monto ajustado: $${effectiveTotalUsd.toFixed(2)})` : ""),
          monto_usd: effectiveTotalUsd,
          monto_ves: effectiveTotalVes,
          tasa_bcv: bcvRate,
        };

        const updatedFiados = fiadosList.map((f) => {
          if (f.id === targetFiadoId) {
            const newSaldoUsd = roundCurrency(f.saldo_deuda_usd + effectiveTotalUsd);
            return {
              ...f,
              saldo_deuda_usd: newSaldoUsd,
              saldo_deuda_ves: roundCurrency(newSaldoUsd * bcvRate),
              ultimo_movimiento: new Date().toLocaleString("es-VE"),
              historial: [nuevoMov, ...f.historial],
            };
          }
          return f;
        });

        setFiadosList(updatedFiados);
        saveFiados(updatedFiados);
      }

      // Deduct stock in a single batch update (avoids N re-renders & N localStorage serializations)
      if (onBatchDeductStock) {
        onBatchDeductStock(
          cart.map((item) => ({
            productId: item.producto.id,
            quantity: item.cantidad,
          }))
        );
      } else if (onUpdateProductStock) {
        cart.forEach((item) => {
          onUpdateProductStock(
            item.producto.id,
            Number((item.producto.stock_actual - item.cantidad).toFixed(3))
          );
        });
      }

      // Calculate change
      let vueltoUsd = 0;
      let vueltoVes = 0;
      if (
        selectedPaymentMethod === "EFECTIVO_USD" &&
        typeof cashGivenUsd === "number" &&
        cashGivenUsd > effectiveTotalUsd
      ) {
        vueltoUsd = roundCurrency(cashGivenUsd - effectiveTotalUsd);
        vueltoVes = roundCurrency(vueltoUsd * bcvRate);
      } else if (
        selectedPaymentMethod === "EFECTIVO_VES" &&
        typeof cashGivenVes === "number" &&
        cashGivenVes > effectiveTotalVes
      ) {
        vueltoVes = roundCurrency(cashGivenVes - effectiveTotalVes);
        vueltoUsd = roundCurrency(vueltoVes / bcvRate);
      }

      const isMixedBodegaPayment =
        selectedPaymentMethod === "EFECTIVO_USD" &&
        typeof cashGivenUsd === "number" &&
        cashGivenUsd > 0 &&
        cashGivenUsd < effectiveTotalUsd;

      const mixedRemainderUsd = isMixedBodegaPayment
        ? roundCurrency(effectiveTotalUsd - (cashGivenUsd as number))
        : 0;
      const mixedRemainderVes = isMixedBodegaPayment
        ? roundCurrency(mixedRemainderUsd * bcvRate)
        : 0;

      const ticket = {
        id: `TKT-${Math.floor(1000 + Math.random() * 9000)}`,
        fecha: new Date().toLocaleString("es-VE"),
        items: [...cart],
        totalUsd: effectiveTotalUsd,
        totalVes: effectiveTotalVes,
        subtotalProductosUsd: cartTotalUsd,
        montoAjustado: isTotalCustomized,
        metodo: isMixedBodegaPayment
          ? `Pago Mixto ($${(cashGivenUsd as number).toFixed(2)} + Bs. ${mixedRemainderVes.toFixed(2)})`
          : selectedPaymentMethod === "EFECTIVO_USD"
          ? "Efectivo Divisas ($)"
          : selectedPaymentMethod === "EFECTIVO_VES"
          ? "Efectivo Bolívares (Bs.)"
          : selectedPaymentMethod === "PAGO_MOVIL"
          ? "Pago Móvil"
          : selectedPaymentMethod === "PUNTO_VENTA"
          ? "Punto de Venta Manual"
          : selectedPaymentMethod === "ZELLE"
          ? "Zelle"
          : `Fiado (${clienteFiadoNombre})`,
        pagoUsd: typeof cashGivenUsd === "number" ? roundCurrency(cashGivenUsd) : undefined,
        vueltoUsd: vueltoUsd > 0 ? vueltoUsd : undefined,
        vueltoVes: vueltoVes > 0 ? vueltoVes : undefined,
        clienteNombre: clienteFiadoNombre || "Cliente de Mostrador",
        ref:
          selectedPaymentMethod === "PAGO_MOVIL"
            ? pagoMovilRef
            : selectedPaymentMethod === "PUNTO_VENTA"
            ? puntoManualRef
            : undefined,
      };

      if (onRecordSale) {
        const nowStr = new Date().toISOString().slice(0, 19).replace("T", " ");
        const ventaRecord: Venta = {
          id: Date.now(),
          numero_factura: ticket.id,
          numero_control: `CTRL-${ticket.id}`,
          fecha_hora: nowStr,
          fecha: nowStr.split(" ")[0],
          cliente_rif: "V-00000000-0",
          cliente_nombre: ticket.clienteNombre,
          tasa_bcv: bcvRate,
          metodo_pago: isMixedBodegaPayment ? "Pago Mixto ($ + Bs)" : ticket.metodo,
          moneda_pago: isMixedBodegaPayment ? "VES" : selectedPaymentMethod === "EFECTIVO_USD" || selectedPaymentMethod === "ZELLE" ? "USD" : "VES",
          base_imponible_usd: 0,
          base_imponible_ves: 0,
          base_exenta_usd: ticket.totalUsd,
          base_exenta_ves: ticket.totalVes,
          iva_usd: 0,
          iva_ves: 0,
          aplica_igtf: false,
          igtf_usd: 0,
          igtf_ves: 0,
          total_usd: ticket.totalUsd,
          total_ves: ticket.totalVes,
          total: ticket.totalUsd,
          monto_pagado: ticket.totalVes,
          cambio: 0,
          estado: "ACTIVA",
          pagos_mixtos: isMixedBodegaPayment
            ? [
                {
                  metodo: "Divisas en Efectivo ($)",
                  moneda: "USD",
                  monto_usd: roundCurrency(cashGivenUsd as number),
                  monto_ves: roundCurrency((cashGivenUsd as number) * bcvRate),
                  aplica_igtf: false,
                },
                {
                  metodo: "Restante en Bolívares (Bs.)",
                  moneda: "VES",
                  monto_usd: mixedRemainderUsd,
                  monto_ves: mixedRemainderVes,
                  aplica_igtf: false,
                },
              ]
            : undefined,
          usuario: currentUser ? `${currentUser.nombre_completo} (${currentUser.rol === "ADMIN" ? "Administrador" : "Cajero"})` : "Mostrador Bodega",
          items: cart.map((c) => ({
            producto_id: c.producto.id,
            nombre: c.producto.nombre,
            cantidad: roundQuantity(c.cantidad),
            precio_unitario: roundCurrency(c.precio_unitario),
            subtotal: roundCurrency(c.subtotal),
            alicuota_iva: 0,
            es_exento: true,
            unidad_medida: c.producto.unidad_medida,
          })),
        };
        onRecordSale(ventaRecord);
      }

      setCompletedSaleTicket(ticket);
      setCart([]);
      setIsPayModalOpen(false);
      setCustomTotalUsd("");
      setIsInlineCreatingFiado(false);
      setInlineFiadoNombre("");
      setInlineFiadoTelefono("");
      setInlineFiadoDireccion("");
      setCashGivenUsd("");
      setCashGivenVes("");
      setPagoMovilRef("");
      setPuntoManualRef("");
      playCashRegisterSound();
      showToast(`✅ Venta registrada con éxito (${ticket.id})`);
    } finally {
      setTimeout(() => {
        isProcessingCheckoutRef.current = false;
      }, 350);
    }
  };

  // Add new neighbor to Fiado book with optional initial debt
  const handleAddNewFiado = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFiadoNombre.trim()) return;

    const initialDeudaUsd =
      typeof newFiadoDeudaInicial === "number" &&
      !isNaN(newFiadoDeudaInicial) &&
      newFiadoDeudaInicial > 0
        ? newFiadoDeudaInicial
        : 0;

    const newFiado: FiadoCliente = {
      id: `fia-${Date.now()}`,
      nombre: newFiadoNombre.trim(),
      telefono: newFiadoTelefono.trim() || "N/A",
      direccion: newFiadoDireccion.trim() || "Sector Local",
      limite_credito_usd: newFiadoLimite || 30,
      saldo_deuda_usd: initialDeudaUsd,
      saldo_deuda_ves: initialDeudaUsd * bcvRate,
      ultimo_movimiento: new Date().toLocaleString("es-VE"),
      historial:
        initialDeudaUsd > 0
          ? [
              {
                id: `mov-${Date.now()}`,
                fecha: new Date().toLocaleString("es-VE"),
                tipo: "CARGO_VENTA" as const,
                concepto: "Deuda / Saldo inicial registrado al agregar vecino",
                monto_usd: initialDeudaUsd,
                monto_ves: initialDeudaUsd * bcvRate,
                tasa_bcv: bcvRate,
              },
            ]
          : [],
    };

    const updated = [newFiado, ...fiadosList];
    setFiadosList(updated);
    saveFiados(updated);
    setIsNewFiadoModalOpen(false);
    setNewFiadoNombre("");
    setNewFiadoTelefono("");
    setNewFiadoDireccion("");
    setNewFiadoDeudaInicial("");
    showToast(
      `✅ Vecino "${newFiado.nombre}" agregado a la libreta${
        initialDeudaUsd > 0
          ? ` con deuda inicial de $${initialDeudaUsd.toFixed(2)} USD`
          : ""
      }`
    );
  };

  // Delete neighbor from Fiados list
  const handleDeleteFiado = (id: string, nombre: string) => {
    if (
      confirm(
        `¿Estás seguro de eliminar a "${nombre}" de la libreta de fiados? Esta acción borrará su cuenta e historial.`
      )
    ) {
      const updated = fiadosList.filter((f) => f.id !== id);
      setFiadosList(updated);
      saveFiados(updated);
      if (selectedFiadoDetail?.id === id) {
        setSelectedFiadoDetail(null);
      }
      showToast(`🗑️ Vecino "${nombre}" eliminado de la libreta`);
    }
  };

  // Quick register neighbor directly from Checkout modal when selecting "Fiar"
  const handleQuickCreateFiadoInCheckout = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inlineFiadoNombre.trim()) {
      showToast("⚠️ Ingresa el nombre del vecino para registrarlo");
      return;
    }

    const newFiado: FiadoCliente = {
      id: `fia-${Date.now()}`,
      nombre: inlineFiadoNombre.trim(),
      telefono: inlineFiadoTelefono.trim() || "N/A",
      direccion: inlineFiadoDireccion.trim() || "Sector Local",
      limite_credito_usd: 9999,
      saldo_deuda_usd: 0,
      saldo_deuda_ves: 0,
      ultimo_movimiento: new Date().toLocaleString("es-VE"),
      historial: [],
    };

    const updated = [newFiado, ...fiadosList];
    setFiadosList(updated);
    saveFiados(updated);
    setSelectedFiadoClienteId(newFiado.id);
    setIsInlineCreatingFiado(false);
    setInlineFiadoNombre("");
    setInlineFiadoTelefono("");
    setInlineFiadoDireccion("");
    showToast(`✅ Vecino "${newFiado.nombre}" creado y seleccionado para fiar`);
  };

  // Register payment (abono) to debt
  const handleRegisterAbono = () => {
    if (!selectedFiadoDetail || typeof abonoMontoUsd !== "number" || abonoMontoUsd <= 0) {
      showToast("⚠️ Ingresa un monto de abono válido");
      return;
    }

    const montoUsd = abonoMontoUsd;
    const nuevoMov = {
      id: `abn-${Date.now()}`,
      fecha: new Date().toLocaleString("es-VE"),
      tipo: "ABONO_PAGO" as const,
      concepto: `${abonoConcepto} (${abonoMetodo})`,
      monto_usd: montoUsd,
      monto_ves: montoUsd * bcvRate,
      tasa_bcv: bcvRate,
      metodo_abono: abonoMetodo,
    };

    const updated = fiadosList.map((f) => {
      if (f.id === selectedFiadoDetail.id) {
        const nuevoSaldoUsd = Math.max(0, f.saldo_deuda_usd - montoUsd);
        const updatedCliente = {
          ...f,
          saldo_deuda_usd: nuevoSaldoUsd,
          saldo_deuda_ves: nuevoSaldoUsd * bcvRate,
          ultimo_movimiento: new Date().toLocaleString("es-VE"),
          historial: [nuevoMov, ...f.historial],
        };
        setSelectedFiadoDetail(updatedCliente);
        return updatedCliente;
      }
      return f;
    });

    setFiadosList(updated);
    saveFiados(updated);
    setIsAbonoModalOpen(false);
    setIsAbonoJustCompleted(true);
    setAbonoMontoUsd("");
    showToast(`✅ Abono de $${montoUsd.toFixed(2)} registrado correctamente`);
  };

  // Keyboard shortcut: Press Enter to close neighbor detail modal if an abono was just completed
  useEffect(() => {
    if (!selectedFiadoDetail || isAbonoModalOpen || !isAbonoJustCompleted) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        setSelectedFiadoDetail(null);
        setIsAbonoJustCompleted(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedFiadoDetail, isAbonoModalOpen, isAbonoJustCompleted]);

  // Total fiado pending
  const totalFiadosPendingUsd = useMemo(() => {
    return fiadosList.reduce((sum, f) => sum + f.saldo_deuda_usd, 0);
  }, [fiadosList]);

  // Totales esperados reales del turno actual (calculados a partir de las ventas del día)
  const shiftExpectedTotals = useMemo(() => {
    const todayStr = new Date().toISOString().split("T")[0];
    const activeTodaySales = sales.filter(
      (s) => s.estado !== "ANULADA" && (!s.fecha || s.fecha === todayStr)
    );

    let efectivoUsd = 0;
    let efectivoVes = 0;
    let pagoMovilVes = 0;
    let puntoVes = 0;
    let zelleUsd = 0;
    let fiadoUsd = 0;

    activeTodaySales.forEach((s) => {
      if (s.pagos_mixtos && s.pagos_mixtos.length > 0) {
        s.pagos_mixtos.forEach((pm) => {
          const m = pm.metodo.toLowerCase();
          if (m.includes("divisa") || (m.includes("efectivo") && pm.moneda === "USD")) {
            efectivoUsd += pm.monto_usd;
          } else if (m.includes("restante") || (m.includes("efectivo") && pm.moneda === "VES")) {
            efectivoVes += pm.monto_ves;
          } else if (m.includes("móvil") || m.includes("movil") || m.includes("transf")) {
            pagoMovilVes += pm.monto_ves;
          } else if (m.includes("punto") || m.includes("smartpos")) {
            puntoVes += pm.monto_ves;
          } else if (m.includes("zelle")) {
            zelleUsd += pm.monto_usd;
          }
        });
        return;
      }

      const m = (s.metodo_pago || "").toLowerCase();
      if (m.includes("fiado")) {
        fiadoUsd += s.total_usd;
      } else if (m.includes("zelle")) {
        zelleUsd += s.total_usd;
      } else if (m.includes("divisa") || (m.includes("efectivo") && s.moneda_pago === "USD")) {
        efectivoUsd += s.total_usd;
      } else if (m.includes("efectivo") && s.moneda_pago === "VES") {
        efectivoVes += s.total_ves;
      } else if (m.includes("móvil") || m.includes("movil") || m.includes("transf")) {
        pagoMovilVes += s.total_ves;
      } else if (m.includes("punto") || m.includes("smartpos") || m.includes("avance")) {
        puntoVes += s.total_ves;
      } else if (s.moneda_pago === "USD") {
        efectivoUsd += s.total_usd;
      } else {
        efectivoVes += s.total_ves;
      }
    });

    const totalUsd =
      efectivoUsd +
      (bcvRate > 0 ? (efectivoVes + pagoMovilVes + puntoVes) / bcvRate : 0) +
      zelleUsd +
      fiadoUsd;
    const totalVes = totalUsd * bcvRate;

    return {
      ventasCount: activeTodaySales.length,
      efectivoUsd: Math.round(efectivoUsd * 100) / 100,
      efectivoVes: Math.round(efectivoVes * 100) / 100,
      pagoMovilVes: Math.round(pagoMovilVes * 100) / 100,
      puntoVes: Math.round(puntoVes * 100) / 100,
      zelleUsd: Math.round(zelleUsd * 100) / 100,
      fiadoUsd: Math.round(fiadoUsd * 100) / 100,
      totalUsd: Math.round(totalUsd * 100) / 100,
      totalVes: Math.round(totalVes * 100) / 100,
    };
  }, [sales, bcvRate]);

  return (
    <div className="space-y-3">
      {/* Fallback sub-tab bar only if BodegaEditionView is rendered standalone without activeTab */}
      {!activeTab && (
        <div className="bg-[#12141a] border border-amber-500/25 rounded-2xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 shadow-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#E09F3E] flex items-center justify-center text-[#222629] shadow-sm shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-white truncate">
              Edición Bodega
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1 faraday-glass-bar p-1 rounded-xl border border-white/65">
            <button
              onClick={() => setBodegaTab("mostrador")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                bodegaTab === "mostrador"
                  ? "bg-[#E09F3E] text-[#222629] shadow-sm font-extrabold"
                  : "text-[#5C646D] hover:text-[#222629] hover:bg-white/60"
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Mostrador</span>
            </button>
            <button
              onClick={() => setBodegaTab("fiados")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                bodegaTab === "fiados"
                  ? "bg-[#E09F3E] text-[#222629] shadow-sm font-extrabold"
                  : "text-[#5C646D] hover:text-[#222629] hover:bg-white/60"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Libreta</span>
            </button>
            <button
              onClick={() => setBodegaTab("caja")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                bodegaTab === "caja"
                  ? "bg-[#E09F3E] text-[#222629] shadow-sm font-extrabold"
                  : "text-[#5C646D] hover:text-[#222629] hover:bg-white/60"
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Caja</span>
            </button>
            <button
              onClick={() => setBodegaTab("etiquetas")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                bodegaTab === "etiquetas"
                  ? "bg-[#E09F3E] text-[#222629] shadow-sm font-extrabold"
                  : "text-[#5C646D] hover:text-[#222629] hover:bg-white/60"
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Anaquel</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 1. TAB: MOSTRADOR / VENTA RÁPIDA */}
      {/* ========================================================= */}
      {bodegaTab === "mostrador" && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px] gap-3.5 items-stretch">
          {/* Left: Product Catalog & Quick Search (~70-75% width, full viewport height) */}
          <div className="min-w-0 flex flex-col gap-2.5 lg:h-[calc(100vh-145px)] lg:min-h-[480px]">
            {/* Unified Toolbar Bar: Search + View Controls + Category Dropdown + Orden + Avance + Scanner */}
            <div className="faraday-glass-panel w-full min-w-0 p-2 rounded-2xl flex flex-wrap items-center gap-1.5 shrink-0">
              <div className="relative flex-1 min-w-[190px]">
                <Search className="w-4 h-4 text-[#5C646D] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  id="input-search-product"
                  value={searchProduct}
                  onChange={(e) => setSearchProduct(e.target.value)}
                  placeholder="Escanear código de barras o escribir producto..."
                  className="w-full bg-white/65 border border-white/75 rounded-xl pl-9 pr-3 py-1.5 text-xs text-[#222629] placeholder-[#5C646D] focus:border-[#E09F3E] focus:outline-none shadow-inner"
                  autoFocus
                />
              </div>

              {/* View Mode + Cols + Category Dropdown + Sort + Avance + Scanner */}
              <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                <div className="flex items-center gap-0.5 bg-white/50 border border-white/65 rounded-xl p-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      setMostradorViewMode("grid");
                      try { localStorage.setItem("bodega_mostrador_view", "grid"); } catch {}
                    }}
                    className={`px-2 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                      mostradorViewMode === "grid"
                        ? "bg-[#E09F3E] text-[#222629] shadow-sm"
                        : "text-[#5C646D] hover:text-[#222629]"
                    }`}
                    title="Vista de tarjetas en cuadrícula"
                  >
                    Tarjetas
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMostradorViewMode("table");
                      try { localStorage.setItem("bodega_mostrador_view", "table"); } catch {}
                    }}
                    className={`px-2 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                      mostradorViewMode === "table"
                        ? "bg-[#E09F3E] text-[#222629] shadow-sm"
                        : "text-[#5C646D] hover:text-[#222629]"
                    }`}
                    title="Vista de lista con tamaño de columnas configurable"
                  >
                    Lista
                  </button>
                </div>

                {mostradorViewMode === "grid" && (
                  <div className="flex items-center gap-0.5 bg-white/50 border border-white/65 rounded-xl px-1.5 py-1 text-[10px]">
                    <span className="text-[#5C646D] font-semibold hidden sm:inline mr-0.5">Cols:</span>
                    {([2, 3, 4, 5] as const).map((cols) => (
                      <button
                        key={cols}
                        type="button"
                        onClick={() => {
                          setMostradorGridCols(cols);
                          try { localStorage.setItem("bodega_mostrador_cols", String(cols)); } catch {}
                        }}
                        className={`w-5 h-5 rounded font-mono font-bold cursor-pointer transition-colors ${
                          mostradorGridCols === cols
                            ? "bg-[#7B61C9] text-white faraday-keep-white shadow-sm"
                            : "text-[#5C646D] hover:text-[#222629] bg-white/60"
                        }`}
                        title={`Mostrar ${cols} columnas de productos`}
                      >
                        {cols}
                      </button>
                    ))}
                  </div>
                )}

                {/* Menú desplegable compacto de Categorías */}
                <div
                  className={`flex items-center gap-1 rounded-xl px-2 py-1 border transition-colors min-w-0 ${
                    selectedCategory !== "TODAS"
                      ? "bg-[#E09F3E]/22 border-[#E09F3E]/70 text-[#222629]"
                      : "bg-white/50 border-white/65 text-[#222629]"
                  }`}
                >
                  <Tag className="w-3 h-3 text-[#9A6310] shrink-0" />
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="bg-transparent text-[11px] font-semibold text-[#222629] focus:outline-none cursor-pointer w-[96px] sm:w-[110px] truncate"
                    title="Filtrar productos por categoría"
                  >
                    {categoriesList.map((cat, idx) => (
                      <option key={`cat-opt-${cat}-${idx}`} value={cat}>
                        {cat === "TODAS" ? "Cat: Todas" : cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1 bg-white/50 border border-white/65 rounded-xl px-2 py-1 text-[#222629]">
                  <ArrowUpDown className="w-3 h-3 text-[#9A6310] shrink-0" />
                  <select
                    value={bodegaSort}
                    onChange={(e) => setBodegaSort(e.target.value as any)}
                    className="bg-transparent text-[11px] font-semibold text-[#222629] focus:outline-none cursor-pointer"
                    title="Ordenar productos en mostrador"
                  >
                    <option value="nombre_asc">🔤 A ➔ Z</option>
                    <option value="nombre_desc">🔤 Z ➔ A</option>
                    <option value="stock_desc">📦 + Stock</option>
                    <option value="stock_asc">⚠️ - Stock</option>
                    <option value="precio_desc">💰 + Precio</option>
                    <option value="precio_asc">💵 - Precio</option>
                  </select>
                </div>

                {/* Botón Rápido: Dar Avance de Efectivo (Cerceta Profundo #248F78) */}
                <button
                  type="button"
                  onClick={() => setIsAvanceModalOpen(true)}
                  className="flex items-center gap-1 px-2 py-1 rounded-xl bg-[#248F78] hover:bg-[#1e7a66] text-white faraday-keep-white text-[11px] font-extrabold shadow-md shadow-[#248F78]/25 border border-white/45 whitespace-nowrap shrink-0 transition-all cursor-pointer"
                  title="Dar Avance de Efectivo cobrando por Punto de Venta con porcentaje de ganancia configurable"
                >
                  <Banknote className="w-3.5 h-3.5 text-white shrink-0" />
                  <span className="faraday-keep-white">Avance</span>
                  <span className="px-1 py-0.5 rounded bg-white/20 text-white faraday-keep-white font-mono text-[10px]">
                    +{avancePorcentaje}%
                  </span>
                </button>

                {/* Barcode Global Scanner Ready Badge (Cerceta Profundo #248F78) */}
                <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-[#248F78]/15 border border-[#248F78]/40 text-[#248F78] text-[11px] font-bold whitespace-nowrap shrink-0" title="Escaneo global activado: Pase cualquier producto por el lector sin necesidad de hacer clic en el buscador">
                  <Barcode className="w-3.5 h-3.5 animate-pulse shrink-0 text-[#248F78]" />
                  <span className="hidden 2xl:inline">Lector Activo</span>
                </div>

                {/* Mini-Barra de Resumen en Vivo en el Mostrador (Con ojo para ocultar frente a clientes) */}
                <div
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/60 border border-white/75 text-[#222629] text-[11px] font-mono font-bold whitespace-nowrap shrink-0 shadow-xs"
                  title="Resumen en vivo del turno actual en Mostrador"
                >
                  <span className="text-[#5C646D] font-sans font-semibold">Ventas hoy:</span>
                  <span className="text-[#248F78] font-extrabold">
                    {showLiveSummary ? shiftExpectedTotals.ventasCount : "••"}
                  </span>
                  <span className="text-[#5C646D]">•</span>
                  <span className="text-[#5C646D] font-sans font-semibold">Caja:</span>
                  <span className="text-[#9A6310] font-extrabold">
                    {showLiveSummary ? `$${shiftExpectedTotals.totalUsd.toFixed(2)}` : "$••••"}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleLiveSummary}
                    className="p-0.5 rounded hover:bg-black/10 text-[#5C646D] hover:text-[#222629] transition-colors cursor-pointer"
                    title={
                      showLiveSummary
                        ? "Ocultar montos de caja si hay clientes mirando la pantalla"
                        : "Mostrar resumen de ventas y caja del día"
                    }
                  >
                    {showLiveSummary ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Banner when product scanned via global scanner */}
            {lastScannedProduct && (
              <div className="bg-[#248F78]/15 border border-[#248F78]/45 text-[#222629] px-3.5 py-1.5 rounded-xl text-xs flex items-center justify-between animate-fadeIn shrink-0">
                <div className="flex items-center gap-2">
                  <Barcode className="w-4 h-4 text-[#248F78]" />
                  <span>
                    <strong>¡Producto añadido con escáner!</strong> {lastScannedProduct}
                  </span>
                </div>
                <span className="text-[10px] bg-[#248F78] text-white faraday-keep-white px-2 py-0.5 rounded font-mono font-bold">+1 al carrito</span>
              </div>
            )}

            {/* Products Grid, Onboarding Empty State (Point 4), or Resizable Table */}
            {mostradorPagination.totalItems === 0 ? (
              <div className="faraday-glass-panel border border-dashed border-white/70 rounded-2xl p-8 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-[#E09F3E]/20 border border-[#E09F3E]/45 flex items-center justify-center text-[#9A6310] mx-auto shadow-inner">
                  <Store className="w-7 h-7" />
                </div>
                {products.length === 0 ? (
                  <>
                    <div className="space-y-1 max-w-md mx-auto">
                      <h3 className="text-sm sm:text-base font-extrabold text-[#222629]">
                        Tu catálogo de productos está vacío
                      </h3>
                      <p className="text-xs text-[#5C646D] leading-relaxed">
                        Registra tu primer artículo o importa tu lista de precios desde un archivo Excel / CSV para empezar a vender en el mostrador.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      {onOpenCatalog && (
                        <button
                          type="button"
                          onClick={onOpenCatalog}
                          className="px-4 py-2.5 rounded-xl bg-[#E09F3E] hover:bg-[#CC8B2A] text-[#222629] font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-[#E09F3E]/30 border border-white/60 transition-all cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Agregar o Importar Productos (Catálogo)</span>
                        </button>
                      )}
                      {onOpenInvoiceAi && (
                        <button
                          type="button"
                          onClick={onOpenInvoiceAi}
                          className="px-3.5 py-2.5 rounded-xl bg-white/60 hover:bg-white/85 border border-white/70 text-[#222629] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#7B61C9]" />
                          <span>Cargar desde Factura con IA</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-1 max-w-sm mx-auto">
                      <h3 className="text-sm font-bold text-[#222629]">
                        No se encontraron productos para esta búsqueda
                      </h3>
                      <p className="text-xs text-[#5C646D]">
                        Intenta con otro nombre, código de barras o selecciona la categoría &quot;TODAS&quot;.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchProduct("");
                        setSelectedCategory("TODAS");
                      }}
                      className="px-4 py-2 rounded-xl bg-[#E09F3E] hover:bg-[#CC8B2A] text-[#222629] text-xs font-extrabold border border-white/60 transition-colors cursor-pointer"
                    >
                      Limpiar filtros de búsqueda
                    </button>
                  </>
                )}
              </div>
            ) : mostradorViewMode === "grid" ? (
              <div className="flex-1 min-h-0 flex flex-col justify-between gap-2">
                <div
                  className={`grid gap-2.5 flex-1 min-h-0 overflow-y-auto pr-1 content-start overscroll-auto ${
                    mostradorGridCols === 2
                      ? "grid-cols-1 sm:grid-cols-2"
                      : mostradorGridCols === 5
                      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
                      : mostradorGridCols === 4
                      ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4"
                      : "grid-cols-2 sm:grid-cols-3"
                  }`}
                >
                  {mostradorPagination.paginatedItems.map((p, idx) => {
                    const priceVes = p.precio_venta * bcvRate;
                    const inCart = cartByProductId.get(p.id);
                    const minStock = p.stock_minimo || 5;
                    const isOutOfStock = p.stock_actual <= 0;
                    const isLowStock = !isOutOfStock && p.stock_actual <= minStock;

                    return (
                      <button
                        key={`bodega-p-${p.id}-${p.codigo_barras || ""}-${idx}`}
                        onClick={() => handleAddToCart(p)}
                        className={`rounded-2xl p-2.5 text-left transition-all relative flex flex-col justify-between group cursor-pointer ${
                          inCart
                            ? "faraday-glass-card-active"
                            : "faraday-glass-card"
                        } ${
                          isOutOfStock
                            ? "opacity-70 !border-dashed !border-[#B42E46]/45"
                            : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-[10px] text-[#5C646D] line-clamp-1 font-mono flex-1">
                            {p.codigo_barras}
                          </div>
                          {inCart ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#7B61C9] text-white faraday-keep-white text-[10px] font-mono tabular-nums font-bold shadow-sm shrink-0">
                              {isProductSoldByWeight(p)
                                ? formatQuantity(inCart.cantidad, p.unidad_medida, {
                                    includeUnit: true,
                                    forceDecimalsForBulk: true,
                                  })
                                : `x${formatQuantity(inCart.cantidad, p.unidad_medida)}`}
                            </span>
                          ) : isOutOfStock ? (
                            <span className="px-1.5 py-0.5 rounded-md bg-[#B42E46]/15 border border-[#B42E46]/35 text-[#B42E46] text-[9px] font-mono font-extrabold shrink-0">
                              Sin Stock
                            </span>
                          ) : isProductSoldByWeight(p) ? (
                            <span
                              className="w-5 h-5 rounded-full bg-[#E09F3E]/20 border border-[#E09F3E]/45 text-[#9A6310] flex items-center justify-center shrink-0 group-hover:bg-[#E09F3E] group-hover:text-white transition-colors"
                              title="Producto por peso / granel"
                            >
                              <Scale className="w-3 h-3" />
                            </span>
                          ) : (
                            <span className="w-5 h-5 rounded-full bg-[#7B61C9]/15 border border-[#7B61C9]/30 text-[#7B61C9] flex items-center justify-center shrink-0 group-hover:bg-[#7B61C9] group-hover:text-white transition-colors">
                              <Plus className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-extrabold text-[#222629] line-clamp-2 mt-1 group-hover:text-[#7B61C9] transition-colors">
                          {p.nombre}
                        </div>

                        <div className="mt-2.5 pt-1.5 border-t border-white/60 flex items-end justify-between gap-1">
                          <div>
                            <div className="text-sm font-extrabold text-[#9A6310] font-mono tabular-nums">
                              ${p.precio_venta.toFixed(2)}
                              {isProductSoldByWeight(p) && (
                                <span className="text-[10px] font-semibold text-[#5C646D]">
                                  /{p.unidad_medida || "Kg"}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[#5C646D] font-mono tabular-nums font-medium">
                              Bs. {priceVes.toFixed(2)}
                            </div>
                          </div>

                          {/* Indicador Visual de Stock (Semáforo: Verde #248F78 / Ámbar #E09F3E / Rojo #B42E46) */}
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-mono tabular-nums font-bold border shrink-0 ${
                              isOutOfStock
                                ? "bg-[#B42E46]/15 text-[#B42E46] border-[#B42E46]/35"
                                : isLowStock
                                ? "bg-[#E09F3E]/20 text-[#9A6310] border-[#E09F3E]/50"
                                : "bg-[#248F78]/15 text-[#248F78] border-[#248F78]/35"
                            }`}
                            title={
                              isOutOfStock
                                ? "Producto agotado (0 unidades)"
                                : isLowStock
                                ? `Quedan pocas existencias (Stock mínimo: ${minStock})`
                                : "Stock saludable"
                            }
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isOutOfStock
                                  ? "bg-[#B42E46]"
                                  : isLowStock
                                  ? "bg-[#E09F3E] animate-pulse"
                                  : "bg-[#248F78]"
                              }`}
                            />
                            <span>
                              {isOutOfStock
                                ? "Agotado"
                                : isLowStock
                                ? `Bajo: ${formatQuantity(p.stock_actual, p.unidad_medida)}`
                                : `Stock: ${formatQuantity(p.stock_actual, p.unidad_medida)}`}
                            </span>
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-xl overflow-hidden faraday-glass-bar border border-white/60 shrink-0">
                  <TablePagination
                    currentPage={mostradorPagination.currentPage}
                    pageSize={mostradorPagination.pageSize}
                    totalPages={mostradorPagination.totalPages}
                    totalItems={mostradorPagination.totalItems}
                    startIndex={mostradorPagination.startIndex}
                    endIndex={mostradorPagination.endIndex}
                    onPageChange={mostradorPagination.setCurrentPage}
                    onPageSizeChange={mostradorPagination.setPageSize}
                    itemLabel="productos"
                  />
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 bg-[#14161f] border border-slate-800 rounded-2xl overflow-hidden shadow-md flex flex-col">
                <ColumnConfiguratorToolbar
                  controller={mostradorColResizer}
                  title="Configurar Tamaño de Columnas • Lista de Mostrador"
                />
                <div className="overflow-x-auto flex-1 min-h-0 overflow-y-auto">
                  <table
                    data-resizable-table={mostradorColResizer.tableId}
                    className="w-full text-left text-xs text-slate-300"
                  >
                    <thead className="bg-[#11131a] text-slate-400 uppercase font-mono text-[10px] sticky top-0 z-10 border-b border-slate-800">
                      <tr>
                        <th data-col="codigo" className="py-2.5 px-3 relative">
                          <span className="pr-2">Código</span>
                          <ColumnResizeHandle
                            colKey="codigo"
                            resizingCol={mostradorColResizer.resizingCol}
                            onStartResize={mostradorColResizer.startResize}
                          />
                        </th>
                        <th data-col="nombre" className="py-2.5 px-3 relative">
                          <span className="pr-2">Producto / Descripción</span>
                          <ColumnResizeHandle
                            colKey="nombre"
                            resizingCol={mostradorColResizer.resizingCol}
                            onStartResize={mostradorColResizer.startResize}
                          />
                        </th>
                        <th data-col="stock" className="py-2.5 px-3 text-center relative">
                          <span className="pr-2">Stock</span>
                          <ColumnResizeHandle
                            colKey="stock"
                            resizingCol={mostradorColResizer.resizingCol}
                            onStartResize={mostradorColResizer.startResize}
                          />
                        </th>
                        <th data-col="precio_usd" className="py-2.5 px-3 text-right relative">
                          <span className="pr-2">Precio ($)</span>
                          <ColumnResizeHandle
                            colKey="precio_usd"
                            resizingCol={mostradorColResizer.resizingCol}
                            onStartResize={mostradorColResizer.startResize}
                          />
                        </th>
                        <th data-col="precio_ves" className="py-2.5 px-3 text-right relative">
                          <span className="pr-2">Precio (Bs.)</span>
                          <ColumnResizeHandle
                            colKey="precio_ves"
                            resizingCol={mostradorColResizer.resizingCol}
                            onStartResize={mostradorColResizer.startResize}
                          />
                        </th>
                        <th data-col="accion" className="py-2.5 px-3 text-center relative">
                          <span className="pr-2">Acción</span>
                          <ColumnResizeHandle
                            colKey="accion"
                            resizingCol={mostradorColResizer.resizingCol}
                            onStartResize={mostradorColResizer.startResize}
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {mostradorPagination.paginatedItems.map((p, idx) => {
                        const priceVes = p.precio_venta * bcvRate;
                        const inCart = cartByProductId.get(p.id);
                        return (
                          <tr
                            key={`bodega-row-${p.id}-${idx}`}
                            onClick={() => handleAddToCart(p)}
                            className={`cursor-pointer transition-colors ${
                              inCart ? "bg-amber-500/10 hover:bg-amber-500/15" : "hover:bg-slate-800/50"
                            }`}
                          >
                            <td data-col="codigo" className="py-2 px-3 font-mono text-[11px] text-slate-400 truncate">
                              {p.codigo_barras}
                            </td>
                            <td data-col="nombre" className="py-2 px-3 font-bold text-white truncate">
                              {p.nombre}
                            </td>
                            <td data-col="stock" className="py-2 px-3 text-center font-mono">
                              {(() => {
                                const minStock = p.stock_minimo || 5;
                                const isOut = p.stock_actual <= 0;
                                const isLow = !isOut && p.stock_actual <= minStock;
                                return (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                      isOut
                                        ? "bg-[#B42E46]/15 text-[#B42E46] border-[#B42E46]/35"
                                        : isLow
                                        ? "bg-[#E09F3E]/20 text-[#9A6310] border-[#E09F3E]/50"
                                        : "bg-[#248F78]/15 text-[#248F78] border-[#248F78]/35"
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        isOut
                                          ? "bg-[#B42E46]"
                                          : isLow
                                          ? "bg-[#E09F3E]"
                                          : "bg-[#248F78]"
                                      }`}
                                    />
                                    {isOut ? "Agotado (0)" : p.stock_actual}
                                  </span>
                                );
                              })()}
                            </td>
                            <td data-col="precio_usd" className="py-2 px-3 text-right font-mono font-extrabold text-amber-400">
                              ${p.precio_venta.toFixed(2)}
                            </td>
                            <td data-col="precio_ves" className="py-2 px-3 text-right font-mono text-slate-300">
                              Bs. {priceVes.toFixed(2)}
                            </td>
                            <td data-col="accion" className="py-2 px-3 text-center">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono text-[10px] font-bold">
                                {inCart ? `En canasta (x${inCart.cantidad})` : "+ Vender"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  currentPage={mostradorPagination.currentPage}
                  pageSize={mostradorPagination.pageSize}
                  totalPages={mostradorPagination.totalPages}
                  totalItems={mostradorPagination.totalItems}
                  startIndex={mostradorPagination.startIndex}
                  endIndex={mostradorPagination.endIndex}
                  onPageChange={mostradorPagination.setCurrentPage}
                  onPageSizeChange={mostradorPagination.setPageSize}
                  itemLabel="productos"
                />
              </div>
            )}
          </div>

          {/* Right: Viewport-Locked Sticky Mostrador Cart & Checkout Panel (~30%) */}
          <div className="min-w-0 lg:sticky lg:top-20 faraday-glass-cart rounded-2xl p-3.5 flex flex-col justify-between lg:h-[calc(100vh-145px)] lg:min-h-[480px]">
            <div className="flex flex-col flex-1 min-h-0">
              {/* Cuentas en Espera / Pestañas Flotantes Multi-Cliente */}
              {pausedCarts.length > 0 && (
                <div className="mb-2.5 pb-2 border-b border-white/60 shrink-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C646D] mb-1.5 flex items-center justify-between">
                    <span>⏸ Cuentas en Espera ({pausedCarts.length})</span>
                    <span className="text-[9.5px] font-normal">1 clic para retomar</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {pausedCarts.map((paused) => {
                      const totalPausedUsd = paused.items.reduce(
                        (s, it) => s + it.subtotal,
                        0
                      );
                      return (
                        <div
                          key={paused.id}
                          onClick={() => handleResumePausedCart(paused.id)}
                          className="group flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#E09F3E]/20 hover:bg-[#E09F3E]/35 border border-[#E09F3E]/55 text-[#222629] text-[11px] font-bold cursor-pointer transition-all shadow-xs"
                          title={`Retomar cuenta de ${paused.label} (${paused.items.length} productos • $${totalPausedUsd.toFixed(2)} • Pausada a las ${paused.timestamp})`}
                        >
                          <PlayCircle className="w-3.5 h-3.5 text-[#9A6310] shrink-0" />
                          <span>{paused.label}</span>
                          <span className="font-mono text-[10px] text-[#9A6310] font-extrabold">
                            (${totalPausedUsd.toFixed(2)})
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleDiscardPausedCart(paused.id, e)}
                            className="ml-0.5 p-0.5 rounded hover:bg-[#B42E46]/20 text-[#5C646D] hover:text-[#B42E46] transition-colors"
                            title={`Descartar cuenta de ${paused.label}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-1.5 pb-2.5 border-b border-white/60 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-[#7B61C9]/15 border border-[#7B61C9]/30 flex items-center justify-center shrink-0">
                    <ShoppingCart className="w-3.5 h-3.5 text-[#7B61C9]" />
                  </div>
                  <span className="text-sm font-extrabold text-[#222629] truncate">Canasta</span>
                  <span className="text-xs text-[#5C646D] font-mono font-semibold shrink-0">
                    ({Number(cart.reduce((s, i) => s + i.cantidad, 0).toFixed(2))})
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={handlePauseCurrentCart}
                      className="px-2 py-1 rounded-lg bg-[#E09F3E]/25 hover:bg-[#E09F3E]/40 border border-[#E09F3E]/55 text-[#9A6310] text-[11px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                      title="Pausar esta venta en una pestaña flotante para cobrarle al siguiente cliente de inmediato"
                    >
                      <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>⏸ Pausar Venta</span>
                    </button>
                  )}
                  {cart.length > 0 && (
                    <button
                      id="btn-clear-cart"
                      onClick={handleClearCart}
                      className="px-1.5 py-1 rounded-lg hover:bg-rose-500/15 text-[11px] text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      title="Vaciar Canasta de Ventas (Alt + X)"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span className="hidden sm:inline">Vaciar</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Cart Items List */}
              <div className="divide-y divide-[#222629]/10 flex-1 min-h-0 overflow-y-auto pr-1 my-1.5">
                {cart.length === 0 ? (
                  <div className="text-center py-10 text-[#5C646D] text-xs">
                    <div className="w-12 h-12 rounded-full bg-[#7B61C9]/12 border border-[#7B61C9]/25 flex items-center justify-center mx-auto mb-2.5">
                      <Store className="w-6 h-6 text-[#7B61C9]" />
                    </div>
                    Haz clic en un producto o escanea un código para empezar a vender.
                  </div>
                ) : (
                  cart.map((item) => {
                    const isEditingThisQty = editingCartProductId === item.producto.id;
                    const isBulkItem = isProductSoldByWeight(item.producto);
                    return (
                      <div
                        key={item.producto.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-extrabold text-[#222629] truncate">
                            {item.producto.nombre}
                          </div>
                          <div className="text-[10px] text-[#5C646D] font-mono tabular-nums">
                            ${item.precio_unitario.toFixed(2)}
                            {isBulkItem ? `/${item.producto.unidad_medida || "Kg"}` : " c/u"} • Bs.{" "}
                            {(item.precio_unitario * bcvRate).toFixed(2)}
                          </div>
                        </div>

                        {/* Quantity Controls + Weight/Amount Calculator for Pesables */}
                        {isBulkItem ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setWeightModalState({
                                  product: item.producto,
                                  isEditingExisting: true,
                                  initialQuantity: item.cantidad,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#E09F3E]/20 hover:bg-[#E09F3E]/35 border border-[#E09F3E]/50 text-[#222629] font-mono tabular-nums font-extrabold text-xs transition-colors cursor-pointer whitespace-nowrap"
                              title="Clic para ajustar peso o calcular por monto ($ / Bs)"
                            >
                              <Scale className="w-3 h-3 text-[#9A6310] shrink-0" />
                              <span>
                                {formatQuantity(item.cantidad, item.producto.unidad_medida, {
                                  includeUnit: true,
                                  forceDecimalsForBulk: true,
                                })}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveFromCart(item.producto.id)}
                              className="w-5 h-5 rounded flex items-center justify-center text-[#5C646D] hover:bg-rose-500/15 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Quitar de la canasta"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 bg-white/60 p-1 rounded-lg border border-white/75">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateCartQuantity(item.producto.id, -1)
                              }
                              className="w-5 h-5 rounded flex items-center justify-center bg-[#EEE8DB] hover:bg-[#E09F3E] text-[#222629] font-bold text-xs transition-colors cursor-pointer"
                              title="Restar 1"
                            >
                              -
                            </button>

                            {isEditingThisQty ? (
                              <input
                                type="number"
                                step="any"
                                min="0.001"
                                value={editingCartQtyValue}
                                onChange={(e) => setEditingCartQtyValue(e.target.value)}
                                onBlur={() =>
                                  handleCommitDirectCartQuantity(
                                    item.producto.id,
                                    editingCartQtyValue
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleCommitDirectCartQuantity(
                                      item.producto.id,
                                      editingCartQtyValue
                                    );
                                  } else if (e.key === "Escape") {
                                    setEditingCartProductId(null);
                                  }
                                }}
                                autoFocus
                                className="w-14 text-center text-xs font-mono tabular-nums font-extrabold text-[#222629] bg-white border border-[#E09F3E] rounded px-1 py-0.5 focus:outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCartProductId(item.producto.id);
                                  setEditingCartQtyValue(String(item.cantidad));
                                }}
                                className="min-w-[32px] px-1 py-0.5 rounded hover:bg-[#E09F3E]/25 text-center text-xs font-mono tabular-nums font-extrabold text-[#222629] border border-transparent hover:border-[#E09F3E]/50 transition-all cursor-text"
                                title="Clic para escribir cantidad exacta (ej: 2.5 o 12)"
                              >
                                {formatQuantity(item.cantidad, item.producto.unidad_medida)}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateCartQuantity(item.producto.id, 1)
                              }
                              className="w-5 h-5 rounded flex items-center justify-center bg-[#EEE8DB] hover:bg-[#E09F3E] text-[#222629] font-bold text-xs transition-colors cursor-pointer"
                              title="Sumar 1"
                            >
                              +
                            </button>
                          </div>
                        )}

                        <div className="text-right font-mono min-w-[70px]">
                          <div className="text-xs font-extrabold text-[#9A6310]">
                            ${item.subtotal.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-[#5C646D] font-medium">
                            Bs. {(item.subtotal * bcvRate).toFixed(2)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Totals & Fast Checkout Trigger (Lavanda Difuminado #A592DC) */}
            <div className="pt-3 border-t border-white/60 space-y-3">
              <div className="bg-gradient-to-br from-white/70 via-[#EEE8DB]/65 to-[#A592DC]/25 border border-white/75 p-3 rounded-xl space-y-1 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.85)]">
                <div className="flex justify-between items-baseline">
                  <span className="text-xs text-[#222629] font-bold">
                    TOTAL EN DÓLARES:
                  </span>
                  <span className="text-lg font-extrabold text-[#9A6310] font-mono">
                    ${cartTotalUsd.toFixed(2)} USD
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-1 border-t border-[#222629]/10">
                  <span className="text-xs text-[#5C646D] font-semibold">TOTAL EN BOLÍVARES:</span>
                  <span className="text-sm font-extrabold text-[#222629] font-mono">
                    Bs.{" "}
                    {cartTotalVes.toLocaleString("es-VE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>

              {/* Action Buttons: Dar Avance de Efectivo (#248F78) & Facturar Venta (#E09F3E) */}
              <div className="space-y-2">
                <button
                  type="button"
                  id="btn-open-avance-modal"
                  onClick={() => setIsAvanceModalOpen(true)}
                  title="Dar Avance de Efectivo (Cobro por Punto de Venta)"
                  className="w-full py-2.5 px-3 rounded-xl bg-[#248F78]/15 hover:bg-[#248F78]/25 border border-[#248F78]/40 text-[#248F78] font-bold text-xs flex items-center justify-between gap-2 transition-all cursor-pointer shadow-sm"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Banknote className="w-4 h-4 text-[#248F78] shrink-0" />
                    <span className="truncate">Dar Avance de Efectivo</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-[#248F78] text-white faraday-keep-white font-mono text-[11px] font-extrabold whitespace-nowrap shrink-0">
                    +{avancePorcentaje}% Ganancia
                  </span>
                </button>

                {/* Big Facturar Venta Button (Ámbar Dorado #E09F3E) */}
                <button
                  type="button"
                  id="btn-open-pay-modal"
                  onClick={() => {
                    setCustomTotalUsd(cartTotalUsd);
                    setIsPayModalOpen(true);
                  }}
                  disabled={cart.length === 0}
                  className="w-full py-3.5 rounded-xl bg-[#E09F3E] hover:bg-[#CC8B2A] disabled:opacity-45 disabled:hover:bg-[#E09F3E] text-[#222629] font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#E09F3E]/30 border border-white/60 transition-all active:scale-[0.99] cursor-pointer"
                >
                  <DollarSign className="w-5 h-5" />
                  <span>Facturar Venta</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 2. TAB: LIBRETA DE FIADOS (CUENTAS POR COBRAR A VECINOS) */}
      {/* ========================================================= */}
      {bodegaTab === "fiados" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#14161f] border border-slate-800 p-4 rounded-2xl">
              <div className="text-xs text-slate-400 font-medium">
                Total Deuda en la Calle (Fiado)
              </div>
              <div className="text-xl font-bold text-amber-400 font-mono mt-1">
                ${totalFiadosPendingUsd.toFixed(2)} USD
              </div>
              <div className="text-xs text-slate-300 font-mono mt-0.5">
                ≈ Bs. {(totalFiadosPendingUsd * bcvRate).toLocaleString("es-VE", { minimumFractionDigits: 2 })}
              </div>
            </div>

            <div className="bg-[#14161f] border border-slate-800 p-4 rounded-2xl">
              <div className="text-xs text-slate-400 font-medium">
                Vecinos con Saldo Pendiente
              </div>
              <div className="text-xl font-bold text-white font-mono mt-1">
                {fiadosList.filter((f) => f.saldo_deuda_usd > 0).length} de {fiadosList.length}
              </div>
              <div className="text-xs text-emerald-400 mt-0.5">
                Libreta Comunitaria Activa
              </div>
            </div>

            <div className="bg-[#14161f] border border-slate-800 p-4 rounded-2xl flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-400 font-medium">Registrar Nuevo Vecino</div>
                <div className="text-xs text-slate-300 mt-0.5">Abrir cuenta en libreta</div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewFiadoModalOpen(true)}
                className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow"
              >
                <UserPlus className="w-4 h-4" />
                <span>+ Agregar Vecino</span>
              </button>
            </div>
          </div>

          {/* Search neighbors & Column/View Configurator */}
          <div className="bg-[#14161f] border border-slate-800 p-3 rounded-2xl flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchFiado}
                onChange={(e) => setSearchFiado(e.target.value)}
                placeholder="Buscar vecino por nombre, casa o teléfono..."
                className="w-full bg-[#0e1017] border border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 bg-[#0e1017] border border-slate-800 rounded-xl p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setFiadosViewMode("grid");
                    try { localStorage.setItem("bodega_fiados_view", "grid"); } catch {}
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                    fiadosViewMode === "grid"
                      ? "bg-amber-500 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Tarjetas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFiadosViewMode("table");
                    try { localStorage.setItem("bodega_fiados_view", "table"); } catch {}
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                    fiadosViewMode === "table"
                      ? "bg-amber-500 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Tabla Ajustable
                </button>
              </div>

              {fiadosViewMode === "grid" && (
                <div className="flex items-center gap-1 bg-[#0e1017] border border-slate-800 rounded-xl px-2.5 py-1 text-[11px]">
                  <span className="text-slate-400">Columnas:</span>
                  {([1, 2, 3, 4] as const).map((cols) => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => {
                        setFiadosGridCols(cols);
                        try { localStorage.setItem("bodega_fiados_cols", String(cols)); } catch {}
                      }}
                      className={`w-5 h-5 rounded font-mono font-bold cursor-pointer transition-colors ${
                        fiadosGridCols === cols
                          ? "bg-blue-600 text-white"
                          : "text-slate-400 hover:text-white bg-slate-900"
                      }`}
                    >
                      {cols}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Neighbors List (Grid or Resizable Table) */}
          {fiadosViewMode === "grid" ? (
            <div className="space-y-3">
              <div
                className={`grid gap-3 ${
                  fiadosGridCols === 1
                    ? "grid-cols-1"
                    : fiadosGridCols === 2
                    ? "grid-cols-1 md:grid-cols-2"
                    : fiadosGridCols === 4
                    ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                    : "grid-cols-1 md:grid-cols-3"
                }`}
              >
                {fiadosPagination.paginatedItems.map((f) => (
                  <div
                    key={f.id}
                    className="bg-[#14161f] border border-slate-800 rounded-2xl p-4 flex flex-col justify-between hover:border-slate-700 transition-colors"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-bold text-white truncate">{f.nombre}</h3>
                          <p className="text-xs text-slate-400 truncate">{f.direccion}</p>
                          <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                            📞 {f.telefono}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              f.saldo_deuda_usd > 0
                                ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                                : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                            }`}
                          >
                            {f.saldo_deuda_usd > 0 ? "Debe" : "Al Día"}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteFiado(f.id, f.nombre)}
                            className="p-1 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title={`Eliminar a "${f.nombre}" de la libreta`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-4 p-3 bg-[#0e1017] rounded-xl border border-slate-800/80">
                        <div className="flex justify-between items-baseline">
                          <span className="text-[11px] text-slate-400">Saldo Deudor:</span>
                          <span className="text-base font-bold font-mono text-amber-400">
                            ${f.saldo_deuda_usd.toFixed(2)} USD
                          </span>
                        </div>
                        <div className="flex justify-between items-baseline mt-0.5">
                          <span className="text-[10px] text-slate-500">En Bolívares:</span>
                          <span className="text-xs text-slate-300 font-mono">
                            Bs. {(f.saldo_deuda_usd * bcvRate).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-800 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFiadoDetail(f);
                          setIsAbonoJustCompleted(false);
                          setIsAbonoModalOpen(true);
                        }}
                        disabled={f.saldo_deuda_usd <= 0}
                        className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 text-white text-xs font-bold transition-colors shadow cursor-pointer"
                      >
                        💵 Registrar Abono
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFiadoDetail(f);
                          setIsAbonoJustCompleted(false);
                        }}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        Historial
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl overflow-hidden border border-slate-800">
                <TablePagination
                  currentPage={fiadosPagination.currentPage}
                  pageSize={fiadosPagination.pageSize}
                  totalPages={fiadosPagination.totalPages}
                  totalItems={fiadosPagination.totalItems}
                  startIndex={fiadosPagination.startIndex}
                  endIndex={fiadosPagination.endIndex}
                  onPageChange={fiadosPagination.setCurrentPage}
                  onPageSizeChange={fiadosPagination.setPageSize}
                  itemLabel="clientes"
                />
              </div>
            </div>
          ) : (
            <div className="bg-[#14161f] border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <ColumnConfiguratorToolbar
                controller={fiadosColResizer}
                title="Configurar Tamaño de Columnas • Libreta de Fiados"
              />
              <div className="overflow-x-auto max-h-[540px]">
                <table
                  data-resizable-table={fiadosColResizer.tableId}
                  className="w-full text-left text-xs text-slate-300"
                >
                  <thead className="bg-[#11131a] text-slate-400 uppercase font-mono text-[10px] sticky top-0 z-10 border-b border-slate-800">
                    <tr>
                      <th data-col="nombre" className="py-3 px-3 relative">
                        <span className="pr-2">Vecino / Cliente</span>
                        <ColumnResizeHandle
                          colKey="nombre"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                      <th data-col="direccion" className="py-3 px-3 relative">
                        <span className="pr-2">Dirección / Casa</span>
                        <ColumnResizeHandle
                          colKey="direccion"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                      <th data-col="telefono" className="py-3 px-3 relative">
                        <span className="pr-2">Teléfono</span>
                        <ColumnResizeHandle
                          colKey="telefono"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                      <th data-col="estado" className="py-3 px-3 text-center relative">
                        <span className="pr-2">Estado</span>
                        <ColumnResizeHandle
                          colKey="estado"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                      <th data-col="deuda_usd" className="py-3 px-3 text-right relative">
                        <span className="pr-2">Saldo Deuda ($)</span>
                        <ColumnResizeHandle
                          colKey="deuda_usd"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                      <th data-col="deuda_ves" className="py-3 px-3 text-right relative">
                        <span className="pr-2">En Bolívares (Bs.)</span>
                        <ColumnResizeHandle
                          colKey="deuda_ves"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                      <th data-col="acciones" className="py-3 px-3 text-center relative">
                        <span className="pr-2">Acciones</span>
                        <ColumnResizeHandle
                          colKey="acciones"
                          resizingCol={fiadosColResizer.resizingCol}
                          onStartResize={fiadosColResizer.startResize}
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {fiadosPagination.paginatedItems.map((f) => (
                      <tr key={f.id} className="hover:bg-slate-800/40 transition-colors">
                        <td data-col="nombre" className="py-2.5 px-3 font-bold text-white truncate">
                          {f.nombre}
                        </td>
                        <td data-col="direccion" className="py-2.5 px-3 text-slate-400 truncate">
                          {f.direccion}
                        </td>
                        <td data-col="telefono" className="py-2.5 px-3 font-mono text-slate-400 truncate">
                          {f.telefono}
                        </td>
                        <td data-col="estado" className="py-2.5 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              f.saldo_deuda_usd > 0
                                ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                                : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                            }`}
                          >
                            {f.saldo_deuda_usd > 0 ? "Debe" : "Al Día"}
                          </span>
                        </td>
                        <td data-col="deuda_usd" className="py-2.5 px-3 text-right font-mono font-bold text-amber-400">
                          ${f.saldo_deuda_usd.toFixed(2)}
                        </td>
                        <td data-col="deuda_ves" className="py-2.5 px-3 text-right font-mono text-slate-300">
                          Bs. {(f.saldo_deuda_usd * bcvRate).toFixed(2)}
                        </td>
                        <td data-col="acciones" className="py-2.5 px-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFiadoDetail(f);
                                setIsAbonoJustCompleted(false);
                                setIsAbonoModalOpen(true);
                              }}
                              disabled={f.saldo_deuda_usd <= 0}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Abonar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedFiadoDetail(f);
                                setIsAbonoJustCompleted(false);
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
                            >
                              Historial
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFiado(f.id, f.nombre)}
                              className="p-1 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
                              title="Eliminar vecino"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={fiadosPagination.currentPage}
                pageSize={fiadosPagination.pageSize}
                totalPages={fiadosPagination.totalPages}
                totalItems={fiadosPagination.totalItems}
                startIndex={fiadosPagination.startIndex}
                endIndex={fiadosPagination.endIndex}
                onPageChange={fiadosPagination.setCurrentPage}
                onPageSizeChange={fiadosPagination.setPageSize}
                itemLabel="clientes"
              />
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* 3. TAB: ARQUEO Y CUADRE DE CAJA MULTIMONEDA */}
      {/* ========================================================= */}
      {bodegaTab === "caja" && (
        <div className="space-y-4">
          {/* Sub-navigation inside Caja Tab */}
          <div className="flex flex-wrap items-center justify-between gap-3 faraday-glass-bar p-2.5 rounded-2xl border border-white/65">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCajaSubTab("actual")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                  cajaSubTab === "actual"
                    ? "bg-[#E09F3E] text-[#222629] shadow-sm font-black"
                    : "bg-white/60 hover:bg-white/90 text-[#222629] border border-white/75"
                }`}
              >
                <Calculator className="w-4 h-4" />
                <span>Arqueo de Turno Actual</span>
              </button>

              <button
                type="button"
                onClick={() => setCajaSubTab("historial")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                  cajaSubTab === "historial"
                    ? "bg-[#E09F3E] text-[#222629] shadow-sm font-black"
                    : "bg-white/60 hover:bg-white/90 text-[#222629] border border-white/75"
                }`}
              >
                <HistoryIcon className={`w-4 h-4 ${cajaSubTab === "historial" ? "text-[#222629]" : "text-[#9A6310]"}`} />
                <span>Historial de Cierres Anteriores</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    cajaSubTab === "historial"
                      ? "bg-[#222629] text-white faraday-keep-white"
                      : "bg-[#222629]/12 text-[#222629]"
                  }`}
                >
                  {cierresHistory.length}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {cajaSubTab === "historial" && (
                <>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1.5 rounded-xl bg-[#7B61C9]/15 hover:bg-[#7B61C9]/25 text-[#5B43AB] border border-[#7B61C9]/40 text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                    title="Imprimir reporte o Guardar como PDF"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>Exportar Auditoría en PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsClearHistoryConfirmOpen(true)}
                    disabled={cierresHistory.length === 0}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-[#B42E46] border border-rose-500/40 text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    title="Limpiar todos los registros de cierres de caja anteriores"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpiar Historial</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* VIEW 1: ARQUEO DEL TURNO ACTUAL */}
          {cajaSubTab === "actual" && (
            <div className="bg-[#12141a] border border-slate-800 rounded-2xl p-4 space-y-4">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400">
                    <Calculator className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <span>Cuadre y Cierre de Turno del Día</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Turno Abierto
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Contraste en vivo entre ventas esperadas en sistema y billetes contados físicamente en gaveta.
                    </p>
                  </div>
                </div>
                <div className="text-right font-mono text-xs text-slate-400">
                  <div>Fecha: <strong className="text-slate-200">{new Date().toLocaleDateString("es-VE")}</strong></div>
                  <div>Tasa BCV: <strong className="text-amber-400">Bs. {bcvRate.toFixed(2)}</strong></div>
                </div>
              </div>

              {/* Grid de ventas esperadas según sistema */}
              <div>
                <div className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
                  <span>1. Dinero Esperado en el Sistema (Turno Actual)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  <div className="bg-[#14161f] border border-slate-800 p-3 rounded-xl">
                    <div className="text-[11px] text-slate-400 font-medium">💵 Efectivo Dólares ($)</div>
                    <div className="text-base font-bold text-amber-300 font-mono mt-1">${shiftExpectedTotals.efectivoUsd.toFixed(2)}</div>
                    <div className="text-[10px] text-slate-500 font-mono">Esperado en gaveta</div>
                  </div>
                  <div className="bg-[#14161f] border border-slate-800 p-3 rounded-xl">
                    <div className="text-[11px] text-slate-400 font-medium">🇻🇪 Efectivo Bolívares (Bs.)</div>
                    <div className="text-base font-bold text-blue-300 font-mono mt-1">Bs. {shiftExpectedTotals.efectivoVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    <div className="text-[10px] text-slate-500 font-mono">≈ ${(bcvRate > 0 ? shiftExpectedTotals.efectivoVes / bcvRate : 0).toFixed(2)} USD</div>
                  </div>
                  <div className="bg-[#14161f] border border-slate-800 p-3 rounded-xl">
                    <div className="text-[11px] text-slate-400 font-medium">📲 Pago Móvil / Transf.</div>
                    <div className="text-base font-bold text-purple-300 font-mono mt-1">Bs. {shiftExpectedTotals.pagoMovilVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    <div className="text-[10px] text-slate-500 font-mono">≈ ${(bcvRate > 0 ? shiftExpectedTotals.pagoMovilVes / bcvRate : 0).toFixed(2)} USD</div>
                  </div>
                  <div className="bg-[#14161f] border border-slate-800 p-3 rounded-xl">
                    <div className="text-[11px] text-slate-400 font-medium">💳 Punto / SmartPOS</div>
                    <div className="text-base font-bold text-emerald-300 font-mono mt-1">Bs. {shiftExpectedTotals.puntoVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                    <div className="text-[10px] text-slate-500 font-mono">≈ ${(bcvRate > 0 ? shiftExpectedTotals.puntoVes / bcvRate : 0).toFixed(2)} USD</div>
                  </div>
                  <div className="bg-[#14161f] border border-slate-800 p-3 rounded-xl">
                    <div className="text-[11px] text-slate-400 font-medium">🟢 Zelle / Divisas Dig.</div>
                    <div className="text-base font-bold text-teal-300 font-mono mt-1">${shiftExpectedTotals.zelleUsd.toFixed(2)}</div>
                    <div className="text-[10px] text-slate-500 font-mono">≈ Bs. {(shiftExpectedTotals.zelleUsd * bcvRate).toFixed(2)}</div>
                  </div>
                  <div className="bg-[#14161f] border border-slate-800 p-3 rounded-xl">
                    <div className="text-[11px] text-slate-400 font-medium">📖 Ventas Fiadas (Libreta)</div>
                    <div className="text-base font-bold text-rose-300 font-mono mt-1">${shiftExpectedTotals.fiadoUsd.toFixed(2)}</div>
                    <div className="text-[10px] text-slate-500 font-mono">Por cobrar</div>
                  </div>
                </div>

                {/* Total consolidado esperado */}
                <div className="mt-3 bg-[#0e1017] border border-amber-500/30 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <DollarSign className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-bold text-slate-200">TOTAL CONSOLIDADO ESPERADO DEL TURNO:</span>
                  </div>
                  <div className="text-right font-mono flex items-center gap-3">
                    <span className="text-sm font-black text-amber-400 font-mono">
                      ${shiftExpectedTotals.totalUsd.toFixed(2)} USD
                    </span>
                    <span className="text-xs text-slate-400">
                      ≈ Bs. {shiftExpectedTotals.totalVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Conteo físico y auditoría */}
              <div className="p-4 bg-[#0e1017] rounded-2xl border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-white flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-amber-400" />
                    <span>2. Conteo Físico de Billetes en Gaveta (Al Momento del Cierre)</span>
                  </h4>
                  <span className="text-[11px] text-slate-400 font-mono">
                    Ingresa los billetes reales que tienes en la gaveta
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      💵 Billetes $ Contados en Gaveta:
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-amber-400 font-mono">$</span>
                      <input
                        type="number"
                        step="any"
                        value={countedCashUsd}
                        onChange={(e) =>
                          setCountedCashUsd(
                            e.target.value === "" ? "" : parseFloat(e.target.value)
                          )
                        }
                        placeholder="0.00"
                        className="w-full bg-[#14161f] border border-slate-700 rounded-xl pl-7 pr-3 py-2 text-xs text-white font-mono focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      🇻🇪 Billetes Bs. Contados en Gaveta:
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-blue-400 font-mono">Bs.</span>
                      <input
                        type="number"
                        step="any"
                        value={countedCashVes}
                        onChange={(e) =>
                          setCountedCashVes(
                            e.target.value === "" ? "" : parseFloat(e.target.value)
                          )
                        }
                        placeholder="0.00"
                        className="w-full bg-[#14161f] border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white font-mono focus:border-blue-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      👤 Cajero Responsable:
                    </label>
                    <input
                      type="text"
                      value={cajeroNombre}
                      onChange={(e) => setCajeroNombre(e.target.value)}
                      placeholder="Nombre del cajero"
                      className="w-full bg-[#14161f] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      📝 Observaciones / Notas:
                    </label>
                    <input
                      type="text"
                      value={cierreObservaciones}
                      onChange={(e) => setCierreObservaciones(e.target.value)}
                      placeholder="Ej: Conforme, sin novedades"
                      className="w-full bg-[#14161f] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Resumen de Cuadre Instantáneo */}
                {(countedCashUsd !== "" || countedCashVes !== "") && (
                  <div className="p-3.5 rounded-xl border bg-[#14161f] border-slate-700 flex flex-wrap items-center justify-between gap-3 animate-fadeIn">
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-xl ${
                        Math.abs((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) - shiftExpectedTotals.efectivoUsd) < 0.05 &&
                        Math.abs((typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) - shiftExpectedTotals.efectivoVes) < 1
                          ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                          : ((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) < shiftExpectedTotals.efectivoUsd || (typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) < shiftExpectedTotals.efectivoVes)
                          ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                          : "bg-blue-500/20 text-blue-400 border border-blue-500/40"
                      }`}>
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white flex items-center gap-2">
                          <span>Estado del Cuadre de Gaveta:</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                            Math.abs((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) - shiftExpectedTotals.efectivoUsd) < 0.05 &&
                            Math.abs((typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) - shiftExpectedTotals.efectivoVes) < 1
                              ? "bg-emerald-500 text-slate-950"
                              : ((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) < shiftExpectedTotals.efectivoUsd || (typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) < shiftExpectedTotals.efectivoVes)
                              ? "bg-rose-500 text-white"
                              : "bg-blue-500 text-white"
                          }`}>
                            {Math.abs((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) - shiftExpectedTotals.efectivoUsd) < 0.05 &&
                            Math.abs((typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) - shiftExpectedTotals.efectivoVes) < 1
                              ? "CAJA CUADRADA EXACTA"
                              : ((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) < shiftExpectedTotals.efectivoUsd || (typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) < shiftExpectedTotals.efectivoVes)
                              ? "FALTANTE EN GAVETA"
                              : "SOBRANTE EN GAVETA"}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Diferencia Efectivo $: ${((typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd) - shiftExpectedTotals.efectivoUsd).toFixed(2)} USD • Diferencia Bs: Bs. {((typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes) - shiftExpectedTotals.efectivoVes).toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono">
                      <div className="text-[10px] text-slate-400">Total Físico en Gaveta:</div>
                      <div className="text-sm font-bold text-white">
                        ${(typeof countedCashUsd === "number" ? countedCashUsd : 0).toFixed(2)} USD + Bs. {(typeof countedCashVes === "number" ? countedCashVes : 0).toFixed(2)}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Al cerrar caja, se guardará el comprobante de auditoría en el Historial Permanente.</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const countUsd = typeof countedCashUsd === "number" ? countedCashUsd : shiftExpectedTotals.efectivoUsd;
                      const countVes = typeof countedCashVes === "number" ? countedCashVes : shiftExpectedTotals.efectivoVes;
                      const diffU = countUsd - shiftExpectedTotals.efectivoUsd + (bcvRate > 0 ? (countVes - shiftExpectedTotals.efectivoVes) / bcvRate : 0);
                      const diffV = diffU * bcvRate;
                      const status = Math.abs(diffU) < 0.05 ? "CUADRADA" : diffU < 0 ? "FALTANTE" : "SOBRANTE";

                      const totalGenUsd =
                        countUsd +
                        (bcvRate > 0 ? (countVes + shiftExpectedTotals.pagoMovilVes + shiftExpectedTotals.puntoVes) / bcvRate : 0) +
                        shiftExpectedTotals.zelleUsd +
                        shiftExpectedTotals.fiadoUsd;
                      const totalGenVes = totalGenUsd * bcvRate;

                      const nuevoCierre: CierreCajaRecord = {
                        id: `CIE-${new Date().toISOString().split("T")[0].replace(/-/g, "")}-${Math.floor(100 + Math.random() * 900)}`,
                        fecha: new Date().toISOString().split("T")[0],
                        hora_apertura: "08:00 AM",
                        hora_cierre: new Date().toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit", hour12: true }),
                        cajero: cajeroNombre.trim() || currentUser?.nombre_completo || "Cajero Principal",
                        tasa_bcv: bcvRate,
                        ventas_count: shiftExpectedTotals.ventasCount,
                        esperado_usd: shiftExpectedTotals.totalUsd,
                        esperado_ves: shiftExpectedTotals.totalVes,
                        total_efectivo_usd: countUsd,
                        total_efectivo_ves: countVes,
                        total_pago_movil_ves: shiftExpectedTotals.pagoMovilVes,
                        total_punto_ves: shiftExpectedTotals.puntoVes,
                        total_zelle_usd: shiftExpectedTotals.zelleUsd,
                        total_fiado_usd: shiftExpectedTotals.fiadoUsd,
                        total_general_usd: parseFloat(totalGenUsd.toFixed(2)),
                        total_general_ves: parseFloat(totalGenVes.toFixed(2)),
                        diferencia_usd: parseFloat(diffU.toFixed(2)),
                        diferencia_ves: parseFloat(diffV.toFixed(2)),
                        estado_cuadre: status,
                        observaciones: cierreObservaciones.trim() || (status === "CUADRADA" ? "Cierre conforme sin diferencias." : `Diferencia registrada de $${diffU.toFixed(2)}`),
                      };

                      setPendingCierreRecord(nuevoCierre);
                      setNextUserPin("");
                      setAuthError("");
                      setIsCierreAuthModalOpen(true);
                    }}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-2 shadow-lg shadow-amber-950/40 cursor-pointer transition-all"
                  >
                    <CheckCircle2 className="w-4 h-4 text-slate-950" />
                    <span>Guardar y Cerrar caja</span>
                  </button>
                </div>
              </div>

              {/* 3. Ventas Recientes del Turno (Reimpresión Térmica 58mm/80mm y Anulación / Devolución Rápida con Reintegro de Stock) */}
              <div className="p-4 bg-[#0e1017] rounded-2xl border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[#248F78]" />
                      <span>3. Ventas del Turno Actual (Reimprimir Ticket o Anular / Devolver Venta)</span>
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Al anular una venta se reintegran automáticamente los productos al stock, se descuenta de la caja del turno y, si fue fiado, se rebaja de la libreta del vecino.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono">
                    <span className="text-slate-400">Rollo Térmico:</span>
                    <button
                      type="button"
                      onClick={() => handleSelectThermalWidth("58mm")}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${
                        thermalPaperWidth === "58mm"
                          ? "bg-[#E09F3E] text-[#222629] border-white/60 font-extrabold"
                          : "bg-slate-900 text-slate-400 border-slate-700"
                      }`}
                    >
                      58mm
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectThermalWidth("80mm")}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${
                        thermalPaperWidth === "80mm"
                          ? "bg-[#E09F3E] text-[#222629] border-white/60 font-extrabold"
                          : "bg-slate-900 text-slate-400 border-slate-700"
                      }`}
                    >
                      80mm
                    </button>
                  </div>
                </div>

                {sales.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                    Aún no se han registrado ventas en este turno.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-64 rounded-xl border border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#14161f] text-slate-400 uppercase font-mono text-[10px] sticky top-0 z-10 border-b border-slate-800">
                        <tr>
                          <th className="py-2 px-3">Ticket / Hora</th>
                          <th className="py-2 px-3">Cliente / Artículos</th>
                          <th className="py-2 px-3">Método de Pago</th>
                          <th className="py-2 px-3 text-right">Monto ($ / Bs.)</th>
                          <th className="py-2 px-3 text-center">Estado / Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono">
                        {sales.slice(0, 15).map((s) => {
                          const isVoided = s.estado === "ANULADA";
                          return (
                            <tr
                              key={s.id}
                              className={isVoided ? "opacity-65 bg-rose-950/15" : "hover:bg-slate-800/35"}
                            >
                              <td className="py-2 px-3 whitespace-nowrap">
                                <div className={`font-bold ${isVoided ? "line-through text-rose-400" : "text-white"}`}>
                                  {s.numero_factura}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {s.fecha_hora || s.fecha}
                                </div>
                              </td>
                              <td className="py-2 px-3 font-sans max-w-[260px]">
                                <div className="font-bold text-slate-200 truncate">
                                  {s.cliente_nombre || "Cliente de Mostrador"}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {(s.items || []).map((i) => `${i.cantidad}x ${i.nombre}`).join(", ")}
                                </div>
                              </td>
                              <td className="py-2 px-3 font-sans whitespace-nowrap">
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-200 border border-slate-700">
                                  {s.metodo_pago}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                <div className={`font-extrabold ${isVoided ? "line-through text-rose-400" : "text-[#9A6310]"}`}>
                                  ${(s.total_usd || 0).toFixed(2)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Bs. {(s.total_ves || 0).toFixed(2)}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-center font-sans whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const tData = ventaToThermalTicketData(s, bcvRate);
                                      printThermalTicket(tData, thermalPaperWidth);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                    title={`Imprimir en rollo térmico (${thermalPaperWidth})`}
                                  >
                                    <Printer className="w-3 h-3" />
                                    <span>Ticket</span>
                                  </button>
                                  {isVoided ? (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-950/90 text-rose-300 border border-rose-700/50">
                                      ANULADA
                                    </span>
                                  ) : (
                                    onVoidSale && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSaleToVoidInBodega(s);
                                          setVoidReasonBodega("Devolución de mercancía en mostrador");
                                          setVoidAdminPinBodega("");
                                          setVoidErrorBodega("");
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-600/50 text-rose-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                        title="Anular o devolver venta y reintegrar stock al inventario"
                                      >
                                        <RotateCcw className="w-3 h-3 text-rose-400" />
                                        <span>Anular / Devolver</span>
                                      </button>
                                    )
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VIEW 2: HISTORIAL DE CIERRES ANTERIORES */}
          {cajaSubTab === "historial" && (
            <div className="bg-[#12141a] border border-slate-800 rounded-2xl p-4 space-y-4">
              {/* Header & Controls */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-800">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <HistoryIcon className="w-4 h-4 text-amber-400" />
                    <span>Historial de Cierres de Caja Anteriores (Auditoría del Dueño)</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Registro histórico persistente para contrastar cierres de turnos pasados, diferencias y conciliación.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400 font-mono">
                    Total Cierres Registrados: <strong className="text-amber-300">{cierresHistory.length}</strong>
                  </span>
                </div>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2 bg-[#0e1017] p-2.5 rounded-xl border border-slate-800">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historialSearchQuery}
                    onChange={(e) => setHistorialSearchQuery(e.target.value)}
                    placeholder="Buscar por ID, fecha (YYYY-MM-DD) o cajero..."
                    className="w-full bg-[#14161f] border border-slate-700/80 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                  />
                </div>

                <div className="flex items-center gap-1">
                  {(["TODOS", "CUADRADA", "FALTANTE", "SOBRANTE"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setHistorialStatusFilter(st)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        historialStatusFilter === st
                          ? "bg-amber-500 text-slate-950"
                          : "bg-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {/* List of Previous Closures */}
              {cierresHistory.length === 0 ? (
                <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl p-6">
                  <Calculator className="w-10 h-10 text-slate-600 mx-auto mb-2" />
                  <div className="text-sm font-bold text-slate-300">No hay cierres de caja registrados</div>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    El historial está limpio. Realiza un cierre de caja desde la pestaña "Arqueo de Turno Actual" para generar registros de auditoría.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCajaSubTab("actual")}
                    className="mt-4 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow"
                  >
                    <Calculator className="w-4 h-4" />
                    <span>Ir a Arqueo de Turno</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {cierresHistory
                    .filter((c) => {
                      const matchSearch =
                        !historialSearchQuery.trim() ||
                        c.id.toLowerCase().includes(historialSearchQuery.toLowerCase()) ||
                        c.cajero.toLowerCase().includes(historialSearchQuery.toLowerCase()) ||
                        c.fecha.includes(historialSearchQuery);
                      const matchStatus =
                        historialStatusFilter === "TODOS" || c.estado_cuadre === historialStatusFilter;
                      return matchSearch && matchStatus;
                    })
                    .map((cierre) => (
                      <div
                        key={cierre.id}
                        className="bg-[#14161f] border border-slate-800 hover:border-amber-500/40 p-4 rounded-xl transition-all space-y-3 shadow-md"
                      >
                        {/* Header of closure record */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-xs font-bold">
                              {cierre.id}
                            </span>
                            <span className="text-xs text-slate-300 font-semibold flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-slate-400" />
                              {cierre.fecha} ({cierre.hora_apertura} - {cierre.hora_cierre})
                            </span>
                            <span className="text-xs text-slate-400 flex items-center gap-1">
                              <User className="w-3.5 h-3.5 text-slate-500" />
                              {cierre.cajero}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded text-[11px] font-extrabold border ${
                                cierre.estado_cuadre === "CUADRADA"
                                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                  : cierre.estado_cuadre === "FALTANTE"
                                  ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                                  : "bg-blue-500/20 text-blue-300 border-blue-500/40"
                              }`}
                            >
                              {cierre.estado_cuadre === "CUADRADA"
                                ? "✓ CUADRADA"
                                : cierre.estado_cuadre === "FALTANTE"
                                ? `⚠ FALTANTE (-$${Math.abs(cierre.diferencia_usd).toFixed(2)})`
                                : `+ SOBRANTE (+$${Math.abs(cierre.diferencia_usd).toFixed(2)})`}
                            </span>

                            <button
                              type="button"
                              onClick={() => setSelectedCierreDetail(cierre)}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-amber-400" />
                              <span>Ver Comprobante</span>
                            </button>
                          </div>
                        </div>

                        {/* Totals & Breakdown Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 bg-[#0e1017] p-2.5 rounded-xl border border-slate-850 font-mono text-xs">
                          <div>
                            <div className="text-[10px] text-slate-400">💵 Efec. USD</div>
                            <div className="font-bold text-amber-300">${cierre.total_efectivo_usd.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400">🇻🇪 Efec. Bs.</div>
                            <div className="font-bold text-blue-300">Bs. {cierre.total_efectivo_ves.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400">📲 Pago Móvil</div>
                            <div className="font-bold text-purple-300">Bs. {cierre.total_pago_movil_ves.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400">💳 Punto/POS</div>
                            <div className="font-bold text-emerald-300">Bs. {cierre.total_punto_ves.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400">🟢 Zelle / Dig.</div>
                            <div className="font-bold text-teal-300">${cierre.total_zelle_usd.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400">📖 Fiado Turno</div>
                            <div className="font-bold text-rose-300">${cierre.total_fiado_usd.toFixed(2)}</div>
                          </div>
                        </div>

                        {/* Footer info: Total General, Tasa BCV & Notes */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono pt-1">
                          <div>
                            <span>Tasa BCV: <strong className="text-slate-300">Bs. {cierre.tasa_bcv.toFixed(2)}</strong></span>
                            {cierre.observaciones && (
                              <span className="ml-3 text-slate-300 italic">
                                Nota: "{cierre.observaciones}"
                              </span>
                            )}
                          </div>
                          <div className="text-right">
                            <span className="text-slate-400">Total Liquidado en Caja: </span>
                            <strong className="text-white text-sm font-bold">${cierre.total_general_usd.toFixed(2)} USD</strong>
                            <span className="text-slate-400 ml-1">(Bs. {cierre.total_general_ves.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</span>
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* 4. TAB: PRECIOS Y CARTELITOS DE ANAQUEL */}
      {/* ========================================================= */}
      {bodegaTab === "etiquetas" && (
        <div className="bg-[#12141a] border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-800 gap-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-amber-400" />
                <span>Precios de Anaquel en Dólares ($) con Referencia a Tasa BCV</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Cartelitos de anaquel con precio en dólares y pie de referencia a la tasa BCV oficial del día (Bs. {bcvRate.toFixed(2)}).
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 bg-white/60 border border-white/75 rounded-xl px-2.5 py-1.5 text-[11px]">
                <span className="text-[#5C646D] font-medium">Columnas por fila:</span>
                {([2, 3, 4, 6] as const).map((cols) => (
                  <button
                    key={cols}
                    type="button"
                    onClick={() => {
                      setAnaquelGridCols(cols);
                      try { localStorage.setItem("bodega_anaquel_cols", String(cols)); } catch {}
                    }}
                    className={`w-6 h-5 rounded font-mono font-bold cursor-pointer transition-colors ${
                      anaquelGridCols === cols
                        ? "bg-[#E09F3E] text-[#222629] shadow-xs"
                        : "text-[#5C646D] hover:text-[#222629] bg-white/70 hover:bg-white"
                    }`}
                  >
                    {cols}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-xl bg-white/70 hover:bg-white text-[#222629] border border-white/80 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Cartelitos</span>
              </button>
            </div>
          </div>

          <div
            className={`grid gap-2.5 ${
              anaquelGridCols === 2
                ? "grid-cols-1 sm:grid-cols-2"
                : anaquelGridCols === 3
                ? "grid-cols-2 sm:grid-cols-3"
                : anaquelGridCols === 4
                ? "grid-cols-2 sm:grid-cols-4"
                : "grid-cols-2 sm:grid-cols-4 md:grid-cols-6"
            }`}
          >
            {products.map((p) => (
              <div
                key={p.id}
                className="bg-white text-black p-2.5 rounded-xl border border-gray-300 shadow-sm flex flex-col justify-between text-center font-sans"
              >
                <div className="text-[11px] font-extrabold uppercase line-clamp-2 leading-tight">
                  {p.nombre}
                </div>
                <div className="my-2 py-2 bg-amber-100 rounded-lg">
                  <div className="text-xl font-black text-amber-950 font-mono tracking-tight">
                    ${p.precio_venta.toFixed(2)}
                  </div>
                </div>
                <div className="text-[9px] text-gray-600 font-mono font-medium">
                  Tasa BCV: {bcvRate.toFixed(2)} • {p.codigo_barras || `SKU-${p.id}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL COBRAR VENTA DE MOSTRADOR */}
      {/* ========================================================= */}
      {isPayModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#12141a] border border-amber-500/40 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh] my-auto">
            <div className="bg-[#181b24] px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <DollarSign className="w-4 h-4 text-amber-400" />
                <span>Cobrar Venta Rápida de Mostrador</span>
              </div>
              <button
                onClick={() => {
                  setIsPayModalOpen(false);
                  setCustomTotalUsd("");
                }}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto flex-1 min-h-0">
              {/* Total Banner Modificable */}
              <div className="bg-[#0e1017] p-3.5 rounded-xl border border-amber-500/40 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <DollarSign className="w-4 h-4 text-amber-400" />
                      TOTAL A COBRAR EN ESTA OPERACIÓN:
                    </span>
                    {isTotalCustomized && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                        {effectiveTotalUsd > cartTotalUsd ? "Monto con Abono / Ajuste" : "Monto Modificado"}
                      </span>
                    )}
                  </div>
                  {isTotalCustomized && (
                    <button
                      type="button"
                      onClick={() => setCustomTotalUsd(cartTotalUsd)}
                      className="text-[11px] text-amber-400 hover:text-amber-300 underline font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restablecer (${cartTotalUsd.toFixed(2)})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-[#14161f] p-3 rounded-xl border border-slate-800">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] text-slate-300 font-semibold">
                        Monto a Cobrar ($ USD):
                      </label>
                      <span className="text-[10px] text-slate-400">(Modificable)</span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base font-black text-amber-400 font-mono">
                        $
                      </span>
                      <input
                        type="number"
                        step="any"
                        value={customTotalUsd}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomTotalUsd(val === "" ? "" : parseFloat(val));
                        }}
                        placeholder={cartTotalUsd.toFixed(2)}
                        className="w-full bg-[#0a0c10] border border-amber-500/60 rounded-xl pl-8 pr-3 py-2 text-lg font-black text-white font-mono focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] text-slate-400 font-medium">TOTAL EN BOLÍVARES:</div>
                    <div className="text-xl font-black text-white font-mono">
                      Bs.{" "}
                      {effectiveTotalVes.toLocaleString("es-VE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      Tasa BCV: Bs. {bcvRate.toFixed(2)} / USD
                    </div>
                  </div>
                </div>

                {/* Subtotal vs Extra Abono Breakdown + Quick Abono Add Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-slate-800/80">
                  <div className="text-[11px] text-slate-300 font-mono">
                    <span>Subtotal Carrito: <strong>${cartTotalUsd.toFixed(2)}</strong></span>
                    {isTotalCustomized && (
                      <span className={`ml-2 font-bold ${effectiveTotalUsd >= cartTotalUsd ? "text-amber-400" : "text-blue-400"}`}>
                        {effectiveTotalUsd > cartTotalUsd
                          ? `(+ $${(effectiveTotalUsd - cartTotalUsd).toFixed(2)} abono a cuenta anterior)`
                          : `(- $${(cartTotalUsd - effectiveTotalUsd).toFixed(2)})`}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400 font-medium">Sumar abono:</span>
                    {[5, 10, 20, 50].map((extra) => (
                      <button
                        key={extra}
                        type="button"
                        onClick={() => {
                          const base =
                            typeof customTotalUsd === "number" && !isNaN(customTotalUsd) && customTotalUsd > 0
                              ? customTotalUsd
                              : cartTotalUsd;
                          setCustomTotalUsd(parseFloat((base + extra).toFixed(2)));
                        }}
                        className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[10px] font-bold font-mono border border-slate-700 cursor-pointer transition-colors"
                        title={`Sumar $${extra} de abono anterior`}
                      >
                        +${extra}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Payment Methods Grid */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300">
                  Forma de Cobro:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod("EFECTIVO_USD")}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      selectedPaymentMethod === "EFECTIVO_USD"
                        ? "bg-amber-500 text-slate-950 border-amber-400 font-extrabold shadow"
                        : "bg-[#14161f] text-slate-300 border-slate-800 hover:bg-slate-800"
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    <span>Efectivo ($)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod("PAGO_MOVIL")}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      selectedPaymentMethod === "PAGO_MOVIL"
                        ? "bg-amber-500 text-slate-950 border-amber-400 font-extrabold shadow"
                        : "bg-[#14161f] text-slate-300 border-slate-800 hover:bg-slate-800"
                    }`}
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Pago Móvil</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod("PUNTO_VENTA")}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      selectedPaymentMethod === "PUNTO_VENTA"
                        ? "bg-amber-500 text-slate-950 border-amber-400 font-extrabold shadow"
                        : "bg-[#14161f] text-slate-300 border-slate-800 hover:bg-slate-800"
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Punto / Tarjeta</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod("EFECTIVO_VES")}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      selectedPaymentMethod === "EFECTIVO_VES"
                        ? "bg-amber-500 text-slate-950 border-amber-400 font-extrabold shadow"
                        : "bg-[#14161f] text-slate-300 border-slate-800 hover:bg-slate-800"
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    <span>Efectivo (Bs.)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod("ZELLE")}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      selectedPaymentMethod === "ZELLE"
                        ? "bg-amber-500 text-slate-950 border-amber-400 font-extrabold shadow"
                        : "bg-[#14161f] text-slate-300 border-slate-800 hover:bg-slate-800"
                    }`}
                  >
                    <DollarSign className="w-4 h-4" />
                    <span>Zelle</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedPaymentMethod("FIADO")}
                    className={`p-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      selectedPaymentMethod === "FIADO"
                        ? "bg-rose-600 text-white border-rose-500 font-extrabold shadow"
                        : "bg-[#14161f] text-rose-300 border-rose-900/50 hover:bg-slate-800"
                    }`}
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Fiar (Anotar)</span>
                  </button>
                </div>
              </div>

              {/* Conditional Inputs */}
              {selectedPaymentMethod === "PUNTO_VENTA" && (
                posMode === "smartpos" ? (
                  <div className="bg-[#14161f] p-3 rounded-xl border border-blue-900/60 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <Wifi className="w-3.5 h-3.5 text-blue-400" />
                          SmartPOS WizarPOS / PAX Conectado
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowWizarPosConfigModal(true)}
                        className="text-[10px] text-blue-300 hover:text-blue-200 underline flex items-center gap-1"
                      >
                        <Settings className="w-3 h-3" />
                        IP: {wizarPosIp}
                      </button>
                    </div>

                    <div className="p-2.5 rounded-lg bg-blue-950/40 border border-blue-800/40 text-[11px] text-blue-200 space-y-1">
                      <div className="flex justify-between font-mono">
                        <span>Monto a cobrar en punto:</span>
                        <span className="font-bold text-white text-xs">
                          Bs. {effectiveTotalVes.toFixed(2)} (${effectiveTotalUsd.toFixed(2)} USD)
                        </span>
                      </div>
                      <p className="text-[10px] text-blue-300">
                        Al presionar <strong>Confirmar Cobro</strong>, el sistema enviará automáticamente la orden al terminal por Wi-Fi para que el cliente pase su tarjeta.
                      </p>
                    </div>

                    {/* Toggle between automated SmartPOS or manual punto */}
                    <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useSmartPosAuto}
                          onChange={(e) => setUseSmartPosAuto(e.target.checked)}
                          className="rounded border-slate-700 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Enviar cobro automático por Wi-Fi</span>
                      </label>
                    </div>

                    {!useSmartPosAuto && (
                      <input
                        type="text"
                        value={puntoManualRef}
                        onChange={(e) => setPuntoManualRef(e.target.value)}
                        placeholder="Número de referencia manual del punto..."
                        className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                      />
                    )}
                  </div>
                ) : (
                  <div className="bg-[#14161f] p-3 rounded-xl border border-amber-500/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-amber-400" />
                        <span className="text-xs font-bold text-white">
                          Punto de Venta Manual / Tarjeta Bancaria
                        </span>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/40">
                        Sin Datáfono Wi-Fi
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#0e1017] border border-slate-800 text-[11px] text-slate-300 space-y-1">
                      <div className="flex justify-between font-mono">
                        <span className="text-slate-400">Total a pasar en el punto:</span>
                        <span className="font-bold text-amber-400 text-xs">
                          Bs. {effectiveTotalVes.toFixed(2)} (${effectiveTotalUsd.toFixed(2)} USD)
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Procesa la tarjeta en el datáfono físico de tu banco. Al confirmar, se descontará el inventario inmediatamente.
                      </p>
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">
                        Número de Referencia / Lote (Opcional):
                      </label>
                      <input
                        type="text"
                        value={puntoManualRef}
                        onChange={(e) => setPuntoManualRef(e.target.value)}
                        placeholder="Ej: 004821 o 4 últimos dígitos..."
                        className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 font-mono focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )
              )}

              {selectedPaymentMethod === "EFECTIVO_USD" && (
                <div className="bg-[#14161f] p-3.5 rounded-xl border border-amber-500/40 space-y-3 shadow-inner">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Banknote className="w-4 h-4 text-amber-400" />
                      <span>Billetes $ en Dólares entregados por el cliente:</span>
                    </label>
                    <span className="text-[10px] text-amber-300 font-mono">
                      Tasa BCV: Bs. {bcvRate.toFixed(2)}
                    </span>
                  </div>

                  {/* Input for USD cash given */}
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base font-bold text-amber-400 font-mono">
                      $
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={cashGivenUsd}
                      onChange={(e) =>
                        setCashGivenUsd(
                          e.target.value === "" ? "" : parseFloat(e.target.value)
                        )
                      }
                      placeholder={`Ej: ${Math.ceil(effectiveTotalUsd)}`}
                      className="w-full bg-[#0e1017] border border-amber-500/50 rounded-xl pl-8 pr-3 py-2.5 text-base font-bold text-white font-mono focus:border-amber-400 focus:outline-none"
                      autoFocus
                    />
                  </div>

                  {/* Quick bill buttons ($1, $5, $10, $20, $50, $100, Exacto) */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setCashGivenUsd(effectiveTotalUsd)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                        cashGivenUsd === effectiveTotalUsd
                          ? "bg-[#E09F3E] text-[#222629] font-black shadow"
                          : "bg-slate-800 hover:bg-slate-700 text-slate-300"
                      }`}
                    >
                      Exacto (${effectiveTotalUsd.toFixed(2)})
                    </button>
                    {[1, 5, 10, 20, 50, 100].map((bill) => (
                      <button
                        key={bill}
                        type="button"
                        onClick={() => setCashGivenUsd(bill)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                          cashGivenUsd === bill
                            ? "bg-[#E09F3E] text-[#222629] font-black shadow"
                            : "bg-[#1d2028] text-amber-300 hover:bg-slate-700 border border-amber-500/20"
                        }`}
                      >
                        ${bill}
                      </button>
                    ))}
                  </div>

                  {/* Vuelto a devolver en Bs y en USD + Calculadora Rápida de Vuelto Mixto */}
                  {typeof cashGivenUsd === "number" && (
                    <>
                      {cashGivenUsd >= effectiveTotalUsd ? (
                        (() => {
                          const totalChangeUsd = Number(
                            (cashGivenUsd - effectiveTotalUsd).toFixed(2)
                          );
                          const totalChangeVes = Number(
                            (totalChangeUsd * bcvRate).toFixed(2)
                          );
                          const deliveredUsd =
                            typeof vueltoMixtoUsdDelivered === "number" &&
                            !isNaN(vueltoMixtoUsdDelivered)
                              ? Math.max(
                                  0,
                                  Math.min(totalChangeUsd, vueltoMixtoUsdDelivered)
                                )
                              : 0;
                          const remainingChangeUsd = Number(
                            Math.max(0, totalChangeUsd - deliveredUsd).toFixed(2)
                          );
                          const remainingChangeVes = Number(
                            (remainingChangeUsd * bcvRate).toFixed(2)
                          );
                          const quickChangeBills = [0, 1, 2, 5, 10, 20, 50].filter(
                            (b) => b <= Math.floor(totalChangeUsd)
                          );

                          return (
                            <div className="mt-3 p-3 bg-gradient-to-br from-emerald-950/60 to-emerald-900/30 border border-emerald-500/50 rounded-xl space-y-2.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-emerald-300 font-bold flex items-center gap-1">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                  VUELTO A ENTREGAR AL CLIENTE:
                                </span>
                                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px] border border-emerald-500/30">
                                  Tasa BCV: Bs. {bcvRate.toFixed(2)}
                                </span>
                              </div>

                              {/* Big Change in Dollars & Bolivares (Bs.) box */}
                              <div className="bg-[#0b1b13] p-3 rounded-lg border border-emerald-500/40 flex items-center justify-between">
                                <div>
                                  <div className="text-[10px] text-emerald-400 font-medium">
                                    VUELTO TOTAL EN DÓLARES ($):
                                  </div>
                                  <div className="text-lg font-black text-emerald-300 font-mono">
                                    ${totalChangeUsd.toFixed(2)} USD
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="text-[10px] text-slate-400 font-medium">
                                    EQUIVALENTE EXACTO EN BOLÍVARES:
                                  </div>
                                  <div className="text-xl font-black text-white font-mono tracking-tight">
                                    Bs.{" "}
                                    {totalChangeVes.toLocaleString("es-VE", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </div>
                                </div>
                              </div>

                              {/* Calculadora Rápida de Vuelto Mixto (USD + Bs. / Pago Móvil) */}
                              {totalChangeUsd > 0 && (
                                <div className="p-2.5 rounded-xl bg-black/25 border border-emerald-500/30 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-amber-300">
                                      🧮 Calculadora de Vuelto Mixto ($ + Bs. / Pago Móvil):
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      ¿Cuántos $ entregas en billete?
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {quickChangeBills.map((b) => (
                                      <button
                                        key={`chg-bill-${b}`}
                                        type="button"
                                        onClick={() => setVueltoMixtoUsdDelivered(b)}
                                        className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold transition-all cursor-pointer ${
                                          deliveredUsd === b
                                            ? "bg-[#E09F3E] text-[#222629] font-extrabold shadow"
                                            : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                                        }`}
                                      >
                                        {b === 0 ? "$0 (Todo en Bs.)" : `$${b} USD`}
                                      </button>
                                    ))}
                                    <div className="flex items-center gap-1 ml-auto">
                                      <span className="text-[10px] text-slate-400 font-mono">
                                        Otro $:
                                      </span>
                                      <input
                                        type="number"
                                        step="any"
                                        min="0"
                                        max={totalChangeUsd}
                                        value={vueltoMixtoUsdDelivered}
                                        onChange={(e) =>
                                          setVueltoMixtoUsdDelivered(
                                            e.target.value === ""
                                              ? ""
                                              : parseFloat(e.target.value)
                                          )
                                        }
                                        className="w-16 bg-[#0e1017] border border-slate-700 rounded-lg px-2 py-0.5 text-xs font-mono font-bold text-white text-right focus:border-amber-400 focus:outline-none"
                                      />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-2 gap-2 pt-1">
                                    <div className="p-2 rounded-lg bg-[#0e131f] border border-amber-500/30">
                                      <div className="text-[9.5px] text-amber-300 font-semibold">
                                        1. Entregar en Efectivo ($):
                                      </div>
                                      <div className="text-sm font-black font-mono text-white">
                                        ${deliveredUsd.toFixed(2)} USD
                                      </div>
                                    </div>
                                    <div className="p-2 rounded-lg bg-[#0b1b13] border border-emerald-500/40">
                                      <div className="text-[9.5px] text-emerald-300 font-semibold">
                                        2. Completar en Bs. / Pago Móvil:
                                      </div>
                                      <div className="text-sm font-black font-mono text-emerald-300">
                                        Bs.{" "}
                                        {remainingChangeVes.toLocaleString("es-VE", {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        })}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )}

                              {/* Clear breakdown legend */}
                              <div className="text-[10px] text-emerald-200/90 font-mono pt-0.5">
                                Desglose: Entregó ${cashGivenUsd.toFixed(2)} - Total $
                                {effectiveTotalUsd.toFixed(2)} = $
                                {totalChangeUsd.toFixed(2)} USD × Bs.{" "}
                                {bcvRate.toFixed(2)}
                              </div>
                            </div>
                          );
                        })()
                      ) : cashGivenUsd > 0 ? (
                        <div className="p-3 bg-gradient-to-br from-amber-950/60 to-blue-950/40 border border-amber-500/50 rounded-xl space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                            <span>⚡ PAGO MIXTO AUTOMÁTICO ($ + Bs.):</span>
                            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/30">
                              Recibe ${cashGivenUsd.toFixed(2)} USD
                            </span>
                          </div>
                          <div className="bg-[#0e131f] p-2.5 rounded-lg border border-blue-500/40 flex items-center justify-between">
                            <div>
                              <span className="text-[10px] text-blue-300 block font-medium">
                                COBRAR DIFERENCIA RESTANTE EN BOLÍVARES:
                              </span>
                              <span className="text-lg font-black text-white font-mono">
                                Bs.{" "}
                                {((effectiveTotalUsd - cashGivenUsd) * bcvRate).toLocaleString(
                                  "es-VE",
                                  { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                                )}
                              </span>
                            </div>
                            <div className="text-right font-mono text-xs text-amber-300 font-bold">
                              Restan ${(effectiveTotalUsd - cashGivenUsd).toFixed(2)} USD
                            </div>
                          </div>
                          <p className="text-[10px] text-slate-300">
                            Al confirmar, se registrará como <strong>Pago Mixto ($ + Bs.)</strong> en el Libro de Ventas.
                          </p>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              )}

              {selectedPaymentMethod === "EFECTIVO_VES" && (
                <div className="bg-[#14161f] p-3.5 rounded-xl border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Banknote className="w-4 h-4 text-blue-400" />
                      <span>Billetes en Bolívares (Bs.) entregados por el cliente:</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setCashGivenVes(effectiveTotalVes)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-blue-300 font-semibold"
                    >
                      Exacto (Bs. {effectiveTotalVes.toFixed(2)})
                    </button>
                  </div>

                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-blue-400 font-mono">
                      Bs.
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={cashGivenVes}
                      onChange={(e) =>
                        setCashGivenVes(
                          e.target.value === "" ? "" : parseFloat(e.target.value)
                        )
                      }
                      placeholder={`Ej: ${Math.ceil(effectiveTotalVes)}`}
                      className="w-full bg-[#0e1017] border border-slate-700 rounded-xl pl-10 pr-3 py-2 text-sm font-bold text-white font-mono focus:border-blue-500 focus:outline-none"
                      autoFocus
                    />
                  </div>

                  {/* Vuelto en Bs */}
                  {typeof cashGivenVes === "number" && (
                    <>
                      {cashGivenVes >= effectiveTotalVes ? (
                        <div className="p-3 bg-emerald-950/40 border border-emerald-500/40 rounded-xl flex items-center justify-between">
                          <div>
                            <div className="text-[10px] text-emerald-400 font-bold">
                              VUELTO A ENTREGAR EN BS:
                            </div>
                            <div className="text-lg font-black text-white font-mono">
                              Bs.{" "}
                              {(cashGivenVes - effectiveTotalVes).toLocaleString("es-VE", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                          </div>
                          <div className="text-right text-xs font-mono text-emerald-300">
                            ≈ ${((cashGivenVes - effectiveTotalVes) / bcvRate).toFixed(2)} USD
                          </div>
                        </div>
                      ) : (
                        <div className="p-2 bg-rose-950/40 border border-rose-500/40 rounded-xl text-rose-300 text-xs">
                          Faltan Bs. {(effectiveTotalVes - cashGivenVes).toFixed(2)} para completar el total.
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {selectedPaymentMethod === "PAGO_MOVIL" && (
                <div className="bg-[#14161f] p-3 rounded-xl border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-amber-300">📲 Datos: 0414-1234567 • V-18.765.432 • Mercantil</span>
                    <span className="font-mono font-bold text-white">
                      Bs. {effectiveTotalVes.toFixed(2)} (${effectiveTotalUsd.toFixed(2)})
                    </span>
                  </div>
                  <input
                    type="text"
                    value={pagoMovilRef}
                    onChange={(e) => setPagoMovilRef(e.target.value)}
                    placeholder="Últimos 4 o 6 dígitos de referencia (opcional)..."
                    className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
              )}

              {selectedPaymentMethod === "ZELLE" && (
                <div className="bg-[#14161f] p-3 rounded-xl border border-purple-900/60 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-purple-300 font-semibold">📧 Zelle: pagos@bodegafeliz.com</span>
                    <span className="font-mono font-bold text-white">
                      ${effectiveTotalUsd.toFixed(2)} USD
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Confirme la recepción en la aplicación de su banco antes de entregar los productos.
                  </p>
                </div>
              )}

              {selectedPaymentMethod === "FIADO" && (
                <div className="bg-[#14161f] p-3.5 rounded-xl border border-rose-900/60 space-y-3">
                  {!isInlineCreatingFiado ? (
                    <>
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-rose-300 font-bold flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-rose-400" />
                          <span>Seleccionar vecino a quien se le anota:</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsInlineCreatingFiado(true)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/40 border border-rose-500/40 text-rose-300 hover:text-white text-[11px] font-bold flex items-center gap-1 transition-all shadow-sm cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5 text-amber-400" />
                          <span>+ Nuevo Vecino</span>
                        </button>
                      </div>

                      <select
                        value={selectedFiadoClienteId}
                        onChange={(e) => setSelectedFiadoClienteId(e.target.value)}
                        className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
                      >
                        <option value="">-- Elige un vecino de la libreta --</option>
                        {fiadosList.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.nombre} (Debe: ${f.saldo_deuda_usd.toFixed(2)}) {f.direccion ? `• ${f.direccion}` : ""}
                          </option>
                        ))}
                      </select>

                      {/* Selected Neighbor Status Quick Info */}
                      {selectedFiadoClienteId && (() => {
                        const sel = fiadosList.find((f) => f.id === selectedFiadoClienteId);
                        if (!sel) return null;
                        const nuevoSaldo = sel.saldo_deuda_usd + effectiveTotalUsd;
                        return (
                          <div className="p-2.5 rounded-xl border text-xs bg-[#0e1017] border-slate-800 text-slate-300">
                            <div className="flex justify-between font-mono text-[11px]">
                              <span>Deuda actual: <strong className="text-white">${sel.saldo_deuda_usd.toFixed(2)}</strong></span>
                              <span>+ Esta operación: <strong className="text-amber-400">${effectiveTotalUsd.toFixed(2)}</strong></span>
                            </div>
                            <div className="flex justify-between items-center mt-1 pt-1 border-t border-slate-800/80 font-mono text-[11px]">
                              <span>Nuevo saldo total:</span>
                              <span className="font-bold text-rose-400 text-xs">
                                ${nuevoSaldo.toFixed(2)} USD (≈ Bs. {(nuevoSaldo * bcvRate).toFixed(2)})
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Link to create new neighbor if not found */}
                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-800/80">
                        <span className="text-slate-400">¿No aparece en la libreta?</span>
                        <button
                          type="button"
                          onClick={() => setIsInlineCreatingFiado(true)}
                          className="text-amber-400 hover:text-amber-300 font-bold underline flex items-center gap-1 cursor-pointer"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Crear nuevo vecino directamente aquí</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    /* Inline Creation Form */
                    <div className="space-y-3 animate-in fade-in duration-200">
                      <div className="flex items-center justify-between border-b border-rose-900/60 pb-2">
                        <div className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                          <UserPlus className="w-4 h-4 text-amber-400" />
                          <span>Registrar Nuevo Vecino en la Libreta</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsInlineCreatingFiado(false)}
                          className="text-[11px] text-slate-400 hover:text-slate-200 font-semibold cursor-pointer"
                        >
                          ✕ Volver a la lista
                        </button>
                      </div>

                      <div className="space-y-2.5">
                        <div>
                          <label className="text-[11px] font-bold text-slate-200 block mb-1">
                            Nombre del Vecino / Familia <span className="text-rose-400">*</span>:
                          </label>
                          <input
                            type="text"
                            value={inlineFiadoNombre}
                            onChange={(e) => setInlineFiadoNombre(e.target.value)}
                            placeholder="Ej: Doña Carmen (Casa #12), Don Pedro..."
                            className="w-full bg-[#0e1017] border border-amber-500/70 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleQuickCreateFiadoInCheckout();
                              }
                            }}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] text-slate-400 block mb-0.5">
                              Teléfono / WhatsApp (opcional):
                            </label>
                            <input
                              type="text"
                              value={inlineFiadoTelefono}
                              onChange={(e) => setInlineFiadoTelefono(e.target.value)}
                              placeholder="Ej: 0412-1234567"
                              className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] text-slate-400 block mb-0.5">
                              Dirección o Referencia:
                            </label>
                            <input
                              type="text"
                              value={inlineFiadoDireccion}
                              onChange={(e) => setInlineFiadoDireccion(e.target.value)}
                              placeholder="Ej: Calle 3, frente al parque"
                              className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setIsInlineCreatingFiado(false)}
                          className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickCreateFiadoInCheckout()}
                          className="flex-2 py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-extrabold shadow flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-950" />
                          <span>Guardar y Seleccionar para Fiar</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="bg-[#181b24] px-4 py-3 border-t border-slate-800 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsPayModalOpen(false);
                  setCustomTotalUsd("");
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmSale}
                className="px-6 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-black shadow-lg"
              >
                ✓ CONFIRMAR COBRO
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL TICKET NO FISCAL / NOTA DE ENTREGA */}
      {/* ========================================================= */}
      {completedSaleTicket && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#12141a] border border-slate-700 rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden flex flex-col max-h-[90vh] my-auto">
            <div className="bg-[#181b24] px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-white font-bold text-xs">
                <Receipt className="w-4 h-4 text-amber-400" />
                <span>Ticket No Fiscal • {completedSaleTicket.id}</span>
              </div>
              <button
                onClick={() => setCompletedSaleTicket(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 min-h-0">
              {/* Thermal paper simulation */}
              <div className="bg-white text-black p-4 rounded-xl shadow font-mono text-[10px] space-y-1 leading-tight">
                <div className="text-center font-bold text-xs uppercase">
                  {getStoredNegocioConfig().nombreComercial || "BODEGA & VÍVERES"}
                </div>
                <div className="text-center text-[9px] text-gray-700 font-semibold">
                  RIF: {getStoredNegocioConfig().rif} • {getStoredNegocioConfig().telefono}
                </div>
                <div className="text-center text-[8.5px] text-gray-500">
                  {getStoredNegocioConfig().direccion}
                </div>
                <div className="text-center text-[9px] text-gray-600">
                  Comprobante Interno / Nota de Entrega
                </div>
                <div className="text-center text-[9px] border-b pb-1">
                  Fecha: {completedSaleTicket.fecha}
                </div>

                <div className="pt-1">
                  <div>CLIENTE: {completedSaleTicket.clienteNombre}</div>
                  <div>PAGO: {completedSaleTicket.metodo}</div>
                  {completedSaleTicket.ref && (
                    <div>REF: {completedSaleTicket.ref}</div>
                  )}
                  {completedSaleTicket.posMetadata && (
                    <div className="bg-gray-100 p-1 rounded mt-1 text-[8px] text-gray-800 space-y-0.5 border border-gray-300">
                      <div className="font-bold">*** TRANSACCIÓN SMARTPOS APROBADA ***</div>
                      <div>BANCO: {completedSaleTicket.posMetadata.banco || "BANCARIO"}</div>
                      <div>TARJETA: {completedSaleTicket.posMetadata.tarjetaTipo} (**** {completedSaleTicket.posMetadata.ultimos4})</div>
                      <div>APROBACIÓN: {completedSaleTicket.posMetadata.aprobacion}</div>
                      <div>LOTE: {completedSaleTicket.posMetadata.lote} • TERM: {completedSaleTicket.posMetadata.terminal}</div>
                    </div>
                  )}
                </div>

                <div className="border-t border-b py-1 my-1 space-y-0.5">
                  <div className="flex justify-between font-bold text-[9px]">
                    <span>CANT / ART</span>
                    <span>TOTAL ($)</span>
                  </div>
                  {completedSaleTicket.items.map((it, idx) => {
                    const isBulk = isBulkUnit(it.producto.unidad_medida) || isProductSoldByWeight(it.producto);
                    const qtyLabel = isBulk
                      ? formatQuantity(it.cantidad, it.producto.unidad_medida, {
                          includeUnit: true,
                          forceDecimalsForBulk: true,
                        })
                      : `${formatQuantity(it.cantidad, it.producto.unidad_medida)}x`;
                    return (
                      <div key={idx} className="flex justify-between gap-1">
                        <span className="truncate pr-1 tabular-nums">
                          {qtyLabel} {it.producto.nombre}
                        </span>
                        <span className="shrink-0 tabular-nums">${it.subtotal.toFixed(2)}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-0.5 pt-1 text-right font-bold text-xs">
                  {completedSaleTicket.montoAjustado && typeof completedSaleTicket.subtotalProductosUsd === "number" && (
                    <>
                      <div className="flex justify-between text-gray-700 text-[10px] font-normal">
                        <span>SUBTOTAL PRODUCTOS:</span>
                        <span>${completedSaleTicket.subtotalProductosUsd.toFixed(2)}</span>
                      </div>
                      {completedSaleTicket.totalUsd > completedSaleTicket.subtotalProductosUsd && (
                        <div className="flex justify-between text-amber-800 text-[10px] font-medium">
                          <span>+ ABONO / PAGO ADICIONAL:</span>
                          <span>+${(completedSaleTicket.totalUsd - completedSaleTicket.subtotalProductosUsd).toFixed(2)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between">
                    <span>TOTAL USD:</span>
                    <span>${completedSaleTicket.totalUsd.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-gray-700 text-[10px] font-normal">
                    <span>TOTAL BS:</span>
                    <span>Bs. {completedSaleTicket.totalVes.toFixed(2)}</span>
                  </div>
                  <div className="text-[8px] text-gray-500 font-normal">
                    Tasa BCV: Bs. {bcvRate.toFixed(2)}
                  </div>
                </div>

                {completedSaleTicket.vueltoUsd && (
                  <div className="border-t pt-1 flex justify-between text-emerald-800 text-[9px]">
                    <span>VUELTO:</span>
                    <span>
                      ${completedSaleTicket.vueltoUsd.toFixed(2)} (Bs.{" "}
                      {completedSaleTicket.vueltoVes?.toFixed(2)})
                    </span>
                  </div>
                )}

                <div className="text-center text-[8.5px] italic text-gray-600 pt-2 border-t mt-2">
                  "{getStoredNegocioConfig().pieTicket || "¡GRACIAS POR SU COMPRA! • VUELVA PRONTO"}"
                </div>
              </div>
            </div>

            <div className="bg-[#181b24] px-4 py-3 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCompletedSaleTicket(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cerrar
              </button>
              <div className="flex items-center gap-1.5">
                <div className="flex items-center bg-slate-900 border border-slate-700 rounded-lg p-0.5 text-[10px] font-mono">
                  <button
                    type="button"
                    onClick={() => handleSelectThermalWidth("58mm")}
                    className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                      thermalPaperWidth === "58mm"
                        ? "bg-amber-500 text-slate-950 font-extrabold"
                        : "text-slate-400 hover:text-white"
                    }`}
                    title="Formato Rollo Térmico 58mm"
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
                    title="Formato Rollo Térmico 80mm"
                  >
                    80mm
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const ticketData: ThermalTicketData = {
                      id: completedSaleTicket.id,
                      fecha: completedSaleTicket.fecha,
                      clienteNombre: completedSaleTicket.clienteNombre || "Cliente de Mostrador",
                      metodoPago: completedSaleTicket.metodo,
                      referencia: completedSaleTicket.ref,
                      cajero: currentUser?.nombre_completo || "Mostrador",
                      tasaBcv: bcvRate,
                      items: completedSaleTicket.items.map((it) => ({
                        nombre: it.producto.nombre,
                        cantidad: roundQuantity(it.cantidad),
                        precioUnitarioUsd: it.precio_unitario,
                        subtotalUsd: it.subtotal,
                        alicuotaIva: it.alicuota_iva,
                        unidadMedida: it.producto.unidad_medida,
                      })),
                      subtotalProductosUsd: completedSaleTicket.subtotalProductosUsd,
                      totalUsd: completedSaleTicket.totalUsd,
                      totalVes: completedSaleTicket.totalVes,
                      vueltoUsd: completedSaleTicket.vueltoUsd,
                      vueltoVes: completedSaleTicket.vueltoVes,
                      posMetadata: completedSaleTicket.posMetadata,
                      esFiscal: false,
                    };
                    printThermalTicket(ticketData, thermalPaperWidth);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1 shadow cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir ({thermalPaperWidth})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL ANULAR / DEVOLVER VENTA RÁPIDA EN BODEGA (CON PIN)  */}
      {/* ========================================================= */}
      {saleToVoidInBodega && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn overflow-y-auto">
          <div className="bg-[#12141a] border border-rose-500/50 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl p-5 space-y-4 my-auto max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5 text-rose-400">
                <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/40 shrink-0">
                  <RotateCcw className="w-5 h-5 text-rose-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Anular / Devolver Venta
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Ticket N° {saleToVoidInBodega.numero_factura} • ${(saleToVoidInBodega.total_usd || 0).toFixed(2)} USD
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSaleToVoidInBodega(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmVoidSaleInBodega} className="space-y-3 text-xs overflow-y-auto">
              <div className="bg-[#161822] border border-slate-800 rounded-xl p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400">Cliente:</span>
                  <strong className="text-white">{saleToVoidInBodega.cliente_nombre}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Método de Pago:</span>
                  <strong className="text-white">{saleToVoidInBodega.metodo_pago}</strong>
                </div>
                <div className="border-t border-slate-800 pt-1.5 mt-1">
                  <div className="text-[10px] font-bold text-[#248F78] uppercase mb-1">
                    Artículos que regresan automáticamente al Stock:
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-0.5 font-mono text-[11px]">
                    {(saleToVoidInBodega.items || []).map((it, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>• {it.nombre}</span>
                        <span className="font-bold text-[#248F78]">+{it.cantidad}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Motivo de la Devolución / Anulación:
                </label>
                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  {[
                    "Devolución de mercancía en mostrador",
                    "Error en método de pago",
                    "Error al marcar cantidad",
                    "Cambio de producto por el cliente",
                  ].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setVoidReasonBodega(m)}
                      className={`p-1.5 rounded-lg border text-[10px] text-left font-medium transition-colors cursor-pointer ${
                        voidReasonBodega === m
                          ? "bg-rose-950/80 border-rose-500 text-rose-200"
                          : "bg-[#161822] border-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={voidReasonBodega}
                  onChange={(e) => setVoidReasonBodega(e.target.value)}
                  className="w-full bg-[#161822] border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-rose-500"
                />
              </div>

              {!canAuthorizeVoidDirect && (
                <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/40 space-y-1.5">
                  <label className="block text-amber-300 font-semibold flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>PIN de Administrador / Dueño:</span>
                  </label>
                  <input
                    type="password"
                    value={voidAdminPinBodega}
                    onChange={(e) => {
                      setVoidAdminPinBodega(e.target.value);
                      setVoidErrorBodega("");
                    }}
                    placeholder="Ingresa el PIN de Administrador..."
                    className="w-full bg-[#0e1017] border border-amber-500/50 rounded-xl px-3 py-2 text-white font-mono text-center tracking-widest focus:outline-none"
                  />
                </div>
              )}

              {voidErrorBodega && (
                <div className="p-2 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-300 text-[11px]">
                  {voidErrorBodega}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setSaleToVoidInBodega(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Confirmar Devolución y Reintegrar Stock</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL REGISTRAR ABONO / PAGO A FIADO */}
      {/* ========================================================= */}
      {isAbonoModalOpen && selectedFiadoDetail && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#12141a] border border-emerald-500/40 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh] my-auto">
            <div className="bg-[#181b24] px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <DollarSign className="w-4 h-4 text-emerald-400" />
                <span>Registrar Abono • {selectedFiadoDetail.nombre}</span>
              </div>
              <button
                onClick={() => setIsAbonoModalOpen(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRegisterAbono();
              }}
              className="flex flex-col flex-1 min-h-0"
            >
              <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
                <div className="bg-[#0e1017] p-3 rounded-xl border border-slate-800 flex justify-between items-center">
                  <div>
                    <div className="text-[11px] text-slate-400">Saldo Pendiente:</div>
                    <div className="text-base font-bold text-rose-400 font-mono">
                      ${selectedFiadoDetail.saldo_deuda_usd.toFixed(2)} USD
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs text-slate-300">
                    Bs. {(selectedFiadoDetail.saldo_deuda_usd * bcvRate).toFixed(2)}
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-300 font-bold block mb-1">
                    Monto a Abonar (en USD $):
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={abonoMontoUsd}
                    onChange={(e) =>
                      setAbonoMontoUsd(
                        e.target.value === "" ? "" : parseFloat(e.target.value)
                      )
                    }
                    placeholder={`Ej: ${selectedFiadoDetail.saldo_deuda_usd}`}
                    className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-mono focus:border-emerald-500 focus:outline-none"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-300 font-bold block mb-1">
                    Método de Pago:
                  </label>
                  <select
                    value={abonoMetodo}
                    onChange={(e) => setAbonoMetodo(e.target.value)}
                    className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="Pago Móvil">Pago Móvil</option>
                    <option value="Efectivo USD ($)">Efectivo Dólares ($)</option>
                    <option value="Efectivo Bs.">Efectivo Bolívares</option>
                    <option value="Punto de Venta">Punto de Venta</option>
                    <option value="Zelle">Zelle</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-300 font-bold block mb-1">
                    Nota / Concepto:
                  </label>
                  <input
                    type="text"
                    value={abonoConcepto}
                    onChange={(e) => setAbonoConcepto(e.target.value)}
                    className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>

              <div className="bg-[#181b24] px-4 py-3 border-t border-slate-800 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAbonoModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer"
                >
                  ✓ Guardar Abono
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL NUEVO VECINO FIADO */}
      {/* ========================================================= */}
      {isNewFiadoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#12141a] border border-white/80 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh] my-auto">
            <div className="bg-white/50 px-4 py-3 border-b border-white/75 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-[#222629] font-bold text-sm">
                <UserPlus className="w-4 h-4 text-[#9A6310]" />
                <span>Agregar Vecino a la Libreta de Fiados</span>
              </div>
              <button
                type="button"
                onClick={() => setIsNewFiadoModalOpen(false)}
                className="text-[#5C646D] hover:text-[#222629] p-1 rounded-lg hover:bg-white/70 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddNewFiado} className="flex flex-col flex-1 min-h-0">
              <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
                <div>
                  <label className="text-xs text-[#222629] font-bold block mb-1">
                    Nombre del Vecino / Familia:
                  </label>
                  <input
                    type="text"
                    required
                    value={newFiadoNombre}
                    onChange={(e) => setNewFiadoNombre(e.target.value)}
                    placeholder="Ej: Doña Rosa (Casa #5)"
                    className="w-full bg-white/75 border border-white/85 rounded-xl px-3 py-2 text-xs text-[#222629] placeholder-[#5C646D] focus:border-[#E09F3E] focus:outline-none"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="text-xs text-[#222629] font-bold block mb-1">
                    Teléfono / WhatsApp:
                  </label>
                  <input
                    type="text"
                    value={newFiadoTelefono}
                    onChange={(e) => setNewFiadoTelefono(e.target.value)}
                    placeholder="Ej: 0414-9876543"
                    className="w-full bg-white/75 border border-white/85 rounded-xl px-3 py-2 text-xs text-[#222629] placeholder-[#5C646D] focus:border-[#E09F3E] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs text-[#222629] font-bold block mb-1">
                    Dirección o Referencia:
                  </label>
                  <input
                    type="text"
                    value={newFiadoDireccion}
                    onChange={(e) => setNewFiadoDireccion(e.target.value)}
                    placeholder="Ej: Vereda 3, Casa #14"
                    className="w-full bg-white/75 border border-white/85 rounded-xl px-3 py-2 text-xs text-[#222629] placeholder-[#5C646D] focus:border-[#E09F3E] focus:outline-none"
                  />
                </div>

                {/* Campo para colocar el monto de deuda directamente */}
                <div className="bg-[#E09F3E]/12 p-3 rounded-xl border border-[#E09F3E]/40 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-[#9A6310] font-bold flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-[#9A6310]" />
                      <span>Monto de Deuda Inicial ($ USD):</span>
                    </label>
                    <span className="text-[10px] text-[#5C646D] font-mono">
                      (Opcional)
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none text-sm font-bold text-[#222629] font-mono">
                      $
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={newFiadoDeudaInicial}
                      onChange={(e) =>
                        setNewFiadoDeudaInicial(
                          e.target.value === "" ? "" : Math.max(0, parseFloat(e.target.value))
                        )
                      }
                      placeholder="0.00 (Ej: 15.00)"
                      className="w-full bg-white/80 border border-[#E09F3E]/55 rounded-xl pl-7 pr-3 py-2 text-sm text-[#222629] placeholder-[#5C646D] font-mono font-bold focus:border-[#E09F3E] focus:outline-none"
                    />
                  </div>
                  {typeof newFiadoDeudaInicial === "number" && newFiadoDeudaInicial > 0 && (
                    <div className="text-[11px] text-black font-medium font-mono flex items-center justify-between pt-0.5">
                      <span>Equivalente en Bolívares:</span>
                      <span className="font-bold text-black">
                        ≈ Bs. {(newFiadoDeudaInicial * bcvRate).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Tasa: Bs. {bcvRate.toFixed(2)})
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white/50 px-4 py-3 border-t border-white/75 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setIsNewFiadoModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/75 hover:bg-white text-[#222629] border border-white/80 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#E09F3E] hover:bg-[#CC8B2A] text-[#222629] text-xs font-extrabold shadow-sm cursor-pointer transition-colors"
                >
                  + Guardar Vecino
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL VER HISTORIAL DE VECINO */}
      {/* ========================================================= */}
      {selectedFiadoDetail && !isAbonoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#12141a] border border-slate-700 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[88vh] my-auto">
            <div className="bg-[#181b24] px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <BookOpen className="w-4 h-4 text-amber-400" />
                <span>Libreta de Cuenta • {selectedFiadoDetail.nombre}</span>
              </div>
              <button
                onClick={() => {
                  setSelectedFiadoDetail(null);
                  setIsAbonoJustCompleted(false);
                }}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1 min-h-0">
              {isAbonoJustCompleted && (
                <div className="bg-emerald-950/60 border border-emerald-500/50 rounded-xl p-3 flex items-center gap-2.5 text-emerald-200 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <span className="font-bold text-emerald-300">¡Abono registrado con éxito!</span>
                    <p className="text-[11px] text-emerald-400/90 mt-0.5">
                      El saldo pendiente y el historial de {selectedFiadoDetail.nombre} se han actualizado.
                    </p>
                  </div>
                </div>
              )}

              <div className="bg-[#0e1017] p-3.5 rounded-xl border border-slate-800 flex justify-between items-center">
                <div>
                  <div className="text-xs text-slate-400 font-medium">Deuda Acumulada:</div>
                  <div className="text-lg font-bold text-amber-400 font-mono">
                    ${selectedFiadoDetail.saldo_deuda_usd.toFixed(2)} USD
                  </div>
                </div>
                <div className="text-right font-mono text-xs text-slate-300">
                  ≈ Bs. {(selectedFiadoDetail.saldo_deuda_usd * bcvRate).toFixed(2)}
                </div>
              </div>

              <h4 className="text-xs font-bold text-slate-300 pt-1">
                Historial de Movimientos:
              </h4>

              <div className="space-y-2">
                {selectedFiadoDetail.historial.length === 0 ? (
                  <div className="text-center py-6 text-slate-500 text-xs">
                    No hay movimientos registrados para este vecino.
                  </div>
                ) : (
                  selectedFiadoDetail.historial.map((mov) => (
                    <div
                      key={mov.id}
                      className="p-3 bg-[#14161f] rounded-xl border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold font-mono ${
                              mov.tipo === "CARGO_VENTA"
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-emerald-500/20 text-emerald-300"
                            }`}
                          >
                            {mov.tipo === "CARGO_VENTA" ? "COMPRA FIADA" : "ABONO PAGO"}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {mov.fecha}
                          </span>
                        </div>
                        <div className="text-xs text-slate-200 mt-1">
                          {mov.concepto}
                        </div>
                      </div>

                      <div className="text-right font-mono">
                        <div
                          className={`text-xs font-bold ${
                            mov.tipo === "CARGO_VENTA"
                              ? "text-rose-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {mov.tipo === "CARGO_VENTA" ? "+" : "-"}${mov.monto_usd.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Bs. {mov.monto_ves.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#181b24] px-4 py-3 border-t border-slate-800 flex items-center justify-between">
              {isAbonoJustCompleted ? (
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    Presiona <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-amber-300 font-mono text-[10px] shadow-sm">Enter</kbd> o clic en Listo para cerrar
                  </span>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => {
                      setSelectedFiadoDetail(null);
                      setIsAbonoJustCompleted(false);
                    }}
                    className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-lg shadow-emerald-950/40 flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span>Listo</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFiadoDetail(null);
                        setIsAbonoJustCompleted(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700 cursor-pointer"
                    >
                      Cerrar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFiado(selectedFiadoDetail.id, selectedFiadoDetail.nombre)}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border border-slate-800 hover:border-rose-500/30 transition-colors cursor-pointer"
                      title={`Eliminar a "${selectedFiadoDetail.nombre}" de la libreta`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAbonoModalOpen(true);
                        setIsAbonoJustCompleted(false);
                      }}
                      disabled={selectedFiadoDetail.saldo_deuda_usd <= 0}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 text-white text-xs font-bold shadow cursor-pointer transition-colors"
                    >
                      💵 Registrar Abono
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL DAR AVANCE DE EFECTIVO (COBRO POR PUNTO + % GANANCIA) */}
      {/* ========================================================= */}
      {isAvanceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
          <div className="bg-[#12141a] border border-emerald-500/40 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh] my-auto">
            {/* Header */}
            <div className="bg-[#181b24] px-5 py-3.5 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400">
                  <Banknote className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span>Dar Avance de Efectivo</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      +{avancePorcentaje}% Comisión
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Entrega efectivo de caja y cobra el monto + porcentaje por Punto de Venta
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAvanceModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              {/* 1. Configuración del Porcentaje de Ganancia */}
              <div className="bg-[#14161f] border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <span>Porcentaje de Ganancia / Comisión (%):</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Se guarda automáticamente
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-28">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100"
                      value={avancePorcentaje}
                      onChange={(e) =>
                        handleUpdateAvancePorcentaje(
                          e.target.value === "" ? 0 : parseFloat(e.target.value)
                        )
                      }
                      className="w-full bg-[#0e1017] border border-emerald-500/50 rounded-xl pl-3 pr-7 py-2 text-sm font-extrabold text-emerald-400 font-mono focus:border-emerald-400 focus:outline-none"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 font-mono">
                      %
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 flex-1">
                    {[5, 8, 10, 12, 15, 20].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleUpdateAvancePorcentaje(pct)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                          avancePorcentaje === pct
                            ? "bg-emerald-500 text-slate-950 font-black shadow"
                            : "bg-[#0e1017] text-slate-300 hover:text-white border border-slate-800"
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 2. Monto de Efectivo a Entregar al Cliente */}
              <div className="bg-[#14161f] border border-slate-800 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-white">
                    Monto de Efectivo que Pide el Cliente:
                  </label>
                  <div className="flex items-center gap-1 bg-[#0e1017] p-1 rounded-lg border border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setAvanceMonedaInput("VES");
                        setAvanceMonedaEntregada("VES");
                        setAvanceMontoInput("");
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-bold transition-all cursor-pointer ${
                        avanceMonedaInput === "VES"
                          ? "bg-blue-600 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      En Bolívares (Bs.)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAvanceMonedaInput("USD");
                        setAvanceMonedaEntregada("USD");
                        setAvanceMontoInput("");
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-bold transition-all cursor-pointer ${
                        avanceMonedaInput === "USD"
                          ? "bg-amber-500 text-slate-950"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      En Dólares ($)
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-extrabold text-emerald-400 font-mono">
                    {avanceMonedaInput === "VES" ? "Bs." : "$"}
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={avanceMontoInput}
                    onChange={(e) =>
                      setAvanceMontoInput(
                        e.target.value === "" ? "" : parseFloat(e.target.value)
                      )
                    }
                    placeholder={
                      avanceMonedaInput === "VES"
                        ? "Ej: 500.00"
                        : "Ej: 10.00"
                    }
                    autoFocus
                    className="w-full bg-[#0e1017] border border-slate-700 rounded-xl pl-12 pr-4 py-2.5 text-lg font-black text-white font-mono focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                {/* Botones rápidos de monto */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-slate-400 mr-1">Rápido:</span>
                  {(avanceMonedaInput === "VES"
                    ? [100, 200, 500, 1000, 2000, 5000]
                    : [5, 10, 20, 50, 100]
                  ).map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAvanceMontoInput(amt)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                        avanceMontoInput === amt
                          ? "bg-emerald-500 text-slate-950 font-black"
                          : "bg-[#0e1017] text-slate-300 hover:bg-slate-800 border border-slate-800"
                      }`}
                    >
                      {avanceMonedaInput === "VES" ? `Bs. ${amt}` : `$${amt}`}
                    </button>
                  ))}
                </div>

                {/* Billetes físicos entregados de gaveta */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                  <span className="text-slate-400">Billetes que entregas de gaveta:</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAvanceMonedaEntregada("VES")}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        avanceMonedaEntregada === "VES"
                          ? "bg-blue-500/20 border-blue-500/50 text-blue-300"
                          : "bg-[#0e1017] border-slate-800 text-slate-400"
                      }`}
                    >
                      🇻🇪 Efectivo Bs.
                    </button>
                    <button
                      type="button"
                      onClick={() => setAvanceMonedaEntregada("USD")}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        avanceMonedaEntregada === "USD"
                          ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                          : "bg-[#0e1017] border-slate-800 text-slate-400"
                      }`}
                    >
                      💵 Efectivo $
                    </button>
                  </div>
                </div>
              </div>

              {/* 3. Resumen de Liquidación: Efectivo + Ganancia = Total a Pasar por Punto */}
              <div className="bg-gradient-to-br from-emerald-950/50 to-slate-900 border border-emerald-500/40 rounded-xl p-4 space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-300">Efectivo a entregar al cliente:</span>
                  <span className="font-mono font-bold text-white">
                    Bs. {avanceCalc.efectivoVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{" "}
                    <span className="text-slate-400">(${avanceCalc.efectivoUsd.toFixed(2)})</span>
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs">
                  <span className="text-emerald-300 font-semibold">
                    + Ganancia del local ({avancePorcentaje}%):
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    + Bs. {avanceCalc.gananciaVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{" "}
                    <span className="text-emerald-300/70">(+${avanceCalc.gananciaUsd.toFixed(2)})</span>
                  </span>
                </div>

                <div className="pt-2.5 border-t border-emerald-500/30 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-extrabold text-amber-300 uppercase tracking-wide flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-amber-400" />
                      <span>TOTAL A COBRAR EN PUNTO DE VENTA:</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Tasa BCV aplicada: Bs. {bcvRate.toFixed(2)}
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-xl font-black text-white">
                      Bs.{" "}
                      {avanceCalc.totalPuntoVes.toLocaleString("es-VE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="text-xs font-bold text-amber-400">
                      ≈ ${avanceCalc.totalPuntoUsd.toFixed(2)} USD
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Datos del Punto de Venta / SmartPOS */}
              <div className="bg-[#14161f] border border-slate-800 rounded-xl p-3.5 space-y-3">
                {posMode === "smartpos" && (
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <label className="flex items-center gap-2 text-xs font-bold text-blue-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={avanceUseSmartPos}
                        onChange={(e) => setAvanceUseSmartPos(e.target.checked)}
                        className="rounded border-slate-700 text-blue-600 focus:ring-blue-500"
                      />
                      <Wifi className="w-3.5 h-3.5 text-blue-400" />
                      <span>Enviar cobro automático al SmartPOS ({wizarPosIp})</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowWizarPosConfigModal(true)}
                      className="text-[10px] text-blue-400 hover:underline"
                    >
                      Configurar IP
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(!avanceUseSmartPos || posMode !== "smartpos") && (
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">
                        N° Referencia Punto de Venta (Opcional):
                      </label>
                      <input
                        type="text"
                        value={avanceRefPunto}
                        onChange={(e) => setAvanceRefPunto(e.target.value)}
                        placeholder="Ej: 004918..."
                        className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white font-mono focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                  )}
                  <div className={(!avanceUseSmartPos || posMode !== "smartpos") ? "" : "sm:col-span-2"}>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Cliente / Nota (Opcional):
                    </label>
                    <input
                      type="text"
                      value={avanceClienteNombre}
                      onChange={(e) => setAvanceClienteNombre(e.target.value)}
                      placeholder="Ej: Cliente Mostrador / C.I..."
                      className="w-full bg-[#0e1017] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="bg-[#181b24] px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsAvanceModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleConfirmAvanceClick}
                disabled={avanceCalc.efectivoVes <= 0}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-40 text-slate-950 text-xs font-black flex items-center gap-2 shadow-lg shadow-emerald-950/50 cursor-pointer transition-all"
              >
                <CreditCard className="w-4 h-4 text-slate-950" />
                <span>
                  {posMode === "smartpos" && avanceUseSmartPos
                    ? `Cobrar Bs. ${avanceCalc.totalPuntoVes.toFixed(2)} en SmartPOS`
                    : `Confirmar Cobro en Punto (Bs. ${avanceCalc.totalPuntoVes.toFixed(2)})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL SMARTPOS WIZARPOS / PAX / MEGASOFT / BANCAMIGA */}
      {/* ========================================================= */}
      <Suspense fallback={null}>
        {showWizarPosModal && (
          <WizarPosModal
            isOpen={showWizarPosModal}
            totalVes={isAvanceSmartPosPending ? avanceCalc.totalPuntoVes : effectiveTotalVes}
            totalUsd={isAvanceSmartPosPending ? avanceCalc.totalPuntoUsd : effectiveTotalUsd}
            facturaNumero={
              isAvanceSmartPosPending
                ? `AVA-${Math.floor(1000 + Math.random() * 9000)}`
                : `BOD-${Math.floor(1000 + Math.random() * 9000)}`
            }
            clienteNombre={
              isAvanceSmartPosPending
                ? avanceClienteNombre.trim() || "Cliente de Mostrador (Avance)"
                : "Cliente de Mostrador"
            }
            clienteRif="V-00000000-0"
            onSuccess={handleSmartPosSuccess}
            onCancel={() => {
              setShowWizarPosModal(false);
              setIsAvanceSmartPosPending(false);
            }}
          />
        )}

        {/* MODAL CONFIGURACIÓN SMARTPOS */}
        {showWizarPosConfigModal && (
          <WizarPosConfigModal
            isOpen={showWizarPosConfigModal}
            onClose={() => {
              setShowWizarPosConfigModal(false);
              try {
                const saved = localStorage.getItem("wizarpos_config");
                if (saved) setWizarPosIp(JSON.parse(saved).ip);
              } catch {}
            }}
            onSaved={(newCfg) => {
              setWizarPosIp(newCfg.ip);
              showToast(`✅ Configuración SmartPOS guardada (${newCfg.ip})`);
            }}
          />
        )}
      </Suspense>

      {/* ========================================================= */}
      {/* MODAL DETALLE / COMPROBANTE DE CIERRE DE CAJA */}
      {/* ========================================================= */}
      {selectedCierreDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn overflow-y-auto">
          <div className="bg-[#12141a] border border-slate-800 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh] my-auto">
            {/* Modal Header */}
            <div className="bg-[#181b24] px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-amber-400" />
                <span className="text-xs font-bold text-white uppercase tracking-wider">
                  Comprobante de Cierre de Caja
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCierreDetail(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Printable Thermal Receipt Container */}
            <div className="p-4 overflow-y-auto flex-1 min-h-0 bg-slate-900/60">
              <div className="bg-white text-slate-900 p-5 rounded-xl shadow font-mono text-[11px] leading-tight space-y-2 border border-slate-300">
                {/* Header */}
                <div className="text-center border-b border-dashed border-slate-400 pb-2">
                  <div className="font-black text-sm uppercase tracking-tight">
                    🏪 INVERSIONES BODEGA & VÍVERES C.A.
                  </div>
                  <div className="text-[10px] text-slate-600">RIF: J-40891234-5</div>
                  <div className="text-[10px] text-slate-600">SISTEMA INTEGRADO DE CAJA MULTIMONEDA</div>
                  <div className="font-bold text-xs mt-1 bg-slate-100 py-0.5 rounded border border-slate-300">
                    *** COMPROBANTE DE ARQUEO / CIERRE ***
                  </div>
                  <div className="font-bold text-slate-800 text-[10px] mt-0.5">
                    FOLIO: {selectedCierreDetail.id}
                  </div>
                </div>

                {/* Info */}
                <div className="space-y-0.5 text-[10px] border-b border-dashed border-slate-400 pb-2">
                  <div className="flex justify-between">
                    <span className="text-slate-600">FECHA:</span>
                    <span className="font-bold">{selectedCierreDetail.fecha}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">HORARIO TURNO:</span>
                    <span>{selectedCierreDetail.hora_apertura} - {selectedCierreDetail.hora_cierre}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">CAJERO RESPONSABLE:</span>
                    <span className="font-bold uppercase">{selectedCierreDetail.cajero}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">TASA BCV APLICADA:</span>
                    <span className="font-bold">Bs. {selectedCierreDetail.tasa_bcv.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">TOTAL TRANSACCIONES:</span>
                    <span className="font-bold">{selectedCierreDetail.ventas_count} ventas</span>
                  </div>
                </div>

                {/* Breakdown */}
                <div className="space-y-1 border-b border-dashed border-slate-400 pb-2">
                  <div className="font-bold text-slate-700 text-[10px] uppercase">
                    DESGLOSE POR FORMA DE PAGO:
                  </div>
                  <div className="flex justify-between">
                    <span>💵 EFECTIVO DÓLARES ($):</span>
                    <span className="font-bold">${selectedCierreDetail.total_efectivo_usd.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>🇻🇪 EFECTIVO BOLÍVARES (Bs.):</span>
                    <span className="font-bold">Bs. {selectedCierreDetail.total_efectivo_ves.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>📲 PAGO MÓVIL / TRANSF.:</span>
                    <span className="font-bold">Bs. {selectedCierreDetail.total_pago_movil_ves.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>💳 PUNTO / SMARTPOS:</span>
                    <span className="font-bold">Bs. {selectedCierreDetail.total_punto_ves.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>🟢 ZELLE / DIGITAL:</span>
                    <span className="font-bold">${selectedCierreDetail.total_zelle_usd.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>📖 FIADO EN LIBRETA (PENDIENTE):</span>
                    <span className="font-bold">${selectedCierreDetail.total_fiado_usd.toFixed(2)}</span>
                  </div>
                </div>

                {/* Totals & Cuadre */}
                <div className="space-y-1 border-b border-slate-400 pb-2">
                  <div className="flex justify-between text-xs font-black">
                    <span>TOTAL GENERAL ($):</span>
                    <span>${selectedCierreDetail.total_general_usd.toFixed(2)} USD</span>
                  </div>
                  <div className="flex justify-between text-[10px] font-bold text-slate-700">
                    <span>TOTAL EN BOLÍVARES (Bs.):</span>
                    <span>Bs. {selectedCierreDetail.total_general_ves.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>

                  <div className="mt-1 pt-1 border-t border-slate-300 flex justify-between items-center">
                    <span className="font-bold">RESULTADO AUDITORÍA:</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                      selectedCierreDetail.estado_cuadre === "CUADRADA"
                        ? "bg-green-100 text-green-800 border border-green-300"
                        : selectedCierreDetail.estado_cuadre === "FALTANTE"
                        ? "bg-red-100 text-red-800 border border-red-300"
                        : "bg-blue-100 text-blue-800 border border-blue-300"
                    }`}>
                      {selectedCierreDetail.estado_cuadre === "CUADRADA"
                        ? "✓ CUADRADA EXACTA"
                        : selectedCierreDetail.estado_cuadre === "FALTANTE"
                        ? `⚠ FALTANTE (-$${Math.abs(selectedCierreDetail.diferencia_usd).toFixed(2)})`
                        : `+ SOBRANTE (+$${Math.abs(selectedCierreDetail.diferencia_usd).toFixed(2)})`}
                    </span>
                  </div>

                  {selectedCierreDetail.observaciones && (
                    <div className="text-[10px] text-slate-600 italic mt-1 bg-slate-50 p-1.5 rounded border border-slate-200">
                      Observación: "{selectedCierreDetail.observaciones}"
                    </div>
                  )}
                </div>

                {/* Signatures */}
                <div className="pt-4 grid grid-cols-2 gap-4 text-center text-[9px] text-slate-600">
                  <div>
                    <div className="border-b border-slate-400 mb-1 h-6"></div>
                    <div className="font-bold text-slate-800">ENTREGÓ CONFORME</div>
                    <div>Cajero: {selectedCierreDetail.cajero}</div>
                  </div>
                  <div>
                    <div className="border-b border-slate-400 mb-1 h-6"></div>
                    <div className="font-bold text-slate-800">RECIBIÓ CONFORME</div>
                    <div>Dueño / Auditoría</div>
                  </div>
                </div>

                <div className="text-center text-[8px] text-slate-400 pt-2">
                  *** COMPROBANTE DE USO INTERNO - AUDITORÍA DE CAJA ***
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="bg-[#181b24] px-4 py-3 border-t border-slate-800 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setSelectedCierreDetail(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cerrar
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Ticket / PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL DE AUTORIZACIÓN / RELEVO DE USUARIO AL CERRAR CAJA */}
      {/* ========================================================= */}
      {isCierreAuthModalOpen && pendingCierreRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn overflow-y-auto">
          <div className="bg-[#12141a] border border-amber-500/40 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl flex flex-col max-h-[92vh] my-auto">
            <div className="bg-[#181b24] px-5 py-4 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Confirmación de Cierre y Relevo
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Selecciona el usuario que continuará o autoriza con su PIN
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCierreAuthModalOpen(false);
                  setPendingCierreRecord(null);
                  setAuthError("");
                  setNextUserPin("");
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">

            {/* Resumen del Cierre */}
            <div className="bg-[#161822] border border-slate-800 p-3 rounded-xl space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400">Comprobante ID:</span>
                <span className="font-mono font-bold text-amber-300">{pendingCierreRecord.id}</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400">Total Arqueo:</span>
                <span className="font-mono font-bold text-emerald-400">${pendingCierreRecord.total_general_usd.toFixed(2)} USD</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400">Estado de Cuadre:</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  pendingCierreRecord.estado_cuadre === "CUADRADA"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : pendingCierreRecord.estado_cuadre === "SOBRANTE"
                    ? "bg-blue-500/20 text-blue-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}>
                  {pendingCierreRecord.estado_cuadre}
                </span>
              </div>
            </div>

            {/* Formulario de Selección de Usuario y PIN */}
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-amber-400" />
                  <span>Usuario que asumirá / autoriza el sistema:</span>
                </label>
                <select
                  value={nextUserSelectedId}
                  onChange={(e) => {
                    setNextUserSelectedId(e.target.value);
                    setAuthError("");
                  }}
                  className="w-full bg-[#14161f] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                >
                  {getStoredUsers().map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre_completo} ({u.rol}) {u.activo ? "" : "- INACTIVO"}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1.5 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                  <span>Ingresa el PIN de seguridad:</span>
                </label>
                <input
                  type="password"
                  maxLength={6}
                  value={nextUserPin}
                  onChange={(e) => {
                    setNextUserPin(e.target.value);
                    setAuthError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      // Submit authorization
                      const users = getStoredUsers();
                      const targetUser = users.find((u) => u.id === nextUserSelectedId);
                      if (!targetUser) {
                        setAuthError("Usuario no encontrado.");
                        return;
                      }
                      const isMasterCodeValid = targetUser.rol === "ADMIN" && nextUserPin.trim() === "MASTER-CODE-BGP2004";
                      if (targetUser.pin !== nextUserPin.trim() && !isMasterCodeValid) {
                        setAuthError("PIN incorrecto. Verifica la clave ingresada.");
                        return;
                      }
                      // Correct PIN
                      saveStoredCurrentUser(targetUser);
                      if (onUserChange) onUserChange(targetUser);
                      setCajeroNombre(targetUser.nombre_completo);

                      const updated = [pendingCierreRecord, ...cierresHistory];
                      setCierresHistory(updated);
                      saveCierresCaja(updated);
                      setSelectedCierreDetail(pendingCierreRecord);
                      setCountedCashUsd("");
                      setCountedCashVes("");
                      setCierreObservaciones("");
                      setIsCierreAuthModalOpen(false);
                      setPendingCierreRecord(null);
                      showToast(`✅ Cierre guardado. Sesión activa: ${targetUser.nombre_completo}`);
                    }
                  }}
                  placeholder="PIN numérico (ej: 1234)"
                  autoFocus
                  className="w-full bg-[#14161f] border border-slate-700 rounded-xl px-3 py-2 text-sm text-center tracking-widest text-amber-400 font-mono focus:border-amber-400 focus:outline-none placeholder:text-slate-600"
                />
              </div>

              {authError && (
                <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}
            </div>
          </div>

            {/* Botones de acción */}
            <div className="flex items-center justify-end gap-2 p-4 border-t border-slate-800 bg-[#161822] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsCierreAuthModalOpen(false);
                  setPendingCierreRecord(null);
                  setAuthError("");
                  setNextUserPin("");
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => {
                  const users = getStoredUsers();
                  const targetUser = users.find((u) => u.id === nextUserSelectedId);
                  if (!targetUser) {
                    setAuthError("Usuario no encontrado.");
                    return;
                  }
                  const isMasterCodeValid = targetUser.rol === "ADMIN" && nextUserPin.trim() === "MASTER-CODE-BGP2004";
                  if (targetUser.pin !== nextUserPin.trim() && !isMasterCodeValid) {
                    setAuthError("PIN incorrecto. Verifica la clave ingresada.");
                    return;
                  }
                  // Correct PIN
                  saveStoredCurrentUser(targetUser);
                  if (onUserChange) onUserChange(targetUser);
                  setCajeroNombre(targetUser.nombre_completo);

                  const updated = [pendingCierreRecord, ...cierresHistory];
                  setCierresHistory(updated);
                  saveCierresCaja(updated);
                  setSelectedCierreDetail(pendingCierreRecord);
                  setCountedCashUsd("");
                  setCountedCashVes("");
                  setCierreObservaciones("");
                  setIsCierreAuthModalOpen(false);
                  setPendingCierreRecord(null);
                  showToast(`✅ Cierre guardado. Sesión activa: ${targetUser.nombre_completo}`);
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-amber-950/40 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-slate-950" />
                <span>Confirmar y Abrir Turno</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL DE CONFIRMACIÓN: LIMPIAR HISTORIAL DE CIERRES */}
      {/* ========================================================= */}
      {isClearHistoryConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn overflow-y-auto">
          <div className="bg-[#12141a] border border-slate-800 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl p-5 space-y-4 my-auto max-h-[90vh] flex flex-col">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  ¿Limpiar Todo el Historial de Cierres?
                </h3>
                <p className="text-xs text-slate-400">
                  Esta acción no se puede deshacer.
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed bg-[#14161f] p-3 rounded-xl border border-slate-800">
              Se eliminarán todos los <strong>{cierresHistory.length} registros</strong> de cierres de caja anteriores guardados en el almacenamiento local. Esta opción es ideal si deseas limpiar los datos al comenzar una nueva jornada o periodo contable.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsClearHistoryConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => {
                  setCierresHistory([]);
                  saveCierresCaja([]);
                  setIsClearHistoryConfirmOpen(false);
                  showToast("🗑️ Historial de cierres de caja vaciado correctamente.");
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-rose-950/40 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Sí, Limpiar Historial</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Calculadora Rápida de Peso / Granel y Monto ($ / Bs) para Edición Bodega */}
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
        theme="bodega"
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
    </div>
  );
});

