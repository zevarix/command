import { required } from '../required';
import { cardById } from '../rules/cards';
import type { Action, Card, Observation, Piece } from '../types';
import { standardPack } from '../pack';
import { second } from '../second-pack';
import { loadManifest } from '../manifest';
import { emblem, names, pack, present, sceneTitle } from '../presentation';
import { esc, icon, pos, statuses, stats } from '../ui';
import { orderButton } from '../order-buttons';
import { defenseButton } from '../defense';
import { mapOrder } from '../map-orders';
import type { Command, RoomState } from './wire';
import { RoomScene, cameraTools } from './client-3d';

const packs = [standardPack, loadManifest(second)];
function portrait(card: Card) {
  const artRoot = document.querySelector('meta[name="command-pilot"]')
    ? '../art/'
    : '/offline/art/';
  return card.art ? artRoot + card.id + '.jpg' : emblem(card);
}
const tileOrder = (a: Action) =>
  ['move', 'attack', 'deploy', 'tactic'].includes(a.kind) ||
  (a.kind === 'ability' && a.label !== 'Brace');

function unitName(p: Piece) {
  return cardById(pack.cards, p.card).name + ' · ' + pos(p.cell);
}

function score(v: Observation, seat: string) {
  const player = required(v.players[seat], 'player');
  const self = v.self === seat;
  return `<div class="score ${self ? 'ally' : 'foe'}">
    <div><strong>${esc(names[player.deck])}</strong><small>${self ? 'You' : 'Rival'} ${esc(seat)} · ${player.cp} CP · ${player.handCount} cards</small></div>
    <b>${player.vp} <small>VP</small></b></div>`;
}

function hand(v: Observation, current: string | undefined) {
  return `<div class="cards" role="group" aria-label="Your hand. Scroll horizontally to see more cards.">${
    v.hand
      .map((id, i) => {
        const c = cardById(pack.cards, id);
        const legal = v.legal.some((a) => a.card === id);
        const cost =
          c.cost > required(v.players[v.self], 'local player').cp
            ? 'Need CP'
            : c.effect === 'cover'
              ? 'Reaction'
              : c.type;
        return `<button class="card ${legal ? 'available' : ''}" data-card="${id}" data-index="${i}"
      aria-pressed="${current === id}" title="${esc(c.text)}"><img alt="" src="${portrait(c)}">
      <span>${c.cost} CP</span><small>${esc(cost)}</small><b>${esc(c.name)}</b></button>`;
      })
      .join('') || '<p>Your hand is empty.</p>'
  }</div>`;
}

function tile(
  v: Observation,
  cell: number,
  selected: Piece | undefined,
  actions: Action[],
  locked: boolean,
) {
  const piece = v.pieces.find((p) => p.cell === cell);
  const terrain = v.blocked.includes(cell) ? 'blocked' : pack.map.tiles[cell];
  const objective = terrain === 'relay' || terrain === 'objective';
  const mine = piece?.owner === v.self;
  const target = actions.filter((a) => tileOrder(a) && a.cell === cell);
  const braced = piece && piece.id === v.activation?.piece && v.activation.braced;
  const needsDefense = piece && piece.id === v.pending?.target;
  const legalTarget = target.length > 0;
  const description = [
    pos(cell),
    terrain,
    piece && (mine ? 'Your ' : 'Rival ') + cardById(pack.cards, piece.card).name,
    piece && piece.hp + ' HP',
    piece && statuses(piece),
    braced && 'Braced',
    piece?.ready && 'Ready',
    ...target.map((a) => mapOrder(a, v.pieces)),
  ]
    .filter(Boolean)
    .join(' · ');
  const marker = target.some((a) => a.kind === 'attack')
    ? 'aim'
    : target.some((a) => a.kind === 'move')
      ? 'move'
      : target.some((a) => a.kind === 'deploy')
        ? 'deploy'
        : 'bolt';
  return `<button class="cell ${terrain} ${piece ? (mine ? 'ally' : 'foe') : ''} ${piece && piece === selected ? 'selected' : ''}
    ${legalTarget ? 'target' : ''} ${needsDefense ? 'danger' : ''}" data-cell="${cell}"
    ${piece ? `data-piece="${piece.id}"` : ''} ${piece || legalTarget ? '' : 'disabled'}
    title="${esc(description)}" aria-label="${esc(description)}">
    ${objective ? `<span class="beacon">${terrain === 'relay' ? '✦' : '◇'}</span>` : ''}
    ${
      piece
        ? `<img class="pawn" alt="" src="${portrait(cardById(pack.cards, piece.card))}">
      <span class="tag">${piece.hp} <span>HP</span></span>
      ${piece.guard || braced ? `<span class="guard ${braced ? 'braced' : ''}">${icon('shield')}${braced ? icon('aim') : ''}</span>` : ''}
      ${piece.ready && mine && !locked ? '<span class="ready"></span>' : ''}`
        : ''
    }
    <small>${pos(cell)}</small>${legalTarget ? `<span class="crosshair">${icon(marker)}</span>` : ''}</button>`;
}

function canReduce(v: Observation) {
  return !!v.pending && v.legal.some((a) => a.kind === 'react' && a.damage! < v.pending!.damage);
}

function label(a: Action, v: Observation) {
  const end = a.kind === 'pass' && v.passes > 0;
  const actor = v.pieces.find((p) => p.id === a.piece);
  if (actor && (a.kind === 'guard' || a.label === 'Brace')) {
    const range = cardById(pack.cards, actor.card).rng + Number(actor.module === 'homing');
    return defenseButton(a, range, !!actor.guard, a.label === 'Brace');
  }
  const secondary = v.pieces.find((p) => p.id === a.secondary);
  const text =
    a.kind === 'finish'
      ? 'Finish'
      : end
        ? 'End round'
        : a.kind === 'pass'
          ? 'Pass'
          : a.kind === 'move' || a.kind === 'deploy'
            ? pos(a.cell!)
            : a.label +
              (a.kind === 'react' && actor ? ' from ' + pos(actor.cell) : '') +
              (tileOrder(a) ? ' · ' + pos(a.cell!) : '') +
              (a.damage !== undefined ? ' · ' + a.damage + ' damage' : '') +
              (secondary ? ' + 1 at ' + pos(secondary.cell) : '');
  const useful = canReduce(v)
    ? a.kind === 'react' && a.damage! < v.pending!.damage
    : a.kind === 'decline';
  return orderButton(a, v.pieces, text, useful ? 'primary' : '', '', false, end);
}

function guide(state: RoomState, card?: Card, selected?: Piece): [string, string] {
  const v = state.view!;
  if (state.phase === 'finished') {
    const winner = v.outcome?.winner;
    return [
      !v.outcome ? 'Match ended' : !winner ? 'Draw' : winner === v.self ? 'Victory' : 'Defeat',
      v.outcome?.reason ?? state.reason ?? 'Return to the lobby to play again.',
    ];
  }
  if (v.pending) {
    const target = v.pieces.find((p) => p.id === v.pending!.target)!;
    const text = unitName(target) + ' faces ' + v.pending.damage + ' damage.';
    if (v.self === v.decision && !canReduce(v))
      return [
        'Your reaction',
        text + ' Defense cannot lower this hit. Decline to keep your reaction.',
      ];
    return v.decision === v.self
      ? ['Your reaction', text + ' Defend or decline below.']
      : ['Opponent reacting', text + ' Waiting for their defense.'];
  }
  if (v.decision !== v.self)
    return [
      'Opponent’s turn',
      v.passes
        ? 'You passed. If they pass too, sites score.'
        : 'Watch their orders and plan your next move.',
    ];
  if (v.activation)
    return [
      v.activation.ap + ' AP left',
      'Finish or spend the remaining AP. Your opponent acts next.',
    ];
  if (card && v.legal.some((a) => a.kind === 'deploy' && a.card === card.id))
    return ['Your turn', 'Deploying ends your turn. The new piece acts next round.'];
  if (card)
    return [
      'Your turn',
      v.legal.some((a) => a.card === card.id)
        ? 'Choose a lit tile. Playing one card hands over the turn.'
        : card.cost > required(v.players[v.self], 'local player').cp
          ? 'Not enough CP. Choose another card, a ready unit or pass.'
          : card.effect === 'cover'
            ? 'Keep this card for an incoming attack.'
            : 'No valid target. Choose another card, a ready unit or pass.',
    ];
  if (selected)
    return [
      'Your turn',
      'Choose an order or switch units for free. Your first order commits this unit.',
    ];
  return [
    'Your turn',
    v.legal.length === 1
      ? 'No orders available. Pass to continue.'
      : v.passes
        ? 'They passed. Act now or end the round to score held sites.'
        : 'Select a card, order a ready unit or pass. Two passes score the round.',
  ];
}

export class Duel {
  private readonly scene = new RoomScene();
  private revision = '';
  private card: string | undefined;
  private unit: string | undefined;
  private focus: Piece | undefined;
  private options: Action[] = [];
  private target: number | undefined;

  mount(main: HTMLElement, state: RoomState) {
    const area = main.querySelector<HTMLElement>('.field');
    if (!state.view || !area) {
      this.scene.clear();
      this.focus = this.unit = this.card = this.target = undefined;
      this.options = [];
      this.revision = '';
      return;
    }
    this.scene.mount(area, state.room!, pack, state.view, this.options.filter(tileOrder));
  }

  render(state: RoomState) {
    const v = state.view;
    const content = packs.find((p) => p.id === state.pack);
    if (!v || !content)
      return `<p>${esc(state.reason ?? 'Match unavailable. Return to the lobby.')}</p>`;
    present(content);
    const key = state.room + '/' + state.phase + '/' + v.revision;
    const ready = Object.keys(state.previews ?? {});
    if (this.revision !== key) {
      this.revision = key;
      this.card = this.target = this.focus = undefined;
      this.unit = ready[0];
    }
    const self = required(v.players[v.self], 'local player');
    const live = state.phase === 'playing';
    const acting = live && v.self === v.decision;
    const selected = v.pieces.find(
      (p) => p.id === (v.pending?.target ?? v.activation?.piece ?? this.unit),
    );
    const card = this.card ? pack.cards[this.card] : undefined;
    const inspected = this.focus ?? selected;
    const info = this.focus
      ? pack.cards[this.focus.card]
      : (card ?? (selected && pack.cards[selected.card]));
    this.options = !acting
      ? []
      : v.legal
          .filter(
            (a) =>
              a.kind !== 'activate' &&
              (!['deploy', 'tactic'].includes(a.kind) || a.card === this.card),
          )
          .concat(state.previews?.[this.unit ?? ''] ?? []);
    // With no AP left for a shot, the only benefit would be Guard.
    const canBrace = v.activation
      ? v.activation.ap >= 2 && !v.activation.attacked
      : !selected?.disrupted;
    if (!canBrace) this.options = this.options.filter((a) => a.label !== 'Brace');
    const choices =
      this.target === undefined
        ? this.options
        : this.options.filter((a) => tileOrder(a) && a.cell === this.target);
    const direct = choices.filter(
      (a) => !tileOrder(a) || this.target !== undefined || !['move', 'deploy'].includes(a.kind),
    );
    const cells = choices.filter((a) => !direct.includes(a));
    const [phase, instruction] = guide(state, card, selected);
    const other = Object.keys(v.players).find((id) => id !== v.self)!;
    const { width, height } = pack.map;
    const board = pack.map.tiles.map((_, i) => {
      const cell =
        v.self === 'A'
          ? (height - 1 - Math.floor(i / width)) * width + (i % width)
          : Math.floor(i / width) * width + width - 1 - (i % width);
      return tile(v, cell, selected, this.options, !acting || !!v.activation);
    });
    const tips =
      inspected && (!card || this.focus)
        ? [
            pos(inspected.cell),
            statuses(inspected),
            inspected.id === v.activation?.piece && v.activation.braced && 'Braced',
            inspected.ready
              ? 'Ready'
              : inspected.id === v.activation?.piece
                ? 'Acting'
                : 'Exhausted',
          ]
            .filter(Boolean)
            .join(' · ')
        : '';
    return `<section class="duel" data-seat="${v.self}" data-revision="${v.revision}" data-decision="${v.decision}">
      <div class="scores">${score(v, v.self)}
        <div class="round">Round <b>${v.round} / ${pack.rules.rounds}</b></div>${score(v, other)}</div>
      <div class="phase ${acting ? 'ally' : 'foe'} ${v.pending ? 'reaction' : ''}" role="status">
        <h2>${esc(phase)}</h2><p>${esc(instruction)}</p>
        <small>${live ? (state.opponentOnline === false ? 'Rival offline' : 'Decision') : 'Lobby in'} <time></time></small>
      </div>
      <div class="battle">
        <section class="field"><div class="mapline"><b>${esc(sceneTitle)}</b>
          <span>◇ Hold sites &nbsp;·&nbsp; First to ${pack.rules.goal} VP</span></div>
          <div class="stage"><div class="board" style="--width:${width}" role="group" aria-label="Battlefield">${board.join('')}</div></div>
          ${cameraTools()}
        </section>
        <section class="console">
          <div class="orders">
          <div class="caption"><small>${this.target !== undefined ? 'Choose at ' + pos(this.target) : 'Orders'}</small>
            ${ready.length > 1 ? `<button data-do="next">${icon('next')} Next unit</button>` : ''}
            ${this.card || this.target !== undefined || this.focus ? '<button data-do="back">Back</button>' : ''}</div>
          ${!choices.length ? `<p>${live ? 'Waiting for your opponent.' : 'Match complete.'}</p>` : ''}
          <div class="actions">${direct.map((a) => label(a, v)).join('')}</div>
          ${
            cells[0]
              ? `<small>${cells[0].kind === 'move' ? 'Move · 1 AP' : 'Deploy · ' + card!.cost + ' CP'}</small>
          <div class="destinations">${cells.map((a) => label(a, v)).join('')}</div>`
              : ''
          }
          </div>
          <div class="draw"><small>Your hand &nbsp; · &nbsp; ${self.cp} CP &nbsp; · &nbsp; ${self.pileCount} in deck</small>${hand(v, this.card)}<small class="hint">↔ Scroll for more cards</small></div>
          ${
            info
              ? `<div class="detail"><h2>${esc(info.name)}</h2>${tips ? `<small>${esc(tips)}</small>` : ''}
            ${stats(info, tips ? inspected?.hp : undefined)}<details ${card ? 'open' : ''}><summary>Card details</summary><p>${esc(info.text)}</p></details></div>`
              : ''
          }
        </section>
      </div>
      <details class="log" open><summary>Battle log · ${v.revision} orders</summary>
        ${
          state.events?.length
            ? state.events
                .slice(-5)
                .reverse()
                .map((event) => `<p>${esc(event.text)}</p>`)
                .join('')
            : '<p>Awaiting the first order.</p>'
        }</details>
    </section>`;
  }

  click(state: RoomState, button: HTMLButtonElement, draw: () => void): Command | undefined {
    const v = state.view!;
    const { action, card, cell, piece, do: operation } = button.dataset;
    const ready = Object.keys(state.previews ?? {});
    const match = this.options.filter((a) => tileOrder(a) && a.cell === Number(cell));
    const choice = action
      ? this.options.find((a) => a.id === action)
      : match.length === 1 && (!!this.card || !ready.includes(piece ?? ''))
        ? match[0]
        : undefined;
    if (choice) {
      const preview = this.unit && state.previews?.[this.unit]?.some((a) => a.id === choice.id);
      return {
        type: 'play',
        room: state.room!,
        revision: v.revision,
        action: choice.id,
        ...(preview && this.unit ? { piece: this.unit } : {}),
      };
    }
    this.focus = undefined;
    this.target = undefined;
    if (operation === 'next') {
      this.unit = ready[(ready.indexOf(this.unit ?? '') + 1) % ready.length];
      this.card = undefined;
    } else if (operation === 'back') {
      this.card = undefined;
      this.unit = this.unit ?? ready[0];
    } else if (card) {
      this.card = card;
      this.unit = undefined;
    } else if (piece && ready.includes(piece)) {
      this.unit = piece;
      this.card = undefined;
    } else if (match.length > 1) this.target = Number(cell);
    else if (piece) this.focus = v.pieces.find((p) => p.id === piece);
    else return;
    const scroll = document.querySelector('.cards')?.scrollLeft ?? 0;
    draw();
    const cards = document.querySelector('.cards');
    if (cards) cards.scrollLeft = scroll;
    if (card && this.options.some((a) => a.card === card)) {
      document.querySelector('.field')?.scrollIntoView({ block: 'nearest' });
    }
    const replacement = card
      ? '[data-index="' + button.dataset['index'] + '"]'
      : cell
        ? '[data-cell="' + cell + '"]'
        : '[data-do="' + operation + '"]';
    document.querySelector<HTMLElement>(replacement)?.focus({ preventScroll: true });
    return undefined;
  }
}
