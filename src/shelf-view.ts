import {
  Shelf,
  makeSlot,
  openSlot,
  parseEntry,
  compatible,
  label,
  locked,
  privateHand,
  type Row,
  type Entry,
} from './shelf';
import { resolveSave, type Session } from './autosave';
import { missionName } from './campaign';
import { skirmishMission, turnNames } from './victory';
import type { Pack } from './types';
import { Practice } from './practice';
import { $, dialog, esc, icon } from './ui';

const shelf = new Shelf();

interface Options {
  current: Session | Practice;
  cursor: number | null;
  restore: (data: ReturnType<typeof openSlot>) => void;
  back: () => void;
}
function detail(e: Entry) {
  if ('drill' in e.data) return e.data.drill.history.length ? 'Decision made' : 'Awaiting order';
  const { position: t } = e.data.save;
  return (
    (privateHand(e) ? 'Hotseat · ' : '') +
    'Decision ' +
    (e.data.cursor ?? t.revision) +
    ' / ' +
    t.revision
  );
}
function lineage(pack: Pack, branch: boolean) {
  const mission = missionName(pack);
  if (mission) return mission + ' · ' + (branch ? 'Mission branch' : 'Original mission');
  const rematch = skirmishMission(pack);
  if (rematch)
    return rematch + ' · Modified rematch' + (branch ? ' branch' : '') + ' · Campaign unchanged';
  const modified =
    pack.rules.id.includes('.skirmish.') || !!pack.rules.facing || pack.id.startsWith('custom.');
  return modified
    ? branch
      ? 'Modified skirmish branch'
      : 'Modified skirmish'
    : branch
      ? 'Branch'
      : 'Original skirmish';
}
function entryMarkup(row: Row, i: number) {
  const e = row.slot;
  const readable = e && compatible(e);
  const pack = readable && 'save' in e.data ? resolveSave(e.data.save) : undefined;
  const kind = e && pack ? lineage(pack, label(e) === 'Branch') : e ? label(e) : 'Recovery';
  const variant = pack
    ? [
        pack.presentation?.title,
        turnNames[pack.rules.turns ?? 'classic'],
        pack.rules.balance ? 'Balance trial' : '',
        pack.rules.facing ? 'Directional armor' : '',
        pack.rules.elimination ? 'Elimination' : pack.rules.goal + ' VP',
        pack.rules.rounds + (pack.rules.rounds === 1 ? ' round' : ' rounds'),
      ]
    : [];
  const button = (key: string, name: string) => `<button data-entry="${key}">${name}</button>`;
  return `<article class="slot" data-index="${i}">
  <small>${esc([kind, ...variant, e && detail(e)].filter(Boolean).join(' · '))}${readable ? '' : ' · Incompatible'}</small>
  <b>${esc(e?.name ?? 'Unreadable save')}</b>
  ${e ? `<p>${esc(e.rules)} · ${esc(e.pack)} · ${esc(e.content)}</p>` : ''}
  <div>${readable ? button('restore', 'Restore') : ''}${e ? button('rename', 'Rename') : ''}
   ${!locked(row) ? button('export', 'Export') : ''}${button('remove', 'Remove')}</div></article>`;
}
export function showShelf(opts: Options, message = '') {
  const { current, cursor } = opts;
  const drill = current instanceof Practice;
  const suggested = drill
    ? current.lesson.title
    : (missionName(current.game.contentPack()) ??
        skirmishMission(current.game.contentPack()) ??
        'Skirmish') +
      (current.game.branch ? ' branch' : '') +
      ' · Round ' +
      current.game.view().round +
      ' · ' +
      (cursor ?? current.game.length);
  let rows: Row[] = [];
  try {
    rows = shelf.rows();
  } catch {
    message = 'This browser has blocked local storage.';
  }
  dialog(
    'Save shelf',
    `<section id="shelf">
  <p>Named copies stay in this browser. Restoring a match keeps a copy of your current game. Practice runs separately.</p>
  <form id="newslot"><input maxlength="48" required aria-label="Save name" value="${esc(suggested.slice(0, 48))}">
   <button type="submit" class="primary">${icon('save')} Save copy</button></form>
  <div class="shelf-tools"><button data-entry="back">Game menu</button>
   <label>Import copy<input type="file" id="slot-import" accept=".json"></label></div>
  <p role="status" id="shelf-info">${esc(message)}</p>
  <div id="slots">${rows.map(entryMarkup).join('') || '<p>Save your first copy above.</p>'}</div>
  <p>Exports can include both hands and future draws. Unfinished hotseat games stay here. Keep private files on your device.</p>
 </section>`,
  );
  const host = $('shelf');
  const name = host.querySelector('input')!;
  const info = $('shelf-info');
  const save = $('newslot') as HTMLFormElement;
  const run = (fn: () => void) => {
    try {
      fn();
    } catch (err) {
      info.textContent =
        err instanceof DOMException
          ? 'Storage unavailable or full. No other slot was replaced.'
          : (err as Error).message;
      info.scrollIntoView({ block: 'nearest' });
    }
  };
  save.onsubmit = (e) => {
    e.preventDefault();
    run(() => {
      shelf.add(makeSlot(name.value, current, cursor));
      showShelf(opts, 'Saved a separate copy.');
    });
  };
  $('slot-import').onchange = async (event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 8_300_000) throw Error('File too large');
      const entry = parseEntry(await file.text());
      if (!host.isConnected) return;
      if (compatible(entry)) openSlot(entry);
      run(() => {
        shelf.add(entry);
        showShelf(opts, 'Imported a new copy.');
      });
    } catch {
      info.textContent = 'Choose a valid shelf export. Use Open recording for a match replay.';
    }
    input.value = '';
  };
  host.onclick = (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-entry]');
    if (!button) return;
    const key = button.dataset['entry'];
    if (key === 'back') {
      opts.back();
      return;
    }
    const article = button.closest<HTMLElement>('.slot')!;
    const row = rows[Number(article.dataset['index'])];
    if (!row) return;
    run(() => {
      shelf.check(row);
      switch (key) {
        case 'restore': {
          const data = openSlot(row.slot!);
          opts.restore(data);
          return;
        }
        case 'export': {
          if (locked(row)) return;
          const url = URL.createObjectURL(new Blob([row.raw], { type: 'application/json' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = 'Command-' + (row.slot?.created ?? 'recovery') + '.slot.private.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
          return;
        }
        case 'remove':
        case 'rename': {
          const rename = key === 'rename';
          article.innerHTML = `<form><b>${rename ? 'Rename' : 'Remove'} ${esc(row.slot?.name ?? 'this copy')}${rename ? '' : '?'}</b>
       ${rename ? `<input maxlength="48" required aria-label="New name" value="${esc(row.slot?.name)}">` : ''}
       <div><button type="button" data-entry="cancel">Cancel</button>
        <button type="submit">${rename ? 'Save name' : 'Remove copy'}</button></div></form>`;
          const f = article.querySelector('form')!;
          f.onsubmit = (ev) => {
            ev.preventDefault();
            run(() => {
              if (rename) shelf.rename(row, f.querySelector('input')!.value);
              else shelf.remove(row);
              showShelf(opts, rename ? 'Name updated.' : 'Copy removed.');
            });
          };
          if (rename) f.querySelector('input')!.select();
          else f.querySelector('button')!.focus();
          break;
        }
        case 'cancel':
          showShelf(opts);
          break;
      }
    });
  };
}
export { shelf };
