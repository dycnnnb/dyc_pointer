/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          glow: 'var(--accent-glow)',
        },
      },
      backdropBlur: {
        xs: '2px',
      },
      boxShadow: {
        glass: [
          'inset 0 1px 0 rgba(255, 255, 255, 0.10)',
          'inset 0 0 0 1px rgba(255, 255, 255, 0.06)',
          '0 1px 1px rgba(0, 0, 0, 0.18)',
          '0 10px 28px rgba(0, 0, 0, 0.36)',
          '0 28px 64px rgba(0, 0, 0, 0.22)',
        ].join(', '),
        halo: '0 0 24px 6px rgb(var(--accent-rgb) / 0.5), 0 0 64px 16px rgb(var(--accent-rgb) / 0.25)',
      },
      fontFamily: {
        sans: ['system-ui', '-apple-system', 'Segoe UI', 'Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
