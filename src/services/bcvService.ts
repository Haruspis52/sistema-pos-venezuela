export interface BcvRateResult {
  success: boolean;
  source: string;
  usd: number;
  eur: number | null;
  fechaValor?: string;
  updatedAt: string;
}

/**
 * Ejecuta un fetch con AbortController y tiempo límite estricto (por defecto 4.5s)
 * para evitar que conexiones lentas o colgadas bloqueen la interfaz del POS.
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 4500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consulta la cotización oficial del Banco Central de Venezuela (BCV).
 * 1. Prioridad 1: Consulta directa a la web oficial del BCV (bcv.org.ve) a través del backend,
 *    obteniendo de forma inmediata la tasa publicada para el fin de semana o siguiente día hábil (Fecha Valor).
 * 2. Prioridad 2: Respaldo con DolarApi (Oficial BCV para USD y EUR).
 * 3. Prioridad 3: Fallback a Open Exchange Rates (open.er-api.com).
 */
export async function getBcvRates(forceRefresh = false): Promise<BcvRateResult> {
  const timestamp = Date.now();
  const forceParam = forceRefresh ? "&force=true" : "";

  // 1. Intentar primero con el endpoint oficial directo del backend (bcv.org.ve en tiempo real con caché inteligente)
  try {
    const res = await fetchWithTimeout(`/api/bcv?_t=${timestamp}${forceParam}`, { cache: "no-store" }, 5000);
    if (res.ok) {
      const data = await res.json();
      const usdVal = Number(data?.usd);
      if (data && !isNaN(usdVal) && usdVal > 0) {
        return {
          success: true,
          source: data.source || "BCV Oficial Directo (bcv.org.ve)",
          usd: usdVal,
          eur: data.eur && !isNaN(Number(data.eur)) ? Number(data.eur) : null,
          fechaValor: data.fechaValor || undefined,
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
      }
    }
  } catch (backendError) {
    console.warn("Fallo o timeout en endpoint directo /api/bcv, intentando DolarApi...", backendError);
  }

  // 2. Intentar con DolarApi (Oficial BCV) con timeout de 4.5 segundos
  try {
    const [usdRes, eurRes] = await Promise.all([
      fetchWithTimeout(`https://ve.dolarapi.com/v1/dolares/oficial?_t=${timestamp}`, { cache: "no-store" }, 4500),
      fetchWithTimeout(`https://ve.dolarapi.com/v1/euros/oficial?_t=${timestamp}`, { cache: "no-store" }, 4500).catch(() => null),
    ]);

    if (usdRes && usdRes.ok) {
      const usdData = await usdRes.json();
      const eurData = eurRes && eurRes.ok ? await eurRes.json().catch(() => null) : null;
      const promedioUsd = Number(usdData?.promedio);

      if (!isNaN(promedioUsd) && promedioUsd > 0) {
        return {
          success: true,
          source: "BCV Oficial (ve.dolarapi.com)",
          usd: promedioUsd,
          eur: eurData?.promedio && !isNaN(Number(eurData.promedio)) ? Number(eurData.promedio) : null,
          fechaValor: usdData.fechaActualizacion || undefined,
          updatedAt: usdData.fechaActualizacion || new Date().toISOString(),
        };
      }
    }
  } catch (error) {
    console.warn("Fallo o timeout en fuente secundaria DolarApi, intentando Open Exchange...", error);
  }

  // 3. Fallback de respaldo (open.er-api.com) con timeout de 4.5 segundos
  try {
    const res = await fetchWithTimeout(`https://open.er-api.com/v6/latest/USD?_t=${timestamp}`, {}, 4500);
    if (res.ok) {
      const data = await res.json();
      const vesRate = Number(data?.rates?.VES);
      if (!isNaN(vesRate) && vesRate > 0) {
        return {
          success: true,
          source: "Open Exchange Rates (BCV)",
          usd: vesRate,
          eur: null,
          fechaValor: undefined,
          updatedAt: data.time_last_update_utc || new Date().toISOString(),
        };
      }
    }
  } catch (fallbackError) {
    console.error("Error al obtener cotizaciones BCV:", fallbackError);
  }

  throw new Error("No se pudo obtener la cotización del BCV en ninguna fuente dentro del tiempo límite.");
}
