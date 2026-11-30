import { SIGNED_IN } from '../harness/signed-in';
import { expect, test as setup } from './fixtures';

// Signs `DEFAULT_PERSON` in through the stand-in provider, as every journey starts
// (`playwright.config.ts`), and stores the browser's state for them.
setup('sign in', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Continue with Google' }).click();

  await expect(page.getByRole('link', { name: 'New Trip' })).toBeVisible();
  await page.context().storageState({ path: SIGNED_IN });
});
