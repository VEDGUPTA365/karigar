import { expect,test,type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({reducedMotion:'reduce'});

test('UF-01 browses accessible craft and shop pages across viewport sizes',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{level:1})).toContainText('India, made by hand.');
  await expect(page.getByRole('link',{name:'Explore the collection'})).toBeVisible();
  const metrics=await page.evaluate(()=>({
    width:document.documentElement.scrollWidth,
    viewport:innerWidth,
    rounded:[...document.querySelectorAll('body *')].filter(element=>getComputedStyle(element).borderTopLeftRadius!=='0px').length,
  }));
  expect(metrics.width).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.rounded).toBe(0);
  const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
  expect(accessibility.violations).toEqual([]);
  await page.getByRole('link',{name:'Explore the collection'}).click();
  await expect(page.getByRole('heading',{name:'Shop',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'With the artisan',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Channapatna nesting canisters'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Natural-dye woven runner'})).toHaveCount(0);
});

test('Hindi switches language and preserves page geometry',async({page})=>{
  await page.goto('/');
  await page.getByRole('link',{name:'हिन्दी',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang','hi');
  await expect(page.getByRole('heading',{level:1})).toContainText('भारत, बना हाथों से।');
  await expect(page.getByRole('link',{name:'संग्रह देखें',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
});

async function login(page:Page,email:string) {
  await page.goto('/account');
  await page.getByRole('textbox',{name:'Email address'}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill('Karigar-demo-2026');
  await page.locator('form').getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sign out'})).toBeVisible();
}
test('UF-04 configures an order and drives maker acceptance and payment through the simulator',async({page,browser,baseURL})=>{
  await login(page,'buyer@karigar.local');
  await page.goto('/shop?type=made_for_you');
  await page.getByRole('link',{name:/Natural-dye woven runner/}).click();
  await page.getByRole('link',{name:'Configure your piece'}).click();
  await page.getByLabel('Dye palette').selectOption('madder');
  await page.getByLabel('Recipient name').fill('Browser Test');
  await page.getByLabel('Mobile number with +91').fill('+919123456789');
  await page.getByLabel('Address line 1').fill('12 Test Street');
  await page.getByLabel('City',{exact:true}).fill('Bhuj');
  await page.getByLabel('State',{exact:true}).fill('Gujarat');
  await page.getByLabel('Pincode').fill('370001');
  await page.getByRole('button',{name:'Send to maker'}).click();
  await expect(page.getByText('Waiting for the maker to accept',{exact:true})).toBeVisible();
  const orderId=page.url().split('/').pop();
  expect(orderId).toMatch(/^[0-9a-f-]{36}$/);
  const adminContext=await browser.newContext({baseURL});
  const admin=await adminContext.newPage();
  try {
    await login(admin,'admin@karigar.local');
    await admin.goto('/admin/simulation');
    const call=admin.locator('[data-testid^="call-"]').filter({hasText:orderId!}).first();
    await expect(call.getByRole('button',{name:'Accept',exact:true})).toBeVisible();
    await call.getByRole('button',{name:'Accept',exact:true}).click();
    await expect(page.getByText('Accepted · payment due',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Start simulated payment'}).click();
    const payment=admin.locator('[data-testid^="payment-"]').filter({hasText:orderId!}).first();
    await payment.getByRole('button',{name:'Success',exact:true}).click();
    await expect(page.getByText('In production',{exact:true})).toBeVisible();
  } finally {await adminContext.close();}
});
