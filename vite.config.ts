import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Plain CSS only. Do not inherit an unrelated PostCSS setup from a parent workspace.
  css: { postcss: { plugins: [] } },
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
    watch: { ignored: ["**/work/**", "**/outputs/**", "**/.kite/**", "**/.kite-link/**", "**/.venv/**"] },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.pem",
        "**/.git/**",
        "**/.venv/**",
        "**/.kite/**",
        "**/.kite-link/**",
        "**/work/**",
        "**/outputs/**",
        "**/server/**",
      ],
    },
  },
});
