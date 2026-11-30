import { defineConfig } from 'vitest/config';

// GitHub Pages（so03.github.io/cognitive-exploration-drawer/）に合わせる。開発中はルートで配る
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/cognitive-exploration-drawer/' : '/',
  build: { target: 'es2022', cssMinify: true, assetsInlineLimit: 100_000 },
}));
