/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Premium theme: warm reds + charcoal, mobile-first (Architecture §9)
      colors: {
        brand: {
          50: '#FEF2F2',
          100: '#FDE3E1',
          200: '#FBC7C2',
          300: '#F79E96',
          400: '#F1685C',
          500: '#E23B2E', // primary warm red — CTAs, brand accents
          600: '#C4281D', // hover / emphasis
          700: '#A31F16',
          800: '#861D16',
          900: '#701D18',
          950: '#3D0B08',
        },
        charcoal: {
          50: '#F6F6F5',
          100: '#E7E7E5',
          200: '#D0D0CD',
          300: '#B0B0AB',
          400: '#898984',
          500: '#6E6E69',
          600: '#585854',
          700: '#474744',
          800: '#363634',
          900: '#242423',
          950: '#161615',
        },
        cream: '#FAF7F2', // page background — warm, food-friendly
      },
      fontFamily: {
        display: ['Poppins', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        xl: '1rem',
        '2xl': '1.25rem',
      },
      boxShadow: {
        card: '0 1px 3px rgba(22, 22, 21, 0.08), 0 4px 16px rgba(22, 22, 21, 0.06)',
      },
    },
  },
  plugins: [],
}
