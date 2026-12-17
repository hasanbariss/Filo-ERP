// Tailwind derleme ayarı (önceden filoyonetim.html içindeki tailwind.config ile aynı).
// tailwind.css bu dosyadan üretilir: npm run build:css
// Sınıf eklediğinizde/değiştirdiğinizde tailwind.css'i yeniden üretip commit edin.
module.exports = {
    darkMode: 'class',
    content: ['./filoyonetim.html', './puantaj.html', './*.js', '!./tailwind.config.js', '!./service-worker.js'],
    // JS içinde parça parça kurulan sınıflar (evrak-arsivi.js: bg-${renk}-500)
    safelist: ['bg-gray-500', 'bg-red-500', 'bg-yellow-500', 'bg-green-500'],
    theme: {
        extend: {
            colors: {
                brand: {
                    50: 'hsl(var(--brand-50))',
                    100: 'hsl(var(--brand-100))',
                    200: 'hsl(var(--brand-200))',
                    300: 'hsl(var(--brand-300))',
                    400: 'hsl(var(--brand-400))',
                    500: 'hsl(var(--brand-500))',
                    600: 'hsl(var(--brand-600))',
                    700: 'hsl(var(--brand-700))',
                    800: 'hsl(var(--brand-800))',
                    900: 'hsl(var(--brand-900))',
                },
                danger: '#e11d48',
                surface: 'hsl(var(--surface))',
                'surface-text': 'hsl(var(--surface-text))',
                'card': 'hsl(var(--card))',
                'border-dim': 'hsl(var(--border-dim))',
            },
            fontFamily: {
                sans: ['DM Sans', 'Inter', 'system-ui', 'sans-serif'],
            },
            borderRadius: {
                'xl': '1rem',
                '2xl': '1.5rem',
            },
            animation: {
                'fade-in-up': 'fadeInUp 0.5s ease-out forwards',
                'blur-in': 'blurIn 0.3s ease-out forwards',
            },
            keyframes: {
                fadeInUp: {
                    '0%': { opacity: '0', transform: 'translateY(10px)' },
                    '100%': { opacity: '1', transform: 'translateY(0)' },
                },
                blurIn: {
                    '0%': { opacity: '0', filter: 'blur(4px)' },
                    '100%': { opacity: '1', filter: 'blur(0)' },
                }
            }
        }
    }
};
