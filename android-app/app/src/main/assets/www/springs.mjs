// springs.mjs — Apple Fluid Interface Spring Physics & Universal Choreography Engine
// Analytical Damped Harmonic Oscillator (WWDC18 / WWDC23 / SwiftUI.Spring) · Mass = 1.0
// Runs strictly on GPU compositor (transform: translate3d / scale3d & opacity) at 120Hz.

const TAU = 2 * Math.PI;

/** Apple (duration, bounce) -> physical { mass, stiffness, damping, dampingRatio, response }. */
export function fromDurationBounce(duration, bounce = 0) {
  const stiffness = (TAU / duration) ** 2;
  const dampingRatio = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce);
  const damping =
    bounce >= 0
      ? ((1 - bounce) * 4 * Math.PI) / duration
      : (4 * Math.PI) / (duration * (1 + bounce));
  return { mass: 1, stiffness, damping, dampingRatio, response: duration, duration, bounce };
}

/** Apple classic (response, dampingFraction) -> physical. */
export function fromResponseDamping(response, dampingRatio) {
  const stiffness = (TAU / response) ** 2;
  const damping = (4 * Math.PI * dampingRatio) / response;
  const bounce = dampingRatio <= 1 ? 1 - dampingRatio : 1 / dampingRatio - 1;
  return { mass: 1, stiffness, damping, dampingRatio, response, duration: response, bounce };
}

/** Momentum projection (WWDC18). velocity in px/s; decelerationRate = 0.998 normal, 0.99 fast. */
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** UIScrollView rubber band resistance (c = 0.55). */
export function rubberBand(x, d, c = 0.55) {
  const sign = Math.sign(x);
  const ax = Math.abs(x);
  return sign * (1 - 1 / ((ax * c) / d + 1)) * d;
}

/** Analytical damped harmonic oscillator state { y, v } relative to target. */
export function springState(t, y0, v0, { stiffness, damping, mass = 1 }) {
  if (t <= 0) return { y: y0, v: v0 };
  const w = Math.sqrt(stiffness / mass);
  const z = damping / (2 * Math.sqrt(stiffness * mass));
  if (Math.abs(z - 1) < 1e-6) {
    const e = Math.exp(-w * t);
    const C = v0 + w * y0;
    return { y: (y0 + C * t) * e, v: (C - w * (y0 + C * t)) * e };
  }
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z);
    const A = y0;
    const B = (v0 + z * w * y0) / wd;
    const e = Math.exp(-z * w * t);
    const c = Math.cos(wd * t);
    const s = Math.sin(wd * t);
    const y = e * (A * c + B * s);
    const v = e * ((B * wd - z * w * A) * c - (A * wd + z * w * B) * s);
    return { y, v };
  }
  const q = Math.sqrt(z * z - 1);
  const r1 = -w * (z - q);
  const r2 = -w * (z + q);
  const C1 = (v0 - r2 * y0) / (r1 - r2);
  const C2 = y0 - C1;
  return {
    y: C1 * Math.exp(r1 * t) + C2 * Math.exp(r2 * t),
    v: C1 * r1 * Math.exp(r1 * t) + C2 * r2 * Math.exp(r2 * t),
  };
}

/** Interruptible 1D spring animator with velocity-preserving retargeting. */
export class SpringValue {
  constructor(value, params = fromDurationBounce(0.5, 0)) {
    this.params = params;
    this.target = value;
    this.y0 = 0;
    this.v0 = 0;
    this.t0 = 0;
  }

  sample(now) {
    const { y, v } = springState(now - this.t0, this.y0, this.v0, this.params);
    return { value: this.target + y, velocity: v };
  }

  retarget(target, now, params = this.params, velocityOverride) {
    const { value, velocity } = this.sample(now);
    this.params = params;
    this.target = target;
    this.t0 = now;
    this.y0 = value - target;
    this.v0 = velocityOverride ?? velocity;
  }

  set(value, now) {
    this.target = value;
    this.y0 = 0;
    this.v0 = 0;
    this.t0 = now;
  }

  isSettled(now, eps = 0.5, vEps = 5) {
    const { value, velocity } = this.sample(now);
    return Math.abs(value - this.target) < eps && Math.abs(velocity) < vEps;
  }
}

export const MOTION = {
  standard: fromDurationBounce(0.5, 0),
  snappy: fromDurationBounce(0.46, 0.16),
  bouncy: fromDurationBounce(0.48, 0.28),
  interactive: fromResponseDamping(0.15, 0.86),
  momentum: fromResponseDamping(0.45, 0.8),
  micro: fromDurationBounce(0.28, 0),
  microSnappy: fromDurationBounce(0.3, 0.18),
  large: fromDurationBounce(0.56, 0),
  island: fromDurationBounce(0.24, 0.22),
  ios26Pill: fromDurationBounce(0.36, 0.2),
  ios26Droplet: fromDurationBounce(0.38, 0.22),
  ios26Zoom: fromDurationBounce(0.48, 0.12),
  ios26Button: fromDurationBounce(0.28, 0.2),
  // Signature Apple Relaxing Fluid Presets
  appleRelax: fromDurationBounce(0.58, 0.08),
  appleSheet: fromDurationBounce(0.54, 0.1),
  appleSheetClose: fromDurationBounce(0.36, 0),
  appleCard: fromDurationBounce(0.52, 0.09),
  appleMorph: fromDurationBounce(0.46, 0.08),
  applePop: fromDurationBounce(0.44, 0.26),
};

export function prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/** Computes true physical settling duration (in ms) until amplitude & velocity decay < 0.2%. */
export function getSpringSettleMs(params, initialVelocity = 0) {
  const baseResp = Number(params?.response || 0.5);
  const maxSec = Math.min(1.4, Math.max(0.28, baseResp * 1.85));
  const step = 0.015;
  let settleSec = baseResp * 1.35;
  for (let t = baseResp * 0.6; t <= maxSec; t += step) {
    const { y, v } = springState(t, 1, initialVelocity, params);
    if (Math.abs(y) < 0.0022 && Math.abs(v) < 0.018) {
      settleSec = t;
      break;
    }
    settleSec = t;
  }
  return Math.round(settleSec * 1000);
}

/**
 * Samples analytical damped harmonic oscillator into GPU-ready WAAPI keyframes.
 * `frameBuilder(p)` receives `p` going from `0` -> `1` (overshooting slightly > 1 when bounce > 0).
 */
export function buildSpringKeyframes(params, frameBuilder, { steps = 42, initialVelocity = 0, durationMs = 0 } = {}) {
  const totalMs = durationMs > 0 ? durationMs : getSpringSettleMs(params, initialVelocity);
  const totalSec = totalMs / 1000;
  const frames = [];
  for (let i = 0; i <= steps; i += 1) {
    const ratio = i / steps;
    if (i === 0) {
      frames.push({ ...frameBuilder(0), offset: 0 });
    } else if (i === steps) {
      frames.push({ ...frameBuilder(1), offset: 1 });
    } else {
      const t = ratio * totalSec;
      const { y } = springState(t, 1, initialVelocity, params);
      const p = 1 - y;
      frames.push({ ...frameBuilder(p), offset: Number(ratio.toFixed(4)) });
    }
  }
  return { frames, durationMs: totalMs };
}

/**
 * Runs an interruptible analytical spring animation on the browser WAAPI compositor thread.
 */
export function animateSpring(el, frameBuilder, params = MOTION.appleRelax, opts = {}) {
  if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) {
    return Promise.resolve(null);
  }
  if (el._credoSpringAnim) {
    try { el._credoSpringAnim.cancel(); } catch {}
    el._credoSpringAnim = null;
  }
  const { frames, durationMs } = buildSpringKeyframes(params, frameBuilder, opts);
  try {
    const anim = el.animate(frames, {
      duration: durationMs,
      easing: 'linear',
      fill: opts.fill || 'none',
      composite: 'replace',
    });
    el._credoSpringAnim = anim;
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (el._credoSpringAnim === anim) el._credoSpringAnim = null;
        resolve(anim);
      };
      anim.onfinish = finish;
      anim.oncancel = finish;
      setTimeout(finish, durationMs + 60);
    });
  } catch {
    return Promise.resolve(null);
  }
}

/**
 * iOS UISheetPresentationController 3D Spatial Background Push-Back.
 * Recedes `.app-shell` gently in Z-space whenever any modal/sheet/player/story opens,
 * and interpolates 1:1 during interactive finger drag-to-dismiss!
 */
export function syncSheetDepthState(dragProgress = null) {
  if (typeof document === 'undefined') return;
  const shell = document.querySelector('.app-shell');
  const hasOpenDialog = Boolean(
    document.querySelector('dialog[open]:not([data-closing])') ||
      document.getElementById('fullPlayerSheet')?.hidden === false ||
      document.querySelector('.avatar-lightbox')
  );

  if (dragProgress !== null && shell && !prefersReducedMotion()) {
    // dragProgress: 0 = fully open sheet (scaled back 0.964), 1 = fully dismissed (scale 1.0)
    const p = Math.max(0, Math.min(1, dragProgress));
    const scale = 0.964 + (1 - 0.964) * p;
    const ty = 6 * (1 - p);
    const rad = Math.round(20 * (1 - p));
    shell.style.transition = 'none';
    shell.style.transform = p >= 0.995 ? '' : `translate3d(0, ${ty.toFixed(2)}px, 0) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`;
    shell.style.borderRadius = rad > 0 ? `${rad}px` : '';
    return;
  }

  if (shell) {
    shell.style.transition = '';
    shell.style.transform = '';
    shell.style.borderRadius = '';
  }
  document.body.classList.toggle('has-sheet-depth', hasOpenDialog);
}

/**
 * Relaxing Apple iOS Sheet / Modal Spring Entrance + Staggered Inner Bloom.
 */
export function animateModalOpen(dlg, { isBottomSheet = null, innerSelector = '.dialog-body > *, .ig-cs-caption, .ig-cs-composer, .co-card, .co-clean-checkout-card' } = {}) {
  syncSheetDepthState();
  if (!dlg || prefersReducedMotion()) return Promise.resolve();

  const mobileSheet = isBottomSheet !== null ? isBottomSheet : window.innerWidth < 720;

  // Stagger inner children subtly so contents float into place like iOS Settings / App Store
  if (innerSelector) {
    const items = dlg.querySelectorAll(innerSelector);
    items.forEach((node, idx) => {
      if (idx > 9) return;
      node.style.setProperty('--stagger-i', String(idx));
      node.classList.remove('spring-child-bloom');
      void node.offsetWidth;
      node.classList.add('spring-child-bloom');
    });
  }

  if (mobileSheet) {
    return animateSpring(
      dlg,
      (p) => ({
        opacity: Math.min(1, 0.4 + p * 0.75),
        transform: `translate3d(0, ${((1 - p) * 100).toFixed(2)}%, 0)`,
      }),
      MOTION.appleSheet
    );
  }

  return animateSpring(
    dlg,
    (p) => {
      const sc = 0.91 + 0.09 * p;
      const ty = (1 - p) * 26;
      return {
        opacity: Math.max(0, Math.min(1, p * 1.15)),
        transform: `translate3d(0, ${ty.toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
      };
    },
    MOTION.appleSheet
  );
}

/**
 * Smooth Apple Sheet / Modal Spring Exit.
 */
export async function animateModalClose(dlg, { isBottomSheet = null } = {}) {
  if (!dlg || !dlg.open) {
    syncSheetDepthState();
    return;
  }
  if (prefersReducedMotion()) {
    syncSheetDepthState(1);
    return;
  }
  const mobileSheet = isBottomSheet !== null ? isBottomSheet : window.innerWidth < 720;
  if (mobileSheet) {
    await animateSpring(
      dlg,
      (p) => ({
        opacity: Math.max(0, 1 - p * 0.85),
        transform: `translate3d(0, ${(p * 104).toFixed(2)}%, 0)`,
      }),
      MOTION.appleSheetClose,
      { fill: 'forwards' }
    );
  } else {
    await animateSpring(
      dlg,
      (p) => {
        const sc = 1 - 0.065 * p;
        const ty = p * 18;
        return {
          opacity: Math.max(0, 1 - p),
          transform: `translate3d(0, ${ty.toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
        };
      },
      MOTION.appleSheetClose,
      { fill: 'forwards' }
    );
  }
  if (dlg._credoSpringAnim) {
    try { dlg._credoSpringAnim.cancel(); } catch {}
    dlg._credoSpringAnim = null;
  }
  // The exit spring uses fill:'forwards'. Once finished it is detached from _credoSpringAnim but keeps
  // holding the off-screen frame, which made every re-opened sheet settle below the viewport.
  try { dlg.getAnimations?.().forEach((a) => a.cancel()); } catch {}
}

/**
 * Interactive 1:1 Gesture Swipe-to-Dismiss for Top-Layer Mobile Dialogs with
 * Rubber-Band upward resistance, velocity projection, 3D background depth scrub, and spring snap-back!
 */
export function attachDialogSpringSwipe(dlg, handleEls, onDismiss) {
  if (!dlg) return;
  const handles = (Array.isArray(handleEls) ? handleEls : [handleEls]).filter(Boolean);
  if (!handles.length) return;

  const sv = new SpringValue(0, MOTION.appleSheet);
  let startY = null;
  let dragging = false;
  let samples = [];
  let raf = 0;

  const stopRaf = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const paintY = (y) => {
    if (Math.abs(y) < 0.4) {
      dlg.style.transform = '';
      syncSheetDepthState();
      return;
    }
    dlg.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    const h = Math.max(dlg.offsetHeight || 480, 320);
    if (y > 0) syncSheetDepthState(Math.min(1, y / h));
  };

  const springBackToZero = (velocity = 0) => {
    stopRaf();
    if (prefersReducedMotion()) {
      paintY(0);
      return;
    }
    const now = performance.now() / 1000;
    sv.retarget(0, now, MOTION.appleSheet, velocity);
    const tick = (ms) => {
      const t = ms / 1000;
      if (sv.isSettled(t, 0.5, 6)) {
        sv.set(0, t);
        paintY(0);
        raf = 0;
        return;
      }
      paintY(sv.sample(t).value);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  const onDown = (e) => {
    if (window.innerWidth >= 720) return;
    if ((e.button && e.button !== 0) || e.target.closest('button, a, input, select, textarea')) return;
    stopRaf();
    startY = e.clientY;
    dragging = false;
    samples = [{ t: e.timeStamp, y: 0 }];
  };

  const onMove = (e) => {
    if (startY === null || window.innerWidth >= 720) return;
    const rawDy = e.clientY - startY;
    if (!dragging && Math.abs(rawDy) < 7) return;
    dragging = true;
    const y = rawDy < 0 ? rubberBand(rawDy, 140, 0.45) : rawDy;
    samples.push({ t: e.timeStamp, y });
    samples = samples.filter((s) => e.timeStamp - s.t <= 100);
    sv.set(y, performance.now() / 1000);
    paintY(y);
  };

  const onUp = (e) => {
    if (startY === null) return;
    startY = null;
    if (!dragging) return;
    dragging = false;

    const recent = samples.filter((s) => e.timeStamp - s.t <= 100);
    const a = recent[0];
    const b = recent[recent.length - 1];
    const stopped = !b || e.timeStamp - b.t > 60;
    const v = stopped || !a || b.t === a.t ? 0 : ((b.y - a.y) / (b.t - a.t)) * 1000;
    const curY = sv.sample(performance.now() / 1000).value;
    const h = Math.max(dlg.offsetHeight || 480, 320);
    const projected = curY + project(v, 0.99);

    if (curY > 88 || projected > h * 0.34 || v > 620) {
      dlg.style.transform = '';
      onDismiss?.();
    } else {
      springBackToZero(v);
    }
  };

  handles.forEach((hEl) => {
    hEl.style.touchAction = 'none';
    hEl.addEventListener('pointerdown', onDown, { passive: true });
    hEl.addEventListener('pointermove', onMove, { passive: true });
    hEl.addEventListener('pointerup', onUp, { passive: true });
    hEl.addEventListener('pointercancel', onUp, { passive: true });
  });
}

/**
 * Joyful multi-harmonic Apple spring pop for icons, likes, reactions, candles & badges.
 */
export function springPopElement(el, peakScale = 1.24) {
  if (!el || prefersReducedMotion()) return;
  animateSpring(
    el,
    (p) => {
      // Impulse curve: 0 -> peak at p~0.35 -> settles smoothly via harmonic spring
      const impulse = Math.sin(Math.min(1, p) * Math.PI) * (peakScale - 1);
      const overshoot = (p - 1) * 0.9;
      const sc = 1 + impulse + overshoot;
      return { transform: `scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)` };
    },
    MOTION.applePop
  );
}

/**
 * Relaxing Sub-Panel / Tab Cross-Spring Morph (used whenever switching tabs or inner slides).
 */
export function springMorphPanel(el, { yOffset = 14, xOffset = 0, scaleFrom = 0.984 } = {}) {
  if (!el || prefersReducedMotion()) return;
  choreographContainer(el, { forceVisible: true });
  animateSpring(
    el,
    (p) => {
      const inv = 1 - p;
      const sc = scaleFrom + (1 - scaleFrom) * p;
      return {
        opacity: Math.max(0, Math.min(1, 0.25 + p * 0.85)),
        transform: `translate3d(${(inv * xOffset).toFixed(2)}px, ${(inv * yOffset).toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
      };
    },
    MOTION.appleMorph
  );
}

/**
 * Apple iOS 26 Liquid Glass Sliding Droplet Indicator (Horizontal).
 */
export function createSpringPill(containerEl, indicatorEl, opts = {}) {
  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const springSpec = opts.spring || MOTION.ios26Pill;
  const sx = new SpringValue(0, springSpec);
  const sw = new SpringValue(0, springSpec);
  let initialized = false;
  let lastTargetX = null;
  let lastTargetW = null;
  let staticBaseW = 0;
  let raf = 0;
  let pressed = false;

  const paint = (x, w, vX = 0) => {
    if (w <= 0 || staticBaseW <= 0) return;
    const widthRatio = w / staticBaseW;
    const normVel = Math.min(1, Math.abs(vX) / 2100);
    const velStretch = normVel * 0.2;
    const pressPop = pressed ? 1.045 : 1;
    const scaleX = widthRatio * (1 + velStretch) * pressPop;
    const scaleY = (1 - normVel * 0.085) * (pressed ? 1.06 : 1);
    const stretchOffset = w * (1 - (1 + velStretch)) * 0.5;
    indicatorEl.style.transform = `translate3d(${(x + stretchOffset).toFixed(2)}px, 0, 0) scale3d(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)}, 1)`;
    indicatorEl.style.opacity = '1';
    if (normVel > 0.04) {
      indicatorEl.dataset.moving = '1';
    } else {
      delete indicatorEl.dataset.moving;
    }
  };

  const tick = (ms) => {
    const now = ms / 1000;
    const xS = sx.sample(now);
    const wS = sw.sample(now);
    if (sx.isSettled(now, 0.1, 0.5) && sw.isSettled(now, 0.1, 0.5)) {
      paint(sx.target, sw.target, 0);
      raf = 0;
      return;
    }
    paint(xS.value, wS.value, xS.velocity);
    raf = requestAnimationFrame(tick);
  };

  let settleFallback = 0;

  return {
    moveTo(targetEl, immediate = false) {
      if (!targetEl || !containerEl || !indicatorEl) return;
      const cRect = containerEl.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();
      if (tRect.width < 10 || cRect.width < 10) return;
      const targetX = tRect.left - cRect.left;
      const targetW = Math.round(tRect.width);
      const now = performance.now() / 1000;

      if (Math.abs(staticBaseW - targetW) > 1.5 && (!initialized || immediate)) {
        staticBaseW = targetW;
        indicatorEl.style.width = `${staticBaseW}px`;
      } else if (staticBaseW <= 0) {
        staticBaseW = targetW;
        indicatorEl.style.width = `${staticBaseW}px`;
      }

      if (
        initialized &&
        !immediate &&
        lastTargetX !== null &&
        Math.abs(targetX - lastTargetX) < 0.5 &&
        Math.abs(targetW - lastTargetW) < 0.5
      ) {
        return;
      }
      lastTargetX = targetX;
      lastTargetW = targetW;

      clearTimeout(settleFallback);

      if (!initialized || immediate || reduceMQ.matches) {
        initialized = true;
        cancelAnimationFrame(raf);
        raf = 0;
        staticBaseW = targetW;
        indicatorEl.style.width = `${staticBaseW}px`;
        sx.set(targetX, now);
        sw.set(targetW, now);
        paint(targetX, targetW, 0);
        return;
      }

      sx.retarget(targetX, now, springSpec);
      sw.retarget(targetW, now, springSpec);
      if (!raf) raf = requestAnimationFrame(tick);
      settleFallback = setTimeout(() => {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
          sx.set(targetX, performance.now() / 1000);
          sw.set(targetW, performance.now() / 1000);
          paint(targetX, targetW, 0);
        }
      }, 480);
    },
    setPressed(isPressed) {
      pressed = !!isPressed;
      if (!initialized || raf || reduceMQ.matches) return;
      paint(sx.target, sw.target, 0);
    },
    scrubToX(clientX) {
      if (!initialized || !containerEl || staticBaseW <= 0) return;
      const cRect = containerEl.getBoundingClientRect();
      const maxX = Math.max(0, cRect.width - staticBaseW - 4);
      const clampedX = Math.max(4, Math.min(maxX, clientX - cRect.left - staticBaseW * 0.5));
      const now = performance.now() / 1000;
      sx.retarget(clampedX, now, MOTION.interactive);
      if (!raf) raf = requestAnimationFrame(tick);
    },
    isReady() {
      return initialized;
    },
    destroy() {
      clearTimeout(settleFallback);
      cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}

/**
 * Vertical Sliding Spring Pill for Desktop Sidebar Navigation Rail (`#desktopNav`).
 */
export function createVerticalSpringPill(containerEl, indicatorEl, opts = {}) {
  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const springSpec = opts.spring || MOTION.ios26Droplet;
  const sy = new SpringValue(0, springSpec);
  const sh = new SpringValue(0, springSpec);
  let initialized = false;
  let lastTargetY = null;
  let staticBaseH = 0;
  let raf = 0;

  const paint = (y, h, vY = 0) => {
    if (h <= 0 || staticBaseH <= 0) return;
    const hRatio = h / staticBaseH;
    const normVel = Math.min(1, Math.abs(vY) / 1800);
    const velStretch = normVel * 0.16;
    const scaleY = hRatio * (1 + velStretch);
    const scaleX = 1 - normVel * 0.035;
    const offset = h * (1 - (1 + velStretch)) * 0.5;
    indicatorEl.style.transform = `translate3d(0, ${(y + offset).toFixed(2)}px, 0) scale3d(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)}, 1)`;
    indicatorEl.style.opacity = '1';
  };

  const tick = (ms) => {
    const now = ms / 1000;
    const yS = sy.sample(now);
    const hS = sh.sample(now);
    if (sy.isSettled(now, 0.15, 0.6) && sh.isSettled(now, 0.15, 0.6)) {
      paint(sy.target, sh.target, 0);
      raf = 0;
      return;
    }
    paint(yS.value, hS.value, yS.velocity);
    raf = requestAnimationFrame(tick);
  };

  return {
    moveTo(targetEl, immediate = false) {
      if (!targetEl || !containerEl || !indicatorEl) return;
      const cRect = containerEl.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();
      if (tRect.height < 10 || cRect.height < 10) return;
      const targetY = tRect.top - cRect.top;
      const targetH = Math.round(tRect.height);
      const now = performance.now() / 1000;

      if (staticBaseH <= 0 || !initialized || immediate) {
        staticBaseH = targetH;
        indicatorEl.style.height = `${staticBaseH}px`;
      }
      if (initialized && !immediate && lastTargetY !== null && Math.abs(targetY - lastTargetY) < 0.5) {
        return;
      }
      lastTargetY = targetY;

      if (!initialized || immediate || reduceMQ.matches) {
        initialized = true;
        cancelAnimationFrame(raf);
        raf = 0;
        sy.set(targetY, now);
        sh.set(targetH, now);
        paint(targetY, targetH, 0);
        return;
      }
      sy.retarget(targetY, now, springSpec);
      sh.retarget(targetH, now, springSpec);
      if (!raf) raf = requestAnimationFrame(tick);
    },
    isReady() {
      return initialized;
    },
  };
}

/**
 * Automatically upgrades any `.seg-tabs`, `.segmented`, `.co-cycle-switch`, or `.co-flow-tabs`
 * with an iOS 26 sliding Liquid Glass droplet indicator!
 */
export function attachSegSpringPills(rootEl = document) {
  if (!rootEl?.querySelectorAll) return;
  const containers = rootEl.querySelectorAll('.seg-tabs, .segmented, .co-cycle-switch, .co-flow-tabs');
  containers.forEach((container) => {
    if (container.hidden) return;
    container.classList.add('has-spring-pill');
    let pill = container.querySelector(':scope > .seg-pill-indicator');
    if (!pill) {
      pill = document.createElement('span');
      pill.className = 'seg-pill-indicator';
      pill.setAttribute('aria-hidden', 'true');
      container.prepend(pill);
    }
    const ctrl = container._segPillCtrl || createSpringPill(container, pill, { spring: MOTION.ios26Droplet });
    container._segPillCtrl = ctrl;

    const sync = (immediate = false) => {
      const active = container.querySelector(
        '.seg-tab.is-active, .seg-btn.is-active, .seg-tab.active, .seg-btn.active, .co-cycle-btn.is-active, .co-flow-tab.is-active'
      );
      if (active) ctrl.moveTo(active, immediate);
    };

    requestAnimationFrame(() => sync(!ctrl.isReady()));

    if (!container._segPillBound) {
      container._segPillBound = true;
      container.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) ctrl.setPressed(true);
      }, { passive: true });
      const release = () => ctrl.setPressed(false);
      container.addEventListener('pointerup', release, { passive: true });
      container.addEventListener('pointercancel', release, { passive: true });
      container.addEventListener('click', () => {
        requestAnimationFrame(() => sync(false));
      });
      if ('ResizeObserver' in window) {
        const ro = new ResizeObserver(() => sync(true));
        ro.observe(container);
      }
    }
  });
}

/**
 * Smooth Apple Spring Accordion Enhancer for `<details>` disclosures (Evangelio, Lecturas, Oraciones, FAQs).
 */
export function enhanceSpringAccordions(rootEl = document) {
  if (!rootEl?.querySelectorAll) return;
  rootEl.querySelectorAll('details').forEach((det) => {
    if (det._springAccordionBound) return;
    det._springAccordionBound = true;
    const summary = det.querySelector('summary');
    if (!summary) return;

    summary.addEventListener('click', (e) => {
      if (prefersReducedMotion()) return;
      const bodyNodes = Array.from(det.children).filter((c) => c !== summary);
      if (!bodyNodes.length) return;
      e.preventDefault();

      if (det._accAnim) {
        try { det._accAnim.cancel(); } catch {}
        det._accAnim = null;
      }

      const startHeight = det.offsetHeight;
      if (!det.open) {
        det.open = true;
        const endHeight = det.offsetHeight;
        det.style.overflow = 'hidden';
        const { frames, durationMs } = buildSpringKeyframes(
          MOTION.appleRelax,
          (p) => ({ height: `${(startHeight + (endHeight - startHeight) * p).toFixed(1)}px` }),
          { steps: 34 }
        );
        const anim = det.animate(frames, { duration: durationMs, easing: 'linear' });
        det._accAnim = anim;
        bodyNodes.forEach((n) => {
          animateSpring(
            n,
            (p) => ({
              opacity: Math.max(0, Math.min(1, p * 1.15)),
              transform: `translate3d(0, ${((1 - p) * 10).toFixed(2)}px, 0)`,
            }),
            MOTION.appleRelax
          );
        });
        const clean = () => {
          det.style.overflow = '';
          det.style.height = '';
          det._accAnim = null;
        };
        anim.onfinish = clean;
        anim.oncancel = clean;
      } else {
        const endHeight = summary.offsetHeight + 12;
        det.style.overflow = 'hidden';
        const anim = det.animate(
          [{ height: `${startHeight}px` }, { height: `${endHeight}px` }],
          { duration: 280, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
        );
        det._accAnim = anim;
        const clean = () => {
          det.open = false;
          det.style.overflow = '';
          det.style.height = '';
          det._accAnim = null;
        };
        anim.onfinish = clean;
        anim.oncancel = clean;
      }
    });
  });
}

/**
 * Universal Staggered Spring Reveal & Scroll Choreography ("Animaciones relajantes por todos lados").
 * Cascades visible cards smoothly on open, and glides below-the-fold cards in on scroll!
 */
const CHOREO_SELECTOR = [
  '.ig-post',
  '.story-item',
  '.station-card',
  '.prog-hcard',
  '.entity-row',
  '.explore-vid-card',
  '.liturgy-card',
  '.prayer-card',
  '.card',
  '.ios-list',
  '.ig-prof-header',
  '.ig-tile',
  '.co-card',
  '.co-billing-card',
  '.co-tx-item',
  '.studio-kpi-card',
  '.studio-glass-panel',
  '.ig-cs-item',
  '.parish-hero',
  '.offering-banner',
].join(', ');

let sharedScrollObserver = null;
function getScrollSpringObserver() {
  if (sharedScrollObserver || typeof IntersectionObserver === 'undefined') return sharedScrollObserver;
  sharedScrollObserver = new IntersectionObserver(
    (entries) => {
      let batchIdx = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        sharedScrollObserver.unobserve(el);
        el.classList.remove('spring-await-scroll');
        el.style.setProperty('--stagger-i', String(Math.min(batchIdx, 5)));
        el.classList.add('spring-reveal-in');
        batchIdx += 1;
      }
    },
    { rootMargin: '0px 0px -24px 0px', threshold: 0.04 }
  );
  return sharedScrollObserver;
}

export function choreographContainer(rootEl = document, { forceVisible = false } = {}) {
  if (!rootEl?.querySelectorAll) return;
  enhanceSpringAccordions(rootEl);
  attachSegSpringPills(rootEl);

  if (prefersReducedMotion()) return;

  // Smooth optical bloom for newly loaded images (never touch cached or high-priority LCP images)
  rootEl.querySelectorAll('img:not([data-spring-img])').forEach((img) => {
    img.dataset.springImg = '1';
    if (img.complete || img.getAttribute('fetchpriority') === 'high') return;
    img.classList.add('spring-img-pending');
    const done = () => {
      img.classList.remove('spring-img-pending');
      img.classList.add('spring-img-ready');
    };
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', () => img.classList.remove('spring-img-pending'), { once: true });
  });

  const nodes = rootEl.querySelectorAll(CHOREO_SELECTOR);
  const vh = window.innerHeight || 800;
  const obs = getScrollSpringObserver();
  let visibleCount = 0;

  nodes.forEach((el) => {
    if (el.dataset.springDone === '1') return;
    if (el.querySelector('.skeleton') || el.classList.contains('skeleton')) return;
    el.dataset.springDone = '1';

    const rect = el.getBoundingClientRect();
    const inInitialViewport = forceVisible || rect.height === 0 || rect.top < vh * 1.06;

    if (inInitialViewport || !obs) {
      el.style.setProperty('--stagger-i', String(Math.min(visibleCount, 8)));
      el.classList.add('spring-reveal-in');
      visibleCount += 1;
    } else {
      el.classList.add('spring-await-scroll');
      obs.observe(el);
    }
  });
}

/**
 * Live DOM MutationObserver that automatically choreographs dynamically fetched lists,
 * search results, infinite-scroll posts, comments, prayer wall cards, and modals!
 */
export function attachGlobalSpringObserver(targetEl = document.body) {
  if (!targetEl || typeof MutationObserver === 'undefined') return;
  let scheduled = false;
  const pendingRoots = new Set();

  const flush = () => {
    scheduled = false;
    pendingRoots.forEach((r) => {
      if (document.contains(r)) choreographContainer(r);
    });
    pendingRoots.clear();
    syncSheetDepthState();
  };

  const mo = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.target?.tagName === 'DIALOG') {
        syncSheetDepthState();
        continue;
      }
      if (m.addedNodes && m.addedNodes.length > 0 && m.target instanceof HTMLElement) {
        pendingRoots.add(m.target);
      }
    }
    if ((pendingRoots.size > 0) && !scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  });

  mo.observe(targetEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'hidden'],
  });
  choreographContainer(targetEl);
  return mo;
}

/**
 * Delegated 120Hz Apple touch-down tactile micro-spring compression,
 * live fingertip specular coordinates (--glow-x / --glow-y), and soft harmonic rebound.
 */
export function attachSpringPress(rootEl = document.body) {
  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const selector = [
    '.btn',
    '.co-cta-btn',
    '.credo-one-trigger',
    '.rail-link',
    '.rail-account-chip',
    '.ios-row--link',
    '.ig-tile',
    '.ig-icon-btn',
    '.icon-btn-44',
    '.icon-btn-48',
    '.chip',
    '.co-cycle-btn',
    '.co-flow-tab',
    '.co-close-circle',
    '.co-back-btn',
    '.station-card',
    '.entity-row',
    '.story-item',
    '.pray-candle-btn',
    '.act-btn',
    '.ig-act-btn',
    '.dock-btn',
    '.seg-tab',
    '.segmented-btn',
    '.prog-hcard',
    '.icon-pill',
    '.media-action-btn',
    '.explore-pill',
    '.explore-vid-card',
    '.reg-role-btn',
    '.fp-play-main',
    '.fp-util-chip',
    '.ig-cs-emoji-btn',
    '.ig-cs-like-btn',
    '.source-pill-box',
  ].join(', ');
  let activeEl = null;

  const setGlowCoords = (el, clientX, clientY) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const gx = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    const gy = Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100));
    el.style.setProperty('--glow-x', `${gx.toFixed(1)}%`);
    el.style.setProperty('--glow-y', `${gy.toFixed(1)}%`);
  };

  const release = () => {
    if (!activeEl) return;
    const released = activeEl;
    activeEl = null;
    released.classList.remove('is-pressed');
    if (!reduceMQ.matches) {
      released.classList.add('is-rebound');
      setTimeout(() => released.classList.remove('is-rebound'), 380);
    }
  };

  rootEl.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button && e.button !== 0) return;
      const el = e.target.closest(selector);
      if (!el || el.disabled) return;
      activeEl = el;
      setGlowCoords(el, e.clientX, e.clientY);
      if (!reduceMQ.matches) {
        el.classList.remove('is-rebound');
        el.classList.add('is-pressed');
      }
    },
    { passive: true }
  );
  rootEl.addEventListener(
    'pointermove',
    (e) => {
      if (!activeEl) return;
      setGlowCoords(activeEl, e.clientX, e.clientY);
    },
    { passive: true }
  );
  rootEl.addEventListener('pointerup', release, { passive: true });
  rootEl.addEventListener('pointercancel', release, { passive: true });
}

/**
 * Interactive 1:1 drag-to-dismiss sheet with 10pt hysteresis, rubber band,
 * momentum projection, 3D background depth scrub, and velocity-preserving spring handoff.
 */
export function attachDismissableSheet(sheetEl, handleEl, { onDismiss, onProgress } = {}) {
  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const sv = new SpringValue(0, MOTION.appleSheet);
  let dragging = false;
  let engaged = false;
  let startY = 0;
  let raw = 0;
  let lastY = 0;
  let samples = [];
  let raf = 0;

  const paint = (y) => {
    sheetEl.style.transform = Math.abs(y) < 0.25 ? '' : `translate3d(0, ${y.toFixed(2)}px, 0)`;
    const h = Math.max(sheetEl.offsetHeight || window.innerHeight, 320);
    const prog = Math.max(0, Math.min(1, y / h));
    if (y > 0) syncSheetDepthState(prog);
    else syncSheetDepthState();
    if (onProgress) onProgress(prog);
  };

  const stopAnim = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const animateTo = (target, velocity = 0, dismissAfter = false) => {
    stopAnim();
    const now = performance.now() / 1000;
    const current = sv.sample(now).value;
    const toward = (target - current) * velocity > 0;
    const params = reduceMQ.matches
      ? MOTION.micro
      : dismissAfter
        ? MOTION.appleSheetClose
        : fromDurationBounce(0.54, toward ? 0.12 : 0.08);
    sv.retarget(target, now, params, reduceMQ.matches ? 0 : velocity);

    const tick = (ms) => {
      const t = ms / 1000;
      if (sv.isSettled(t, 0.6, 7)) {
        paint(sv.target);
        raf = 0;
        if (dismissAfter && onDismiss) onDismiss();
        return;
      }
      paint(sv.sample(t).value);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  handleEl.style.touchAction = 'none';

  const onDown = (e) => {
    if (e.button && e.button !== 0) return;
    if (e.target.closest('button, a, input, select, textarea')) return;
    stopAnim();
    const now = performance.now() / 1000;
    const cur = sv.sample(now).value;
    sv.set(cur, now);
    dragging = true;
    engaged = false;
    startY = e.clientY;
    raw = cur;
    lastY = e.clientY;
    samples = [{ t: e.timeStamp, y: raw }];
    try {
      handleEl.setPointerCapture(e.pointerId);
    } catch {}
  };

  const onMove = (e) => {
    if (!dragging) return;
    const dyTotal = e.clientY - startY;
    if (!engaged && Math.abs(dyTotal) < 9) return;
    engaged = true;

    const events = e.getCoalescedEvents?.() ?? [e];
    for (const ev of events) {
      raw += ev.clientY - lastY;
      lastY = ev.clientY;
      samples.push({ t: ev.timeStamp, y: raw });
    }
    samples = samples.filter((s) => e.timeStamp - s.t <= 100);
    const dim = Math.max(window.innerHeight, 600);
    const y = raw < 0 ? rubberBand(raw, dim * 0.42) : raw;
    sv.set(y, performance.now() / 1000);
    paint(y);
  };

  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;
    if (!engaged) return;

    const recent = samples.filter((s) => e.timeStamp - s.t <= 100);
    const a = recent[0];
    const b = recent[recent.length - 1];
    const stopped = !b || e.timeStamp - b.t > 55;
    const v = stopped || !a || b.t === a.t ? 0 : ((b.y - a.y) / (b.t - a.t)) * 1000;

    const now = performance.now() / 1000;
    const cur = sv.sample(now).value;
    const h = Math.max(sheetEl.offsetHeight || window.innerHeight, 400);
    const projected = cur + project(v, 0.992);

    if (projected > h * 0.34 || v > 620) {
      animateTo(h + 24, v, true);
    } else {
      animateTo(0, v, false);
    }
  };

  handleEl.addEventListener('pointerdown', onDown);
  handleEl.addEventListener('pointermove', onMove);
  handleEl.addEventListener('pointerup', onUp);
  handleEl.addEventListener('pointercancel', onUp);

  return {
    open() {
      stopAnim();
      const h = Math.max(sheetEl.offsetHeight || window.innerHeight, 520);
      const now = performance.now() / 1000;
      if (reduceMQ.matches) {
        sv.set(0, now);
        paint(0);
      } else {
        sv.set(h * 0.72, now);
        paint(h * 0.72);
        animateTo(0, -240, false);
      }
    },
    close() {
      const h = Math.max(sheetEl.offsetHeight || window.innerHeight, 520);
      if (reduceMQ.matches) {
        if (onDismiss) onDismiss();
      } else {
        animateTo(h + 24, 320, true);
      }
    },
    reset() {
      stopAnim();
      sv.set(0, performance.now() / 1000);
      paint(0);
    },
    destroy() {
      stopAnim();
      handleEl.removeEventListener('pointerdown', onDown);
      handleEl.removeEventListener('pointermove', onMove);
      handleEl.removeEventListener('pointerup', onUp);
      handleEl.removeEventListener('pointercancel', onUp);
    },
  };
}
