import { defineConfig,devices } from '@playwright/test';

const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
export default defineConfig({
  testDir:'./e2e',fullyParallel:false,workers:1,timeout:90_000,
  expect:{timeout:12_000},
  use:{
    baseURL:process.env.KARIGAR_E2E_URL ?? 'http://localhost:3000',
    launchOptions:executablePath?{executablePath}:undefined,
    trace:'retain-on-failure',
  },
  projects:[
    {name:'desktop',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900}}},
    {name:'tablet',use:{...devices['Desktop Chrome'],viewport:{width:820,height:1180}}},
    {name:'mobile',use:{...devices['Desktop Chrome'],viewport:{width:360,height:800}}},
  ],
});
