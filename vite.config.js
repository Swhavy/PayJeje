import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import svgr from "vite-plugin-svgr";
import path from "path";
import { createServer } from "./server/index.js";

const _dirname = path.dirname(new URL(import.meta.url).pathname);

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    watch: {
      ignored: [
        "**/test-results/**",
        "**/playwright-report/**",
        "**/dist/**",
        "**/.system_generated/**",
        "**/functions/**",
      ],
    },
    fs: {
      allow: [
        path.resolve(_dirname, "client"),
        path.resolve(_dirname, "shared"),
        path.resolve(__dirname, ".."),
      ],
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "server/**"],
    },
  },
  build: {
    outDir: "dist/spa",
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (!normalized.includes("/node_modules/")) return undefined;

          if (
            normalized.includes("/node_modules/firebase/") ||
            normalized.includes("/node_modules/@firebase/")
          ) {
            return "vendor-firebase";
          }
          if (
            normalized.includes("/node_modules/recharts/") ||
            normalized.includes("/node_modules/chart.js/") ||
            normalized.includes("/node_modules/react-chartjs-2/") ||
            normalized.includes("/node_modules/d3-") ||
            normalized.includes("/node_modules/victory-vendor/")
          ) {
            return "vendor-charts";
          }
          if (
            normalized.includes("/node_modules/framer-motion/") ||
            normalized.includes("/node_modules/motion/")
          ) {
            return "vendor-motion";
          }
          if (
            normalized.includes("/node_modules/jspdf/") ||
            normalized.includes("/node_modules/html2canvas/") ||
            normalized.includes("/node_modules/html-to-image/") ||
            normalized.includes("/node_modules/canvg/") ||
            normalized.includes("/node_modules/dompurify/")
          ) {
            return "vendor-pdf-canvas";
          }
          if (
            normalized.includes("/node_modules/html5-qrcode/") ||
            normalized.includes("/node_modules/qrcode.react/")
          ) {
            return "vendor-qr";
          }
          if (normalized.includes("/node_modules/@radix-ui/")) {
            return "vendor-radix";
          }
          if (
            normalized.includes("/node_modules/three/") ||
            normalized.includes("/node_modules/@react-three/")
          ) {
            return "vendor-three";
          }
          if (
            normalized.includes("/node_modules/react/") ||
            normalized.includes("/node_modules/react-dom/") ||
            normalized.includes("/node_modules/react-router/") ||
            normalized.includes("/node_modules/react-router-dom/") ||
            normalized.includes("/node_modules/react-redux/") ||
            normalized.includes("/node_modules/@reduxjs/toolkit/") ||
            normalized.includes("/node_modules/redux-persist/") ||
            normalized.includes("/node_modules/@tanstack/react-query/") ||
            normalized.includes("/node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          return undefined;
        },
      },
    },
  },
  test: {
    include: [
      "client/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}",
      "shared/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}",
    ],
  },
  plugins: [svgr(), react(), expressPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./client"),
      "@shared": path.resolve(import.meta.dirname, "./shared"),
    },
  },
}));

function expressPlugin() {
  return {
    name: "express-plugin",
    apply: "serve", // Only apply during development (serve mode)
    configureServer(server) {
      const app = createServer();
      // Add Express app as middleware to Vite dev server
      server.middlewares.use(app);
    },
  };
}
