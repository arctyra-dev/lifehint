import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({ resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } }, test: { environment: "node", fileParallelism: false, include: ["tests/**/*.test.ts", "src/**/*.test.ts"], exclude: ["node_modules", ".worktrees", ".local"], testTimeout: 15000 } });
