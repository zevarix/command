import type { OrderPlan } from './planning';
import { dialog, esc, icon } from './ui';

function control(key: string, symbol: string, label: string, tip: string, extra = '') {
  return `<button data-do="${key}" aria-label="${esc(label)}" data-tip-name="${esc(label)}" data-tip="${esc(tip)}" ${extra}>${icon(symbol)}<span>${esc(label)}</span></button>`;
}

export function planTools(full: boolean, plan: OrderPlan | undefined, undo?: string) {
  const back = plan?.size
    ? 'Remove the last draft order.'
    : undo
      ? 'Reverse the last safe order. ' + undo
      : 'Undo is available before combat, new information or handoff. Reloading locks earlier orders.';
  const undoButton = control(
    'undo',
    'undo',
    'Undo',
    back,
    (plan ? !plan.size : !undo) ? 'aria-disabled="true"' : '',
  );
  if (plan)
    return (
      undoButton +
      control(
        'plan',
        'plan',
        'Plan · ' + plan.size,
        'Review, edit or discard these orders. Refresh discards your draft.',
        'aria-pressed="true"',
      ) +
      control(
        'plan-review',
        'play',
        'Review',
        'Review the queue before committing.',
        plan.size ? 'class="review-lit"' : 'hidden',
      )
    );
  return (
    undoButton +
    (full
      ? control(
          'plan',
          'plan',
          'Plan',
          'Preview orders without spending CP or AP. Review to commit. Refresh discards drafts.',
        )
      : '')
  );
}

export function reviewPlan(plan: OrderPlan) {
  const lines = plan.lines;
  const pause = lines.findIndex((l) => l.pause);
  const count = pause === -1 ? plan.size : pause + 1;
  const view = plan.view();
  dialog(
    'Order plan',
    `<section class="plan-review">
    <small>Round ${view.round} · Seat ${esc(view.self)} · Preview only</small>
    ${
      plan.size
        ? `<ol>${lines
            .map(
              (item, i) => `<li class="${i >= count ? 'later' : ''}">
      <div><strong>${esc(item.text)}</strong>
      ${i === pause ? '<small>Pause after this shot</small>' : i >= count ? '<small>Preview only · Replan after the shot</small>' : ''}</div>
      <button data-trim="${i}" aria-label="Edit from order ${i + 1}">Edit</button></li>`,
            )
            .join('')}</ol>
      <p>Edit removes that order and everything after it.</p>`
        : '<p>Choose a card or unit and give orders on the board. Undo changes the draft. Choose Review when ready.</p>'
    }
    <p>${pause >= 0 ? 'Shots assume no defense. Commit stops at the first possible response. Later orders are discarded.' : 'Preview orders stay off the recording until you commit. Your turn stays open.'} Refresh discards the draft.</p>
    <footer><button data-do="discard-plan">Discard plan</button>
      <button data-do="close">${plan.size ? 'Keep planning' : 'Back to board'}</button>
      ${count ? `<button class="primary" data-do="commit-plan">${icon('play')}Commit ${count} order${count === 1 ? '' : 's'}</button>` : ''}
    </footer><p role="alert"></p></section>`,
  );
}
