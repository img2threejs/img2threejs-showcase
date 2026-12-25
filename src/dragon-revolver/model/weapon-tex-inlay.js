// Gold inlay strokes and acanthus scrolls, painted into the mask and height canvases.

// A tapered inlay stroke along points: gold in G, raised with a cut groove in H.
export function inlay(G, H, pts, w) {
  const run = (c, col, k, add) => {
    c.strokeStyle = col;
    for (let i = 1; i < pts.length; i++) {
      const t = i / pts.length;
      c.lineWidth = w(t) * k + add;
      c.beginPath();
      c.moveTo(...pts[i - 1]);
      c.lineTo(...pts[i]);
      c.stroke();
    }
  };
  run(G, '#000', 1, 5);
  run(H, '#303030', 1, 6);
  run(H, '#a8a8a8', 1, 0);
  run(H, '#d8d8d8', .45, 0);
  run(G, '#fff', 1, 0);
}

// Acanthus scroll: a clothoid that curls up, with children on the other side and leaf drops.
export function scroll(G, H, R, x, y, ang, len, curl, w, depth = 2) {
  const N = 90, pts = [], kids = [];
  let a = ang;
  const st = len / N;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    pts.push([x, y]);
    a += curl * (.25 + 5.2 * t * t * t + 1.2 * t) * st / len * 1.9;
    x += Math.cos(a) * st * (1 - t * .45);
    y += Math.sin(a) * st * (1 - t * .45);
    // Two children leave the stem at fixed steps, one level less deep, curling the other way.
    if (depth > 0 && (i === 24 || i === 46)) kids.push([x, y, a - Math.sign(curl) * .75, len * (i === 24 ? .62 : .42), -curl * (.95 + R() * .2), w * .74, depth - 1]);
    // Leaves drop off the outer side every thirteen steps from step 19.
    if (i > 14 && i % 13 === 6) kids.push([x, y, a - Math.sign(curl) * 1.0, w * (3.6 - t * 1.6), Math.sign(curl)]);
  }
  for (const k of kids) if (k.length === 7) scroll(G, H, R, ...k); else {
    const [lx, ly, la, ll, sg] = k, p = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10, b = la + sg * t * .9; p.push([lx + Math.cos(b) * ll * t, ly + Math.sin(b) * ll * t]); }
    inlay(G, H, p, t => w * 1.15 * Math.sin(Math.PI * Math.min(1, t * .85 + .12)) + .6);
  }
  inlay(G, H, pts, t => w * (1.05 - t * .55));
  // The scroll ends in a round bead, cut into the height and painted gold.
  const e = pts[N];
  for (const [c, f, r] of [[H, '#303030', w * 1.1 + 2], [H, '#e0e0e0', w * .95], [G, '#fff', w * .95]]) {
    c.fillStyle = f; c.beginPath(); c.arc(e[0], e[1], r, 0, 7); c.fill();
  }
}
