import { rng } from './kit';

/**
 * The scarf's print, drawn colour by colour the way a screen printer separates it: one function per
 * screen. Stage 01 shows all screens composited; stage 03 lifts them apart as separate layers.
 */

export const GROUND = '#8a1a2c';
export const SCREENS = [
  { name: 'Indigo', color: '#1c2550' },
  { name: 'Gold', color: '#d9a441' },
  { name: 'Leaf green', color: '#2c6a5a' },
  { name: 'Coral', color: '#e2735e' },
  { name: 'Ivory', color: '#f3e6cc' },
] as const;

type G = CanvasRenderingContext2D;

function leaf(g: G, x: number, y: number, s: number, rot: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(s, s);
  g.beginPath();
  g.moveTo(0, -1);
  g.bezierCurveTo(0.55, -0.75, 0.75, -0.05, 0.45, 0.42);
  g.bezierCurveTo(0.3, 0.62, 0.08, 0.62, 0, 0.5);
  g.bezierCurveTo(-0.08, 0.62, -0.3, 0.62, -0.45, 0.42);
  g.bezierCurveTo(-0.75, -0.05, -0.55, -0.75, 0, -1);
  g.fill();
  g.restore();
}

function leafVeins(g: G, x: number, y: number, s: number, rot: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(s, s);
  g.lineWidth = 0.035;
  g.beginPath();
  g.moveTo(0, -0.9);
  g.lineTo(0, 0.48);
  for (let k = 0; k < 4; k++) {
    const yy = -0.55 + k * 0.28;
    g.moveTo(0, yy);
    g.quadraticCurveTo(0.22, yy - 0.05, 0.36, yy - 0.2);
    g.moveTo(0, yy);
    g.quadraticCurveTo(-0.22, yy - 0.05, -0.36, yy - 0.2);
  }
  g.stroke();
  g.restore();
}

function moth(g: G, x: number, y: number, s: number, rot: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(s, s);
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(0, -0.2);
    g.bezierCurveTo(side * 0.5, -0.75, side * 1.05, -0.55, side * 0.95, -0.1);
    g.bezierCurveTo(side * 0.9, 0.08, side * 0.4, 0.05, 0, 0.05);
    g.fill();
    g.beginPath();
    g.moveTo(0, 0.05);
    g.bezierCurveTo(side * 0.55, 0.05, side * 0.75, 0.45, side * 0.5, 0.62);
    g.bezierCurveTo(side * 0.3, 0.72, side * 0.1, 0.4, 0, 0.3);
    g.fill();
  }
  g.beginPath();
  g.ellipse(0, 0.12, 0.12, 0.45, 0, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 0.05;
  g.beginPath();
  g.moveTo(-0.05, -0.32);
  g.quadraticCurveTo(-0.2, -0.65, -0.38, -0.72);
  g.moveTo(0.05, -0.32);
  g.quadraticCurveTo(0.2, -0.65, 0.38, -0.72);
  g.stroke();
  g.restore();
}

function cocoon(g: G, x: number, y: number, s: number, rot: number) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  g.ellipse(0, 0, s * 0.55, s, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Draws screen `layer` (0..4) at size S. Transparent elsewhere. */
export function drawScreen(g: G, layer: number, S: number) {
  const c = SCREENS[layer].color;
  g.fillStyle = c;
  g.strokeStyle = c;
  const r = rng(11 + layer * 3);
  const cx = S / 2;
  const B = S * 0.085; // border band width
  switch (layer) {
    case 0: {
      // indigo: outer band, inner frame, medallion ring and rays
      g.fillRect(0, 0, S, B);
      g.fillRect(0, S - B, S, B);
      g.fillRect(0, 0, B, S);
      g.fillRect(S - B, 0, B, S);
      g.lineWidth = S * 0.006;
      g.strokeRect(B * 1.45, B * 1.45, S - B * 2.9, S - B * 2.9);
      g.lineWidth = S * 0.028;
      g.beginPath();
      g.arc(cx, cx, S * 0.19, 0, Math.PI * 2);
      g.stroke();
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * S * 0.215, cx + Math.sin(a) * S * 0.215);
        g.lineTo(cx + Math.cos(a) * S * (k % 2 ? 0.25 : 0.29), cx + Math.sin(a) * S * (k % 2 ? 0.25 : 0.29));
        g.lineWidth = S * 0.006;
        g.stroke();
      }
      g.beginPath();
      g.arc(cx, cx, S * 0.06, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 1: {
      // gold: chain of rings in the border, sixteen-petal medallion, corner moths
      g.lineWidth = S * 0.006;
      const n = 22;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        for (const [x, y] of [[t * S, B / 2], [t * S, S - B / 2], [B / 2, t * S], [S - B / 2, t * S]]) {
          g.beginPath();
          g.arc(x, y, B * 0.26, 0, Math.PI * 2);
          g.stroke();
        }
      }
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        g.save();
        g.translate(cx, cx);
        g.rotate(a);
        g.beginPath();
        g.moveTo(0, -S * 0.07);
        g.quadraticCurveTo(S * 0.035, -S * 0.12, 0, -S * 0.17);
        g.quadraticCurveTo(-S * 0.035, -S * 0.12, 0, -S * 0.07);
        g.fill();
        g.restore();
      }
      for (const [x, y, a] of [[B * 2.6, B * 2.6, -0.7], [S - B * 2.6, B * 2.6, 0.7], [B * 2.6, S - B * 2.6, -2.4], [S - B * 2.6, S - B * 2.6, 2.4]]) {
        moth(g, x, y, S * 0.06, a);
      }
      break;
    }
    case 2: {
      // green: sprays of mulberry leaves across the field
      for (let k = 0; k < 26; k++) {
        const a = r() * Math.PI * 2;
        const d = S * (0.31 + r() * 0.13);
        const x = cx + Math.cos(a) * d;
        const y = cx + Math.sin(a) * d;
        if (x < B * 1.7 || y < B * 1.7 || x > S - B * 1.7 || y > S - B * 1.7) continue;
        leaf(g, x, y, S * (0.035 + r() * 0.025), a + Math.PI / 2 + (r() - 0.5));
      }
      break;
    }
    case 3: {
      // coral: cocoons scattered between the leaves, inner medallion dots
      for (let k = 0; k < 38; k++) {
        const a = r() * Math.PI * 2;
        const d = S * (0.28 + r() * 0.17);
        const x = cx + Math.cos(a) * d;
        const y = cx + Math.sin(a) * d;
        if (x < B * 1.7 || y < B * 1.7 || x > S - B * 1.7 || y > S - B * 1.7) continue;
        cocoon(g, x, y, S * 0.012, r() * Math.PI);
      }
      for (let k = 0; k < 16; k++) {
        const a = ((k + 0.5) / 16) * Math.PI * 2;
        g.beginPath();
        g.arc(cx + Math.cos(a) * S * 0.135, cx + Math.sin(a) * S * 0.135, S * 0.012, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case 4: {
      // ivory: hairlines, leaf veins, border dots and the medallion centre star
      g.lineWidth = S * 0.0025;
      g.strokeRect(B * 0.18, B * 0.18, S - B * 0.36, S - B * 0.36);
      g.strokeRect(B * 1.08, B * 1.08, S - B * 2.16, S - B * 2.16);
      const rr = rng(11 + 2 * 3);
      for (let k = 0; k < 26; k++) {
        const a = rr() * Math.PI * 2;
        const d = S * (0.31 + rr() * 0.13);
        const x = cx + Math.cos(a) * d;
        const y = cx + Math.sin(a) * d;
        const s = S * (0.035 + rr() * 0.025);
        const rot = a + Math.PI / 2 + (rr() - 0.5);
        if (x < B * 1.7 || y < B * 1.7 || x > S - B * 1.7 || y > S - B * 1.7) continue;
        leafVeins(g, x, y, s, rot);
      }
      const n = 22;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        for (const [x, y] of [[t * S, B / 2], [t * S, S - B / 2], [B / 2, t * S], [S - B / 2, t * S]]) {
          g.beginPath();
          g.arc(x, y, B * 0.07, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.save();
      g.translate(cx, cx);
      for (let k = 0; k < 8; k++) {
        g.rotate(Math.PI / 4);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(S * 0.012, -S * 0.02);
        g.lineTo(0, -S * 0.05);
        g.lineTo(-S * 0.012, -S * 0.02);
        g.fill();
      }
      g.restore();
      break;
    }
  }
}

/** Fine 2/2 twill texture: diagonal ribs over the ground, multiplied into the print. */
export function drawTwill(g: G, S: number, alpha = 0.18) {
  g.save();
  g.globalAlpha = alpha;
  g.strokeStyle = '#000';
  g.lineWidth = S / 512;
  for (let k = -S; k < S * 2; k += S / 170) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + S, S);
    g.stroke();
  }
  g.restore();
}

export function drawFullPrint(g: G, S: number, screens = SCREENS.length) {
  g.fillStyle = GROUND;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < screens; i++) drawScreen(g, i, S);
  drawTwill(g, S);
}
