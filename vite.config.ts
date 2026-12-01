import { defineConfig } from 'vitest/config';

// GitHub Pages（cognitive-exploration.github.io/drawer/）に合わせる。開発中はルートで配る
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/drawer/' : '/',
  build: { target: 'es2022', cssMinify: true, assetsInlineLimit: 100_000 },
}));
