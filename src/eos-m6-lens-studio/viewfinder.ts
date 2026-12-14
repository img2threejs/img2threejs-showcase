/** Offline focus chart. Five procedurally drawn depth planes with an adjustable
 * circle of confusion. A visual simulation, not a calibrated optical solver. */
import { clamp, type Lens } from './parts';
import { atFocal } from './catalogue';

type Ctx = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const seed = (index: number) => () => {
  index = (Math.imul(index, 1664525) + 1013904223) >>> 0;
  return index / 4294967296;
};
function disc(c: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
function glow(c: Ctx, x: number, y: number, r: number, color: string, end: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, end);
  disc(c, x, y, r, g);
}
function flower(c: Ctx, x: number, y: number, r: number, s: number) {
  const rand = seed(s);
  c.save();
  c.translate(x, y);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(0, r, 1.3 * r, r * 1.2, r * 1.35, 1160);
  c.lineWidth = 0.062 * r;
  c.strokeStyle = '#85ab6d';
  c.stroke();
  c.lineWidth = 0.025 * r;
  c.strokeStyle = '#bdda94';
  c.stroke();
  c.rotate(rand() * 0.8);
  // Petal ridges are clipped to individual Bézier profiles.
  for (let j = 0; j < 3; j++) {
    const count = 19 - j * 3;
    c.rotate(0.243);
    for (let i = 0; i < count; i++) {
      c.rotate(tau / count);
      c.save();
      c.rotate((rand() - 0.5) * 0.122);
      c.scale(r * (0.79 + rand() * 0.38), r * (1 - j * 0.183) * (0.93 + rand() * 0.17));
      const outline = new Path2D();
      outline.moveTo(0, 0.01);
      outline.bezierCurveTo(0.17, -0.18, 0.28, -0.96, 0.044, -0.997);
      outline.bezierCurveTo(0.008, -1.011, -0.008, -0.96, -0.04, -1.019);
      outline.bezierCurveTo(-0.167, -0.986, -0.206, -0.57, 0, 0.01);
      c.shadowColor = '#450c0b88';
      c.shadowBlur = 7;
      c.shadowOffsetY = 5;
      const paint = c.createLinearGradient(0.09, -1, 0, -0.12);
      const hue = 8 + rand() * 12;
      paint.addColorStop(0, 'hsl(' + hue + ' 100% ' + (62 + rand() * 18) + '%)');
      paint.addColorStop(0.28, 'hsl(' + (hue - 9) + ' 88% ' + (49 + rand() * 9) + '%)');
      paint.addColorStop(0.74, 'hsl(351 94% ' + (34 + rand() * 10) + '%)');
      paint.addColorStop(1, '#7c111b');
      c.fillStyle = paint;
      c.fill(outline);
      c.shadowColor = 'transparent';
      c.clip(outline);
      for (let t = 0; t < 36; t++) {
        const q = (rand() - 0.5) * 0.315;
        c.beginPath();
        c.moveTo(0.01, -0.17);
        c.quadraticCurveTo(q * 1.48, -0.63, q, -1.15);
        c.strokeStyle = t % 4 ? 'rgba(255,193,143,.16)' : 'rgba(77,1,7,.16)';
        c.lineWidth = 0.001 + rand() * 0.006;
        c.stroke();
      }
      if (i % 3 === 0) {
        const a = (rand() - 0.4) * 0.096,
          b = -0.75 + rand() * 0.3,
          rr = 0.012 + rand() * 0.021;
        glow(c, a, b, rr, '#ff6b5088', '#6f0811dc');
        glow(c, a + 0.005, b + 0.011, rr * 0.67, '#ffedc8ee', '#fb6e2b13');
        disc(c, a - rr * 0.52, b - rr * 0.45, rr * 0.24, '#fffade');
      }
      c.restore();
    }
  }
  glow(c, 0, 0, r * 0.26, '#251506', '#872208');
  for (let i = 0; i < 560; i++) {
    const radius = r * Math.sqrt(i) * 0.0102,
      a = i * 2.39996;
    const x = radius * Math.cos(a),
      y = radius * Math.sin(a),
      rr = r * (0.004 + rand() * 0.011);
    c.strokeStyle = '#7f380e';
    c.lineWidth = rr * 0.76;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(1.13 * x, 1.16 * y);
    c.stroke();
    disc(c, x * 1.13, y * 1.16, rr, 'hsl(' + (25 + rand() * 22) + ' 96% ' + (28 + i * 0.057) + '%)');
    disc(c, x * 1.13 - rr * 0.42, y * 1.16 - rr * 0.5, rr * 0.41, '#fff4a698');
  }
  c.restore();
}

// Some WebKit builds expose CSS filters for the live view but have no
// CanvasRenderingContext2D.filter. Prefilter each transparent depth plane
// at successively smaller resolutions, then reconstruct it with bilinear
// interpolation. The sharp plane is copied at full resolution.
function defocus(source: HTMLCanvasElement, radius: number) {
  if (radius < 0.75) return source;
  let image = source;
  const scale = Math.min(1, 1 / (radius * 1.5));
  for (let level = 0.5; level >= scale / 2; level *= 0.5) {
    const next = document.createElement('canvas');
    next.width = Math.round(source.width * Math.max(scale, level));
    next.height = Math.round(source.height * Math.max(scale, level));
    next.getContext('2d')!.drawImage(image, 0, 0, next.width, next.height);
    image = next;
    if (level <= scale) break;
  }
  // Interleave half-pixel samples when reconstructing very soft areas.
  // This avoids visible square texels on the out-of-focus highlights.
  while (image.width < Math.min(512, source.width)) {
    const next = document.createElement('canvas');
    next.width = image.width * 2;
    next.height = image.height * 2;
    next.getContext('2d')!.drawImage(image, 0, 0, next.width, next.height);
    image = next;
  }
  return image;
}

// Both paths see a 3:2 sensor. Only the loupe magnifies the live view.
function framing(lens: Lens, focal: number, aperture: number, ev: number) {
  const { mm, wide } = atFocal(lens, focal);
  return {
    mm,
    crop: Math.max(1.04, 0.9 + 0.59 * Math.pow(mm / 180, 0.8)),
    opening: wide / Math.max(wide, aperture),
    gain: Math.pow(2, clamp(ev, -3, 3) * 0.57),
  };
}

export class Viewfinder {
  private layers: HTMLCanvasElement[] = [];
  private depths = [1, 0.88, 0.71, 0.38, 0.04];
  constructor(readonly root: HTMLElement) {
    const rand = seed(57),
      w = 1650,
      h = 1100;
    for (let i = 0; i < this.depths.length; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      if (i === 0) {
        const bg = ctx.createLinearGradient(0, 0, 490, h);
        bg.addColorStop(0, '#081e26');
        bg.addColorStop(0.65, '#294f4b');
        bg.addColorStop(1, '#071710');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        glow(ctx, 1310, 220, 736, '#dce792a2', '#9db08b00');
        for (let j = 0; j < 138; j++) {
          const x = rand() * w,
            y = rand() * h,
            rr = rand() * 135 + 10;
          glow(ctx, x, y, rr, j % 3 === 0 ? '#030b0d8b' : '#76ba5c4f', '#704a0b00');
        }
      }
      if (i === 1)
        for (let j = 0; j < 100; j++) {
          const x = rand() * w,
            y = rand() * h,
            rr = 3 + rand() ** 3 * 46;
          const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
          g.addColorStop(0, '#e8ffc637');
          g.addColorStop(0.86, '#f0ffda45');
          g.addColorStop(1, '#fff7d478');
          disc(ctx, x, y, rr, g);
        }
      if (i === 2) {
        flower(ctx, 252, 714, 188, 26);
        flower(ctx, 1299, 395, 126, 18);
        flower(ctx, 1005, 796, 82, 19);
      }
      if (i === 3) flower(ctx, 810, 519, 232, 45);
      if (i === 4) {
        flower(ctx, 1568, 1010, 334, 82);
        glow(ctx, 63, 1158, 540, '#bdcc75ef', '#36633100');
      }
      this.layers.push(canvas);
      root.appendChild(canvas);
    }
  }
  /** Freeze the five depth planes at the shutter settings. Inspection zoom
   * is not part of the saved frame. No device camera or network access. */
  expose(lens: Lens, focal: number, focus: number, aperture: number, ev: number) {
    const { mm, crop, opening, gain } = framing(lens, focal, aperture, ev);
    const shot = document.createElement('canvas');
    const w = (shot.width = 1440),
      h = (shot.height = 960);
    const ctx = shot.getContext('2d')!;
    ctx.fillStyle = '#143332';
    ctx.fillRect(0, 0, w, h);
    const native = typeof ctx.filter === 'string';
    for (let i = 0; i < this.layers.length; i++) {
      const amount = (this.blur(i, focus, opening, mm) * w) / 935;
      const plane = this.layers[i];
      if (native) ctx.filter = 'blur(' + amount.toFixed(2) + 'px) brightness(' + gain.toFixed(3) + ')';
      ctx.drawImage(
        native ? plane : defocus(plane, (amount * plane.width) / (w * crop)),
        ((1 - crop) * w) / 2,
        ((1 - crop) * h) / 2,
        w * crop,
        h * crop,
      );
    }
    if (native) ctx.filter = 'none';
    else if (gain !== 1) {
      const frame = ctx.getImageData(0, 0, w, h);
      for (let n = 0; n < frame.data.length; n += 4) {
        frame.data[n] *= gain;
        frame.data[n + 1] *= gain;
        frame.data[n + 2] *= gain;
      }
      ctx.putImageData(frame, 0, 0);
    }
    return shot;
  }
  private blur(i: number, focus: number, opening: number, mm: number) {
    return (
      (i === 0 ? 6 : 0) +
      (i === 4 ? 4 : 0) +
      Math.abs(focus - this.depths[i]) * opening ** 0.78 * (24 + Math.sqrt(mm) * 2.38)
    );
  }
  update(lens: Lens, focal: number, focus: number, aperture: number, ev: number, magnify: number) {
    const { mm, crop, opening, gain } = framing(lens, focal, aperture, ev);
    this.root.style.transform = 'scale(' + crop * magnify + ')';
    // CSS filters precede the optical crop, whereas the photo's canvas
    // filter runs in output pixels. Convert to the same blur radius.
    const scale = this.root.clientWidth / (935 * crop);
    for (let i = 0; i < this.layers.length; i++) {
      const blur = this.blur(i, focus, opening, mm) * scale;
      this.layers[i].style.filter = 'blur(' + blur.toFixed(2) + 'px) brightness(' + gain.toFixed(3) + ')';
    }
  }
}
