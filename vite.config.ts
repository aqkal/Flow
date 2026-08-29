import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative asset paths, so the built site works from any directory a static
// host drops it in rather than only from the root of a domain.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    // Not 5173: the version that talks to the API keeps that port, and both
    // should be able to run at once for a side-by-side comparison.
    port: 5174,
  },
});
