/** @type {import('tailwindcss').Config} */
module.exports = {
    content: [
        './public/**/*.html',
        './public/shared/js/**/*.js'
    ],
    theme: {
        extend: {
            colors: {
                brand: {
                    50: '#f0f9ff',
                    100: '#e0f2fe',
                    500: '#0284c7',
                    600: '#0369a1',
                    700: '#075985'
                },
                accent: {
                    50: '#fff7ed',
                    100: '#ffedd5',
                    500: '#f97316',
                    600: '#ea580c'
                }
            },
            boxShadow: {
                soft: '0 18px 50px -24px rgba(2, 132, 199, 0.45)'
            }
        }
    },
    plugins: []
};