import { expect,test } from '@playwright/test';

test.use({reducedMotion:'reduce'});

test('demo accounts open their workspaces and switch between session types',async({page})=>{
  await page.goto('/account');
  const accounts=page.getByLabel('Presentation account');
  const open=async(identifier:string,path:string)=>{
    await expect(accounts).toBeVisible();
    await accounts.selectOption(identifier);
    await page.getByRole('button',{name:'Use this demo account'}).click();
    await expect(page).toHaveURL(new RegExp(path+'$'));
  };

  await open('buyer@karigar.local','/orders');
  await page.goto('/account');
  await open('demo-meera','/studio');
  await expect(page.getByText('Meera Vankar',{exact:true})).toBeVisible();
  await page.goto('/account');
  await open('demo-lakshmi','/studio');
  await expect(page.getByText('Lakshmi Rao',{exact:true})).toBeVisible();
  await page.goto('/account');
  await open('coordinator@karigar.local','/coordinator');
  await expect(page.getByRole('link',{name:'Maker operations'})).toBeVisible();
  await page.goto('/account');
  await open('admin@karigar.local','/admin');
  await expect(page.getByRole('link',{name:/Makers & products/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Calls & payments/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Configure policies/})).toHaveCount(0);
});
