import { CanvasTexture } from 'three';
import { atFocal, distanceLabel, evLabel, modeLabel } from './catalogue';
import { keys, keyLabels, between, smooth, type Lens } from './parts';
import type { Pose } from './rig';

/** A small in-camera settings display, printed onto the hinged LCD surface.
 * It wakes with a raised screen and a locked lens. No texture is allocated on
 * the opening view. Angle changes only adjust the backlight uniform. */
export class RearDisplay {
  readonly pixels = { value: null as CanvasTexture | null };
  readonly backlight = { value: 0 };
  private printed = '';
  private photo?: HTMLCanvasElement;
  setPhoto(photo: HTMLCanvasElement) {
    this.photo = photo;
    this.printed = '';
  }

  update(lens: Lens, pose: Pose, aperture: number) {
    this.backlight.value =
      Math.max(
        smooth(between(pose.tilt, 2, 13)) * smooth(between(pose.mount, 0.91, 1)),
        pose.readout >= 0 || pose.playback ? 1 : 0,
      ) *
      pose.power *
      (1 - smooth(between(pose.door, 0, 0.38))) *
      (1 - smooth(between(pose.split, 0, 0.11))) *
      (1 - pose.press);
    if (!this.backlight.value) return;

    const { mm, wide } = atFocal(lens, pose.focal);
    const mode = modeLabel(pose.mode);
    const ev = evLabel(pose.ev);
    const distance = distanceLabel(lens, pose.focus);
    const stop = Math.max(aperture, wide);
    const key = [mode, mm, stop, ev, distance, pose.readout, pose.playback, pose.af, pose.wheel].join('|');
    if (key === this.printed) return;
    this.printed = key;
    if (!this.pixels.value) {
      const surface = document.createElement('canvas');
      surface.width = 768;
      surface.height = 512;
      this.pixels.value = new CanvasTexture(surface);
    }
    const ctx = this.pixels.value.image.getContext('2d') as CanvasRenderingContext2D;
    if (this.photo && pose.playback) {
      ctx.drawImage(this.photo, 0, 0, 768, 512);
      this.pixels.value.needsUpdate = true;
      return;
    }
    const white = '#f9f9fd',
      red = '#f3232f';
    const rect = (x: number, y: number, w: number, h: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    };
    const text = (label: string, x: number, y: number, size: number, color = white) => {
      ctx.font = '600 ' + size + 'px Arial, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y);
    };
    rect(0, 0, 768, 512, '#0c0e15');
    rect(0, 0, 145, 85, red);
    text(mode, 72, 46, mode.length > 3 ? 42 : 55);
    text(mm + ' mm', 255, 47, 41);
    text(pose.af > 0.5 ? 'AF' : 'MF', 560, 47, 37);
    rect(643, 23, 84, 42, white);
    rect(726, 34, 9, 20, white);
    rect(648, 28, 74, 32, '#0c0e15');
    for (let x = 653; x < 720; x += 24) rect(x, 31, 17, 26, white);
    rect(0, 82, 768, 6, red);
    rect(0, 89, 768, 133, '#1f232d');
    text('1/125', 129, 161, 66);
    text('F' + Number(stop.toFixed(1)), 380, 161, 69);
    const iso = [100, 200, 400, 800, 1600, 3200, 6400][Math.abs(Math.round(pose.wheel / 22.5)) % 7];
    text('ISO ' + iso, 630, 161, 53);
    for (let tick = -9; tick <= 9; tick++) {
      const x = 384 + tick * 34;
      const major = tick % 3 === 0;
      rect(x - 2, 298, 4, major ? 25 : 13, '#d8dbe3');
      if (major) text((tick > 0 ? '+' : '') + tick / 3, x, 265, 32);
    }
    rect(378 + Math.round(parseFloat(ev) * 3) * 34, 328, 12, 32, red);
    rect(20, 384, 728, 3, '#484c58');
    const button = keys[pose.readout];
    if (button) {
      rect(26, 400, 297, 81, button === 'record' ? red : '#253342');
      text(button === 'play' ? 'No image' : keyLabels[button], 174, 444, 35);
    } else {
      text('AWB', 103, 441, 39);
      text('3:2', 265, 441, 39);
    }
    text(ev, 438, 441, 37);
    text(distance, 647, 441, 39);
    this.pixels.value.needsUpdate = true;
  }

  dispose() {
    this.pixels.value?.dispose();
    this.pixels.value = null;
  }
}
