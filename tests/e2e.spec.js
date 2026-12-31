// End-to-end tests in a real browser, run against the production build (vite preview).
// They run without Supabase, so sharing uses snapshot links.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', err => { throw err; });
});

test('home page loads and opens the studio', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /Your Thanksgiving/ })).toBeVisible();
  await page.getByRole('button', { name: /Create my table/ }).click();
  await expect(page.getByRole('heading', { name: 'Table studio' })).toBeVisible();
});

test('host decorates, shares, and a guest leaves a card', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  const placed = page.locator('#table-canvas .placed-item');
  expect(await placed.count()).toBeGreaterThan(4);

  await page.getByRole('button', { name: 'Share table' }).first().click();
  await page.locator('#host-name').fill('Test family');
  await page.getByRole('button', { name: /Get my share link/ }).click();
  const link = await page.locator('#share-url').inputValue();
  expect(link).toContain('#table=');

  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: /Test family/ })).toBeVisible();
  await expect(guest.locator('.placed-item')).toHaveCount(await placed.count());

  await guest.getByRole('button', { name: /Write a thank-you card/ }).click();
  await guest.locator('textarea[name=message]').fill('Thanks for dinner! <img src=x onerror=alert(1)>');
  await guest.locator('input[name=name]').fill('Sam');
  await guest.getByRole('button', { name: /Place card on table/ }).click();
  await expect(guest.locator('.card-sticker')).toHaveCount(1);

  await guest.locator('.card-sticker').click();
  await expect(guest.locator('.card-message')).toHaveText('Thanks for dinner! <img src=x onerror=alert(1)>');
  await expect(guest.locator('.card-message img')).toHaveCount(0);
});

test('the selected piece can move to the front and undo restores the layers', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  const front = page.getByRole('button', { name: 'Bring to front' });
  await expect(front).toBeDisabled();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  const pieces = page.locator('#table-canvas .placed-item');
  const layers = () => pieces.evaluateAll(nodes => nodes.map(el => [el.dataset.uid, Number(el.style.zIndex)]));
  const initial = await layers();
  const [firstUid] = initial[0];
  await pieces.first().click();
  await front.click();
  const raised = await layers();
  expect(raised.map(([uid]) => uid)).toEqual([...initial.slice(1).map(([uid]) => uid), firstUid]);
  expect(raised.at(-1)[1]).toBeGreaterThan(Math.max(...raised.slice(0, -1).map(([, z]) => z)));

  // Raising the top piece again does not consume an undo step.
  await front.click();
  await page.getByTitle('Undo', { exact: true }).click();
  expect(await layers()).toEqual(initial);
});

test('locked pieces cannot be added', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  const locked = page.locator('.food-card.locked').first();
  await expect(locked).toBeVisible();
  await locked.click();
  await expect(page.locator('.toast')).toContainText('unlocks after');
  await expect(page.locator('#table-canvas .placed-item')).toHaveCount(0);
});

test('menu, how it works and leaderboard open', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('button', { name: /How it works/ }).click();
  await expect(page.locator('.unlock-tiers > div')).toHaveCount(4);
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('button', { name: /Leaderboard/ }).click();
  await expect(page.getByRole('heading', { name: 'Most-loved tables' })).toBeVisible();
});

test('phone layout: no sideways scrolling and food stays on the table', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
  const canvas = await page.locator('#table-canvas').boundingBox();
  expect(Math.round(canvas.width / canvas.height * 10) / 10).toBe(1.5);
  for (const box of await page.locator('#table-canvas .placed-item').evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))) {
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    expect(cx).toBeGreaterThan(canvas.x);
    expect(cx).toBeLessThan(canvas.x + canvas.width);
    expect(cy).toBeGreaterThan(canvas.y);
    expect(cy).toBeLessThan(canvas.y + canvas.height);
  }
});

test('table names read naturally (no "family’s’s")', async ({ page }) => {
  const open = async (hostName) => {
    const payload = Buffer.from(JSON.stringify({ items: [], cards: [], gratitude: '', hostName }), 'utf8').toString('base64');
    await page.goto(`./#table=${payload}`);
    await page.reload();
    return (await page.locator('h1').textContent()).trim();
  };
  expect(await open('Fozhan’s family')).toBe('Fozhan’s family Thanksgiving table');
  expect(await open("Fozhan's family")).toBe("Fozhan's family Thanksgiving table");
  expect(await open('Chris')).toBe('Chris’s Thanksgiving table');
  expect(await open('The Lee family')).toBe('The Lee family’s Thanksgiving table');
});

test('phone: the card form fits and the send button is reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const payload = Buffer.from(JSON.stringify({ items: [], cards: [], gratitude: '', hostName: 'Phone family' }), 'utf8').toString('base64');
  await page.goto(`./#table=${payload}`);
  await page.reload();
  await page.getByRole('button', { name: /Write a thank-you card/ }).click();
  const send = page.getByRole('button', { name: /Place card on table/ });
  // Wait for the sheet's slide-up animation so we measure where it finally sits.
  await page.locator('.modal').evaluate(el => Promise.all(el.getAnimations().map(x => x.finished)));
  const box = await send.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(667);
  const sheet = await page.locator('.modal').boundingBox();
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.locator('textarea[name=message]').fill('From a phone');
  await send.click();
  await expect(page.locator('.card-sticker')).toHaveCount(1);
});

test('animations respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  await expect(page.locator('.burst')).toHaveCount(0);
  const anim = await page.locator('#table-canvas .placed-item.pop-in').first().evaluate(el => getComputedStyle(el).animationName);
  expect(anim).toBe('none');
});

test('animations play normally', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  await expect(page.locator('.burst span').first()).toBeAttached();
  await expect(page.locator('#table-canvas .placed-item.fx-steam').first()).toBeAttached();
});

test('share sheet: quick buttons, message templates and a make-your-own line', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: 'Share table' }).first().click();
  await page.locator('#host-name').fill('Lee family');
  await page.getByRole('button', { name: /Get my share link/ }).click();
  const msg = page.locator('#share-msg');
  await expect(msg).toContainText('Lee family');
  await expect(msg).toContainText('Make one here');
  await page.getByRole('button', { name: 'Coworkers' }).click();
  await expect(page.locator('#share-msg')).toContainText('make your own');
  const wa = await page.locator('[data-quick=whatsapp]').getAttribute('href');
  expect(wa).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(wa)).toContain('#table=');
  await expect(page.locator('[data-quick=email]')).toHaveAttribute('href', /^mailto:/);
  await expect(page.locator('[data-story]')).toBeVisible();
});

test('table settings: rename the table from the studio and the menu', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.locator('.settings-link').click();
  await page.locator('#settings-name').fill('Rivera family');
  await page.locator('[data-save-settings]').click();
  await expect(page.locator('.workspace-top h3')).toContainText('Rivera family’s Thanksgiving table');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.locator('.menu-list [data-menu=settings]').click();
  await expect(page.locator('#settings-name')).toHaveValue('Rivera family');
});

test('phone: undo and redo table edits until a new edit replaces the redo history', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  const pieces = page.locator('#table-canvas .placed-item');
  await expect(undo).toBeVisible();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeVisible();
  await expect(redo).toBeDisabled();

  await page.locator('[data-add=turkey]').click();
  await page.locator('[data-duplicate]').click();
  const ids = await pieces.evaluateAll(nodes => nodes.map(n => n.dataset.uid));
  expect(ids).toHaveLength(2);
  await undo.click();
  await expect(pieces).toHaveCount(1);
  await undo.click();
  await expect(pieces).toHaveCount(0);
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(pieces).toHaveAttribute('data-uid', ids[0]);
  await pieces.click(); // Selecting the restored piece isn't a new edit.
  await redo.click();
  await expect(pieces.nth(1)).toHaveAttribute('data-uid', ids[1]);
  await expect(redo).toBeDisabled();

  await undo.click();
  await page.locator('[data-rotate]').click();
  await expect(redo).toBeDisabled();
  await expect(pieces).toHaveCount(1);
});

test('a full drag is a single undoable and redoable edit', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.locator('[data-add=turkey]').click();
  const piece = page.locator('#table-canvas .placed-item');
  const position = () => piece.evaluate(el => [el.style.left, el.style.top]);
  const start = await position();
  const box = await piece.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 30, { steps: 5 });
  await page.mouse.up();
  const end = await position();
  expect(end).not.toEqual(start);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(await position()).toEqual(start);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(await position()).toEqual(end);
});

test('clear table asks first and Keep preserves pieces and undo history', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  const clear = page.locator('[data-clear]');
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  const pieces = page.locator('#table-canvas .placed-item');
  const ids = () => pieces.evaluateAll(nodes => nodes.map(el => el.dataset.uid));
  const before = await ids();

  await clear.click();
  const dialog = page.getByRole('alertdialog', { name: `Clear all ${before.length} pieces?` });
  await expect(dialog).toBeVisible();
  await expect(pieces).toHaveCount(before.length);
  const keep = dialog.getByRole('button', { name: 'Keep', exact: true });
  await expect(keep).toBeFocused();
  await expect(page.locator('main.studio-page')).toHaveAttribute('inert', '');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(keep).toBeFocused();
  await keep.click();
  await expect(dialog).toHaveCount(0);
  await expect(clear).toBeFocused();
  expect(await ids()).toEqual(before);

  // Cancelled confirmation must not add an undo step or discard redo.
  await page.getByTitle('Undo', { exact: true }).click();
  await expect(pieces).toHaveCount(0);
  await expect(clear).toBeDisabled();
  await page.getByTitle('Redo', { exact: true }).click();
  expect(await ids()).toEqual(before);
});

test('clear table only removes placed pieces on explicit confirmation and remains undoable', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  const pieces = page.locator('#table-canvas .placed-item');
  const count = await pieces.count();
  await page.getByRole('button', { name: /Write a thank-you card/ }).click();
  await page.locator('textarea[name=message]').fill('A card to keep');
  await page.getByRole('button', { name: /Place card on table/ }).click();
  const card = page.locator('.card-sticker');
  await expect(card).toHaveCount(1);

  await page.locator('[data-clear]').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(pieces).toHaveCount(0);
  await expect(card).toHaveCount(1);
  await expect(page.getByTitle('Undo', { exact: true })).toBeFocused();
  await page.getByTitle('Undo', { exact: true }).click();
  await expect(pieces).toHaveCount(count);
  await expect(card).toHaveCount(1);
  await page.getByTitle('Redo', { exact: true }).click();
  await expect(pieces).toHaveCount(0);
  await expect(card).toHaveCount(1);
});

test('clear table on a phone can be dismissed by Escape, backdrop or Close', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await page.getByRole('button', { name: /Create my table/ }).click();
  await page.getByRole('button', { name: /Build the ultimate feast/ }).click();
  const pieces = page.locator('#table-canvas .placed-item');
  const count = await pieces.count();
  const clear = page.locator('[data-clear]');
  const dialog = page.getByRole('alertdialog');
  const open = async () => { await clear.click(); await expect(dialog).toBeVisible(); };
  const unchanged = async () => {
    await expect(dialog).toHaveCount(0);
    await expect(pieces).toHaveCount(count);
    await expect(clear).toBeFocused();
  };
  await open();
  await page.keyboard.press('Escape');
  await unchanged();
  await open();
  await page.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } });
  await unchanged();
  await open();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await unchanged();
});
