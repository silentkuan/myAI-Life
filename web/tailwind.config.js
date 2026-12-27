import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

// Every palette colour is a CSS variable, so the whole app follows the light/dark theme
// without each page needing `dark:` variants.

const HUES = ['slate', 'blue', 'green', 'red', 'orange', 'yellow', 'purple', 'indigo', 'emerald', 'amber', 'teal', 'pink', 'rose', 'cyan', 'sky', 'violet'];
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

// Dark theme: pale tints become deep tints and dark text shades become light ones
const DARK_SHADE = { 50: '950', 100: '900', 200: '800', 300: '700', 400: '400', 500: '500', 600: '500', 700: '400', 800: '300', 900: '200', 950: '100' };

// Dark theme neutrals: blue-tinted near-black surfaces up to near-white text
const DARK_GRAY = {
  50: '#10121a', 100: '#171a24', 200: '#232734', 300: '#343949', 400: '#6f7487', 500: '#8d92a3',
  600: '#a9adbb', 700: '#c9ccd6', 800: '#e7e9ef', 900: '#f5f6f9', 950: '#ffffff',
};

const toChannels = hex => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};

const palette = {};
const lightVars = {};
const darkVars = {};
for (const hue of ['gray', ...HUES]) {
  palette[hue] = {};
  for (const shade of SHADES) {
    const name = `--c-${hue}-${shade}`;
    palette[hue][shade] = `rgb(var(${name}) / <alpha-value>)`;
    lightVars[name] = toChannels(colors[hue][shade]);
    darkVars[name] = toChannels(hue === 'gray' ? DARK_GRAY[shade] : colors[hue][DARK_SHADE[shade]]);
  }
}

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: palette,
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'fade-in-up': { from: { opacity: '0', transform: 'translateY(12px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'fade-in-down': { from: { opacity: '0', transform: 'translateY(-12px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        float: { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-5px)' } },
        shimmer: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } },
      },
      animation: {
        'fade-in': 'fade-in 0.35s ease-out both',
        'fade-in-up': 'fade-in-up 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        'fade-in-down': 'fade-in-down 0.3s ease-out both',
        float: 'float 3s ease-in-out infinite',
        shimmer: 'shimmer 1.6s linear infinite',
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      // .palette-light: always-dark surfaces (e.g. the 3D body map) keep the normal palette in both themes
      addBase({ ':root': lightVars, '.dark': darkVars, '.palette-light': lightVars });
    }),
  ],
};
