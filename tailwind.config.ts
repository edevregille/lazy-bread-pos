import type { Config } from "tailwindcss";

// Lazy Bread brand, matching lazy-bread-web (tailwind.config.ts / globals.css).
// The POS components use Tailwind's blue / gray / violet classes; redefining those
// scales here puts the whole console on the brand without editing every component:
//   blue   -> coral (primary: buttons, selection, links). 600 = #B62F2B, the web's
//             fill under white text; 500 = #E0443F, the web's accent.
//   gray   -> warm neutrals (cream #FAF8F5, beige #F5F3F0, cinnamon #8B7D6B, earth brown #5C4A3A)
//   violet -> sage (#9CAF88), used for orders paid outside Stripe
//   green  -> a softer, warmer green (success / delivered), so it sits with the palette
// amber / yellow / red keep Tailwind's defaults: they mean adjusted / pending / error.
const coral = {
  50: "#FDF3F0",
  100: "#FBE4DC",
  200: "#F6C6B9",
  300: "#EE9F8F",
  400: "#E76D62",
  500: "#E0443F",
  600: "#B62F2B",
  700: "#8F2622",
  800: "#74201C",
  900: "#5A1A17",
  950: "#3A100E",
};

const warm = {
  50: "#FAF8F5",
  100: "#F5F3F0",
  200: "#EAE2D8",
  300: "#D9CEC1",
  400: "#B0A291",
  500: "#8B7D6B",
  600: "#6E6152",
  700: "#5C4A3A",
  800: "#43362B",
  900: "#2E251E",
  950: "#1F1A15",
};

const sage = {
  50: "#F4F7F1",
  100: "#E6EDE0",
  200: "#CEDBC3",
  300: "#B3C6A3",
  400: "#9CAF88",
  500: "#7F956B",
  600: "#647A52",
  700: "#4F6141",
  800: "#3F4E35",
  900: "#33402C",
  950: "#1B2317",
};

const leaf = {
  50: "#F1F8F2",
  100: "#E3F1E4",
  200: "#C5E2C8",
  300: "#9DCBA3",
  400: "#6FB27B",
  500: "#4C9A5E",
  600: "#3D8350",
  700: "#31693F",
  800: "#28543A",
  900: "#214530",
  950: "#10261A",
};

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        blue: coral,
        gray: warm,
        violet: sage,
        green: leaf,
        bakery: {
          cream: "#FAF8F5",
          beige: "#F5F3F0",
          brown: "#5C4A3A",
          cinnamon: "#8B7D6B",
          gold: "#C9A961",
          sage: "#9CAF88",
          primary: "#E0443F",
          "primary-dark": "#B62F2B",
          "primary-deep": "#8F2622",
          "primary-light": "#FBE4DC",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-playfair)", "Playfair Display", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;
