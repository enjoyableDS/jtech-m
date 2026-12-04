/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./index.html",
    "./js/**/*.js"
  ],
  theme: {
    extend: {
      colors: {
        brand: "#1b4396",
        brandDark: "#122e69",
        brandLight: "#eef3fc"
      }
    }
  },
  plugins: []
};