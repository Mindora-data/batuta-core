import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#FFFFFF",
        soft: "#F5F5F5",
        ink: "#0A0A0A",
        muted: "#666666",
        line: "#E5E5E5",
        card: "#FFFFFF",
        accent: "#0A0A0A",
        "accent-soft": "#F5F5F5",
        pine: "#0A0A0A",
        good: "#0A0A0A",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 0 0 1px #E5E5E5",
      },
      // Visual base: 4 px grid (Tailwind default), 8 px on fields, 16 px on the big box, pills on filters.
      borderRadius: {
        field: "8px",
        box: "16px",
      },
      // Only short, calm movement: borders turn black and results appear softly.
      transitionDuration: {
        DEFAULT: "150ms",
      },
      transitionTimingFunction: {
        DEFAULT: "ease-out",
      },
    },
  },
  plugins: [],
};

export default config;
