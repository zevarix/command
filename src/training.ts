import { cardById } from './rules/cards';
import { orderButton } from './order-buttons';
import { Practice, lessons } from './practice';
import { pack } from './pack';
import { $, esc, art, icon, dialog, pad } from './ui';
import type { Action } from './types';

const progress = 'command.practice/1';
const portraits = { hold: 'N02', deploy: 'R02', initiative: 'S03', score: 'R01' };
const step = (p: Practice) => lessons.indexOf(p.lesson);

export function chooseLesson() {
  dialog(
    'Practice',
    `<p class="intro">One order at a time. Your match stays paused while you practice.</p>
  <div class="drills">${lessons
    .map(
      (l, i) => `<button data-lesson-id="${l.id}">
  <img src="${art(cardById(pack.cards, portraits[l.id]).art)}" alt="">
  <span><small>Exercise ${pad(i + 1)}</small><b>${l.title}</b>${l.goal}</span>${icon('right')}</button>`,
    )
    .join('')}</div>
  <div class="training-foot"><button data-do="example">Compare the D4 replays</button>
  <button data-do="exit-lesson">Return to match</button></div>`,
  );
}

// Keep practice and its cursor in this tab. The underlying match owns the autosave.
export function rememberDrill(p?: Practice, review: number | null = null) {
  try {
    if (!p) sessionStorage.removeItem(progress);
    else
      sessionStorage.setItem(
        progress,
        JSON.stringify({
          id: p.id,
          review,
          history: p.history,
          content: p.match.exportPrivate().content,
        }),
      );
  } catch {
    /* Storage is optional for practice. */
  }
}
export function lastDrill() {
  try {
    const raw = sessionStorage.getItem(progress);
    if (!raw) return;
    const data: unknown = JSON.parse(raw);
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      typeof data.id !== 'string' ||
      !('history' in data) ||
      !Array.isArray(data.history) ||
      !data.history.every((s: unknown) => typeof s === 'string') ||
      !('content' in data)
    )
      throw Error('Invalid drill');
    const p = new Practice(data.id, data.history);
    if (data.content === p.match.exportPrivate().content) {
      const n = 'review' in data ? data.review : null;
      return {
        p,
        review:
          p.id === 'hold' &&
          typeof n === 'number' &&
          Number.isInteger(n) &&
          n >= 15 &&
          n <= p.original.length
            ? n
            : null,
      };
    }
  } catch {
    /* Storage is optional for practice. */
  }
  rememberDrill();
  return undefined;
}

export function trainingUI(p: Practice, review: number | null) {
  const { id, lesson, done, orders } = p;
  const watching = review !== null;
  const next = lessons[step(p) + 1];
  const unit = id === 'initiative' ? 'R01' : 'R02';
  const card = cardById(pack.cards, unit);
  const game = $('game');
  game.dataset['lesson'] = id;
  game.dataset['phase'] = watching ? 'review' : done ? 'feedback' : 'practice';
  const status = watching
    ? 'Original replay'
    : done
      ? p.success
        ? 'Objective met'
        : 'Try another order'
      : 'Your order';
  const copy = watching
    ? p.original
        .events(review, review - 1)
        .map((e) => e.text)
        .join(' · ') || 'Start of match'
    : done
      ? p.feedback
      : lesson.goal;
  const b = (key: string, label: string, primary = false) =>
    `<button data-do="${key}" class="${primary ? 'primary' : ''}">${label}</button>`;
  const choose = (a: Action) =>
    orderButton(
      a,
      p.match.view().pieces,
      a.kind === 'pass' ? 'End round' : a.label,
      a.kind === 'decline' ? '' : 'primary',
      '',
      true,
      a.kind === 'pass',
    );
  $('left').innerHTML =
    `<div class="kicker"><i></i>Practice · ${pad(step(p) + 1)} / ${pad(lessons.length)}</div>
  <h1>${lesson.title}</h1><div class="brief"><img alt="" src="${art(card.art)}"><small>Stargazer Response</small><h2>${card.name}</h2>
  <p>${
    id === 'hold'
      ? 'A Heavy Brute at D6 is firing at your scout. Choose a response before damage lands.'
      : id === 'deploy'
        ? 'Deploying ends your turn. Your new unit can act next round.'
        : id === 'initiative'
          ? 'Playing an order breaks a chain of passes. Two passes in a row end the round.'
          : 'Secure a gold site before the round ends. The middle relay also boosts your income.'
  }</p></div>`;
  const facts = {
    hold: 'D4 · Center relay',
    deploy: 'Home row · 1',
    initiative: 'Two passes score',
    score: 'D4 · Center relay',
  };
  const n = watching ? review : p.match.length;
  $('ticker').className = '';
  $('ticker').innerHTML =
    `<small>${esc(facts[id])}</small><b>Decision ${n}</b>${!watching && !done ? b('hint', 'Hint') : ''}
  ${b('lessons', 'Practice')}${b('exit-lesson', 'Exit')}`;
  $('power').innerHTML =
    `<small>Exercise ${pad(step(p) + 1)} / ${pad(lessons.length)}</small><h2>${lesson.title}</h2>`;
  $('hand').innerHTML =
    `<div class="instruction" role="status"><small>${status}</small><p>${esc(copy)}</p>
  ${done && !watching && id === 'hold' ? b('example', 'Compare outcomes') + b('watch-source', 'Original replay') : ''}
  ${!watching && !done && id === 'deploy' ? '<b>Recon Specialist · 2 CP &nbsp; / &nbsp; Choose a + tile</b>' : ''}
  ${!watching && !done && id === 'score' ? '<b>Choose a destination on the board</b>' : ''}</div>`;
  let commands: string;
  if (watching)
    commands =
      b('retry', 'Try it yourself', true) +
      b('advance-source', review >= p.original.length ? 'Decision 15' : 'Next decision');
  else if (done)
    commands =
      b('retry', 'Retry', !p.success) +
      (next
        ? `<button class="${p.success ? 'primary' : ''}" data-lesson-id="${next.id}">Next drill ${icon('right')}</button>`
        : b('exit-lesson', 'Finish', true));
  else
    commands =
      orders
        .filter((a) => a.kind === 'react' || a.kind === 'decline' || a.kind === 'pass')
        .map(choose)
        .join('') || b('aim-lesson', 'Choose tile', true);
  $('orders').dataset['markup'] = '';
  $('orders').innerHTML = '<div>' + commands + '</div>';
  $('right').innerHTML =
    `<div class="objective"><small>${icon('flag')} Exercise</small><h2>${watching ? 'Original replay' : id === 'hold' ? 'Defend the relay' : id === 'score' ? 'Score a site' : id === 'deploy' ? 'Deploy a unit' : 'End the round'}</h2><p>${lesson.goal}</p></div>
   <div class="recent"><small>Relay Station 07</small><p>${id === 'hold' || id === 'score' ? 'Control D4 at round end for 1 VP and 1 extra CP.' : 'Two consecutive passes end the round and score occupied sites.'}</p><p>Exit to resume your match.</p></div>`;
  $('veil').innerHTML = '';
  for (const id of ['table', 'console', 'navbuttons']) $(id).inert = false;
  game.classList.remove('covered');
}
