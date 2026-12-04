import { Venta } from "../types";
import { getStoredNegocioConfig, getStoredEmisorFiscal } from "../mockDb";
import { formatTicketQtyPrice, roundMoney } from "./weightUtils";

export type ThermalPaperWidth = "58mm" | "80mm";

const STORAGE_KEY_THERMAL_WIDTH = "faraday_pos_thermal_paper_width";

export function getStoredThermalPaperWidth(): ThermalPaperWidth {
  try {
    const val = localStorage.getItem(STORAGE_KEY_THERMAL_WIDTH);
    if (val === "58mm" || val === "80mm") return val;
  } catch {}
  return "80mm";
}

export function saveThermalPaperWidth(width: ThermalPaperWidth): void {
  try {
    localStorage.setItem(STORAGE_KEY_THERMAL_WIDTH, width);
  } catch {}
}

export interface ThermalTicketData {
  id: string;
  controlNum?: string;
  fecha: string;
  clienteNombre: string;
  clienteRif?: string;
  clienteDireccion?: string;
  metodoPago: string;
  referencia?: string;
  cajero?: string;
  tasaBcv: number;
  items: {
    nombre: string;
    cantidad: number;
    precioUnitarioUsd: number;
    subtotalUsd: number;
    alicuotaIva?: number;
    unidadMedida?: string;
  }[];
  subtotalProductosUsd?: number;
  baseExentaVes?: number;
  baseImponibleVes?: number;
  ivaVes?: number;
  igtfVes?: number;
  totalUsd: number;
  totalVes: number;
  vueltoUsd?: number;
  vueltoVes?: number;
  pagosMixtos?: {
    metodo: string;
    moneda: "USD" | "VES";
    montoUsd: number;
    montoVes: number;
    referencia?: string;
  }[];
  posMetadata?: {
    banco?: string;
    tarjetaTipo?: string;
    ultimos4?: string;
    aprobacion?: string;
    lote?: string;
    terminal?: string;
  };
  esFiscal?: boolean;
  estado?: "ACTIVA" | "ANULADA";
  notaCredito?: string;
  motivoAnulacion?: string;
}

export function ventaToThermalTicketData(sale: Venta, fallbackBcvRate: number): ThermalTicketData {
  const rate = sale.tasa_bcv || sale.tasa_bcv_aplicada || fallbackBcvRate || 36.5;
  return {
    id: sale.numero_factura,
    controlNum: sale.numero_control,
    fecha: sale.fecha_hora || sale.fecha || new Date().toLocaleString("es-VE"),
    clienteNombre: sale.cliente_nombre || "Consumidor Final",
    clienteRif: sale.cliente_rif || "V-00000000-0",
    clienteDireccion: sale.cliente_direccion,
    metodoPago: sale.metodo_pago,
    referencia: sale.pos_referencia,
    cajero: sale.usuario || "Caja Principal",
    tasaBcv: rate,
    items: (sale.items || []).map((it) => ({
      nombre: it.nombre,
      cantidad: it.cantidad,
      precioUnitarioUsd: it.precio_unitario,
      subtotalUsd: it.subtotal,
      alicuotaIva: it.alicuota_iva,
      unidadMedida: it.unidad_medida,
    })),
    baseExentaVes: sale.base_exenta_ves,
    baseImponibleVes: sale.base_imponible_ves,
    ivaVes: sale.iva_ves,
    igtfVes: sale.igtf_ves,
    totalUsd: sale.total_usd ?? sale.total ?? 0,
    totalVes: sale.total_ves ?? (sale.total_usd ?? 0) * rate,
    pagosMixtos: sale.pagos_mixtos?.map((pm) => ({
      metodo: pm.metodo,
      moneda: pm.moneda,
      montoUsd: pm.monto_usd,
      montoVes: pm.monto_ves,
      referencia: pm.referencia,
    })),
    posMetadata: sale.pos_lote || sale.pos_aprobacion
      ? {
          aprobacion: sale.pos_aprobacion,
          lote: sale.pos_lote,
          terminal: sale.pos_terminal,
        }
      : undefined,
    esFiscal: Boolean(sale.base_imponible_ves && sale.base_imponible_ves > 0),
    estado: sale.estado,
    notaCredito: sale.nota_credito,
    motivoAnulacion: sale.motivo_anulacion,
  };
}

function escapeHtml(str: string | undefined | null): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Imprime un ticket térmico en formato 58mm o 80mm usando un iframe oculto sin recargar ni abrir pestañas bloqueadas.
 */
export function printThermalTicket(
  data: ThermalTicketData,
  paperWidth?: ThermalPaperWidth
): void {
  const width: ThermalPaperWidth = paperWidth || getStoredThermalPaperWidth();
  const negocio = getStoredNegocioConfig();
  const emisor = getStoredEmisorFiscal();

  const nombreComercial = negocio.nombreComercial || emisor.razon_social || "COMERCIO VENEZUELA";
  const razonSocial = negocio.razonSocial || emisor.razon_social || "";
  const rif = negocio.rif || emisor.rif || "J-00000000-0";
  const direccion = negocio.direccion || emisor.direccion_fiscal || "";
  const telefono = negocio.telefono || emisor.telefono || "";
  const pieTicket = negocio.pieTicket || "¡Gracias por su preferencia! Conserve su comprobante.";
  const nombreCaja = negocio.nombreCaja || "Caja 01";

  const is58 = width === "58mm";
  const pageCssWidth = is58 ? "58mm" : "80mm";
  const bodyMaxWidth = is58 ? "48mm" : "72mm";
  const baseFontSize = is58 ? "10px" : "11.5px";
  const titleFontSize = is58 ? "12px" : "14px";

  const itemsRowsHtml = data.items
    .map((it) => {
      const subtotalVes = roundMoney(it.subtotalUsd * data.tasaBcv);
      const qtyPriceText = formatTicketQtyPrice(
        it.cantidad,
        it.unidadMedida,
        it.precioUnitarioUsd
      );
      const taxTag =
        data.esFiscal && typeof it.alicuotaIva === "number"
          ? it.alicuotaIva > 0
            ? " (G)"
            : " (E)"
          : "";
      return `
        <tr>
          <td colspan="3" class="item-name">${escapeHtml(it.nombre)}${taxTag}</td>
        </tr>
        <tr class="item-nums">
          <td>${escapeHtml(qtyPriceText)}</td>
          <td class="right">$${it.subtotalUsd.toFixed(2)}</td>
          <td class="right">Bs.${subtotalVes.toFixed(2)}</td>
        </tr>
      `;
    })
    .join("");

  const pagosMixtosHtml =
    data.pagosMixtos && data.pagosMixtos.length > 0
      ? `
      <div class="divider"></div>
      <div class="section-title">DESGLOSE PAGO MIXTO:</div>
      ${data.pagosMixtos
        .map(
          (pm) => `
        <div class="row small">
          <span>• ${escapeHtml(pm.metodo)}${pm.referencia ? ` (#${escapeHtml(pm.referencia)})` : ""}</span>
          <span>$${pm.montoUsd.toFixed(2)} / Bs.${pm.montoVes.toFixed(2)}</span>
        </div>
      `
        )
        .join("")}
    `
      : "";

  const posMetaHtml = data.posMetadata
    ? `
      <div class="box">
        <div class="bold center">TRANSACCIÓN SMARTPOS APROBADA</div>
        ${data.posMetadata.banco ? `<div>BANCO: ${escapeHtml(data.posMetadata.banco)}</div>` : ""}
        ${
          data.posMetadata.tarjetaTipo
            ? `<div>TARJETA: ${escapeHtml(data.posMetadata.tarjetaTipo)} ${
                data.posMetadata.ultimos4 ? `(****${escapeHtml(data.posMetadata.ultimos4)})` : ""
              }</div>`
            : ""
        }
        ${data.posMetadata.aprobacion ? `<div>APROB: ${escapeHtml(data.posMetadata.aprobacion)}</div>` : ""}
        ${
          data.posMetadata.lote || data.posMetadata.terminal
            ? `<div>LOTE: ${escapeHtml(data.posMetadata.lote || "-")} | TERM: ${escapeHtml(
                data.posMetadata.terminal || "-"
              )}</div>`
            : ""
        }
      </div>
    `
    : "";

  const voidBannerHtml =
    data.estado === "ANULADA"
      ? `
      <div class="void-box">
        <div>*** DOCUMENTO ANULADO ***</div>
        ${data.notaCredito ? `<div>NOTA DE CRÉDITO: ${escapeHtml(data.notaCredito)}</div>` : ""}
        ${data.motivoAnulacion ? `<div>MOTIVO: ${escapeHtml(data.motivoAnulacion)}</div>` : ""}
      </div>
    `
      : "";

  const fiscalSubtotalsHtml = data.esFiscal
    ? `
      ${
        (data.baseExentaVes || 0) > 0
          ? `<div class="row small"><span>EXENTO (E):</span><span>Bs. ${(data.baseExentaVes || 0).toFixed(2)}</span></div>`
          : ""
      }
      <div class="row small"><span>BASE IMPONIBLE (16%):</span><span>Bs. ${(data.baseImponibleVes || 0).toFixed(2)}</span></div>
      <div class="row small"><span>IVA (16%):</span><span>Bs. ${(data.ivaVes || 0).toFixed(2)}</span></div>
      ${
        (data.igtfVes || 0) > 0
          ? `<div class="row small"><span>IGTF (3%):</span><span>Bs. ${(data.igtfVes || 0).toFixed(2)}</span></div>`
          : ""
      }
    `
    : "";

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Ticket ${escapeHtml(data.id)}</title>
  <style>
    @page {
      size: ${pageCssWidth} auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: "Courier New", Courier, monospace;
      font-size: ${baseFontSize};
      line-height: 1.25;
      color: #000000;
      background: #ffffff;
      width: ${bodyMaxWidth};
      max-width: ${bodyMaxWidth};
      margin: 0 auto;
      padding: 2mm 1.5mm 5mm 1.5mm;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .bold { font-weight: bold; }
    .title {
      font-size: ${titleFontSize};
      font-weight: bold;
      text-transform: uppercase;
      margin-bottom: 2px;
    }
    .small { font-size: ${is58 ? "8.8px" : "10px"}; }
    .divider {
      border-top: 1px dashed #000;
      margin: 4px 0;
    }
    .double-divider {
      border-top: 2px solid #000;
      margin: 4px 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th {
      text-align: left;
      font-size: ${is58 ? "8.8px" : "9.8px"};
      border-bottom: 1px dashed #000;
      padding-bottom: 2px;
    }
    th.right, td.right {
      text-align: right;
    }
    .item-name {
      font-weight: bold;
      padding-top: 3px;
      word-break: break-word;
    }
    .item-nums td {
      font-size: ${is58 ? "8.8px" : "10px"};
      padding-bottom: 2px;
    }
    .total-block {
      font-size: ${is58 ? "11.5px" : "13px"};
      font-weight: bold;
      margin: 2px 0;
    }
    .box {
      border: 1px solid #000;
      padding: 3px;
      margin: 4px 0;
      font-size: ${is58 ? "8.5px" : "9.5px"};
    }
    .void-box {
      border: 2px solid #000;
      padding: 4px;
      margin: 4px 0;
      text-align: center;
      font-weight: bold;
    }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">${escapeHtml(nombreComercial)}</div>
    ${razonSocial && razonSocial !== nombreComercial ? `<div class="small">${escapeHtml(razonSocial)}</div>` : ""}
    <div class="bold small">RIF: ${escapeHtml(rif)}</div>
    ${direccion ? `<div class="small">${escapeHtml(direccion)}</div>` : ""}
    ${telefono ? `<div class="small">TEL: ${escapeHtml(telefono)}</div>` : ""}
  </div>

  <div class="divider"></div>

  ${voidBannerHtml}

  <div class="small">
    <div class="row">
      <span class="bold">${data.esFiscal ? "FACTURA:" : "TICKET:"} ${escapeHtml(data.id)}</span>
      <span>${escapeHtml(nombreCaja)}</span>
    </div>
    ${data.controlNum ? `<div class="row"><span>CONTROL: ${escapeHtml(data.controlNum)}</span></div>` : ""}
    <div>FECHA: ${escapeHtml(data.fecha)}</div>
    <div>CLIENTE: ${escapeHtml(data.clienteNombre)}</div>
    ${data.clienteRif && data.clienteRif !== "V-00000000-0" ? `<div>RIF/CI: ${escapeHtml(data.clienteRif)}</div>` : ""}
    <div>PAGO: ${escapeHtml(data.metodoPago)}</div>
    ${data.referencia ? `<div>REF: ${escapeHtml(data.referencia)}</div>` : ""}
    ${data.cajero ? `<div>CAJERO: ${escapeHtml(data.cajero)}</div>` : ""}
  </div>

  ${posMetaHtml}

  <div class="divider"></div>

  <table>
    <thead>
      <tr>
        <th>CANT x PRECIO</th>
        <th class="right">USD</th>
        <th class="right">BS.</th>
      </tr>
    </thead>
    <tbody>
      ${itemsRowsHtml}
    </tbody>
  </table>

  <div class="double-divider"></div>

  ${fiscalSubtotalsHtml}

  <div class="row total-block">
    <span>TOTAL USD:</span>
    <span>$${data.totalUsd.toFixed(2)}</span>
  </div>
  <div class="row total-block">
    <span>TOTAL BS:</span>
    <span>Bs. ${data.totalVes.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
  </div>
  <div class="row small">
    <span>TASA BCV APLICADA:</span>
    <span>Bs. ${data.tasaBcv.toFixed(2)} / $</span>
  </div>

  ${
    data.vueltoUsd && data.vueltoUsd > 0
      ? `
    <div class="divider"></div>
    <div class="row bold small">
      <span>VUELTO ENTREGADO:</span>
      <span>$${data.vueltoUsd.toFixed(2)} (Bs. ${(data.vueltoVes || data.vueltoUsd * data.tasaBcv).toFixed(2)})</span>
    </div>
  `
      : ""
  }

  ${pagosMixtosHtml}

  <div class="divider"></div>

  <div class="center small" style="margin-top: 4px;">
    <div>${escapeHtml(pieTicket)}</div>
    <div style="margin-top: 2px; font-size: 8px;">
      ${data.esFiscal ? "SENIAT - Providencia SNAT/00071" : "Recibo de Control Interno • Sin Crédito Fiscal"}
    </div>
  </div>
</body>
</html>`;

  const existingFrame = document.getElementById("faraday-thermal-print-frame");
  if (existingFrame) {
    existingFrame.remove();
  }

  const iframe = document.createElement("iframe");
  iframe.id = "faraday-thermal-print-frame";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error("Error al imprimir ticket térmico:", err);
    }
  }, 180);
}
