import React from 'react';

interface TooltipEntry {
  name?: string | number;
  value?: number | string;
  color?: string;
}

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: TooltipEntry[];
  formatValue: (value: number) => string;
}

/** Shared hover card for the dashboard charts: label on top, one row per series */
const ChartTooltip: React.FC<ChartTooltipProps> = ({ active, label, payload, formatValue }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="glass-strong rounded-xl px-3 py-2 text-xs">
      {label !== undefined && label !== '' && <div className="font-semibold text-gray-800 mb-1">{label}</div>}
      {payload.map((entry, i) => (
        <div key={i} className="flex items-center gap-2 text-gray-600">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
          <span>{entry.name}</span>
          <span className="ml-auto pl-3 font-semibold text-gray-800 tabular">{formatValue(Number(entry.value))}</span>
        </div>
      ))}
    </div>
  );
};

export default ChartTooltip;
