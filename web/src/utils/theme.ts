export type Theme = 'dark' | 'light';

const STORAGE_KEY = 'MW_THEME';
const THEME_COLORS: Record<Theme, string> = { dark: '#07080d', light: '#f3f4fa' };

// Dark is the default look; the choice is remembered per browser
export function loadTheme(): Theme {
  return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
}

export function saveTheme(theme: Theme): void {
  localStorage.setItem(STORAGE_KEY, theme);
  applyTheme(theme);
}
