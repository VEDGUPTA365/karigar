import { defineConfig } from 'vitest/config';
export default defineConfig({
  test:{
    include:['apps/api/test/**/*.spec.ts'],
    fileParallelism:false,
    testTimeout:15000,
    env:process.env.KARIGAR_TEST_DATABASE_URL ? {DATABASE_URL:process.env.KARIGAR_TEST_DATABASE_URL} : {},
  },
});
