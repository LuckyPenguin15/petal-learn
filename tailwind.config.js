const v = (name) => ({ opacityValue }) =>
  opacityValue === undefined || opacityValue === '1' ? `var(--${name})` : `color-mix(in srgb, var(--${name}) calc(${opacityValue} * 100%), transparent)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Plus Jakarta Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        page: v('page'),
        card: v('card'),
        surface: v('surface'),
        field: v('field'),
        line: v('line'),
        hover: v('hover'),
        fg: v('fg'),
        muted: v('muted'),
        accent: v('accent'),
        'accent-hover': v('accent-hover'),
        'accent-ink': v('accent-ink'),
        'accent-soft': v('accent-soft'),
        good: v('good'),
        bad: v('bad'),
        'good-soft': v('good-soft'),
        'bad-soft': v('bad-soft'),
        track: v('track'),
      },
      transitionDuration: { DEFAULT: '200ms' },
    },
  },
  plugins: [],
}
