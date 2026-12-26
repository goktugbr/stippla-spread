import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
export default defineConfig({ base: './', define: { __VER__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) }, clearScreen: false, server: { port: 5197, strictPort: true }, optimizeDeps: { exclude: ['harfbuzzjs'] }, build: { target: 'es2022', chunkSizeWarningLimit: 4000 }, test: { include: ['tests/**/*.test.ts'] } });
