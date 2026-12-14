import * as T from 'three';
import type { Stage } from './stage';
import { Timeline } from './timeline';
import { exposureTime } from './story';
import { homeLook } from './composition';
import {
  type Lens,
  type Part,
  type Keypad,
  type Joint,
  keyLabels,
  keypad,
  clamp,
  names,
  optics,
  allParts,
} from './parts';
import { Motion, views } from './motion';
import { Interface } from './interface';
import { Exhibits } from './extras';
import { detail } from './catalogue';
import { controls, fullscreen, type Controller } from './controls';

export class Studio implements Controller {
  readonly motion: Motion;
  readonly ui: Interface;
  readonly extras: Exhibits;
  readonly desk: Timeline;
  private shotTaken = false;
  private frame = 0;
  private readonly lifetime = new AbortController();
  private readonly observer: ResizeObserver;
  private zoomGoal = 1;
  private readonly preference = matchMedia('(prefers-reduced-motion:reduce)');
  constructor(readonly stage: Stage) {
    const m = (this.motion = new Motion(homeLook(stage.width, stage.height), this.preference.matches));
    const { signal } = this.lifetime;
    this.ui = new Interface(m, stage.dom);
    this.extras = new Exhibits(this.ui, stage);
    this.desk = new Timeline(stage, m);
    this.preference.addEventListener(
      'change',
      (event) => {
        m.now(performance.now());
        m.setReduced(event.matches);
        this.request();
      },
      { signal },
    );
    const resize = () => this.request();
    window.addEventListener('resize', resize, { signal });
    window.visualViewport?.addEventListener('resize', resize, { signal });
    // Dynamic viewport units and a sheet's intrinsic height can change in
    // different layout passes. Reframe from the committed boxes in the RAF.
    this.observer = new ResizeObserver(resize);
    for (const node of [stage.canvas, this.ui.root, stage.dom.get('dock')]) this.observer.observe(node);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) this.request();
      },
      { signal },
    );
    stage.canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        this.ui.toast('Restoring the studio…');
      },
      { signal },
    );
    stage.canvas.addEventListener('webglcontextrestored', () => this.request(), { signal });
    controls(this, signal);
  }
  dispose() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.ui.dispose();
    this.stage.dispose();
  }
  start() {
    this.motion.now(performance.now());
    this.render();
    this.stage.dom.show();
    this.request();
  }
  request = () => {
    if (!this.frame && !this.lifetime.signal.aborted)
      this.frame = requestAnimationFrame((t) => {
        this.frame = 0;
        this.motion.now(Math.max(performance.now(), t));
        this.render();
        if (this.motion.moving || this.desk.moving) this.request();
      });
  };
  render() {
    const m = this.motion,
      u = this.ui,
      s = this.stage;
    if (s.width !== s.canvas.clientWidth || s.height !== s.canvas.clientHeight) {
      s.resize();
      const home = homeLook(s.width, s.height);
      if (!m.touring) {
        if (u.selection) {
          const roll = this.inspectionRoll(u.selection, home.roll);
          m.to({ roll }, 0);
        } else if (Math.abs(m.p.roll - m.home.roll) < 0.5) m.to({ roll: home.roll }, 0);
        m.to({ panX: 0, panY: 0 }, 0);
      }
      m.home = home;
    }
    if (m.extended) {
      if (m.elapsed < exposureTime) this.shotTaken = false;
      else if (!this.shotTaken) {
        this.shotTaken = true;
        this.extras.photograph();
      }
    }
    u.hasPhoto = this.extras.hasPhoto;
    u.update();
    if (this.desk.draw()) return;
    if (u.panel !== 'none') u.measure();
    if (this.extras.active) {
      this.extras.update();
      return;
    }
    const allow =
      m.options.markers &&
      !m.touring &&
      !m.hidden &&
      !m.exchanging &&
      m.p.split < 0.02 &&
      m.p.zoom < 1.7 &&
      u.panel !== 'part' &&
      u.panel !== 'list';
    const rect = m.extended ? this.desk.rect() : u.rect(s.safe);
    // Keep apparent scale legible at the end-on positions during auto orbit.
    const span = m.orbit ? Math.min((rect.h * 294) / rect.w, 223) : 0;
    s.draw({
      lens: m.lens,
      aperture: this.extras.fStop(m.lens),
      pose: m.p,
      selection: u.selection,
      markers: allow,
      rect,
      tech: u.tech(),
      minSpan: span,
      framing: m.framing,
    });
  }
  input(stopOrbit = true, resolve = true) {
    this.motion.now(performance.now());
    this.motion.interrupt(stopOrbit, resolve);
  }
  private dismiss(focus = false, home = true) {
    const { motion: m, ui: u } = this;
    const wasExploded = u.panel === 'explode';
    const closeUp = u.panel === 'part' || m.p.detail > 0.001;
    this.extras.close(focus);
    u.close(focus);
    if (wasExploded) m.to({ split: 0 }, 580);
    if (closeUp) {
      m.mask(null);
      m.to({ access: 0, service: 0 }, 570);
      if (home) {
        m.homeView();
        this.zoomGoal = 1;
      }
    }
  }
  private fit() {
    this.dismiss(false, false);
    this.motion.homeView();
    this.motion.to({ split: 0 }, 560);
    this.zoomGoal = 1;
  }
  selectAt(x: number, y: number) {
    const { stage: s } = this;
    if (this.desk.manual) {
      this.desk.pick(x, y);
      this.request();
      return;
    }
    const hit = s.rig.hit(s.camera, new T.Vector2((2 * x) / s.width - 1, 1 - (2 * y) / s.height));
    if (hit) {
      const { part, joint } = hit;
      if (this.ui.selection !== part) this.part(part);
      this.operate(joint);
      return;
    }
    if (this.ui.panel !== 'none') {
      this.dismiss();
      this.request();
    }
  }
  operate(joint: Joint) {
    const m = this.motion;
    if (joint === 'dioptre') {
      m.to({ dioptre: m.p.dioptre >= 40 ? -40 : m.p.dioptre + 10 }, 188);
      return;
    }
    if (keypad(joint)) {
      this.action('press-' + joint);
      return;
    }
    const controls: Partial<Record<Joint, string>> = {
      shutter: 'shutter',
      door: 'hatch',
      latch: 'hatch',
      cell: 'cell',
      card: 'card',
      catch: 'cell',
      audio: 'audio',
      audioCap: 'audio',
      remote: 'remote',
      remoteCap: 'remote',
      flashHead: 'pop',
      power: 'power',
      afSwitch: 'af-switch',
      limiter: 'limit',
      zoomLock: 'lock',
    };
    if (controls[joint]) this.action(controls[joint]!);
    else if (joint === 'screen' && m.p.playback && this.extras.hasPhoto) this.action('photo');
  }
  private push(key: Keypad) {
    const m = this.motion;
    if (key === 'lensKey') {
      m.detachEF();
      return;
    }
    m.push(key);
    if (key === 'release' && m.mounted) {
      m.setMount(false);
    }
    if (key === 'eject') m.finder(!m.options.finder);
    if (key === 'flashKey') m.lever('flash', !m.options.flash);
    if (key === 'play' && this.extras.hasPhoto) this.action('photo');
    this.ui.say(keyLabels[key] + ' pressed');
  }
  private inspectionRoll(part: Part, homeRoll: number) {
    return this.ui.isSmall &&
      [
        'barrel',
        'hood',
        'front',
        'focus',
        'grip',
        'scale',
        'zoom',
        'mount',
        'adapter',
        'finder',
        'sensor',
        'shoe',
      ].includes(part)
      ? homeRoll * 0.65
      : 0;
  }
  part(p: Part, keyboard = false) {
    this.input();
    const m = this.motion;
    this.extras.close(false);
    if (!allParts(m.lens).includes(p) || !allParts(m.requested).includes(p)) p = 'barrel';
    m.to({ split: 0 }, 560);
    m.mask(p);
    const d = detail(p, m.lens, m.p);
    const look = { ...d.look };
    look.roll = this.inspectionRoll(p, m.home.roll);
    const zoom = (this.zoomGoal = 1);
    const service = [
      'base',
      'battery',
      'microphone',
      'terminals',
      'flash',
      'power',
      'release',
      'electronics',
      'controls',
    ].includes(p);
    m.orient(look, { zoom, detail: 1, service: +service, access: Number(p === 'electronics') });
    this.ui.open('part', p, keyboard);
    this.ui.say(names[p] + '. Magnified view available.');
    this.request();
  }
  lens(lens: Lens) {
    this.input();
    if (this.desk.manual) this.desk.leave();
    if (!this.extras.active) {
      if (this.ui.panel === 'part' && this.ui.selection) {
        // Keep a close-up open through a swap when the same joint exists.
        // A zoom ring and an EF adapter have no counterpart on a pancake.
        if (!allParts(lens).includes(this.ui.selection)) this.part('barrel');
      } else if (this.ui.panel === 'explode') this.fit();
      else if (this.ui.panel === 'tools') this.dismiss();
    }
    const m = this.motion;
    m.select(lens);
    this.extras.dock(lens);
    this.ui.say(optics[lens].name);
    this.request();
  }
  zoom(factor: number, x?: number, y?: number, animate = true) {
    if (this.desk.manual) {
      this.desk.zoom(factor, x, y);
      this.request();
      return;
    }
    if (this.extras.active) {
      this.extras.magnify(factor);
      this.request();
      return;
    }
    const m = this.motion,
      p = m.p;
    if (this.ui.panel === 'tools') this.dismiss(false, false);
    const prev = p.zoom;
    if (!animate || Math.abs(prev - this.zoomGoal) > 0.61) this.zoomGoal = prev;
    const target = clamp((animate ? this.zoomGoal : prev) * factor, 0.67, 5.5);
    this.zoomGoal = target;
    const box = this.ui.rect(this.stage.safe);
    const dx = x === undefined ? 0 : x - box.x - box.w * 0.5,
      dy = y === undefined ? 0 : y - box.y - box.h * 0.5;
    let u = dx + ((p.panX - dx) * target) / prev,
      v = dy + ((p.panY - dy) * target) / prev;
    if (target <= 1) {
      u = 0;
      v = 0;
    }
    const amt = Math.max(0, target - 0.58) * 0.52;
    m.to(
      {
        zoom: target,
        panX: clamp(u, -box.w * amt, box.w * amt),
        panY: clamp(v, -box.h * amt, box.h * amt),
      },
      animate ? 285 : 0,
    );
    this.request();
  }
  pan(x: number, y: number) {
    if (this.desk.manual) {
      this.desk.pan(x, y);
      return;
    }
    const m = this.motion,
      p = m.p;
    m.stopView();
    const box = this.ui.rect(this.stage.safe);
    const xMax = Math.max(0.16, p.zoom * 0.54 - 0.24) * box.w,
      yMax = Math.max(0.14, p.zoom * 0.54 - 0.25) * box.h;
    p.panX = clamp(p.panX + x, -xMax, xMax);
    p.panY = clamp(p.panY + y, -yMax, yMax);
  }
  orbit(x: number, y: number) {
    if (this.desk.manual) {
      this.desk.rotate(x, y);
      return;
    }
    const m = this.motion;
    m.stopView();
    m.p.yaw += x;
    m.p.pitch = clamp(m.p.pitch + y, -88.9, 89.98);
  }
  action(key: string, keyboard = false) {
    const { ui: u, motion: m, extras: e } = this;
    if (key.startsWith('seq-')) {
      this.desk.action(key.slice(4), keyboard);
      this.request();
      return;
    }
    if (this.desk.manual) {
      const route: Record<string, string> = {
        fit: 'fit',
        plus: 'larger',
        minus: 'smaller',
        list: 'parts',
        close: 'exit',
      };
      if (route[key]) {
        this.desk.action(route[key], keyboard);
        this.request();
        return;
      }
      if (key !== 'full') this.desk.leave();
    }
    const wasTour = m.touring,
      wasOrbit = m.orbit;
    this.input(!['markers', 'full', 'tools'].includes(key), !['dissolve', 'full'].includes(key));
    if (key.startsWith('press-')) {
      const k = key.slice(6) as Joint;
      if (keypad(k)) this.push(k);
      this.request();
      return;
    }
    switch (key) {
      case 'bench':
      case 'inspect-screw':
      case 'circuit':
        this.dismiss(false, false);
        m.to({ gate: 0, split: 0, detail: 0, service: 0, access: 0 }, 0);
        m.homeView(0);
        this.zoomGoal = 1;
        this.desk.open(
          key !== 'bench',
          key === 'inspect-screw' ? 'Base screw' : key === 'circuit' ? 'Logic board' : '',
        );
        u.say('Assembly table. Select any piece or search the component list.');
        break;
      case 'quick':
      case 'tour':
        if (wasTour) {
          u.say('Tour stopped');
          break;
        }
        this.dismiss(false, false);
        this.shotTaken = false;
        m.beginTour(key === 'tour');
        this.zoomGoal = 1;
        u.say('Tour started. Press Escape to stop.');
        break;
      case 'full':
        void fullscreen(this.stage.dom);
        break;
      case 'dissolve':
        // Keep the same control reachable for Restore, including from the keyboard.
        m.dissolve(!m.hidden);
        u.say(m.hidden ? 'Dissolving. Choose Restore to show the camera.' : 'Restoring.');
        break;
      case 'mount':
      case 'inspect-mount': {
        const value = !m.mounted;
        this.dismiss(false, true);
        m.setMount(value);
        u.say((value ? 'Mounting ' : 'Detaching ') + optics[m.requested].name);
        break;
      }
      case 'fit':
        if (e.active) e.reset();
        else {
          this.fit();
          u.say('View fitted');
        }
        break;
      case 'reset':
        this.dismiss(false, false);
        e.defaults();
        m.reset();
        this.zoomGoal = 1;
        u.say('Studio reset');
        break;
      case 'minus':
      case 'plus':
        this.zoom(key === 'plus' ? 1.19 : 1 / 1.19);
        break;
      case 'tools': {
        if (u.panel === 'tools') {
          this.dismiss(keyboard);
          break;
        }
        e.close(false);
        if (u.panel === 'part') m.homeView();
        m.to({ split: 0 }, 470);
        u.open('tools', null, keyboard);
        break;
      }
      case 'close':
        this.dismiss(true);
        break;
      case 'list':
        e.close(false);
        if (u.panel === 'part') {
          m.homeView();
          this.zoomGoal = 1;
        }
        m.to({ split: 0 }, 540);
        u.open('list', null, keyboard);
        break;
      case 'front':
      case 'side':
      case 'top':
      case 'bottom':
      case 'rear':
        this.dismiss(false, false);
        m.orient(views[key]);
        this.zoomGoal = 1;
        break;
      case 'orbit':
        this.dismiss(false, false);
        m.stopView();
        m.orbit = !wasOrbit;
        if (m.orbit) {
          m.to({ pitch: 14, roll: m.home.roll * 0.48, zoom: 1, panX: 0, panY: 0, detail: 0 }, 570);
          this.zoomGoal = 1;
        }
        u.say(m.orbit ? 'Auto orbit on. Touch the camera to stop.' : 'Auto orbit off.');
        break;
      case 'markers':
        m.options.markers = !m.options.markers;
        u.say(m.options.markers ? 'Markers on' : 'Markers off');
        break;
      case 'explode':
        e.close(false);
        m.mask(null);
        m.orient({ yaw: -75, pitch: 13, roll: m.home.roll ? 68 : 0 });
        m.to({ split: 0.62 }, 870);
        u.open('explode', null, keyboard);
        break;
      case 'assemble':
        this.fit();
        break;
      case 'save':
        e.save();
        break;
      case 'photo':
        if (e.hasPhoto) {
          this.dismiss(false, true);
          e.open('photo', keyboard);
        } else u.toast('No photo yet');
        break;
      case 'viewer':
      case 'compare':
        this.dismiss(false, true);
        e.open(key, keyboard);
        break;
      case 'close-extra':
        e.close(true);
        break;
      case 'more':
      case 'less':
        u.adjustZoom(key === 'more' ? 0.5 : -0.5);
        break;
      case 'finder':
        m.finder(!m.options.finder);
        u.say(m.options.finder ? 'EVF attached' : 'EVF removed');
        break;
      case 'hood':
        m.hood(!m.options.hood);
        u.say(m.options.hood ? 'Lens hood attached' : 'Lens hood removed');
        break;
      case 'rotate':
      case 'mode-forward':
      case 'mode-back':
        m.mode(key === 'mode-back' ? -1 : 1);
        break;
      case 'exposure-forward':
      case 'exposure-back':
        m.exposure(key === 'exposure-back' ? -1 : 1);
        break;
      case 'tilt':
        m.tilt(m.options.tilt > 3 ? 0 : 57);
        break;
      case 'refocus':
        m.focus(0.38, 330);
        break;
      case 'turn-focus':
        m.focus(m.options.focus[m.requested] > 0.67 ? 0.22 : 0.82, 610);
        break;
      case 'hatch':
        m.hatch(!m.options.door);
        break;
      case 'cell':
      case 'card':
        m.eject(key, !m.options[key]);
        break;
      case 'audio':
      case 'remote':
      case 'power':
      case 'lock':
        m.lever(key, !m.options[key]);
        break;
      case 'af-switch':
        m.lever('af', !m.options.af);
        break;
      case 'limit':
        m.lever('limiter', !m.options.limiter);
        break;
      case 'pop':
        this.push('flashKey');
        break;
      case 'unlock':
        this.push('release');
        break;
      case 'shutter': {
        m.press();
        u.say('Shutter released');
        const message = !m.options.power
          ? 'Switch the camera on'
          : m.p.door > 0.05 || m.options.door
            ? 'Close the battery hatch'
            : m.lens === 'kit' && m.options.lock
              ? 'Extend the lens'
              : '';
        if (message) {
          u.toast(message);
          break;
        }
        if ((!m.mounted || (m.lens === 'macro' && m.options.ef)) && u.extra !== 'viewer') {
          u.toast('Mount a lens to take a photo');
          break;
        }
        e.photograph();
        u.toast('Photo captured · Simulated');
        if (u.extra === 'viewer') e.open('photo', keyboard);
        break;
      }
    }
    this.request();
  }
  range(key: string, value: number) {
    if (key === 'sequence') {
      this.desk.seek(value);
      this.request();
      return;
    }
    this.input();
    const m = this.motion;
    if (key === 'interlock') {
      if (value >= 94) m.hatch(true);
      else if (value <= 8) m.hatch(false);
      else if (!m.options.door) m.to({ latch: value / 100 }, 0);
    }
    if (key === 'separate') m.to({ split: value / 100 }, 0);
    if (key === 'dioptre') m.to({ dioptre: clamp(value, -44, 44) }, 0);
    if (key === 'tilt') m.tilt(value, 0);
    if (key === 'focal') {
      if (m.options.lock) m.lever('lock', false);
      m.focal(value);
    }
    if (key === 'focus' || key === 'view-focus') m.focus(value / 100);
    if (key === 'aperture') this.extras.aperture(value);
    this.request();
  }
}
