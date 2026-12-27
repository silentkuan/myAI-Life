// 全站图表共用调色板：48 个颜色，按「每个新颜色都和前面所有颜色差最远」的顺序排（OKLab 色差），
// 所以相邻的分类、同一张图里的任何两个分类都不会撞色；超过 48 个时用黄金角生成更多
const PALETTE = [
  '#1d78f1', '#9ed313', '#a20a01', '#ff95d9', '#097f1b', '#14d3f7', '#791ea3', '#d37812',
  '#cc3a92', '#085b87', '#04aa8c', '#9a9bfd', '#8a600a', '#f7ae0c', '#9257e0', '#929b0f',
  '#f44f62', '#2f40c2', '#12deaa', '#970767', '#148baa', '#da78f8', '#fda293', '#0b6545',
  '#24af32', '#2cb2fe', '#c01249', '#da3e05', '#96c0fe', '#a32b9e', '#fe70a3', '#fd7c5a',
  '#d2a8fd', '#5b5905', '#016abe', '#c4a601', '#1dbec3', '#847efe', '#834105', '#ae4104',
  '#5d4ed6', '#d958c0', '#0d9558', '#937c05', '#0ec777', '#678c01', '#2094fe', '#617209',
];

const GOLDEN_ANGLE = 137.508;

export const chartColor = (index: number): string => {
  if (index < PALETTE.length) return PALETTE[index];
  const hue = (index * GOLDEN_ANGLE) % 360;
  const light = 42 + ((index * 7) % 3) * 8;
  return `hsl(${hue.toFixed(0)}, 65%, ${light}%)`;
};

// 饼图数据：按金额从大到小排，大的分类拿到最容易区分的颜色
export const sortForPie = <T extends { value: number }>(data: T[]): T[] =>
  [...data].sort((a, b) => b.value - a.value);

// 仪表板的分类色：深色 / 浅色各一组，都用 dataviz 校验脚本验过（色盲可分辨、和背景对比够）。
// 只有 7 个固定颜色，第 8 个起并进「其他」（灰色），不再生成新颜色。
const CATEGORY_COLORS = {
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9'],
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6'],
};
const OTHER_COLOR = { dark: '#6f7487', light: '#9aa0ae' };
// 收入 / 开销、盈 / 亏：一冷一暖，红绿色盲也分得出
const POLARITY_COLORS = {
  dark: { positive: '#199e70', negative: '#d95926' },
  light: { positive: '#1baf7a', negative: '#eb6834' },
};
const ACCENT_COLOR = { dark: '#6d8dff', light: '#4f7dff' };

export const MAX_CATEGORY_SLICES = CATEGORY_COLORS.dark.length;

export const chartTheme = (theme: 'dark' | 'light') => ({
  categories: CATEGORY_COLORS[theme],
  other: OTHER_COLOR[theme],
  accent: ACCENT_COLOR[theme],
  ...POLARITY_COLORS[theme],
});
