import React, { useState, useEffect } from "react";
import {
  CreditCard,
  Store,
  ShieldCheck,
  Calendar,
  CheckCircle2,
  X,
  MessageCircle,
  ExternalLink,
  RefreshCw,
  Phone,
  FileSpreadsheet,
  Copy,
  Check,
  Smartphone,
  DollarSign,
  AlertCircle,
  Clock,
} from "lucide-react";
import {
  RemoteClientLicense,
  LicenseCheckResult,
  GlobalBillingConfig,
} from "../types";
import {
  checkClientLicenseStatus,
  saveRemoteLicense,
  getRemoteLicense,
  parseFlexibleDate,
  getStoredGlobalBillingConfig,
  getEffectiveMonthlyFeeUsd,
} from "../mockDb";
import {
  fetchRemoteLicenseFromFirestore,
  fetchGlobalBillingConfigFromFirestore,
  saveLicenseToFirestore,
} from "../services/licenseService";

interface SubscriptionInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientLicense: RemoteClientLicense;
  onUpdateLicense: (license: RemoteClientLicense) => void;
  showToast: (msg: string) => void;
  currentEdition: "bodega" | "fiscal";
  bcvRate?: number;
  billingConfig?: GlobalBillingConfig;
  onUpdateBillingConfig?: (cfg: GlobalBillingConfig) => void;
}

export const SubscriptionInfoModal: React.FC<SubscriptionInfoModalProps> = ({
  isOpen,
  onClose,
  clientLicense,
  onUpdateLicense,
  showToast,
  currentEdition,
  bcvRate = 36.5,
  billingConfig,
  onUpdateBillingConfig,
}) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<{
    success: boolean;
    message: string;
    timestamp?: string;
  } | null>(null);

  const [localBillingCfg, setLocalBillingCfg] = useState<GlobalBillingConfig>(
    () => billingConfig || getStoredGlobalBillingConfig()
  );

  useEffect(() => {
    if (billingConfig) {
      setLocalBillingCfg(billingConfig);
    }
  }, [billingConfig]);

  useEffect(() => {
    if (!isOpen) return;
    fetchGlobalBillingConfigFromFirestore()
      .then((res) => {
        if (res.found) {
          setLocalBillingCfg(res.config);
          if (onUpdateBillingConfig) {
            onUpdateBillingConfig(res.config);
          }
        }
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const cfg = localBillingCfg;
  const licenseStatus: LicenseCheckResult = checkClientLicenseStatus(clientLicense);
  const diasRestantes = licenseStatus.diasRestantes;

  // Montos de suscripción dinámicos desde configuración universal de Firebase (config/global)
  const montoUsd = getEffectiveMonthlyFeeUsd(
    {
      edicion_contratada: clientLicense.edicion_contratada || currentEdition,
      cuota_personalizada_usd: clientLicense.cuota_personalizada_usd,
    },
    cfg
  );
  const montoVes = montoUsd * bcvRate;

  // Datos de Pago Móvil dinámicos
  const PAGO_MOVIL = {
    cedula: cfg.cedula_pago_movil_num,
    telefono: cfg.telefono_pago_movil,
    banco: cfg.banco,
    codigoBanco: cfg.codigo_banco,
    numeroReporte: cfg.telefono_pago_movil,
  };

  const handleCopy = (text: string, fieldId: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    setTimeout(() => setCopiedField(null), 2000);
    showToast(`✅ ${label} copiado: ${text}`);
  };

  // Format date in Spanish
  const formatDateES = (dateStr: string) => {
    try {
      const d = parseFlexibleDate(dateStr);
      if (d) {
        return d.toLocaleDateString("es-VE", {
          year: "numeric",
          month: "long",
          day: "numeric",
        });
      }
    } catch {
      // Fallback
    }
    return dateStr;
  };

  // Firebase Firestore & Google Sheets Online Sync Handler
  const handleSyncWithGoogleSheets = async () => {
    setIsSyncing(true);
    setSyncResult(null);

    // 1. Prioridad: Firebase Firestore (< 50ms) — refresca tarifas/datos globales y estado de licencia en paralelo
    try {
      const [globalCfgRes, fsResult] = await Promise.all([
        fetchGlobalBillingConfigFromFirestore(),
        fetchRemoteLicenseFromFirestore(clientLicense.cliente_id),
      ]);
      const latestGlobalCfg = globalCfgRes.config;
      if (globalCfgRes.found && onUpdateBillingConfig) {
        onUpdateBillingConfig(latestGlobalCfg);
      }

      if (fsResult.success && fsResult.found && fsResult.license) {
        const fsLic = fsResult.license;
        const updated: RemoteClientLicense = {
          ...clientLicense,
          ...fsLic,
          cuota_mensual_usd: getEffectiveMonthlyFeeUsd(fsLic, latestGlobalCfg),
          ultimo_contacto_servidor: new Date().toISOString(),
        };

        onUpdateLicense(updated);
        saveRemoteLicense(updated);

        const newCheck = checkClientLicenseStatus(updated);
        if (updated.estado_remoto === "SUSPENDIDO") {
          setSyncResult({
            success: false,
            message: fsResult.autoSuspended
              ? `🚫 ATENCIÓN: Su suscripción venció el ${formatDateES(
                  updated.fecha_vencimiento_actual
                )} y el estado se actualizó automáticamente a SUSPENDIDO en Firebase.`
              : `🚫 ATENCIÓN: El sistema figura como SUSPENDIDO en Firebase. El acceso a cobros y facturación quedará inhabilitado hasta reportar el pago.`,
            timestamp: new Date().toLocaleTimeString(),
          });
          showToast(
            fsResult.autoSuspended
              ? `🚫 Suscripción vencida: estado actualizado a SUSPENDIDO en Firebase.`
              : `🚫 Licencia SUSPENDIDA en Firebase.`
          );
        } else if (fsResult.autoRenewed) {
          setSyncResult({
            success: true,
            message: `🎉 ¡Renovación automática aplicada en Firebase! Nuevo vencimiento: ${formatDateES(
              updated.fecha_vencimiento_actual
            )} (${newCheck.diasRestantes} días activos).`,
            timestamp: new Date().toLocaleTimeString(),
          });
          showToast(
            `🎉 ¡Licencia renovada automáticamente hasta ${updated.fecha_vencimiento_actual}!`
          );
        } else {
          setSyncResult({
            success: true,
            message: `¡Estado sincronizado con Firebase Firestore! Quedan ${newCheck.diasRestantes} días de vigencia (Hasta: ${formatDateES(
              updated.fecha_vencimiento_actual
            )}).`,
            timestamp: new Date().toLocaleTimeString(),
          });
          showToast(
            `✅ ¡Licencia validada con Firebase! (${newCheck.diasRestantes} días activos)`
          );
        }
        setIsSyncing(false);
        return;
      }
    } catch (fsErr) {
      console.warn("Fallo temporal Firebase:", fsErr);
    }

    // 2. Respaldo: Google Sheets
    try {
      const res = await fetch(
        `/api/license/sync?clienteId=${encodeURIComponent(clientLicense.cliente_id)}`
      );

      if (res.ok) {
        const data = await res.json();
        if (data.found) {
          const updated: RemoteClientLicense = {
            ...clientLicense,
            estado_remoto: data.estado || clientLicense.estado_remoto,
            fecha_vencimiento_actual:
              data.fechaVencimiento || clientLicense.fecha_vencimiento_actual,
            nombre_negocio: data.nombreNegocio || clientLicense.nombre_negocio,
            cuota_mensual_usd: data.cuotaUsd || clientLicense.cuota_mensual_usd,
            edicion_contratada: data.edicion || clientLicense.edicion_contratada,
            motivo_bloqueo: data.motivo || "",
            ultimo_contacto_servidor: new Date().toISOString(),
          };

          onUpdateLicense(updated);
          saveRemoteLicense(updated);
          saveLicenseToFirestore(updated).catch(() => {});

          const newCheck = checkClientLicenseStatus(updated);
          setSyncResult({
            success: true,
            message: `¡Estado sincronizado con Google Sheets! Quedan ${newCheck.diasRestantes} días de vigencia (Hasta: ${formatDateES(
              updated.fecha_vencimiento_actual
            )}).`,
            timestamp: new Date().toLocaleTimeString(),
          });
          showToast(
            `✅ ¡Licencia sincronizada! ${newCheck.diasRestantes} días restantes.`
          );
        } else {
          // Pre-guardar la licencia actual en Firestore para inicializarla
          saveLicenseToFirestore(clientLicense).catch(() => {});
          setSyncResult({
            success: true,
            message: `Licencia registrada en Firebase Firestore. Estado actual: ${clientLicense.estado_remoto} (${clientLicense.dias_gracia_offline_max} días).`,
            timestamp: new Date().toLocaleTimeString(),
          });
          showToast(`ℹ️ Licencia activa en Firebase.`);
        }
      } else {
        const currentStored = getRemoteLicense();
        const check = checkClientLicenseStatus(currentStored);
        setSyncResult({
          success: true,
          message: `Suscripción verificada en caché local: ${check.diasRestantes} días de vigencia activos.`,
          timestamp: new Date().toLocaleTimeString(),
        });
        showToast("ℹ️ Suscripción activa en servidor local.");
      }
    } catch (err: any) {
      const currentStored = getRemoteLicense();
      const check = checkClientLicenseStatus(currentStored);
      setSyncResult({
        success: true,
        message: `Suscripción validada localmente: ${check.diasRestantes} días de vigencia activos.`,
        timestamp: new Date().toLocaleTimeString(),
      });
      showToast("ℹ️ Suscripción activa en servidor local.");
    } finally {
      setIsSyncing(false);
    }
  };

  const whatsappLink = `https://wa.me/${cfg.whatsapp_digits}?text=${encodeURIComponent(
    `Hola, adjunto el comprobante de Pago Móvil (${PAGO_MOVIL.banco}) de la suscripción de FaradayPOS:\n\n• Negocio: ${clientLicense.nombre_negocio || "Comercio"}\n• RIF: ${clientLicense.rif_cedula || "N/A"}\n• Edición: ${currentEdition === "bodega" ? "Bodega y Mostrador" : "Fiscal SENIAT"}\n• Monto Pagado: $${montoUsd} USD (Bs. ${montoVes.toFixed(2)})\n• ID Licencia: ${clientLicense.cliente_id}\n\nPor favor registrar la renovación en el sistema. ¡Gracias!`
  )}`;

  const supportWhatsappLink = `https://wa.me/${cfg.whatsapp_digits}?text=${encodeURIComponent(
    `Hola Soporte Técnico FaradayPOS, solicito asistencia para mi comercio:\n\n• Negocio: ${clientLicense.nombre_negocio || "Comercio"}\n• ID Licencia: ${clientLicense.cliente_id}\n• Edición: ${currentEdition === "bodega" ? "Bodega y Mostrador" : "Fiscal SENIAT"}\n• Consulta / Solicitud: `
  )}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-[#12151d] border border-slate-700/80 rounded-2xl w-full max-w-2xl shadow-2xl text-slate-100 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-950 via-[#151c20] to-[#12151d] p-5 sm:p-6 border-b border-emerald-900/40 relative shrink-0">
          <button
            onClick={onClose}
            className="absolute right-4 top-4 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-950/50 shrink-0">
              <CreditCard className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                  Soporte Técnico & Renovación de Licencia
                </h2>
                <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full uppercase flex items-center gap-1 border ${
                  licenseStatus.status === "SUSPENDIDO"
                    ? "bg-rose-950 text-rose-300 border-rose-500/50"
                    : "bg-emerald-950 text-emerald-300 border-emerald-500/50"
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${
                    licenseStatus.status === "SUSPENDIDO" ? "bg-rose-400" : "bg-emerald-400 animate-pulse"
                  }`} />
                  {licenseStatus.status}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Contacto directo de soporte técnico, estado de su vigencia y datos oficiales de Pago Móvil.
              </p>
            </div>
          </div>
        </div>

        {/* Modal Body: Las 3 Tarjetas Requeridas */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0 text-xs text-slate-300">
          {/* ================================================================= */}
          {/* TARJETA 1: Edición del Cliente, Días Restantes y Fecha de Corte */}
          {/* ================================================================= */}
          <div className="bg-gradient-to-br from-[#161a24] to-[#11131a] p-4 sm:p-5 rounded-2xl border border-slate-800 shadow-inner space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                1. Estado de la Licencia & Vigencia
              </span>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${
                licenseStatus.status === "SUSPENDIDO"
                  ? "bg-rose-950/80 border-rose-700/50 text-rose-300"
                  : "bg-emerald-950/80 border-emerald-700/50 text-emerald-300"
              }`}>
                {licenseStatus.status === "SUSPENDIDO" ? "✕ Suspendida" : "✓ Activa"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Edición que posee */}
              <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800">
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Edición que Posee
                </span>
                <div className="font-bold text-white text-xs flex items-center gap-1.5">
                  {currentEdition === "bodega" ? (
                    <>
                      <Store className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="text-amber-300">Edición Bodega</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                      <span className="text-blue-300">Edición Fiscal SENIAT</span>
                    </>
                  )}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  {currentEdition === "bodega" ? "Mostrador & Fiados" : "Prov. 00071 & Kardex"}
                </div>
              </div>

              {/* Días Restantes */}
              <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800 flex flex-col justify-between">
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Días Restantes
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-black text-emerald-400 font-mono tabular-nums leading-none">
                    {diasRestantes}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-300">
                    {diasRestantes === 1 ? "día" : "días"}
                  </span>
                </div>
                <div className="text-[10px] text-emerald-400/80 font-medium mt-1">
                  Vigencia en curso
                </div>
              </div>

              {/* Fecha de Corte */}
              <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800 flex flex-col justify-between">
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1">
                  Fecha de Corte
                </span>
                <div className="font-bold text-white text-xs font-mono">
                  {formatDateES(clientLicense.fecha_vencimiento_actual)}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  Próxima renovación
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
              <span>Comercio: <strong>{clientLicense.nombre_negocio || "Mi Negocio"}</strong></span>
              <span className="font-mono">RIF: {clientLicense.rif_cedula || "J-00000000-0"}</span>
            </div>
          </div>

          {/* ================================================================= */}
          {/* TARJETA 2: Datos de Pago Móvil y Tarifa Mensual (USD + Tasa BCV) */}
          {/* ================================================================= */}
          <div className="bg-[#151922] p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-blue-400" />
                2. Datos Oficiales para Pago Móvil
              </span>

              {/* Monto de la suscripción según edición */}
              <div className="flex items-center gap-2 bg-blue-950/60 border border-blue-700/50 px-2.5 py-1 rounded-lg">
                <span className="text-[10px] text-slate-300 font-semibold">
                  Monto Mensual ({currentEdition === "bodega" ? "Bodega" : "Fiscal"}):
                </span>
                <span className="font-extrabold text-blue-300 font-mono text-xs">
                  ${montoUsd} USD
                </span>
                <span className="text-slate-500">·</span>
                <span className="font-bold text-amber-300 font-mono text-xs">
                  Bs. {montoVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              Tarifa fijada: <strong>{cfg.precio_bodega_usd}$ Edición Bodega</strong> / <strong>{cfg.precio_fiscal_usd}$ Edición Fiscal</strong> calculada a la Tasa Oficial BCV del día (<strong>Bs. {bcvRate.toFixed(2)}</strong>).
            </p>

            {/* Grid de 3 campos copiables */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Cédula */}
              <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Cédula</span>
                  <span className="font-mono text-xs font-bold text-white tracking-wide">
                    {PAGO_MOVIL.cedula}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(PAGO_MOVIL.cedula, "cedula", "Cédula")}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  title="Copiar Cédula"
                >
                  {copiedField === "cedula" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Teléfono */}
              <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Teléfono</span>
                  <span className="font-mono text-xs font-bold text-white tracking-wide">
                    {PAGO_MOVIL.telefono}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(PAGO_MOVIL.telefono, "telefono", "Teléfono")}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  title="Copiar Teléfono"
                >
                  {copiedField === "telefono" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Banco */}
              <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Banco</span>
                  <span className="font-mono text-xs font-bold text-white tracking-wide">
                    {PAGO_MOVIL.banco}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(PAGO_MOVIL.codigoBanco, "banco", `Código de ${PAGO_MOVIL.banco}`)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  title={`Copiar Código ${PAGO_MOVIL.codigoBanco}`}
                >
                  {copiedField === "banco" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* ================================================================= */}
          {/* TARJETA 3: Soporte Técnico Directo, Reporte de Pago & Sincronización */}
          {/* ================================================================= */}
          <div className="bg-[#141720] p-4 sm:p-5 rounded-2xl border border-slate-800 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
              <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                3. Soporte Técnico Directo & Renovación ({PAGO_MOVIL.numeroReporte})
              </span>
              <span className="text-[11px] font-mono text-emerald-400 font-bold">
                Atención Directa: {PAGO_MOVIL.numeroReporte}
              </span>
            </div>

            <div className="flex flex-col gap-3">
              <div className="space-y-0.5">
                <p className="text-xs text-white font-semibold">
                  Canales Oficiales de Renovación y Asistencia Técnica:
                </p>
                <p className="text-[11px] text-slate-400">
                  Notifique su Pago Móvil para extender su fecha de corte o solicite soporte técnico directo, y luego pulse <strong>Comprobar Licencia</strong> para actualizar su vigencia al instante.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-md shadow-emerald-950/50 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Notificar Pago de Renovación</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <a
                  href={supportWhatsappLink}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 bg-[#7B61C9] hover:bg-[#684EB5] text-white faraday-keep-white border border-[#7B61C9] font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-md shadow-[#7B61C9]/30 cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5 text-white faraday-keep-white" />
                  <span className="faraday-keep-white">Contactar Soporte Técnico</span>
                  <ExternalLink className="w-3 h-3 text-white faraday-keep-white" />
                </a>

                <button
                  type="button"
                  onClick={handleSyncWithGoogleSheets}
                  disabled={isSyncing}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 hover:text-white font-semibold rounded-xl text-xs transition flex items-center gap-1.5 border border-slate-700 cursor-pointer"
                  title="Comprobar si el administrador ya actualizó la fecha de la licencia en Firebase"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin text-emerald-400" : ""}`} />
                  <span>{isSyncing ? "Comprobando..." : "Comprobar Licencia"}</span>
                </button>
              </div>
            </div>

            {syncResult && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 animate-in fade-in duration-150 ${
                  syncResult.success
                    ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-200"
                    : "bg-amber-950/40 border-amber-700/60 text-amber-200"
                }`}
              >
                {syncResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div>{syncResult.message}</div>
                  {syncResult.timestamp && (
                    <div className="text-[10px] opacity-75 mt-0.5">
                      Hora de comprobación: {syncResult.timestamp}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-[#0f1118] border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 shrink-0">
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span>ID de Licencia:</span>
            <span className="px-2 py-0.5 rounded bg-blue-950/80 border border-blue-500/40 text-blue-300 font-bold font-mono">
              {clientLicense.cliente_id}
            </span>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
