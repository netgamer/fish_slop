import { defineConfig } from 'vitest/config';

// BASE_PATH lets the GitHub Pages build serve from /<repo>/ while dev stays at /.
export default defineConfig({
  // GitHub Pages 는 /fish_slop/ 하위 경로로 서빙되므로 기본 base 를 저장소명으로 둔다.
  // (예전 기본값 '/' 때문에 배포본이 /assets/… 루트 절대경로를 참조해 CSS·JS 가 404 났다)
  base: process.env.BASE_PATH ?? '/fish_slop/',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
