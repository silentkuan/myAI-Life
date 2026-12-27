import React, { useMemo } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { MAX_CATEGORY_SLICES } from '../../utils/chartColors';
import ChartTooltip from './ChartTooltip';

interface CategoryDonutProps {
  data: { name: string; value: number }[]; // sorted, largest first
  total: number;
  totalLabel: string;
  otherLabel: string;
  emptyLabel: string;
  colors: string[];
  otherColor: string;
  formatValue: (value: number) => string;
  // null = the "Other" group was chosen
  onSelect: (category: string | null) => void;
}

/** Donut with the total in the middle and a legend that doubles as the value table */
const CategoryDonut: React.FC<CategoryDonutProps> = ({ data, total, totalLabel, otherLabel, emptyLabel, colors, otherColor, formatValue, onSelect }) => {
  // Keep the biggest categories; everything after them is folded into one "Other" slice
  const slices = useMemo(() => {
    const keep = data.length > MAX_CATEGORY_SLICES ? MAX_CATEGORY_SLICES - 1 : data.length;
    const top = data.slice(0, keep).map((d, i) => ({ ...d, color: colors[i], category: d.name as string | null }));
    const rest = data.slice(keep);
    if (rest.length === 0) return top;
    return [...top, { name: otherLabel, value: rest.reduce((sum, d) => sum + d.value, 0), color: otherColor, category: null }];
  }, [data, colors, otherColor, otherLabel]);

  if (slices.length === 0) {
    return <div className="h-44 flex items-center justify-center text-sm text-gray-400">{emptyLabel}</div>;
  }

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div className="relative w-44 h-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              innerRadius={58}
              outerRadius={80}
              paddingAngle={slices.length > 1 ? 2 : 0}
              cornerRadius={4}
              stroke="none"
              startAngle={90}
              endAngle={-270}
              animationDuration={700}
              onClick={(_, index) => onSelect(slices[index].category)}
              className="cursor-pointer outline-none"
            >
              {slices.map(slice => <Cell key={slice.name} fill={slice.color} />)}
            </Pie>
            <Tooltip content={<ChartTooltip formatValue={formatValue} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[11px] text-gray-500">{totalLabel}</span>
          <span className="text-sm font-bold text-gray-900 tabular">{formatValue(total)}</span>
        </div>
      </div>

      <ul className="w-full min-w-0 space-y-0.5">
        {slices.map(slice => (
          <li key={slice.name}>
            <button onClick={() => onSelect(slice.category)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-left hover:bg-gray-100 transition-colors">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
              <span className="truncate text-gray-700">{slice.name}</span>
              <span className="ml-auto pl-2 text-gray-800 font-medium tabular whitespace-nowrap">{formatValue(slice.value)}</span>
              <span className="w-10 text-right text-xs text-gray-400 tabular">{total > 0 ? Math.round((slice.value / total) * 100) : 0}%</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default CategoryDonut;
