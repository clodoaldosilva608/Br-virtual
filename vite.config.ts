import { defineConfig } from "vite";

export default defineConfig({
  server: { port: 5173 },
  preview: { port: 4173 },
  build: {
    rollupOptions: {
      output: {
        // Refino 7: nenhum chunk inicial acima de 500 kB. Three,
        // builders do mundo e gameplay viram arquivos separados,
        // baixados em paralelo e cacheados entre deploys; modelos,
        // sinalizacao, vida e som ja sao import dinamico no main.
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "three";
          if (id.includes("/src/gameplay.ts")) return "gameplay";
          if (
            id.includes("/src/buildings.ts") ||
            id.includes("/src/streets.ts") ||
            id.includes("/src/tiles.ts") ||
            id.includes("/src/building-stream.ts") ||
            id.includes("/src/materials.ts") ||
            id.includes("/src/daylight.ts")
          ) return "world";
          return undefined;
        },
      },
    },
  },
});
