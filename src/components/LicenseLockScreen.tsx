import React, { useState, useEffect } from "react";
import {
  ShieldAlert,
  AlertOctagon,
  Phone,
  MessageCircle,
  Calendar,
  Lock,
  CheckCircle2,
  Copy,
  Check,
  Smartphone,
  CreditCard,
  Building2,
  DollarSign,
  RefreshCw,
  AlertCircle,
  Download,
  Clock,
  WifiOff,
} from "lucide-react";
import {
  RemoteClientLicense,
  LicenseCheckResult,
  GlobalBillingConfig,
} from "../types";
import {
  getStoredProducts,
  getStoredCategories,
  getStoredGlobalBillingConfig,
  getEffectiveMonthlyFeeUsd,
} from "../mockDb";
import { fetchGlobalBillingConfigFromFirestore } from "../services/licenseService";

interface LicenseLockScreenProps {
  license: RemoteClientLicense;
  checkResult: LicenseCheckResult;
  bcvRate: number;
  billingConfig?: GlobalBillingConfig;
  onSimulatePayment: () => void;
  onRetryVerification?: () => Promise<{ success: boolean; message: string }>;
}

export const LicenseLockScreen: React.FC<LicenseLockScreenProps> = ({
  license,
  checkResult,
  bcvRate,
  billingConfig,
  onSimulatePayment,
  onRetryVerification,
}) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{
    type: "success" | "info";
    text: string;
  } | null>(null);

  const [liveCfg, setLiveCfg] = useState<GlobalBillingConfig>(
    () => billingConfig || getStoredGlobalBillingConfig()
  );

  useEffect(() => {
    if (billingConfig) {
      setLiveCfg(billingConfig);
    }
  }, [billingConfig]);

  useEffect(() => {
    fetchGlobalBillingConfigFromFirestore()
      .then((res) => {
        if (res.found) {
          setLiveCfg(res.config);
        }
      })
      .catch(() => {});
  }, []);

  const cfg = liveCfg;
  const isClockTampered = Boolean(checkResult.clockTampered);
  const isOfflineExpired = Boolean(
    checkResult.offlineExpired || checkResult.status === "DESCONECTADO_GRACIA"
  );
  const isTechnicalLock = isClockTampered || isOfflineExpired;
  const isSuspended = license.estado_remoto === "SUSPENDIDO";
  const cuotaUsd = getEffectiveMonthlyFeeUsd(license, cfg);
  const cuotaVes = cuotaUsd * bcvRate;

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleExportInventoryCsv = () => {
    const products = getStoredProducts();
    if (!products || products.length === 0) {
      setExportFeedback({
        type: "info",
        text: "No hay productos registrados en el inventario para exportar.",
      });
      return;
    }

    const categories = getStoredCategories();
    const categoryMap = new Map<number, string>();
    categories.forEach((c) => categoryMap.set(c.id, c.nombre));

    const escapeCsv = (val: string | number | undefined | null) => {
      const str = String(val ?? "");
      return `"${str.replace(/"/g, '""')}"`;
    };

    const headers = [
      "Codigo_Barras",
      "Descripcion_Producto",
      "Categoria",
      "Unidad_Medida",
      "Stock_Fisico_Actual",
      "Stock_Minimo",
      "Estatus_Existencia",
      "Alicuota_IVA",
      "Precio_Venta_USD",
      `Precio_Venta_VES_Tasa_${bcvRate.toFixed(2)}`,
      "Costo_PMP_USD",
      "Costo_PMP_VES",
      "Margen_Ganancia_Porc",
      "Valuacion_Total_Costo_USD",
      "Valuacion_Total_Costo_VES",
      "Valuacion_Total_Venta_USD",
      "Valuacion_Total_Venta_VES",
    ];

    let totalUnits = 0;
    let totalCostUsd = 0;
    let totalSaleUsd = 0;

    const rows = products.map((p) => {
      const stock = p.stock_actual || 0;
      const minStock = p.stock_minimo || 5;
      const catName = p.categoria_nombre || categoryMap.get(p.categoria_id) || "General";
      const priceUsd = p.precio_venta || 0;
      const priceVes = priceUsd * bcvRate;
      const pmpUsd = p.costo_promedio_ponderado || p.precio_costo || 0;
      const pmpVes = pmpUsd * bcvRate;
      const alicuota = p.alicuota_iva === 0 ? "EXENTO (0%)" : "GENERAL (16%)";

      let estatus = "OPTIMO";
      if (stock <= 0) estatus = "AGOTADO";
      else if (stock <= minStock) estatus = "STOCK BAJO";

      const marginPct =
        pmpUsd > 0 ? (((priceUsd - pmpUsd) / pmpUsd) * 100).toFixed(1) + "%" : "0.0%";
      const prodCostUsd = stock > 0 ? stock * pmpUsd : 0;
      const prodSaleUsd = stock > 0 ? stock * priceUsd : 0;

      if (stock > 0) {
        totalUnits += stock;
        totalCostUsd += prodCostUsd;
        totalSaleUsd += prodSaleUsd;
      }

      const rawBarcode = p.codigo_barras || "";
      const formattedBarcode = rawBarcode ? `="${rawBarcode}"` : '""';

      return [
        formattedBarcode,
        escapeCsv(p.nombre),
        escapeCsv(catName),
        escapeCsv(p.unidad_medida || "Pza"),
        stock,
        minStock,
        escapeCsv(estatus),
        escapeCsv(alicuota),
        priceUsd.toFixed(2),
        priceVes.toFixed(2),
        pmpUsd.toFixed(4),
        pmpVes.toFixed(2),
        escapeCsv(marginPct),
        prodCostUsd.toFixed(2),
        (prodCostUsd * bcvRate).toFixed(2),
        prodSaleUsd.toFixed(2),
        (prodSaleUsd * bcvRate).toFixed(2),
      ].join(",");
    });

    rows.push(
      [
        '"TOTALES"',
        `"Total: ${products.length} productos"`,
        '""',
        '""',
        totalUnits,
        '""',
        '""',
        '""',
        '""',
        '""',
        '""',
        '""',
        '""',
        totalCostUsd.toFixed(2),
        (totalCostUsd * bcvRate).toFixed(2),
        totalSaleUsd.toFixed(2),
        (totalSaleUsd * bcvRate).toFixed(2),
      ].join(",")
    );

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const dateStamp = new Date().toISOString().slice(0, 10);
    const cleanBiz = (license.nombre_negocio || "inventario")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "_");
    link.href = url;
    link.setAttribute("download", `inventario_${cleanBiz}_${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportFeedback({
      type: "success",
      text: `Inventario descargado con éxito (${products.length} productos en formato Excel / CSV).`,
    });
  };

  const handleRunVerification = async () => {
    if (!onRetryVerification) {
      return;
    }
    setIsVerifying(true);
    setVerifyFeedback({
      type: "info",
      text: "Consultando estado de tu licencia...",
    });

    try {
      const result = await onRetryVerification();
      if (result.success) {
        setVerifyFeedback({
          type: "success",
          text: result.message || "¡Pago verificado y validado! Desbloqueando sistema...",
        });
      } else {
        setVerifyFeedback({
          type: "error",
          text: result.message || "Aún figura como pendiente/suspendido en el servidor.",
        });
      }
    } catch (e: any) {
      setVerifyFeedback({
        type: "error",
        text: e?.message || "No se pudo contactar a la base de datos remota.",
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const whatsappMessage = encodeURIComponent(
    `Hola! Saludos de *${license.nombre_negocio}* (ID: ${license.cliente_id}). Adjunto comprobante de Pago Móvil (${cfg.banco}) por Bs. ${cuotaVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ($${cuotaUsd} USD) para la mensualidad del sistema POS. Por favor reactivar el servicio.`
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-lg animate-in fade-in duration-300 select-none">
      <div className="bg-[#12141c] border-2 border-rose-600/80 rounded-3xl w-full max-w-2xl shadow-2xl shadow-rose-950/50 overflow-hidden flex flex-col max-h-[95vh] overflow-y-auto">
        {/* Banner Superior Rojo de Alerta */}
        <div className="bg-gradient-to-r from-rose-950 via-rose-900 to-rose-950 p-6 border-b border-rose-800/80 text-white relative shrink-0">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-600/30 border-2 border-rose-500/80 flex items-center justify-center text-rose-300 shadow-xl shrink-0">
              {isClockTampered ? (
                <Clock className="w-8 h-8 text-amber-300" />
              ) : isOfflineExpired ? (
                <WifiOff className="w-8 h-8 text-amber-300" />
              ) : isSuspended ? (
                <ShieldAlert className="w-8 h-8 text-rose-400 animate-pulse" />
              ) : (
                <AlertOctagon className="w-8 h-8 text-rose-400 animate-bounce" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded bg-rose-500 text-slate-950 font-black text-xs uppercase tracking-wider font-mono">
                  {isClockTampered
                    ? "RELOJ DEL SISTEMA ALTERADO"
                    : isOfflineExpired
                    ? "CONEXIÓN REQUERIDA"
                    : isSuspended
                    ? "SUSPENSIÓN ADMINISTRATIVA"
                    : "MENSUALIDAD VENCIDA"}
                </span>
                <span className="text-xs font-mono text-rose-200">
                  ID: <strong>{license.cliente_id}</strong>
                </span>
              </div>
              <h2 className="text-xl font-bold text-white mt-1 tracking-tight">
                {isClockTampered
                  ? "Fecha u Hora de la Computadora Desfasada"
                  : isOfflineExpired
                  ? "Validación de Licencia en Internet Requerida"
                  : "Acceso al Sistema Temporalmente Inhabilitado"}
              </h2>
              <p className="text-xs text-rose-200/90 mt-0.5">
                {license.nombre_negocio} ({license.rif_cedula})
              </p>
            </div>
          </div>
        </div>

        {/* Cuerpo Principal del Bloqueo */}
        <div className="p-6 space-y-5 bg-[#141620]">
          {isTechnicalLock ? (
            <div className="bg-[#1b1e2c] border border-amber-500/50 rounded-2xl p-5 space-y-3">
              <div className="flex items-start gap-3">
                {isClockTampered ? (
                  <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <WifiOff className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-white">
                    {isClockTampered
                      ? "Se detectó que el reloj de Windows fue retrasado"
                      : `Han pasado ${checkResult.daysOffline ?? 0} días sin conexión a internet (máximo offline: ${checkResult.maxOfflineDays ?? 7} días)`}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {checkResult.mensajeAlerta}
                  </p>
                </div>
              </div>
              <div className="bg-[#11131d] border border-slate-700/80 rounded-xl p-3.5 text-xs text-slate-300 space-y-1.5">
                <p className="font-bold text-amber-300">Cómo desbloquear en segundos (sin pagar extra):</p>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300">
                  {isClockTampered && (
                    <li>Abre la configuración de Fecha y Hora de Windows y activa <strong>"Ajustar hora automáticamente"</strong>.</li>
                  )}
                  <li>Conecta brevemente esta computadora a internet (Wi-Fi o datos móviles).</li>
                  <li>Presiona el botón azul <strong>"Reintentar Verificación Ahora"</strong> aquí abajo.</li>
                </ol>
              </div>
            </div>
          ) : (
          <>
          {/* Tarjeta de Resumen de la Deuda */}
          <div className="bg-[#1b1e2c] border border-slate-700/80 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-left">
              <span className="text-[11px] text-slate-400 uppercase font-mono tracking-wider font-bold">
                Monto de la Mensualidad (
                {license.edicion_contratada === "ambas"
                  ? "Ambas Ediciones"
                  : license.edicion_contratada === "fiscal"
                  ? "Edición Fiscal"
                  : "Edición Bodega"}
                )
              </span>
              <div className="flex items-baseline gap-2 justify-center sm:justify-start">
                <span className="text-2xl font-black text-amber-400">
                  ${cuotaUsd.toFixed(2)} USD
                </span>
                <span className="text-base font-bold text-emerald-400 font-mono">
                  ≈ Bs. {cuotaVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Tasa Oficial BCV: Bs. {bcvRate.toFixed(2)} / USD
              </p>
            </div>

            <div className="text-center sm:text-right bg-rose-950/50 border border-rose-800/60 px-4 py-2.5 rounded-xl">
              <span className="text-[10px] text-rose-300 font-mono uppercase tracking-wider block">
                Fecha de Corte Expirada
              </span>
              <span className="text-sm font-bold text-white font-mono flex items-center gap-1.5 justify-center sm:justify-end mt-0.5">
                <Calendar className="w-3.5 h-3.5 text-rose-400" />
                {license.fecha_vencimiento_actual}
              </span>
            </div>
          </div>

          {/* DATOS DE PAGO MÓVIL BANESCO DESTACADOS */}
          <div className="bg-gradient-to-br from-[#181d2c] via-[#1a1f30] to-[#151824] border-2 border-emerald-500/50 rounded-2xl p-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-700/80">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
                    <span>Datos para Pago Móvil</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-normal">
                      Reactivación Inmediata
                    </span>
                  </h4>
                  <p className="text-[11px] text-slate-400">Realice el pago en Bolívares a la tasa BCV del día:</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Banco */}
              <div
                onClick={() => copyToClipboard(cfg.banco, "banco")}
                className="bg-[#0f1118] hover:bg-[#131722] border border-slate-700/80 hover:border-emerald-500/50 p-3 rounded-xl cursor-pointer transition-all flex flex-col justify-between group"
              >
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono uppercase">
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-emerald-400" />
                    Banco
                  </span>
                  {copiedField === "banco" ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> Copiado
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-500 group-hover:text-emerald-400" />
                  )}
                </div>
                <div className="text-xs font-bold text-white mt-1 font-mono">
                  {cfg.banco}
                </div>
              </div>

              {/* Teléfono */}
              <div
                onClick={() => copyToClipboard(cfg.telefono_pago_movil, "telefono")}
                className="bg-[#0f1118] hover:bg-[#131722] border border-slate-700/80 hover:border-emerald-500/50 p-3 rounded-xl cursor-pointer transition-all flex flex-col justify-between group"
              >
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono uppercase">
                  <span className="flex items-center gap-1">
                    <Phone className="w-3 h-3 text-emerald-400" />
                    Teléfono
                  </span>
                  {copiedField === "telefono" ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> Copiado
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-500 group-hover:text-emerald-400" />
                  )}
                </div>
                <div className="text-xs font-bold text-emerald-300 mt-1 font-mono">
                  {cfg.telefono_pago_movil}
                </div>
              </div>

              {/* Cédula */}
              <div
                onClick={() => copyToClipboard(cfg.cedula_pago_movil_num, "cedula")}
                className="bg-[#0f1118] hover:bg-[#131722] border border-slate-700/80 hover:border-emerald-500/50 p-3 rounded-xl cursor-pointer transition-all flex flex-col justify-between group"
              >
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono uppercase">
                  <span className="flex items-center gap-1">
                    <CreditCard className="w-3 h-3 text-emerald-400" />
                    C.I. / RIF
                  </span>
                  {copiedField === "cedula" ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> Copiado
                    </span>
                  ) : (
                    <Copy className="w-3 h-3 text-slate-500 group-hover:text-emerald-400" />
                  )}
                </div>
                <div className="text-xs font-bold text-white mt-1 font-mono">
                  {cfg.cedula_pago_movil}
                </div>
              </div>
            </div>
          </div>
          </>
          )}

          {/* Mensaje Informativo de Seguridad */}
          <div className="bg-amber-950/30 border border-amber-500/30 rounded-2xl p-3.5 text-xs text-amber-200/90 leading-relaxed flex items-start gap-3">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-amber-300">
                Sus datos e inventario se encuentran completamente resguardados.
              </p>
              <p className="text-slate-300 text-[11px] mt-0.5">
                Una vez realizado el Pago Móvil, el administrador activará el servicio en la base de datos central. No es necesario reiniciar la computadora.
              </p>
            </div>
          </div>

          {/* Feedback de Verificación en Vivo */}
          {verifyFeedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 transition-all animate-in fade-in duration-200 ${
                verifyFeedback.type === "success"
                  ? "bg-emerald-950/80 border-emerald-500 text-emerald-200"
                  : verifyFeedback.type === "error"
                  ? "bg-rose-950/80 border-rose-500 text-rose-200"
                  : "bg-blue-950/80 border-blue-500 text-blue-200"
              }`}
            >
              {verifyFeedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : verifyFeedback.type === "error" ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <RefreshCw className="w-4 h-4 text-blue-400 shrink-0 mt-0.5 animate-spin" />
              )}
              <div className="flex-1 font-mono text-[11px] leading-relaxed">
                {verifyFeedback.text}
              </div>
            </div>
          )}

          {/* BOTÓN PRINCIPAL: OPCIÓN 1 - REINTENTAR VERIFICACIÓN SIN CERRAR EL PROGRAMA */}
          <div className="space-y-2.5 pt-1">
            <button
              onClick={handleRunVerification}
              disabled={isVerifying}
              className="w-full py-4 px-6 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-500 hover:to-indigo-600 active:scale-[0.99] text-white rounded-2xl text-sm font-black transition-all flex items-center justify-center gap-3 shadow-xl shadow-blue-950/40 border border-blue-400/50 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed group"
            >
              <RefreshCw
                className={`w-5 h-5 text-white faraday-keep-white shrink-0 transition-transform duration-500 ${
                  isVerifying ? "animate-spin" : "group-hover:rotate-180"
                }`}
              />
              <span className="text-sm text-white faraday-keep-white">
                {isVerifying ? "Verificando licencia..." : "Reintentar Verificación Ahora"}
              </span>
            </button>

            {/* Botón secundario: WhatsApp */}
            <div className="w-full">
              <a
                href={`https://wa.me/${cfg.whatsapp_digits}?text=${whatsappMessage}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-md shadow-emerald-950/40"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Enviar Comprobante por WhatsApp</span>
              </a>
            </div>

            {/* Opción de portabilidad: Exportar inventario si decide no renovar */}
            <div className="pt-1.5 border-t border-slate-800/80 space-y-2">
              <button
                type="button"
                onClick={handleExportInventoryCsv}
                className="w-full py-2.5 px-4 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/80 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>¿No deseas continuar? Exportar mi inventario (Excel / CSV)</span>
              </button>

              {exportFeedback && (
                <div
                  className={`px-3 py-2 rounded-xl border text-[11px] text-center font-medium ${
                    exportFeedback.type === "success"
                      ? "bg-emerald-950/50 border-emerald-600/50 text-emerald-300"
                      : "bg-amber-950/40 border-amber-500/40 text-amber-300"
                  }`}
                >
                  {exportFeedback.text}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer con info de soporte */}
        <div className="bg-[#0e1017] px-6 py-3.5 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400 font-mono shrink-0">
          <div className="flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-emerald-400" />
            <span>Soporte &amp; Cobranzas: <strong className="text-white">{cfg.telefono_pago_movil}</strong></span>
          </div>
          <div className="text-slate-500 text-[10px]">
            Reactivación remota al validar comprobante
          </div>
        </div>
      </div>
    </div>
  );
};
