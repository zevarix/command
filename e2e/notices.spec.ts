import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

test('Pages and portable editions carry all software and font notices', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  const text = read('public/notices.txt');
  expect(text.length).toBeGreaterThan(0);
  expect(read('artifacts/pages-site/notices.txt')).toEqual(text);
  const embedded = /<template id="third-party-notices">([\s\S]*?)<\/template>/.exec(
    read('dist/Command.html'),
  );
  expect(embedded?.[1]?.trim()).toEqual(
    'Third-party software and fonts only.\n' +
      text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').trim(),
  );
});
