import * as T from 'three';
import type { BoardMap } from '../types';
import { center } from './terrain';
import { sides } from './metal';
import { holdToRead } from '../controls';

export type CameraAction = 'reset' | 'top' | 'left' | 'right' | 'in' | 'out';
export interface Projection {
  x: number;
  y: number;
  size: number;
}
interface Pointer {
  x: number;
  y: number;
  pan: boolean;
}
type Camera = T.PerspectiveCamera | T.OrthographicCamera;
const clamp = T.MathUtils.clamp;

export class Rig {
  private readonly orbit = new T.PerspectiveCamera(30);
  private readonly overhead = new T.OrthographicCamera();
  private readonly listeners = new AbortController();
  private readonly surface: HTMLElement;
  private readonly homeYaw: number;
  private readonly fingers = new Map<number, Pointer>();
  private readonly resize: ResizeObserver;
  private readonly shift = new T.Vector2();
  private readonly start = new T.Vector2();
  private readonly ray = new T.Raycaster();
  private readonly floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
  private yaw = 0;
  private tilt = 0;
  private magnification = 1;
  private dragging = false;
  private hover: number | null = null;
  private tap: number | null = null;
  private width = 0;
  private height = 0;
  camera: Camera = this.orbit;

  constructor(
    private readonly renderer: T.WebGLRenderer,
    private readonly host: HTMLElement,
    private readonly map: BoardMap,
    private readonly pickable: T.Object3D[],
    private readonly onPick: (cell: number) => void,
    private readonly onHover: (cell: number | null) => void,
    private readonly onProject: (points: Projection[]) => void,
    private readonly changed: (camera: Camera) => void,
  ) {
    // Room buttons sit over the canvas. One input surface means a drag or
    // pinch can start on either without also committing a tile order.
    const canvas = (this.surface = host.hasAttribute('data-room-input')
      ? host
      : renderer.domElement);
    this.yaw = this.homeYaw = host.dataset['roomInput'] === 'B' ? Math.PI : 0;
    const { signal } = this.listeners;
    holdToRead(canvas, (e) => this.indicate(this.hit(e)), signal);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('pointerdown', this.press, { signal });
    canvas.addEventListener('pointermove', this.move, { signal });
    canvas.addEventListener('pointerup', this.release, { signal });
    // A mobile browser may send a compatibility click after pointerup. Change
    // the UI only inside that click so it cannot also hit a newly shown dialog
    // or the next player's private-hand reveal button.
    canvas.addEventListener(
      'click',
      (e) => {
        if (canvas === host) {
          if (!e.detail) return; // Native keyboard activation and forwarded picks.
          e.stopPropagation();
        }
        const cell = this.tap;
        this.tap = null;
        if (cell !== null) this.onPick(cell);
      },
      { signal },
    );
    canvas.addEventListener('pointercancel', this.release, { signal });
    canvas.addEventListener('lostpointercapture', this.release, { signal });
    canvas.addEventListener('pointerleave', () => this.indicate(null), { signal });
    canvas.addEventListener('wheel', this.wheel, { passive: false, signal });
    this.resize = new ResizeObserver(this.measure);
    this.resize.observe(host);
    this.measure();
  }

  destroy() {
    this.resize.disconnect();
    this.listeners.abort();
  }

  private measure = () => {
    const width = this.host.clientWidth,
      height = this.host.clientHeight;
    if (!width || !height || (width === this.width && height === this.height)) return;
    if (this.width) this.shift.multiply(new T.Vector2(width / this.width, height / this.height));
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2200000 / (width * height))),
    );
    this.renderer.setSize(width, height, false);
    this.project();
  };

  private project() {
    const { width, height, map, camera } = this;
    if (!width || !height) return;
    const distance = Math.max(map.width, map.height) * 2.41 + 1;
    const aspect = width / height;
    // Keep the next rank's tile centers clear of bulkhead roofs on wide screens.
    const initialPitch = clamp(1.093 - 0.52 * (aspect - 1), 0.79, 1.16);
    const pitch =
      camera === this.overhead ? Math.PI / 2 : clamp(initialPitch + this.tilt, 0.55, 1.48);
    camera.near = 0.1;
    camera.far = distance * 2.5;
    camera.rotation.set(-pitch, this.yaw, 0, 'YXZ');
    camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion);
    this.orbit.aspect = aspect;
    this.overhead.left = -aspect;
    this.overhead.right = aspect;
    camera.zoom = 1;
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    // Fit the actual rotated corners in clip space, including the side rails and
    // the back rank's helmets. Geometry and DOM labels share this exact matrix.
    const bounds = new T.Box3();
    for (const x of sides)
      for (const z of sides) {
        for (const [edge, y] of [
          [0.23, -0.36],
          [0.22, 0.025],
          [-0.314, 0.892],
        ] as const) {
          bounds.expandByPoint(
            new T.Vector3(x * (map.width / 2 + edge), y, z * (map.height / 2 + edge)).project(
              camera,
            ),
          );
        }
      }
    const { min, max } = bounds;
    const fit = Math.min(1.94 / (max.x - min.x), 1.9 / (max.y - min.y));
    const scale = fit * this.magnification;
    const centerX = (min.x + max.x) * 0.5,
      centerY = (min.y + max.y) * 0.5;
    const panX = width * (max.x - min.x) * scale * 0.23;
    const panY = height * (max.y - min.y) * scale * 0.23;
    this.shift.x = clamp(this.shift.x, -panX, panX);
    this.shift.y = clamp(this.shift.y, -panY, panY);
    camera.zoom = scale;
    camera.updateProjectionMatrix();
    const e = camera.projectionMatrix.elements;
    const offsetX = (2 * this.shift.x) / width - centerX * scale;
    const offsetY = (-2 * this.shift.y) / height - centerY * scale;
    if (camera === this.orbit) {
      e[8] -= offsetX;
      e[9] -= offsetY;
    } else {
      e[12] += offsetX;
      e[13] += offsetY;
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.onProject(
      map.tiles.map((_, cell) => {
        const v = new T.Vector3(...center(map, cell)).applyMatrix4(camera.matrixWorldInverse);
        const size = (e[0] * width * 0.5) / (camera === this.orbit ? -v.z : 1);
        v.applyMatrix4(camera.projectionMatrix);
        return { x: ((1 + v.x) * width) / 2, y: ((1 - v.y) * height) / 2, size };
      }),
    );
    this.changed(camera);
  }

  private zoom(factor: number, x = 0, y = 0) {
    const zoom = clamp(this.magnification * factor, 0.62, 3.4);
    const anchor = new T.Vector2(x, y);
    this.shift
      .sub(anchor)
      .multiplyScalar(zoom / this.magnification)
      .add(anchor);
    this.magnification = zoom;
  }

  control(action: CameraAction) {
    this.indicate(null);
    if (action === 'reset' || action === 'top') {
      this.camera = action === 'top' ? this.overhead : this.orbit;
      this.shift.set(0, 0);
      this.yaw = this.homeYaw;
      this.tilt = 0;
      this.magnification = 1;
    } else if (action === 'left' || action === 'right') {
      this.yaw += ((action === 'left' ? -1 : 1) * Math.PI) / 8;
    } else {
      this.zoom(action === 'in' ? 1.2 : 1 / 1.2);
    }
    this.project();
  }

  private hit(event: PointerEvent): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    this.ray.setFromCamera(new T.Vector2(2 * x - 1, 1 - 2 * y), this.camera);
    let floorCell: number | null = null;
    const point = this.ray.ray.intersectPlane(this.floor, new T.Vector3());
    if (point) {
      const { width, height } = this.map;
      const u = point.x + width * 0.5,
        v = height * 0.5 - point.z;
      const col = Math.floor(u),
        row = Math.floor(v);
      if (col >= 0 && row >= 0 && col < width && row < height) {
        floorCell = row * width + col;
        // A forward figure can obscure the next rank's center. Reserve a disk
        // around each projected base so every tile remains directly selectable.
        if (Math.hypot(u - col - 0.5, v - row - 0.5) <= 0.29) return floorCell;
      }
    }
    const [hit] = this.ray.intersectObjects(this.pickable, false);
    const cell: unknown = hit?.object.userData['cell'];
    return typeof cell === 'number' ? cell : floorCell;
  }

  private indicate(cell: number | null) {
    if (cell === this.hover) return;
    this.hover = cell;
    this.renderer.domElement.style.cursor = cell === null ? 'grab' : 'pointer';
    this.onHover(cell);
  }

  private press = (e: PointerEvent) => {
    const canvas = this.surface;
    this.tap = null;
    canvas.setPointerCapture(e.pointerId);
    const pan = e.button !== 0 || e.shiftKey;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan });
    this.dragging = this.fingers.size > 1;
    this.start.set(e.clientX, e.clientY);
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.indicate(null);
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.zoom(
      Math.exp(-clamp(e.deltaY * (e.deltaMode ? 0.053 : 0.00145), -0.35, 0.35)),
      e.clientX - rect.left - rect.width / 2,
      e.clientY - rect.top - rect.height / 2,
    );
    this.project();
  };

  private move = (e: PointerEvent) => {
    const p = this.fingers.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'touch') this.indicate(this.hit(e));
      return;
    }
    if (!this.dragging && Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) < 5)
      return;
    this.dragging = true;
    this.indicate(null);
    this.renderer.domElement.style.cursor = 'grabbing';
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    const p2 = [...this.fingers.values()].find((q) => q !== p);
    if (p2) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const before = Math.hypot(p2.x - p.x, p2.y - p.y);
      const after = Math.hypot(p2.x - e.clientX, p2.y - e.clientY);
      if (before > 8 && after > 8)
        this.zoom(
          after / before,
          (p.x + p2.x - rect.width) / 2 - rect.left,
          (p.y + p2.y - rect.height) / 2 - rect.top,
        );
      this.shift.x += dx / 2;
      this.shift.y += dy / 2;
    } else if (p.pan || this.camera === this.overhead) {
      this.shift.x += dx;
      this.shift.y += dy;
    } else {
      this.yaw -= dx * 0.008;
      this.tilt = clamp(this.tilt + dy * 0.006, -0.62, 0.77);
    }
    p.x = e.clientX;
    p.y = e.clientY;
    this.project();
  };

  private release = (e: PointerEvent) => {
    const pointer = this.fingers.get(e.pointerId);
    if (!pointer) return;
    this.fingers.delete(e.pointerId);
    if (this.fingers.size) return;
    this.renderer.domElement.style.cursor = 'grab';
    if (!this.dragging && !pointer.pan && e.type === 'pointerup') {
      this.tap = this.hit(e);
      this.indicate(null);
    }
    this.dragging = false;
  };
}
