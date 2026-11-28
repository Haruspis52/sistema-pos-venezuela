import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw, Store } from "lucide-react";
import { logger } from "../services/logger";

interface ModuleErrorBoundaryProps {
  children: ReactNode;
  moduleName?: string;
  onResetToMostrador?: () => void;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ModuleErrorBoundary extends Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
    };
  }

  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "Error inesperado al cargar este módulo.",
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    try {
      logger.error(
        "Escudo de Estabilidad",
        `Error capturado en módulo ${this.props.moduleName || "POS"}: ${error?.message || "Error inesperado"}`,
        {
          message: error?.message,
          stack: error?.stack,
          componentStack: errorInfo?.componentStack,
        }
      );
    } catch {}
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  handleGoToMostrador = (): void => {
    this.setState({ hasError: false, errorMessage: "" });
    if (this.props.onResetToMostrador) {
      this.props.onResetToMostrador();
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="my-6 mx-auto max-w-xl rounded-2xl faraday-glass-panel border border-[#E09F3E]/60 p-6 text-center shadow-xl space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#E09F3E]/20 border border-[#E09F3E]/50 flex items-center justify-center text-[#9A6310] mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-[#222629]">
              Escudo de Estabilidad Activado
            </h3>
            <p className="text-xs text-[#5C646D]">
              Ocurrió un inconveniente temporal al mostrar esta pestaña. Sus ventas, inventario y carrito activo están protegidos.
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-[#9A6310] bg-white/60 border border-white/80 rounded-lg px-3 py-1.5 mt-2 break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 rounded-xl bg-[#248F78] hover:bg-[#1D7A66] text-white faraday-keep-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-white faraday-keep-white" />
              <span className="faraday-keep-white">Reintentar Módulo</span>
            </button>
            {this.props.onResetToMostrador && (
              <button
                type="button"
                onClick={this.handleGoToMostrador}
                className="px-4 py-2 rounded-xl bg-[#E09F3E] hover:bg-[#c88a2e] text-[#222629] text-xs font-extrabold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Volver al Mostrador</span>
              </button>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
