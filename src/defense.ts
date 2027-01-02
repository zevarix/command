import { esc, icon } from './ui';
import type { Action } from './types';
import './defense.css';

const guardRule =
  'Take 1 less damage on the next hit this round, to a minimum of 1. Splash damage bypasses Guard.';
export function defenseButton(a: Action, range: number, guarded: boolean, primary: boolean) {
  const brace = a.kind === 'ability';
  const label = brace ? 'Brace' : 'Guard';
  const effect = brace ? (guarded ? 'Keep Guard' : 'Guard') + ' +1 range' : '−1 next hit';
  const description = brace
    ? (guarded ? 'You already have Guard. It won’t stack.' : 'Gain Guard.') +
      ' Get +1 range on your next shot this turn. Reach ' +
      (range + 1) +
      ' tiles instead of ' +
      range +
      '. Use your last AP to shoot.'
    : guardRule + ' Your range stays at ' + range + ' tiles.';
  const art = icon('shield') + (brace ? icon('aim') : '');
  return `<button data-action="${a.id}" data-kind="${a.kind}" data-defense="${label.toLowerCase()}"
  class="${primary ? 'primary' : ''}" aria-label="${label} · 1 AP · ${effect}" data-tip="${esc(description)}">
  <span class="defense-name">${art}${label}</span><span class="defense-effect">${effect}</span></button>`;
}

// A touch hold is inspection only. Suppress its synthesized click even on
// browsers that dispatch it after pointerup. A fresh press is always a new order.
export function orderTips() {
  const orders = document;
  const tip = document.createElement('div');
  tip.id = 'order-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);
  let current: HTMLButtonElement | undefined;
  let pending: number | undefined, linger: number | undefined;
  let held: HTMLButtonElement | undefined, press: PointerEvent | undefined;
  const button = (e: Event) =>
    (e.target as Element)?.closest?.<HTMLButtonElement>(
      'button[data-tip-name],button[data-defense]',
    );
  function hide() {
    clearTimeout(pending);
    clearTimeout(linger);
    current?.removeAttribute('aria-describedby');
    current = undefined;
    tip.hidden = true;
  }
  function place() {
    if (!current) return;
    if (!current.isConnected) {
      hide();
      return;
    }
    const r = current.getBoundingClientRect();
    const x = r.left + r.width / 2 - tip.offsetWidth / 2;
    const stack = current.closest('#orders')?.getBoundingClientRect();
    const side = stack && stack.left > tip.offsetWidth + 24 && stack.height > r.height + 16;
    const y = side
      ? stack.bottom - tip.offsetHeight
      : (stack?.top ?? r.top) - tip.offsetHeight - 10;
    tip.style.left =
      (side
        ? stack.left - tip.offsetWidth - 12
        : Math.max(8, Math.min(x, innerWidth - tip.offsetWidth - 8))) + 'px';
    tip.style.top =
      Math.max(6, Math.min(y < 5 ? r.bottom + 6 : y, innerHeight - tip.offsetHeight - 6)) + 'px';
  }
  function show(b: HTMLButtonElement) {
    hide();
    if (!b.isConnected) return;
    current = b;
    const name =
      b.dataset['tipName'] ?? (b.dataset['defense'] === 'brace' ? 'Brace · 1 AP' : 'Guard · 1 AP');
    const container = b.closest('dialog') ?? document.body;
    if (tip.parentNode !== container) container.appendChild(tip);
    tip.innerHTML = `<strong>${esc(name)}</strong>${esc(b.dataset['tip'])}`;
    tip.hidden = false;
    b.setAttribute('aria-describedby', tip.id);
    place();
  }
  orders.addEventListener('pointerover', (e) => {
    const b = button(e);
    if (b && e.pointerType === 'mouse' && current !== b) show(b);
  });
  orders.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'mouse' && current && !current.contains(e.relatedTarget as Node)) hide();
  });
  orders.addEventListener('focusin', (e) => {
    const b = button(e);
    if (b && !press) show(b);
  });
  orders.addEventListener('focusout', (e) => {
    if (button(e) === current) hide();
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      hide();
      held = undefined;
      press = undefined;
      const b = button(e);
      if (!b || e.pointerType === 'mouse' || !e.isPrimary) return;
      press = e;
      pending = window.setTimeout(() => {
        held = b;
        show(b);
      }, 450);
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (
        press?.pointerId === e.pointerId &&
        Math.hypot(press.clientX - e.clientX, press.clientY - e.clientY) > 10
      ) {
        held = button(press) ?? undefined;
        press = undefined;
        hide();
      }
    },
    true,
  );
  document.addEventListener(
    'pointerup',
    () => {
      clearTimeout(pending);
      press = undefined;
      if (held) linger = window.setTimeout(hide, 4000);
    },
    true,
  );
  document.addEventListener(
    'pointercancel',
    () => {
      press = undefined;
      hide();
    },
    true,
  );
  orders.addEventListener('contextmenu', (e) => {
    if (button(e)) e.preventDefault();
  });
  orders.addEventListener(
    'click',
    (e) => {
      if (held && button(e) === held && e.detail !== 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        held = undefined;
      } else hide();
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && current) {
        hide();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  window.addEventListener('resize', place);
  window.addEventListener('blur', hide);
  return hide;
}
