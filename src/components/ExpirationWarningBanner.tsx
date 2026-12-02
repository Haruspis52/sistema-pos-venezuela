import React, { useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Smartphone,
  Copy,
  Check,
  Building2,
  Phone,
  CreditCard,
  MessageCircle,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  RemoteClientLicense,
  LicenseCheckResult,
  GlobalBillingConfig,
} from "../types";
import {
  getStoredGlobalBillingConfig,
  getEffectiveMonthlyFeeUsd,
} from "../mockDb";

interface ExpirationWarningBannerProps {
  license: RemoteClientLicense;
  checkResult: LicenseCheckResult;
  bcvRate: number;
  billingConfig?: GlobalBillingConfig;
  onOpenSubscriptionModal?: () => void;
}

export const ExpirationWarningBanner: React.FC<ExpirationWarningBannerProps> = ({
  license,
  checkResult,
  bcvRate,
  billingConfig,
  onOpenSubscriptionModal,
}) => {
  const [isDismissed, setIsDismissed] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Solo mostrar si está en estado POR_VENCER (≤ 5 días) o vencimiento próximo y no está bloqueante
  if (checkResult.bloqueante || isDismissed) return null;
  if (checkResult.diasRestantes > 5 && checkResult.status !== "POR_VENCER") return null;

  const cfg = billingConfig || getStoredGlobalBillingConfig();
  const cuotaUsd = getEffectiveMonthlyFeeUsd(license, cfg);
  const cuotaVes = cuotaUsd * bcvRate;

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const whatsappMessage = encodeURIComponent(
    `Hola! Saludos de *${license.nombre_negocio}* (ID: ${license.cliente_id}). Adjunto comprobante de Pago Móvil (${cfg.banco}) por Bs. ${cuotaVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ($${cuotaUsd} USD) para renovar la mensualidad antes de la fecha de corte. Muchas gracias.`
  );

  return (
    <div className="mb-3 rounded-2xl border-2 border-[#E09F3E] faraday-glass-panel bg-gradient-to-r from-[#E09F3E]/20 via-[#EEE8DB]/75 to-[#E09F3E]/20 p-3.5 shadow-lg text-[#222629] animate-in fade-in duration-300">
      {/* Encabezado del Aviso */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#E09F3E]/20 border border-[#E09F3E]/55 flex items-center justify-center text-[#9A6310] shrink-0 animate-pulse">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-[#E09F3E] text-[#222629] text-[10px] font-black uppercase font-mono tracking-wider">
                Próxima Fecha de Corte
              </span>
              <span className="text-xs font-extrabold text-[#222629] font-mono">
                {checkResult.diasRestantes === 0
                  ? "¡VENCE HOY!"
                  : checkResult.diasRestantes === 1
                  ? "¡Vence Mañana!"
                  : `Quedan ${checkResult.diasRestantes} días de servicio`}
              </span>
            </div>
            <p className="text-xs text-[#222629] mt-0.5">
              Su mensualidad de <strong>${cuotaUsd} USD</strong> (≈ Bs. {cuotaVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) vence el <strong>{license.fecha_vencimiento_actual}</strong>. Realice su Pago Móvil para evitar la suspensión automática.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenSubscriptionModal && (
            <button
              onClick={onOpenSubscriptionModal}
              className="px-2.5 py-1.5 rounded-lg bg-[#248F78] hover:bg-[#1D7A66] text-white faraday-keep-white text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-sm"
              title="Abrir panel de Soporte Técnico y Renovación de Licencia"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Soporte / Renovar</span>
            </button>
          )}

          <button
            onClick={() => setShowDetails(!showDetails)}
            className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[#9A6310] text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
            title="Ver/Ocultar datos de pago"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{showDetails ? "Ocultar Datos" : "Ver Datos Pago Móvil"}</span>
            {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => setIsDismissed(true)}
            className="p-1.5 rounded-lg text-[#9A6310]/70 hover:text-[#222629] hover:bg-amber-900/20 transition-colors cursor-pointer"
            title="Cerrar aviso temporalmente"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tarjeta Desplegable con Datos de Pago Móvil */}
      {showDetails && (
        <div className="mt-3 pt-3 border-t border-amber-500/30 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Banco */}
            <div
              onClick={() => copyToClipboard(cfg.banco, "banco")}
              className="bg-[#12141c] hover:bg-[#161922] border border-amber-500/30 hover:border-amber-400 p-2.5 rounded-xl cursor-pointer transition-all flex flex-col justify-between group"
            >
              <div className="flex items-center justify-between text-[10px] text-amber-300/80 font-mono uppercase">
                <span className="flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-amber-400" />
                  Banco
                </span>
                {copiedField === "banco" ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                    <Check className="w-3 h-3" /> Copiado
                  </span>
                ) : (
                  <Copy className="w-3 h-3 text-slate-500 group-hover:text-amber-400" />
                )}
              </div>
              <div className="text-xs font-bold text-white mt-1 font-mono">
                {cfg.banco}
              </div>
            </div>

            {/* Teléfono */}
            <div
              onClick={() => copyToClipboard(cfg.telefono_pago_movil, "telefono")}
              className="bg-[#12141c] hover:bg-[#161922] border border-amber-500/30 hover:border-amber-400 p-2.5 rounded-xl cursor-pointer transition-all flex flex-col justify-between group"
            >
              <div className="flex items-center justify-between text-[10px] text-amber-300/80 font-mono uppercase">
                <span className="flex items-center gap-1">
                  <Phone className="w-3 h-3 text-amber-400" />
                  Teléfono
                </span>
                {copiedField === "telefono" ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                    <Check className="w-3 h-3" /> Copiado
                  </span>
                ) : (
                  <Copy className="w-3 h-3 text-slate-500 group-hover:text-amber-400" />
                )}
              </div>
              <div className="text-xs font-bold text-amber-300 mt-1 font-mono">
                {cfg.telefono_pago_movil}
              </div>
            </div>

            {/* Cédula */}
            <div
              onClick={() => copyToClipboard(cfg.cedula_pago_movil_num, "cedula")}
              className="bg-[#12141c] hover:bg-[#161922] border border-amber-500/30 hover:border-amber-400 p-2.5 rounded-xl cursor-pointer transition-all flex flex-col justify-between group"
            >
              <div className="flex items-center justify-between text-[10px] text-amber-300/80 font-mono uppercase">
                <span className="flex items-center gap-1">
                  <CreditCard className="w-3 h-3 text-amber-400" />
                  C.I. / RIF
                </span>
                {copiedField === "cedula" ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-0.5">
                    <Check className="w-3 h-3" /> Copiado
                  </span>
                ) : (
                  <Copy className="w-3 h-3 text-slate-500 group-hover:text-amber-400" />
                )}
              </div>
              <div className="text-xs font-bold text-white mt-1 font-mono">
                {cfg.cedula_pago_movil}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1 text-xs">
            <div className="text-slate-300 text-[11px]">
              Monto a transferir: <strong className="text-amber-300 font-mono">${cuotaUsd} USD</strong> (Bs. {cuotaVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) a tasa BCV Bs. {bcvRate.toFixed(2)}
            </div>
            <a
              href={`https://wa.me/${cfg.whatsapp_digits}?text=${whatsappMessage}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 shadow-md"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Notificar Pago por WhatsApp</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
