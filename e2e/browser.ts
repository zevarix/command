import type { Page } from '@playwright/test';
import { saveKey, resolveSave, restore, type Save } from '../src/autosave';
import { parseEntry } from '../src/shelf';

// Runs inside the browser. Preserve the canvas receiver and every other context.
export function withoutWebGL2() {
  const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext');
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    value(this: HTMLCanvasElement, id: string, ...options: unknown[]): unknown {
      return id === 'webgl2' ? null : Reflect.apply(getContext, this, [id, ...options]);
    },
  });
}

export function writeStorage(page: Page, key: string, value: string) {
  return page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key, value });
}

// Validate against the game before inspecting the original bytes. Keep malformed
// save and recovery tests on raw localStorage reads.
export async function readSave(page: Page) {
  const raw = await page.evaluate((k) => localStorage.getItem(k), saveKey);
  if (raw === null) throw Error('Missing autosave');
  const save: unknown = JSON.parse(raw);
  assertSave(save);
  restore(resolveSave(save), save);
  return save;
}

function assertSave(value: unknown): asserts value is Save {
  if (
    !value ||
    typeof value !== 'object' ||
    !('format' in value) ||
    value.format !== 'command.autosave/1'
  ) {
    throw Error('Expected a Command save');
  }
  if (!('position' in value) || !('modes' in value)) throw Error('Incomplete autosave');
}

export async function shelfSaves(page: Page) {
  const rows = await page.evaluate(
    (k) =>
      Object.keys(localStorage)
        .filter((n) => n.startsWith(k + '.shelf.'))
        .map((n) => localStorage.getItem(n)),
    saveKey,
  );
  return rows.flatMap((raw) => {
    if (raw === null) throw Error('Missing shelf slot');
    const { data } = parseEntry(raw);
    return 'save' in data ? [data.save] : [];
  });
}
