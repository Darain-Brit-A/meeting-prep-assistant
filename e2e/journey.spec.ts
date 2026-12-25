import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

let page: Page;
const problems: string[] = [];

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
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
  await page.getByLabel('Title', { exact: true }).fill('Roadmap review');
  await page.getByLabel('Date').fill('2030-01-10');
  await page.getByLabel('Objective').fill('Agree the three Q1 priorities');
  await page.getByRole('checkbox', { name: 'Sample Person' }).check();
  await page.getByRole('button', { name: 'Create meeting' }).click();
  await expect(page.getByRole('heading', { name: 'Roadmap review' })).toBeVisible();

  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Roadmap decision');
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
  await expect(tab('Ask')).toHaveAttribute('aria-selected', 'true');
  await tab('Ask').press('ArrowLeft');
  await expect(tab('Follow-up')).toHaveAttribute('aria-selected', 'true');

  await page.getByLabel('Subject').fill('Not saved yet');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'People', exact: true }).click();
  await expect(page.getByLabel('Subject')).toHaveValue('Not saved yet');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
});

test('the browser Back button asks before dropping unsaved notes', async () => {
  await page.getByRole('link', { name: 'Workspace' }).click();
  await page.getByRole('link', { name: 'Roadmap decision' }).first().click();
  await tab('Notes').click();
  const notes = page.getByLabel('Meeting notes');
  const before = await notes.inputValue();
  await notes.fill('Typed during the meeting');

  const asked: string[] = [];
  page.once('dialog', (dialog) => { asked.push(dialog.message()); return dialog.dismiss(); });
  await page.evaluate(() => window.history.back());
  await expect.poll(() => asked).toEqual(['Leave without saving your changes?']);
  await expect(notes).toHaveValue('Typed during the meeting');
  await expect(page).toHaveURL(/\/meetings\/1/);

  await notes.fill(before);
  await tab('Follow-up').click();
});

test('schedules a follow-up meeting with the same people', async () => {
  await page.getByRole('link', { name: 'Schedule follow-up' }).click();
  // Wait for the new page: the agenda fields on the old one are also labelled "... title".
  await expect(page.getByRole('heading', { name: 'Schedule a follow-up' })).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Follow-up: Roadmap decision');
  await expect(page.getByRole('checkbox', { name: 'Sample Person' })).toBeChecked();
});

test('imports a calendar file, uploads a transcript, asks and searches', async () => {
  await page.goto('/calendar');
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:e2e-1', 'SUMMARY:Imported sync', 'DTSTART:20300301T100000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  await page.locator('input[type=file]').setInputFiles({ name: 'a.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
  await expect(page.getByRole('status')).toContainText('Imported 1 meeting');

  await page.goto('/meetings/1?tab=notes');
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Sample>The platypus launch is in March.</v>\n';
  await page.locator('input[type=file]').setInputFiles({ name: 'a.vtt', mimeType: 'text/vtt', buffer: Buffer.from(vtt) });
  await expect(page.getByLabel('Transcript', { exact: false }).last()).toHaveValue('Sample: The platypus launch is in March.');
  await page.getByRole('button', { name: 'Save notes' }).click();
  await expect(page.getByRole('button', { name: 'Save notes' })).toBeDisabled();

  await tab('Ask').click();
  await page.getByLabel('Question').fill('When is the launch?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'When is the launch?' })).toBeVisible();

  await page.goto('/history');
  await page.getByLabel('Search meetings').fill('nothing-matches-this');
  await expect(page.getByText('No matches')).toBeVisible();
});

test('the calendar names the zone of a meeting set elsewhere', async () => {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-15`;
  await page.request.post('/api/meetings', { data: { title: 'Island call', date, time: '09:00', timezone: 'Pacific/Kiritimati' } });
  await page.goto('/calendar');
  await expect(page.getByRole('link', { name: 'Island call' })).toContainText('09:00 (Pacific/Kiritimati)');
});

test('adding a name that already exists selects that person', async () => {
  await page.goto('/meetings/new');
  await expect(page.getByRole('checkbox', { name: 'Sample Person' })).toBeVisible();
  // The address tells one record from another with the same name.
  await expect(page.getByRole('checkbox', { name: /Sample Person.*sample@example\.com/ })).toBeVisible();
  const before = await page.getByRole('checkbox').count();
  await page.getByLabel('New participant name').fill('  sample person ');
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('checkbox', { name: 'Sample Person' })).toBeChecked();
  await expect(page.getByLabel('New participant name')).toHaveValue('');
  expect(await page.getByRole('checkbox').count()).toBe(before);
});

test('an agenda item without minutes is explained in plain words', async () => {
  await page.goto('/meetings/1?tab=agenda');
  await page.getByLabel('Item 1 minutes').fill('');
  await page.getByRole('button', { name: 'Save agenda' }).click();
  await expect(page.getByRole('tabpanel').getByRole('alert')).toHaveText('Item 1 needs a title and at least 1 minute.');
});

const PATHS = ['/', '/calendar', '/people', '/people/1', '/actions', '/history', '/integrations', '/meetings/new', '/meetings/1',
  '/meetings/1?tab=people', '/meetings/1?tab=agenda', '/meetings/1?tab=notes', '/meetings/1?tab=follow-up', '/meetings/1?tab=ask'];

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no automatically detectable accessibility faults in ${colorScheme} mode`, async () => {
    test.setTimeout(180_000); // axe runs on every page
    await page.emulateMedia({ colorScheme });
    const faults: string[] = [];
    for (const path of PATHS) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('.loading')).toHaveCount(0);
      const { violations } = await new AxeBuilder({ page }).analyze();
      faults.push(...violations.map((v) => `${path} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`));
    }
    expect(faults).toEqual([]);
  });
}

// axe skips the highlighter because it is drawn as a gradient, so check its words here.
test('highlighted words stay dark on the marker in dark mode', async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/meetings/1');
  await expect(page.locator('mark').first()).toHaveCSS('color', 'rgb(22, 35, 61)');
});

test('every page fits a phone and logs no errors', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of PATHS) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(375);
  }
  expect(problems).toEqual([]);
});
