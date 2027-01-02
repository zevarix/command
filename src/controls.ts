import './controls.css';
import { $ } from './ui';

// Route every input through the same enabled, visible controls as mouse and touch.
// Only the board's buttons persist across turns. Resolve everything else at use time.
const panel = () => document.querySelector<HTMLDialogElement>('#panel[open]');
const veil = () => ($('veil').firstElementChild ? $('veil') : null);
const active = () => document.activeElement as HTMLElement | null;
const visible = (el: HTMLElement) =>
  !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0;
const list = (root: Element, selector = 'button,summary,input,select') =>
  [...root.querySelectorAll<HTMLElement>(selector)].filter(visible);
function focus(el?: HTMLElement | null) {
  if (!el || !visible(el)) return;
  el.focus({ preventScroll: true });
  if (!el.matches('.tile')) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function board() {
  const map = $('projection');
  focus(
    map.querySelector<HTMLElement>('.tile.active') ??
      map.querySelector<HTMLElement>('[tabindex="0"]'),
  );
}
function hand() {
  const choices = list($('hand'));
  focus(choices.find((b) => b.getAttribute('aria-pressed') === 'true') ?? choices[0]);
}
function inspect() {
  list($('ticker'), '[data-do=inspect],[data-do=hint]')[0]?.click();
}
function orders() {
  const options = list($('orders'));
  focus(options.find((b) => b.matches('[data-kind=decline].primary')) ?? options[0]);
}
const shortcuts: Record<string, () => void> = { g: board, h: hand, i: inspect, o: orders };
const arrow = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
function send(key: string) {
  const target = active() ?? document.body;
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}
function shift(items: HTMLElement[], step: number) {
  if (!items.length) return;
  const at = items.indexOf(active()!);
  focus(items[at < 0 ? 0 : (at + step + items.length) % items.length]);
}
function adjust(el: HTMLElement, step: number) {
  if (el instanceof HTMLSelectElement)
    el.selectedIndex = Math.max(0, Math.min(el.length - 1, el.selectedIndex + step));
  else if (el instanceof HTMLInputElement && el.type === 'range') {
    el.stepUp(step * (el.hasAttribute('data-audio') ? 5 : 1));
  } else return false;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  if (!el.isConnected && el.id) focus($(el.id));
  return true;
}
function navigate(index: number) {
  const modal = panel() ?? veil();
  const el = active();
  const step = index === 12 || index === 14 ? -1 : 1;
  if (index >= 14 && el && (!modal || modal.contains(el)) && adjust(el, step)) return;
  if (modal) {
    shift(list(modal), step);
    return;
  }
  if (el?.matches('.tile')) {
    const key = arrow[index - 12];
    if (key) send(key);
    return;
  }
  if ($('game').hasAttribute('data-lesson') && el?.closest('#hand,#orders,#ticker')) {
    shift(list($('game'), '#orders button,#hand button,#ticker button'), step);
    return;
  }
  const area = el?.closest('#hand,#orders,#ticker,#camera,#navbuttons,#tactics,#power');
  if (area) {
    shift(list(area), step);
    return;
  }
  board();
}
function press(index: number) {
  const dialog = panel(),
    overlay = dialog ?? veil(),
    el = active();
  if (index >= 12 && index <= 15) {
    navigate(index);
    return;
  }
  if (overlay) {
    if (index === 1 && dialog) {
      const cancel = list(dialog, '[data-do=close]')[0];
      if (cancel) cancel.click();
      else dialog.close();
    } else if (index === 0) {
      if (el && overlay.contains(el) && el.matches('button,summary,input:not([type=range])'))
        el.click();
      else focus(list(overlay)[0]);
    } else if (index === 4 || index === 5) shift(list(overlay), index === 4 ? -1 : 1);
    return;
  }
  switch (index) {
    case 0:
      if (!el || !$('game').contains(el) || !el.matches('button')) {
        board();
        return;
      }
      el.click();
      if (el.hasAttribute('data-hand')) board();
      break;
    case 1:
      if ($('game').hasAttribute('data-lesson'))
        list($('ticker'), '[data-do=exit-lesson]')[0]?.click();
      else {
        send('Escape');
        board();
      }
      break;
    case 2:
      orders();
      break;
    case 3:
      inspect();
      break;
    case 4:
    case 5:
      send(index === 4 ? 'q' : 'e');
      board();
      break;
    case 6:
      hand();
      break;
    case 7:
      board();
      break;
    case 8: {
      list($('navbuttons'), '[data-do=manual]')[0]?.click();
      const help = panel()?.querySelector<HTMLDetailsElement>('.control-help');
      if (help) {
        help.open = true;
        focus(help.querySelector('summary'));
      }
      break;
    }
    case 9:
      list($('navbuttons'), '[data-do=menu]')[0]?.click();
      break;
  }
}

// Use the browser's standard mapping only. A held button must never confirm a
// second order, dismiss a reaction or reveal the next player's hand.
function pressed(pad: Gamepad) {
  const result = new Set<number>();
  for (let i = 0; i < 16; i++) if (pad.buttons[i]?.pressed) result.add(i);
  const [x = 0, y = 0] = pad.axes;
  if (Math.max(Math.abs(x), Math.abs(y)) > 0.6)
    result.add(Math.abs(x) > Math.abs(y) ? (x < 0 ? 14 : 15) : y < 0 ? 12 : 13);
  return result;
}
export function installControls() {
  const root = document.documentElement;
  const reset = () => {
    delete root.dataset['pad'];
  };
  document.addEventListener('pointerdown', reset, true);
  document.addEventListener('keydown', (e) => {
    if (e.isTrusted) reset();
    if (panel() || veil() || e.metaKey || e.altKey || e.ctrlKey || e.repeat) return;
    if (e.target instanceof Element && e.target.matches('input,select,textarea,[contenteditable]'))
      return;
    const action = shortcuts[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      action();
    }
  });
  if (!navigator.getGamepads) return;
  let frame = 0,
    repeatAt = 0;
  const held = new Map<number, Set<number>>();
  const wake = () => {
    if (!frame && !document.hidden) frame = requestAnimationFrame(poll);
  };
  function poll(time: number) {
    frame = 0;
    let pads: Gamepad[];
    try {
      pads = navigator.getGamepads().filter((pad): pad is Gamepad => pad?.mapping === 'standard');
    } catch {
      return;
    } // Browser permission or embedding policy can disable this API.
    if (!pads.length) {
      held.clear();
      reset();
      return;
    }
    let key: number | undefined;
    for (const pad of pads) {
      const now = pressed(pad),
        last = held.get(pad.index);
      held.set(pad.index, now);
      if (!last || !document.hasFocus()) continue;
      const edge = [...now].find((i) => !last.has(i));
      if (edge !== undefined) {
        key ??= edge;
        repeatAt = time + 400;
      } else if (now.size === 1 && time >= repeatAt) {
        const direction = [...now][0];
        if (direction !== undefined && direction >= 12) {
          key ??= direction;
          repeatAt = time + 145;
        }
      }
    }
    if (key !== undefined) {
      root.dataset['pad'] = '';
      press(key);
    }
    wake();
  }
  addEventListener('gamepadconnected', wake);
  addEventListener('gamepaddisconnected', (e) => held.delete(e.gamepad.index));
  addEventListener('blur', () => held.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      held.clear();
    } else wake();
  });
  wake();
}

// A long touch reads the same information as hovering. Cancel on movement or
// multi-touch and consume only the compatibility click for the held gesture.
export function holdToRead(
  root: HTMLElement,
  read: (e: PointerEvent) => void,
  signal?: AbortSignal,
) {
  const options = signal ? { signal } : {};
  let timer: number | undefined,
    start: PointerEvent | undefined,
    held = false;
  const cancel = () => {
    clearTimeout(timer);
    start = undefined;
  };
  root.addEventListener(
    'pointerdown',
    (e) => {
      cancel();
      held = false;
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      start = e;
      timer = window.setTimeout(() => {
        held = true;
        read(e);
      }, 475);
    },
    options,
  );
  root.addEventListener(
    'pointermove',
    (e) => {
      if (start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >= 5) cancel();
    },
    options,
  );
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    root.addEventListener(name, cancel, options);
  signal?.addEventListener('abort', cancel);
  root.addEventListener(
    'click',
    (e) => {
      if (!held || !e.detail) return;
      held = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { ...options, capture: true },
  );
}
