/** Geometry of the FAZ close-up, shared by the analysis page and the PDF picture. The scan is 1000 units wide. */
export function fazGeometry(outline: string, areaMm2: number, scanMm: number) {
  const pts = outline.slice(1, -2).split(" L").map((p) => p.split(" ").map(Number) as [number, number]);
  let a = 0, cx = 0, cy = 0;
  pts.forEach(([x0, y0], i) => { const [x1, y1] = pts[(i + 1) % pts.length]; const c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; });
  cx /= 3 * a; cy /= 3 * a; // polygon centroid (shoelace)
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const [sxx, syy, sxy] = pts.reduce(([u, v, w], [x, y]) => [u + (x - mx) ** 2, v + (y - my) ** 2, w + (x - mx) * (y - my)], [0, 0, 0]);
  const angle = Math.atan2(2 * sxy, sxx - syy) / 2; // long axis of the outline
  const diameterMm = 2 * Math.sqrt(areaMm2 / Math.PI);
  const r = (diameterMm / 2 / scanMm) * 1000;
  // Zoom on the FAZ like published FAZ figures: a square window about 3.2 FAZ radii wide, kept inside the scan.
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const w = Math.min(1000, Math.max(240, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), r * 2) * 1.6);
  const vx = Math.min(1000 - w, Math.max(0, cx - w / 2)), vy = Math.min(1000 - w, Math.max(0, cy - w / 2));
  return { cx, cy, r, angle, diameterMm, w, vx, vy };
}
