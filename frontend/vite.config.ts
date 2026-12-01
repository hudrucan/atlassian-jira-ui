import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { readFileSync } from "fs";

const pkg = JSON.parse(readFileSync("package.json", "utf-8"));

export default defineConfig({

  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // Changes every build: the persisted query cache is dropped when the app (and its API shapes) change.
    __BUILD_ID__: JSON.stringify(String(Date.now())),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Taskara",
        short_name: "Taskara",
        theme_color: "#09090b",
        background_color: "#09090b",
        display: "standalone",
        start_url: "/",
        icons: [
          {
            src: "/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2}"],
        // Web Push (push + notificationclick handlers), see public/push-sw.js.
        importScripts: ["push-sw.js"],
        // Never answer direct API navigations (e.g. an attachment opened in a new tab) with the SPA shell.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Attachment bytes can be large and are not needed offline — keep them out of the cache.
            // The notification stream (SSE) must never go through the cache: it is a long-lived connection.
            urlPattern: ({ url }) =>
              url.pathname.startsWith("/api/") &&
              !url.pathname.startsWith("/api/attachments/") &&
              url.pathname !== "/api/notifications/stream",
            handler: "NetworkFirst",
            options: {
              cacheName: "api-cache",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 24 * 60 * 60, // 24 hours
              },
              networkTimeoutSeconds: 5,
              cacheableResponse: {
                statuses: [200], // Only cache successful responses — never cache 401/500
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@tiptap") || id.includes("prosemirror")) return "vendor-tiptap";
            if (id.includes("@dnd-kit")) return "vendor-dnd";
            if (id.includes("@tanstack")) return "vendor-query";
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    allowedHosts: ["jira.huynm.dev"],
    proxy: {
      "/api": {
        target: "http://localhost:35400",
        changeOrigin: true,
      },
    },
  },
});
