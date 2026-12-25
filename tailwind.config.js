/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./web/index.html', './web/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: {
          50: '#FAF8F3',
          100: '#F4EFE6',
          200: '#EAE2D4',
          300: '#DDD2BF',
        },
        mint: {
          50: '#EDF9F5',
          100: '#D4F2E8',
          200: '#A9E4D2',
          300: '#72D1B8',
          400: '#3EB89C',
          500: '#1F9E84',
          600: '#167F6B',
          700: '#136657',
          800: '#135147',
          900: '#10423B',
          950: '#092723',
        },
        warm: {
          50: '#FFF7ED',
          100: '#FFEAD5',
          200: '#FED3AA',
          300: '#FDB474',
          400: '#F89242',
          500: '#EA7624',
          600: '#D05C15',
        },
        ink: {
          50: '#F4F7F6',
          100: '#E5ECEA',
          200: '#CBD9D5',
          300: '#A4B8B2',
          400: '#778E88',
          500: '#586E68',
          600: '#425550',
          700: '#30403C',
          800: '#212E2B',
          900: '#16211F',
          950: '#0D1514',
        },
        night: {
          bg: '#0E1716',
          surface: '#152220',
          elevated: '#1C2D2A',
          border: '#253935',
        },
      },
      borderRadius: {
        '3xl': '1.5rem',
        '4xl': '1.75rem',
      },
      boxShadow: {
        card: '0 1px 2px rgba(22, 33, 31, 0.04), 0 10px 26px -10px rgba(22, 33, 31, 0.09)',
        'card-dark': '0 1px 2px rgba(0, 0, 0, 0.35), 0 12px 28px -10px rgba(0, 0, 0, 0.5)',
        float: '0 12px 32px -8px rgba(22, 33, 31, 0.18), 0 2px 8px rgba(22, 33, 31, 0.06)',
        'float-dark': '0 14px 36px -8px rgba(0, 0, 0, 0.6), 0 2px 10px rgba(0, 0, 0, 0.35)',
        'glow-mint': '0 8px 22px -6px rgba(31, 158, 132, 0.42)',
        'glow-warm': '0 8px 22px -6px rgba(234, 118, 36, 0.36)',
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      keyframes: {
        'tab-enter': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'toast-in': {
          '0%': { opacity: '0', transform: 'translate(-50%, -10px) scale(0.96)' },
          '100%': { opacity: '1', transform: 'translate(-50%, 0) scale(1)' },
        },
        'scan-line': {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(420%)' },
        },
        'ai-flash': {
          '0%': { boxShadow: '0 0 0 0 rgba(31, 158, 132, 0.45)', backgroundColor: 'rgba(212, 242, 232, 0.55)' },
          '45%': { boxShadow: '0 0 0 4px rgba(31, 158, 132, 0.18)', backgroundColor: 'rgba(212, 242, 232, 0.32)' },
          '100%': { boxShadow: '0 0 0 0 rgba(31, 158, 132, 0)', backgroundColor: 'transparent' },
        },
        'pop-in': {
          '0%': { transform: 'scale(0.92)' },
          '60%': { transform: 'scale(1.04)' },
          '100%': { transform: 'scale(1)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'tab-enter': 'tab-enter 260ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'toast-in': 'toast-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'scan-line': 'scan-line 1.7s ease-in-out infinite',
        'ai-flash': 'ai-flash 1.5s cubic-bezier(0.22, 1, 0.36, 1) both',
        'pop-in': 'pop-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 1.8s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
