import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { isApiBaseAllowedByCsp, resolveApiBase } from "./src/api/config.ts";

const configDir = path.dirname(fileURLToPath(import.meta.url));

function vercelCspGuardPlugin(env: Record<string, string>): Plugin {
  return {
    name: "c9-vercel-csp-guard",
    apply: "build",
    buildStart() {
      const apiBase = resolveApiBase(env.VITE_API_BASE_URL);
      if (!apiBase || apiBase.startsWith("/") || env.VITE_SKIP_VERCEL_CSP_CHECK === "1") {
        return;
      }
      const vercelPath = path.resolve(configDir, "../vercel.json");
      const vercelConfig = JSON.parse(readFileSync(vercelPath, "utf-8")) as {
        headers?: Array<{
          source?: string;
          headers?: Array<{ key?: string; value?: string }>;
        }>;
      };
      const cspHeaders = (vercelConfig.headers ?? [])
        .filter((entry) => entry.source === "/(.*)" || entry.source?.startsWith("/api"))
        .flatMap((entry) => entry.headers ?? [])
        .filter((header) => header.key?.toLowerCase() === "content-security-policy")
        .map((header) => header.value ?? "");
      if (cspHeaders.length === 0 || !cspHeaders.every((csp) => isApiBaseAllowedByCsp(apiBase, csp))) {
        this.error(
          `VITE_API_BASE_URL "${apiBase}" is blocked by vercel.json Content-Security-Policy connect-src. ` +
            "Add a same-origin /api/* rewrite in vercel.json and leave VITE_API_BASE_URL unset " +
            "(recommended; preserves connect-src 'self' and CI Invariant #7), " +
            "or set VITE_SKIP_VERCEL_CSP_CHECK=1 for non-Vercel deployments.",
        );
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, configDir, "VITE_");
  return {
    plugins: [react(), tailwindcss(), vercelCspGuardPlugin(env)],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:8000",
          changeOrigin: true,
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("demoSnapshot.json")) return "demo-snapshot";
            if (id.includes("node_modules/recharts") || id.includes("node_modules/d3-")) {
              return "vendor-charts";
            }
            if (id.includes("node_modules/lucide-react")) return "vendor-icons";
            if (
              id.includes("node_modules/react/") ||
              id.includes("node_modules/react-dom/") ||
              id.includes("node_modules/@tanstack/") ||
              id.includes("node_modules/zustand/")
            ) {
              return "vendor-react";
            }
            return undefined;
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/tests/setup.ts"],
      testTimeout: 15_000,
      include: ["src/tests/**/*.test.{ts,tsx}"],
    },
  };
});
