import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Installable app + offline shell. The service worker caches the built app files; Firebase
// traffic is never cached here (Firestore keeps its own offline copy of the data).
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/*.png"],
      manifest: {
        name: "Spendly · Expense Tracker",
        short_name: "Spendly",
        description: "A colorful personal expense tracker",
        start_url: "/",
        display: "standalone",
        background_color: "#6a11cb",
        theme_color: "#6a11cb",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: {
        navigateFallback: "/index.html",
        runtimeCaching: [
          { urlPattern: ({ url }) => url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com",
            handler: "CacheFirst", options: { cacheName: "fonts", expiration: { maxEntries: 20 } } }
        ]
      }
    })
  ],
  build: { sourcemap: true }
});
