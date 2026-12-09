import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    proxy: {
      "/api": process.env.HANDOVR_DEV_API_URL ?? "http://127.0.0.1:3001",
      "/health": process.env.HANDOVR_DEV_API_URL ?? "http://127.0.0.1:3001",
    },
  },
  test: { environment: "jsdom", globals: true },
});
