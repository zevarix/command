import { Board } from '../board';
import type { Projection, CameraAction } from '../scene/rig';
import type { Action, Observation, Pack } from '../types';
import { icon } from '../ui';

const cameras: [CameraAction, string, string][] = [
  ['left', 'left', 'Rotate left'],
  ['right', 'right', 'Rotate right'],
  ['in', 'zoom', 'Zoom in'],
  ['out', 'minus', 'Zoom out'],
  ['top', 'top', 'Look straight down'],
  ['reset', 'reset', 'Reset camera'],
];

export function cameraTools() {
  return `<div class="view-tools" role="group" aria-label="Battlefield view">
    <button class="switch-view"></button>
    ${cameras
      .map(
        ([action, symbol, label]) =>
          `<button data-camera="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`,
      )
      .join('')}
    <small class="view-status"></small>
  </div><p class="readout"></p>`;
}

// The HTML grid is always the source of selectable targets, including when
// projected over 3D. Picking a miniature invokes the same button as Enter.
export class RoomScene {
  private board: Board | undefined;
  private surface: HTMLElement | undefined;
  private field: HTMLElement | undefined;
  private points: Projection[] = [];
  private cells: HTMLButtonElement[] = [];
  private room: string | undefined;
  private view: Observation | undefined;
  private selected: number | null = null;
  private targets: Action[] = [];
  private flat = false;
  private unavailable = false;

  mount(field: HTMLElement, room: string, pack: Pack, view: Observation, options: Action[]) {
    if (room !== this.room || view.self !== this.view?.self) this.clear();
    // main.innerHTML was redrawn. Keep the camera and its canvas, release
    // the former controls before attaching the new authoritative grid.
    this.surface?.querySelector('.board')?.remove();
    const previous = this.view;
    this.room = room;
    this.field = field;
    this.view = view;
    this.cells = [];
    for (const button of field.querySelectorAll<HTMLButtonElement>('[data-cell]')) {
      this.cells[Number(button.dataset['cell'])] = button;
    }
    this.selected = this.cells.findIndex((b) => b.classList.contains('selected'));
    if (this.selected < 0) this.selected = null;
    this.targets = [...view.legal.filter((a) => a.kind === 'activate'), ...options];

    const grid = field.querySelector<HTMLElement>('.board')!;
    grid.addEventListener('focusin', (e) =>
      this.indicate(Number((e.target as HTMLElement).dataset['cell'])),
    );
    grid.addEventListener('focusout', () => this.indicate(null));
    grid.addEventListener('keydown', (e) => this.navigate(e));
    const tools = field.querySelector<HTMLElement>('.view-tools')!;
    tools.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button');
      if (!button) return;
      e.stopPropagation();
      if (button.dataset['camera']) this.board?.camera(button.dataset['camera'] as CameraAction);
      else {
        this.flat = !this.flat;
        this.display(pack);
      }
    });
    this.display(pack, previous?.revision === view.revision - 2);
  }

  private display(pack: Pack, implicit = false): void {
    const field = this.field!;
    const stage = field.querySelector<HTMLElement>('.stage')!;
    const grid = stage.querySelector<HTMLElement>('.board')!;
    const toggle = field.querySelector<HTMLButtonElement>('.switch-view')!;
    const three = !this.flat && !this.unavailable;
    field.classList.toggle('perspective', three);
    toggle.textContent = three ? '2D grid' : '3D view';
    toggle.hidden = this.unavailable;
    field.querySelector<HTMLElement>('.view-status')!.textContent = this.unavailable
      ? '2D grid · WebGL unavailable'
      : three
        ? ''
        : 'Overhead grid';
    if (!three) {
      stage.append(grid);
      for (const cell of this.cells) cell.removeAttribute('style');
      this.surface?.remove();
      this.indicate(null);
      return;
    }
    if (!this.surface) {
      const surface = (this.surface = document.createElement('div'));
      surface.dataset['roomInput'] = this.view!.self;
      stage.prepend(surface);
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return this.fallback(pack);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        // Stale gestures must not apply to legal targets that appeared in
        // an intervening server update, even if the canvas is still mounted.
        let pressed: HTMLButtonElement[] | undefined;
        surface.addEventListener('pointerdown', () => {
          pressed = this.cells;
        });
        const pick = (cell: number) => {
          if (pressed === this.cells && !surface.closest('[inert],[aria-busy]'))
            this.cells[cell]?.click();
          pressed = undefined;
        };
        this.board = new Board(surface, pack, pick, this.indicate, (points) => {
          this.points = points;
          this.project();
        });
        surface.querySelector('canvas')!.addEventListener(
          'webglcontextlost',
          () => {
            if (this.surface === surface) this.fallback(pack);
          },
          { once: true },
        );
      } catch {
        this.fallback(pack);
        return;
      }
    }
    stage.prepend(this.surface);
    this.surface.append(grid);
    this.project();
    this.indicate(null, implicit);
  }

  private project() {
    for (const [i, { x, y, size }] of this.points.entries()) {
      const cell = this.cells[i];
      if (!cell) continue;
      const style = cell.style;
      style.left = x + 'px';
      style.top = y + 'px';
      style.setProperty('--size', size + 'px');
    }
  }

  private indicate = (cell: number | null, implicit = false) => {
    if (!this.field || !this.view) return;
    const readout = this.field.querySelector<HTMLElement>('.readout')!;
    readout.textContent =
      cell !== null
        ? (this.cells[cell]?.title ?? '')
        : this.flat || this.unavailable
          ? 'Select a unit or a lit tile. Use arrow keys to move between choices.'
          : 'Drag to rotate · Pinch or scroll to zoom · Hover or hold to inspect';
    if (!this.flat && !this.unavailable)
      this.board?.update(this.view, this.selected, this.targets, cell, implicit);
  };

  // Use screen distances, so rotating the camera also rotates the arrow keys.
  private navigate(event: KeyboardEvent) {
    const direction = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(event.key);
    if (direction < 0) return;
    event.preventDefault();
    const center = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const from = center(event.target as HTMLElement);
    let best = Infinity;
    let next: HTMLButtonElement | undefined;
    for (const b of this.cells) {
      if (b.disabled) continue;
      const to = center(b);
      const dx = to.x - from.x,
        dy = to.y - from.y;
      const vertical = direction % 2 === 1;
      const ahead = (vertical ? dy : dx) * (direction < 2 ? 1 : -1);
      const side = Math.abs(vertical ? dx : dy);
      const cost = ahead + 2 * side;
      if (ahead > 1 && cost < best) {
        best = cost;
        next = b;
      }
    }
    next?.focus();
  }

  private fallback(pack: Pack) {
    this.unavailable = true;
    this.display(pack);
    this.dispose();
  }

  private dispose() {
    this.surface = undefined;
    this.board?.destroy();
    this.board = undefined;
    this.points = [];
  }

  clear() {
    this.dispose();
    this.room = this.view = this.field = undefined;
    this.cells = [];
    this.targets = [];
  }
}
