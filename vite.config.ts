import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    target: "es2022",
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [{ name: "editor-parsers", test: /node_modules[\\/]@lezer[\\/]/ }],
        },
      },
    },
  },
  server: {
    fs: { deny: [".env", ".env.*", "*.pem", "**/.git/**", "**/.kite/**", "**/work/**", "**/server/**"] },
  },
});
