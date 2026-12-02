import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  ChevronDown,
  X,
  Check,
  CalendarRange,
  Clock,
  RotateCcw,
} from "lucide-react";

export type DatePreset = "all" | "today" | "yesterday" | "7d" | "30d" | "this_month" | "last_month" | "custom";

export interface DateRangeValue {
  preset: DatePreset;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  className?: string;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  value,
  onChange,
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [tempStart, setTempStart] = useState(value.startDate);
  const [tempEnd, setTempEnd] = useState(value.endDate);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Sync temp dates if external value changes
  useEffect(() => {
    setTempStart(value.startDate);
    setTempEnd(value.endDate);
  }, [value.startDate, value.endDate]);

  const computeMenuPosition = useCallback(() => {
    if (!containerRef.current) return null;
    const rect = containerRef.current.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const desiredWidth = viewportWidth < 640 ? Math.min(310, viewportWidth - 24) : 360;
    const margin = 12;

    let left = rect.left;
    if (left + desiredWidth > viewportWidth - margin) {
      left = Math.max(margin, rect.right - desiredWidth);
    }
    if (left < margin) {
      left = margin;
    }

    const estimatedHeight = 400;
    let top = rect.bottom + 8;
    const spaceBelow = viewportHeight - top - margin;
    const spaceAbove = rect.top - margin - 8;

    if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
      const targetHeight = Math.min(estimatedHeight, spaceAbove);
      top = Math.max(margin, rect.top - targetHeight - 8);
    }

    const maxHeight = Math.max(220, viewportHeight - top - margin);
    return { top, left, width: desiredWidth, maxHeight };
  }, []);

  const updateMenuPosition = useCallback(() => {
    const pos = computeMenuPosition();
    if (pos) setMenuPosition(pos);
  }, [computeMenuPosition]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);
    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [isOpen, updateMenuPosition]);

  const handleToggleOpen = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }
    const pos = computeMenuPosition();
    if (pos) setMenuPosition(pos);
    setIsOpen(true);
  };

  // Close dropdown on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideTrigger = containerRef.current?.contains(target);
      const insideDropdown = dropdownRef.current?.contains(target);
      if (!insideTrigger && !insideDropdown) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  // Format date helper to YYYY-MM-DD
  const formatDate = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const getPresetRange = (preset: DatePreset): { startDate: string; endDate: string } => {
    const now = new Date();
    const todayStr = formatDate(now);

    switch (preset) {
      case "today":
        return { startDate: todayStr, endDate: todayStr };
      case "yesterday": {
        const yest = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        const yestStr = formatDate(yest);
        return { startDate: yestStr, endDate: yestStr };
      }
      case "7d": {
        const d7 = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
        return { startDate: formatDate(d7), endDate: todayStr };
      }
      case "30d": {
        const d30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
        return { startDate: formatDate(d30), endDate: todayStr };
      }
      case "this_month": {
        const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
        return { startDate: formatDate(firstDay), endDate: todayStr };
      }
      case "last_month": {
        const firstDayLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastDayLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
        return {
          startDate: formatDate(firstDayLastMonth),
          endDate: formatDate(lastDayLastMonth),
        };
      }
      case "all":
      default:
        return { startDate: "", endDate: "" };
    }
  };

  const handleSelectPreset = (preset: DatePreset) => {
    if (preset === "custom") {
      return;
    }
    const range = getPresetRange(preset);
    onChange({
      preset,
      startDate: range.startDate,
      endDate: range.endDate,
    });
    setTempStart(range.startDate);
    setTempEnd(range.endDate);
    setIsOpen(false);
  };

  const handleApplyCustom = () => {
    if (!tempStart && !tempEnd) {
      handleSelectPreset("all");
      return;
    }
    let start = tempStart;
    let end = tempEnd;
    if (start && end && start > end) {
      const temp = start;
      start = end;
      end = temp;
    }
    onChange({
      preset: "custom",
      startDate: start,
      endDate: end || start,
    });
    setIsOpen(false);
  };

  const handleReset = () => {
    handleSelectPreset("all");
  };

  const getButtonLabel = (): string => {
    switch (value.preset) {
      case "all":
        return "Histórico completo";
      case "today":
        return "Hoy";
      case "yesterday":
        return "Ayer";
      case "7d":
        return "Últimos 7 días";
      case "30d":
        return "Últimos 30 días";
      case "this_month":
        return "Este mes";
      case "last_month":
        return "Mes anterior";
      case "custom":
        if (value.startDate && value.endDate) {
          if (value.startDate === value.endDate) {
            return value.startDate;
          }
          return `${value.startDate} al ${value.endDate}`;
        }
        if (value.startDate) return `Desde ${value.startDate}`;
        if (value.endDate) return `Hasta ${value.endDate}`;
        return "Rango personalizado";
      default:
        return "Filtrar por fecha";
    }
  };

  const dropdownContent =
    isOpen && menuPosition ? (
      <div
        ref={dropdownRef}
        style={{
          top: `${menuPosition.top}px`,
          left: `${menuPosition.left}px`,
          width: `${menuPosition.width}px`,
          maxHeight: `${menuPosition.maxHeight}px`,
        }}
        className="fixed z-[90] faraday-glass-menu rounded-2xl shadow-2xl p-3.5 text-xs animate-in fade-in duration-150 overflow-y-auto"
      >
      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-[#222629]/10">
        <div className="flex items-center gap-1.5 text-[#222629] font-bold text-xs">
          <Calendar className="w-3.5 h-3.5 text-[#7B61C9]" />
          <span>Intervalo de Fechas del Dashboard</span>
        </div>
        {value.preset !== "all" && (
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1 text-[11px] text-[#5C646D] hover:text-[#222629] font-semibold cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Restablecer</span>
          </button>
        )}
      </div>

      {/* Preset Buttons Grid */}
      <div className="grid grid-cols-2 gap-1.5 mb-3">
        {[
          { id: "all" as DatePreset, label: "Todo el histórico" },
          { id: "today" as DatePreset, label: "Hoy" },
          { id: "yesterday" as DatePreset, label: "Ayer" },
          { id: "7d" as DatePreset, label: "Últimos 7 días" },
          { id: "30d" as DatePreset, label: "Últimos 30 días" },
          { id: "this_month" as DatePreset, label: "Este mes" },
          { id: "last_month" as DatePreset, label: "Mes anterior" },
        ].map((p) => {
          const isSelected = value.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              id={`date-preset-${p.id}`}
              onClick={() => handleSelectPreset(p.id)}
              className={`px-2.5 py-1.5 rounded-lg text-left font-semibold transition-all flex items-center justify-between border cursor-pointer ${
                isSelected
                  ? "bg-[#7B61C9] text-white faraday-keep-white border-[#7B61C9] shadow-sm"
                  : "bg-white/85 text-[#222629] hover:bg-white border-[#222629]/12 shadow-2xs"
              }`}
            >
              <span className="truncate">{p.label}</span>
              {isSelected && <Check className="w-3 h-3 shrink-0 ml-1" />}
            </button>
          );
        })}
      </div>

      {/* Custom Date Range Inputs */}
      <div className="bg-white/80 p-3 rounded-xl border border-[#222629]/12">
        <div className="flex items-center gap-1 text-[11px] font-bold text-[#5C646D] uppercase tracking-wider mb-2">
          <Clock className="w-3 h-3 text-[#7B61C9]" />
          <span>Rango Específico</span>
        </div>

        <div className="grid grid-cols-2 gap-2 mb-3">
          <div>
            <label className="block text-[10px] text-[#5C646D] mb-1 font-semibold">
              Fecha Inicial:
            </label>
            <input
              type="date"
              id="input-date-range-start"
              value={tempStart}
              onChange={(e) => setTempStart(e.target.value)}
              className="w-full bg-white border border-[#222629]/18 rounded-lg px-2 py-1.5 text-xs text-[#222629] focus:outline-none focus:border-[#7B61C9] font-mono"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[#5C646D] mb-1 font-semibold">
              Fecha Final:
            </label>
            <input
              type="date"
              id="input-date-range-end"
              value={tempEnd}
              onChange={(e) => setTempEnd(e.target.value)}
              className="w-full bg-white border border-[#222629]/18 rounded-lg px-2 py-1.5 text-xs text-[#222629] focus:outline-none focus:border-[#7B61C9] font-mono"
            />
          </div>
        </div>

        <button
          type="button"
          id="btn-apply-custom-date"
          onClick={handleApplyCustom}
          disabled={!tempStart && !tempEnd}
          className="w-full py-2 bg-[#7B61C9] hover:bg-[#6A50B8] disabled:opacity-45 disabled:cursor-not-allowed text-white faraday-keep-white font-bold rounded-lg text-xs transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Aplicar Rango al Dashboard</span>
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className={`relative ${className}`} ref={containerRef} id="dashboard-date-range-picker">
      {/* Trigger Button */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          id="btn-open-date-picker"
          onClick={handleToggleOpen}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
            value.preset !== "all"
              ? "bg-[#7B61C9]/15 text-[#523B9E] border-[#7B61C9]/45 shadow-sm"
              : "bg-white/75 text-[#222629] hover:bg-white border-white/85 shadow-2xs"
          }`}
        >
          <CalendarRange className="w-3.5 h-3.5 text-[#7B61C9] shrink-0" />
          <span className="truncate max-w-[150px] sm:max-w-[190px]">{getButtonLabel()}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#5C646D] transition-transform duration-200 shrink-0 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {/* Clear Filter button if active filter */}
        {value.preset !== "all" && (
          <button
            type="button"
            id="btn-clear-date-filter"
            title="Restablecer al histórico completo"
            onClick={handleReset}
            className="p-1.5 rounded-lg bg-white/75 hover:bg-white text-[#5C646D] hover:text-[#222629] text-xs border border-white/85 transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {typeof document !== "undefined" && dropdownContent
        ? createPortal(dropdownContent, document.body)
        : null}
    </div>
  );
};
