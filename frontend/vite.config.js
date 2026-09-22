import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development, /api requests go to the FastAPI server so the browser never has CORS trouble.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
});
