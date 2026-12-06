import { expect,test } from '@playwright/test';

test('staff workspaces expose usable controls without changing existing records',async({page})=>{
  await page.goto('/account');
  await page.getByLabel('Email address',{exact:true}).fill('admin@karigar.local');
  await page.getByLabel('Password',{exact:true}).fill('Karigar-demo-2026');
  await page.getByRole('button',{name:'Sign in',exact:true}).last().click();
  await expect(page.getByRole('link',{name:'Administration',exact:true})).toBeVisible();
  await page.goto('/admin/users');
  await expect(page.getByRole('heading',{name:'Staff and local coordinators',exact:true})).toBeVisible();
  await expect(page.getByLabel('Initial password')).toBeVisible();
  await page.goto('/admin/makers');
  await page.getByText('Add a maker',{exact:true}).click();
  await expect(page.getByLabel('Maker name',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Manage maker',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Product catalogue',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Add a product',exact:true}).click();
  await expect(page.getByLabel('Buyer price (₹)',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  await page.goto('/admin/finance');
  await expect(page.getByRole('heading',{name:'Payments and ledger',exact:true})).toBeVisible();
  await page.goto('/admin/cases');
  await expect(page.getByRole('heading',{name:'Cases',exact:true})).toBeVisible();
  await page.goto('/studio/catalogue');
  await expect(page.getByRole('heading',{name:'Sign in to Maker Studio',exact:true})).toBeVisible();
});
