import type { Input } from '../input/input';

/**
 * Touch controls: a floating stick in the left half of the water and three
 * action buttons on the right (feed, sonar, boost). Rise and dive are not
 * separate buttons — tilt the camera with a drag, then push the stick.
 */
export function bindTouch(input: Input, onPing: () => void): void {
  const stick = document.getElementById('stick');
  const knob = document.getElementById('stick-knob');
  if (!stick || !knob) return;

  const radius = 52;
  const dead = 0.16;
  let id = -1;
  let cx = 0;
  let cy = 0;

  const buzz = (ms: number) => {
    try { navigator.vibrate?.(ms); } catch { /* unsupported or blocked */ }
  };

  const reset = () => {
    id = -1;
    knob.style.transform = '';
    stick.classList.remove('active');
    stick.style.left = '';
    stick.style.top = '';
    stick.style.bottom = '';
    input.touch.x = 0;
    input.touch.y = 0;
  };

  const move = (x: number, y: number) => {
    let dx = x - cx;
    let dy = y - cy;
    const l = Math.hypot(dx, dy);
    if (l > radius) { dx *= radius / l; dy *= radius / l; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let nx = dx / radius;
    let ny = -dy / radius;
    const m = Math.hypot(nx, ny);
    if (m < dead) {
      nx = 0;
      ny = 0;
    } else {
      // Rescale past the dead zone so fine movements near centre still feel proportional.
      const k = (m - dead) / (1 - dead) / m;
      nx *= k;
      ny *= k;
    }
    input.touch.x = nx;
    input.touch.y = ny;
  };

  const place = (x: number, y: number) => {
    const w = stick.offsetWidth || 128;
    const h = stick.offsetHeight || 128;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2));
    const top = Math.max(8, Math.min(window.innerHeight - h - 8, y - h / 2));
    stick.style.left = `${left}px`;
    stick.style.top = `${top}px`;
    stick.style.bottom = 'auto';
    stick.classList.add('active');
  };

  // A finger landing on open water in the left half spawns the stick under it.
  window.addEventListener('pointerdown', (e) => {
    if (id !== -1 || (e.pointerType !== 'touch' && e.pointerType !== 'pen')) return;
    const t = e.target as Element | null;
    if (t && t.closest('button, a, input, .panel, .shop, .screen, #hud .hud-top, #hud .hud-bottom')) return;
    if (e.clientX > window.innerWidth * 0.52 || e.clientY < window.innerHeight * 0.24) return;
    e.preventDefault();
    e.stopPropagation();
    id = e.pointerId;
    place(e.clientX, e.clientY);
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    move(e.clientX, e.clientY);
  }, { capture: true, passive: false });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerId === id) move(e.clientX, e.clientY);
  }, { passive: true });

  const endStick = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    reset();
  };
  window.addEventListener('pointerup', endStick);
  window.addEventListener('pointercancel', endStick);

  // Buttons: hold for feed/boost, tap for sonar. Multi-touch safe.
  document.querySelectorAll<HTMLButtonElement>('.tbtn').forEach((b) => {
    const hold = b.dataset.hold;
    const pointers = new Set<number>();
    const set = (on: boolean) => {
      b.classList.toggle('held', on);
      if (hold === 'feed') input.touch.feed = on;
      if (hold === 'boost') input.touch.boost = on;
    };
    const press = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      pointers.add(e.pointerId);
      try { b.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
      if (b.dataset.tap === 'sonar') {
        onPing();
        b.classList.add('held');
        window.setTimeout(() => b.classList.remove('held'), 160);
      } else {
        set(true);
      }
      buzz(b.dataset.tap === 'sonar' ? 12 : 8);
    };
    const release = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) set(false);
    };
    b.addEventListener('pointerdown', press);
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('lostpointercapture', release);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  });
}
