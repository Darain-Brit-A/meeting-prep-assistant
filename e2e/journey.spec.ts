import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

let page: Page;
const problems: string[] = [];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  // Catches hydration errors and anything the content security policy blocks.
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
});
test.afterAll(() => page.close());

const tab = (name: string) => page.getByRole('tab', { name });

test('first run explains what to do', async () => {
  await page.goto('/');
  await expect(page.getByText('Add the people you are meeting')).toBeVisible();
});

test('adds a person and creates and edits a meeting', async () => {
  await page.goto('/people');
  await page.getByLabel('Name').fill('Sample Person');
  await page.getByLabel('Email').fill('sample@example.com');
  await page.getByLabel('Background').fill('Owns the mobile roadmap for the company.');
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('link', { name: 'Sample Person' })).toBeVisible();

  await page.goto('/meetings/new');
  await page.getByLabel('Title').fill('Roadmap review');
  await page.getByLabel('Date').fill('2030-01-10');
  await page.getByLabel('Objective').fill('Agree the three Q1 priorities');
  await page.getByRole('checkbox', { name: 'Sample Person' }).check();
  await page.getByRole('button', { name: 'Create meeting' }).click();
  await expect(page.getByRole('heading', { name: 'Roadmap review' })).toBeVisible();

  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Title').fill('Roadmap decision');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Roadmap decision' })).toBeVisible();
});

test('generates and edits a brief', async () => {
  await page.getByRole('button', { name: 'Generate brief' }).click();
  await expect(page.getByText('[fake] Review progress')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Talking points').fill('My own talking point');
  await page.getByRole('button', { name: 'Save brief' }).click();
  await expect(page.getByText('My own talking point')).toBeVisible();
  await page.reload();
  await expect(page.getByText('My own talking point')).toBeVisible();
});

test('builds an agenda and exports it', async () => {
  await tab('Agenda').click();
  await page.getByRole('button', { name: 'Generate with AI' }).click();
  await page.getByLabel('Item 1 title').fill('Opening');
  await page.getByRole('button', { name: 'Save agenda' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export agenda' }).click();
  expect((await download).suggestedFilename()).toMatch(/^agenda-\d+\.md$/);
});

test('summarises notes, tracks actions and drafts the follow-up', async () => {
  await tab('Notes').click();
  await page.getByLabel('Meeting notes').fill('Sample will send the revised plan by 15 January.');
  await page.getByRole('button', { name: 'Summarise and extract actions' }).click();
  await expect(page.getByText('[fake] The team met')).toBeVisible();

  await tab('Follow-up').click();
  await page.getByRole('checkbox', { name: 'Done: [fake] Send the revised proposal' }).click();
  await expect(page.getByRole('checkbox', { name: 'Done: [fake] Send the revised proposal' })).toBeChecked();
  await page.getByRole('button', { name: 'Draft with AI' }).click();
  await page.getByLabel('Subject').fill('Edited subject');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
});

test('tabs work from the keyboard and unsaved edits are protected', async () => {
  await tab('Follow-up').press('Home');
  await expect(tab('Brief')).toBeFocused();
  await tab('Brief').press('ArrowLeft');
  await expect(tab('Follow-up')).toHaveAttribute('aria-selected', 'true');

  await page.getByLabel('Subject').fill('Not saved yet');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'People', exact: true }).click();
  await expect(page.getByLabel('Subject')).toHaveValue('Not saved yet');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
});

test('schedules a follow-up meeting with the same people', async () => {
  await page.getByRole('link', { name: 'Schedule follow-up' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Follow-up: Roadmap decision');
  await expect(page.getByRole('checkbox', { name: 'Sample Person' })).toBeChecked();
});

test('every page fits a phone and logs no errors', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ['/', '/calendar', '/people', '/people/1', '/actions', '/history', '/integrations', '/meetings/1']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(375);
  }
  expect(problems).toEqual([]);
});
