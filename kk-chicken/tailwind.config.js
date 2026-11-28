/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Approved UI design system (download/kk-chicken-mockups/assets/style.css):
      // premium rose/red palette, mobile-first storefront.
      // NOTE: the admin panel keeps using the original brand/charcoal scales
      // below — its look is intentionally unchanged.
      colors: {
        kk: {
          bg: '#FFF6F7', // page background
          surface: '#FFFFFF',
          ink: '#2E1216', // primary text
          'ink-2': '#5C3A42', // secondary text
          muted: '#9B7A81', // muted text
          line: '#F5DFE3', // hairlines / borders
          red: '#C21E3C', // primary brand red
          'red-deep': '#9C1230', // deep red (text on pink-soft)
          pink: '#F9D9DF', // chip / soft border
          'pink-soft': '#FDF0F2', // soft fill
          green: '#1FA855',
          'green-deep': '#128C46',
          amber: '#E8930C',
        },
        brand: {
          50: '#FEF2F2',
          100: '#FDE3E1',
          200: '#FBC7C2',
          300: '#F79E96',
          400: '#F1685C',
          500: '#E23B2E', // primary warm red — admin panel only
          600: '#C4281D',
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
        cream: '#FAF7F2',
      },
      fontFamily: {
        display: ['Poppins', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        xl: '1rem',
        '2xl': '1.25rem',
        'kk-lg': '22px',
        'kk-md': '16px',
        'kk-sm': '12px',
      },
      backgroundImage: {
        'kk-grad': 'linear-gradient(135deg, #E23A55 0%, #B01431 100%)',
        'kk-grad-green': 'linear-gradient(135deg, #2BB65C, #128C46)',
      },
      boxShadow: {
        card: '0 1px 3px rgba(22, 22, 21, 0.08), 0 4px 16px rgba(22, 22, 21, 0.06)',
        'kk': '0 10px 30px rgba(178, 20, 49, 0.10)',
        'kk-sm': '0 4px 14px rgba(178, 20, 49, 0.08)',
        'kk-btn': '0 8px 20px rgba(178, 20, 49, 0.32)',
        'kk-banner': '0 14px 30px rgba(178, 20, 49, 0.28)',
        'kk-wa': '0 8px 18px rgba(18, 140, 70, 0.30)',
      },
    },
  },
  plugins: [],
}
