let world = null;
let worldReady = null;
let worldPixels = null;
let softCanvas = null;
let planeImage = null;
const OCEAN = "#e7f4f4";
const LAND = "#b7e0e3";
const COAST = "#5ea8ad";
const shapes = [];
const strokes = [];
const borders = [];
const TILE = 8;

export function prepareAtlas() {
  if (!worldReady) worldReady = buildWorld();
  return worldReady;
}

async function buildWorld() {
  const [land, lakes, lines, plane] = await Promise.all([
    fetch(new URL("./terre.json", import.meta.url)).then((response) => response.json()),
    fetch(new URL("./laghi.json", import.meta.url)).then((response) => response.json()).catch(() => null),
    fetch(new URL("./confini.json", import.meta.url)).then((response) => response.json()).catch(() => null),
    loadPlane(),
  ]);
  planeImage = plane;
  const width = 4096;
  const height = 2048;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = OCEAN;
  ctx.fillRect(0, 0, width, height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  paintShapes(ctx, land, width, height, LAND, COAST, 1.6);
  if (lakes) paintShapes(ctx, lakes, width, height, OCEAN, "rgba(94, 168, 173, 0.45)", 1);
  if (lines) paintBorders(ctx, lines, width, height);
  remember(land, "land");
  if (lakes) remember(lakes, "lake");
  if (lines) rememberBorders(lines);
  world = canvas;
  worldPixels = world.getContext("2d").getImageData(0, 0, world.width, world.height);
}

function rememberBorders(geo) {
  for (const feature of geo.features || []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const lines = geometry.type === "MultiLineString" ? geometry.coordinates : geometry.type === "LineString" ? [geometry.coordinates] : [];
    for (const line of lines) {
      let minLon = 180;
      let maxLon = -180;
      let minLat = 90;
      let maxLat = -90;
      for (const [lon, lat] of line) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
      borders.push({ line, minLon, maxLon, minLat, maxLat, lat: latTrig(line) });
    }
  }
}

function paintBorders(ctx, geo, width, height) {
  ctx.strokeStyle = "rgba(16, 32, 51, 0.28)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const feature of geo.features || []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const lines = geometry.type === "MultiLineString" ? geometry.coordinates : geometry.type === "LineString" ? [geometry.coordinates] : [];
    for (const line of lines) {
      let open = false;
      for (let i = 0; i < line.length; i++) {
        const [lon, lat] = line[i];
        const x = ((lon + 180) / 360) * width;
        const y = ((90 - lat) / 180) * height;
        if (!open || Math.abs(lon - line[i - 1][0]) > 180) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        open = true;
      }
    }
  }
  ctx.stroke();
}

function remember(geo, kind) {
  for (const feature of geo.features || []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    for (const rings of polygons) {
      const box = ringBox(rings);
      for (const ring of rings) rememberStroke(ring, kind);
      if (rings.some(ringJumps)) {
        shapes.push({ rings, kind, jump: true, lat: rings.map(latTrig), ...box });
        continue;
      }
      const lon0 = Math.floor(box.minLon / TILE) * TILE;
      const lat0 = Math.floor(box.minLat / TILE) * TILE;
      for (let lon = lon0; lon < box.maxLon; lon += TILE) {
        for (let lat = lat0; lat < box.maxLat; lat += TILE) {
          const clipped = [];
          for (const ring of rings) {
            const piece = clipBox(ring, lon, lon + TILE, lat, lat + TILE);
            if (piece.length > 2) clipped.push(piece);
          }
          if (!clipped.length) continue;
          shapes.push({ rings: clipped, kind, lat: clipped.map(latTrig), ...ringBox(clipped) });
        }
      }
    }
  }
}

function paintShapes(ctx, geo, width, height, fill, stroke, weight) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = weight;
  for (const feature of geo.features || []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    for (const rings of polygons) {
      ctx.beginPath();
      for (const ring of rings) traceRing(ctx, ring, width, height);
      ctx.fill("evenodd");
      ctx.stroke();
    }
  }
}

function traceRing(ctx, ring, width, height) {
  if (!ring || ring.length < 3) return;
  let open = false;
  for (let i = 0; i < ring.length; i++) {
    const [lon, lat] = ring[i];
    const x = ((lon + 180) / 360) * width;
    const y = ((90 - lat) / 180) * height;
    if (!open) {
      ctx.moveTo(x, y);
      open = true;
      continue;
    }
    if (Math.abs(lon - ring[i - 1][0]) > 180) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function drawAtlas(ctx, canvas, pose) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || window.innerWidth;
  const cssH = canvas.clientHeight || window.innerHeight;
  const bw = Math.max(1, Math.round(cssW * dpr));
  const bh = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = OCEAN;
  ctx.fillRect(0, 0, cssW, cssH);
  const frame = frameOf(canvas, pose);
  if (world) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, frame.radius, 0, Math.PI * 2);
    ctx.clip();
    if (pose.fast) drawSoft(ctx, frame);
    else drawSharp(ctx, frame);
    shadeGlobe(ctx, frame);
    ctx.restore();
  }
  if (pose.plane) drawRoute(ctx, frame, pose.plane);
  const pins = Array.isArray(pose.pins) ? pose.pins : [];
  pins.forEach((spot) => {
    if (pose.pin && spot[0] === pose.pin[0] && spot[1] === pose.pin[1]) return;
    const pin = project(spot[0], spot[1], frame);
    if (pin) drawPin(ctx, pin.x, pin.y, !pose.pin);
  });
  if (pose.pin) {
    const pin = project(pose.pin[0], pose.pin[1], frame);
    if (pin) drawPin(ctx, pin.x, pin.y, true);
  }
}

export function locate(canvas, pose, lon, lat) {
  return project(lon, lat, frameOf(canvas, pose));
}

export function panView(canvas, pose, dx, dy) {
  const frame = frameOf(canvas, pose);
  const deg = (180 / Math.PI) / frame.radius;
  let lon = pose.lon - dx * deg;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;
  const lat = Math.max(-78, Math.min(78, frame.lat + dy * deg));
  return { lon, lat, span: frame.span };
}

function frameOf(canvas, pose) {
  const cssW = canvas.clientWidth || window.innerWidth;
  const cssH = canvas.clientHeight || window.innerHeight;
  const span = Math.max(6, Math.min(340, pose.span || 70));
  const latSpan = span * (cssH / Math.max(cssW, 1));
  const lat = Math.max(-78, Math.min(78, pose.lat));
  const bySpan = (cssW / span) * (180 / Math.PI);
  const corner = Math.hypot(cssW / 2, cssH / 2);
  const radius = Math.max(bySpan, corner / 0.62);
  return {
    lon: pose.lon,
    lat,
    span,
    latSpan,
    cssW,
    cssH,
    originY: 0,
    viewH: cssH,
    cx: cssW / 2,
    cy: cssH / 2,
    radius,
    sin0: Math.sin((lat * Math.PI) / 180),
    cos0: Math.cos((lat * Math.PI) / 180),
  };
}

function drawSoft(ctx, frame) {
  if (!worldPixels) worldPixels = world.getContext("2d").getImageData(0, 0, world.width, world.height);
  const scale = 0.62;
  const w = Math.max(1, Math.round(frame.cssW * scale));
  const h = Math.max(1, Math.round(frame.cssH * scale));
  if (!softCanvas) softCanvas = document.createElement("canvas");
  if (softCanvas.width !== w || softCanvas.height !== h) {
    softCanvas.width = w;
    softCanvas.height = h;
  }
  const sctx = softCanvas.getContext("2d");
  const image = sctx.createImageData(w, h);
  const phi0 = (frame.lat * Math.PI) / 180;
  const sin0 = Math.sin(phi0);
  const cos0 = Math.cos(phi0);
  const src = worldPixels.data;
  const sw = worldPixels.width;
  const sh = worldPixels.height;
  for (let py = 0; py < h; py++) {
    const y = (frame.cy - (py + 0.5) / scale) / frame.radius;
    for (let px = 0; px < w; px++) {
      const x = ((px + 0.5) / scale - frame.cx) / frame.radius;
      const r2 = x * x + y * y;
      const i = (py * w + px) * 4;
      image.data[i + 3] = 255;
      if (r2 > 1) {
        image.data[i] = 231;
        image.data[i + 1] = 244;
        image.data[i + 2] = 244;
        continue;
      }
      const z = Math.sqrt(1 - r2);
      const lat = Math.asin(Math.max(-1, Math.min(1, y * cos0 + z * sin0)));
      let lon = frame.lon + (Math.atan2(x, z * cos0 - y * sin0) * 180) / Math.PI;
      while (lon < -180) lon += 360;
      while (lon >= 180) lon -= 360;
      const fx = ((lon + 180) / 360) * (sw - 1);
      const fy = ((90 - (lat * 180) / Math.PI) / 180) * (sh - 1);
      const x0 = Math.max(0, Math.min(sw - 2, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(sh - 2, Math.floor(fy)));
      const tx = fx - x0;
      const ty = fy - y0;
      const p00 = (y0 * sw + x0) * 4;
      const p10 = p00 + 4;
      const p01 = p00 + sw * 4;
      const p11 = p01 + 4;
      for (let c = 0; c < 3; c++) {
        const top = src[p00 + c] + (src[p10 + c] - src[p00 + c]) * tx;
        const bot = src[p01 + c] + (src[p11 + c] - src[p01 + c]) * tx;
        image.data[i + c] = top + (bot - top) * ty;
      }
    }
  }
  sctx.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(softCanvas, 0, 0, frame.cssW, frame.cssH);
  drawGrid(ctx, frame);
}

function drawSharp(ctx, frame) {
  ctx.fillStyle = OCEAN;
  ctx.fillRect(0, 0, frame.cssW, frame.cssH);
  drawGrid(ctx, frame);
  fillKind(ctx, frame, "land", LAND, COAST);
  fillKind(ctx, frame, "lake", OCEAN, "rgba(94, 168, 173, 0.55)");
  drawBorders(ctx, frame);
}

function drawGrid(ctx, frame) {
  ctx.strokeStyle = "rgba(78, 132, 136, 0.22)";
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let lon = -180; lon < 180; lon += 15) {
    let drawing = false;
    for (let lat = -84; lat <= 84; lat += 1.5) {
      const point = place(lon, lat, frame);
      if (point.z < 0.02) {
        drawing = false;
        continue;
      }
      if (!drawing) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
      drawing = true;
    }
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    let drawing = false;
    for (let lon = -180; lon <= 180; lon += 1.5) {
      const point = place(lon, lat, frame);
      if (point.z < 0.02) {
        drawing = false;
        continue;
      }
      if (!drawing) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
      drawing = true;
    }
  }
  ctx.stroke();
}

function shadeGlobe(ctx, frame) {
  const glow = ctx.createRadialGradient(frame.cx, frame.cy, frame.radius * 0.08, frame.cx, frame.cy, frame.radius * 0.98);
  glow.addColorStop(0, "rgba(255, 255, 255, 0.05)");
  glow.addColorStop(0.48, "rgba(255, 255, 255, 0)");
  glow.addColorStop(0.8, "rgba(36, 92, 98, 0.06)");
  glow.addColorStop(1, "rgba(22, 64, 70, 0.18)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, frame.cssW, frame.cssH);
}

function drawBorders(ctx, frame) {
  ctx.strokeStyle = "rgba(16, 32, 51, 0.32)";
  ctx.lineWidth = 0.8;
  ctx.lineJoin = "round";
  ctx.beginPath();
  const { halfLon, halfLat } = viewWindow(frame);
  for (const border of borders) {
    if (border.maxLat < frame.lat - halfLat || border.minLat > frame.lat + halfLat) continue;
    if (!lonOverlaps(border.minLon, border.maxLon, frame.lon - halfLon, frame.lon + halfLon)) continue;
    let prevDelta = null;
    for (let i = 0; i < border.line.length; i++) {
      const point = placeLat(border.line[i][0], border.lat.sin[i], border.lat.cos[i], frame);
      if (point.z < 0) {
        prevDelta = null;
        continue;
      }
      if (prevDelta === null || Math.abs(point.delta - prevDelta) > 180) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
      prevDelta = point.delta;
    }
  }
  ctx.stroke();
}

function ringBox(rings) {
  let minLon = 180;
  let maxLon = -180;
  let minLat = 90;
  let maxLat = -90;
  for (const ring of rings) {
    for (const [lon, lat] of ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  return { minLon, maxLon, minLat, maxLat };
}

function ringJumps(ring) {
  for (let i = 1; i < ring.length; i++) {
    if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) return true;
  }
  return false;
}

function rememberStroke(ring, kind) {
  const size = 36;
  for (let i = 0; i < ring.length - 1; i += size - 1) {
    const line = ring.slice(i, i + size);
    if (line.length < 2) continue;
    strokes.push({ line, kind, lat: latTrig(line), ...ringBox([line]) });
  }
}

function fillKind(ctx, frame, kind, fill, stroke) {
  ctx.fillStyle = fill;
  ctx.lineJoin = "round";
  const { halfLon, halfLat } = viewWindow(frame);
  const west = frame.lon - halfLon;
  const east = frame.lon + halfLon;
  for (const shape of shapes) {
    if (shape.kind !== kind) continue;
    if (shape.maxLat < frame.lat - halfLat || shape.minLat > frame.lat + halfLat) continue;
    if (!lonOverlaps(shape.minLon, shape.maxLon, west, east)) continue;
    ctx.beginPath();
    if (shape.jump) {
      for (const ring of shape.rings) {
        for (const part of splitRing(ring, frame.lon)) {
          const poly = part.cut
            ? clipBox(part.points, -halfLon, halfLon, frame.lat - halfLat, frame.lat + halfLat)
            : part.points;
          traceDelta(ctx, poly, frame);
        }
      }
    } else {
      for (let r = 0; r < shape.rings.length; r++) traceLat(ctx, shape.rings[r], shape.lat[r], frame);
    }
    ctx.fill("evenodd");
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (const chunk of strokes) {
    if (chunk.kind !== kind) continue;
    if (chunk.maxLat < frame.lat - halfLat || chunk.minLat > frame.lat + halfLat) continue;
    if (!lonOverlaps(chunk.minLon, chunk.maxLon, west, east)) continue;
    let prevDelta = null;
    for (let i = 0; i < chunk.line.length; i++) {
      const point = placeLat(chunk.line[i][0], chunk.lat.sin[i], chunk.lat.cos[i], frame);
      if (point.z < 0) {
        prevDelta = null;
        continue;
      }
      if (prevDelta === null || Math.abs(point.delta - prevDelta) > 180) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
      prevDelta = point.delta;
    }
  }
  ctx.stroke();
}

function viewWindow(frame) {
  const corner = Math.hypot(frame.cssW / 2, frame.cssH / 2);
  const alpha = Math.asin(Math.min(0.999, corner / Math.max(frame.radius, 1)));
  const reach = (alpha * 180) / Math.PI;
  const halfLat = Math.min(90, reach + 8);
  if (Math.abs(frame.lat) + reach >= 88) return { halfLon: 180, halfLat };
  const ratio = Math.sin(alpha) / Math.max(0.08, Math.cos((frame.lat * Math.PI) / 180));
  const halfLon = Math.min(180, (Math.asin(Math.min(1, ratio)) * 180) / Math.PI + 8);
  return { halfLon, halfLat };
}

function lonOverlaps(minLon, maxLon, left, right) {
  if (right - left >= 360) return true;
  let a = left;
  let b = right;
  while (a < -180) {
    a += 360;
    b += 360;
  }
  while (a > 180) {
    a -= 360;
    b -= 360;
  }
  if (b <= 180) return maxLon >= a && minLon <= b;
  return (maxLon >= a && minLon <= 180) || (maxLon >= -180 && minLon <= b - 360);
}

function splitRing(ring, frameLon) {
  const parts = [];
  let points = [];
  let prev = null;
  let cut = false;
  const push = () => {
    if (points.length > 1) parts.push({ points, cut });
    points = [];
  };
  for (const [lon, lat] of ring) {
    let delta = lon - frameLon;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    if (prev !== null && Math.abs(delta - prev) > 180) {
      cut = true;
      push();
    }
    points.push([delta, lat]);
    prev = delta;
  }
  push();
  if (cut) parts.forEach((part) => { part.cut = true; });
  return parts;
}

function clipBox(points, minX, maxX, minY, maxY) {
  let output = clipSide(points, (point) => point[0] >= minX, minX, 0);
  output = clipSide(output, (point) => point[0] <= maxX, maxX, 0);
  output = clipSide(output, (point) => point[1] >= minY, minY, 1);
  output = clipSide(output, (point) => point[1] <= maxY, maxY, 1);
  return output;
}

function clipSide(input, inside, edge, axis) {
  if (!input.length) return [];
  const output = [];
  let prev = input[input.length - 1];
  let prevIn = inside(prev);
  for (const point of input) {
    const nowIn = inside(point);
    if (nowIn) {
      if (!prevIn) output.push(cross(prev, point, edge, axis));
      output.push(point);
    } else if (prevIn) output.push(cross(prev, point, edge, axis));
    prev = point;
    prevIn = nowIn;
  }
  return output;
}

function cross(a, b, edge, axis) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (axis === 0) {
    const t = dx === 0 ? 0 : (edge - a[0]) / dx;
    return [edge, a[1] + dy * t];
  }
  const t = dy === 0 ? 0 : (edge - a[1]) / dy;
  return [a[0] + dx * t, edge];
}

function traceDelta(ctx, poly, frame) {
  if (poly.length < 2) return;
  let drawing = false;
  for (let i = 0; i < poly.length; i++) {
    const point = place(frame.lon + poly[i][0], poly[i][1], frame);
    if (point.z < 0) {
      drawing = false;
      continue;
    }
    if (!drawing) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
    drawing = true;
  }
  ctx.closePath();
}

const placed = { delta: 0, z: 0, x: 0, y: 0 };
const DEG = Math.PI / 180;
const TRIG = 7200;
const SIN = new Float32Array(TRIG);
const COS = new Float32Array(TRIG);
for (let i = 0; i < TRIG; i++) {
  const angle = (i / TRIG) * Math.PI * 2;
  SIN[i] = Math.sin(angle);
  COS[i] = Math.cos(angle);
}

function latTrig(ring) {
  const sin = new Float32Array(ring.length);
  const cos = new Float32Array(ring.length);
  for (let i = 0; i < ring.length; i++) {
    const phi = ring[i][1] * DEG;
    sin[i] = Math.sin(phi);
    cos[i] = Math.cos(phi);
  }
  return { sin, cos };
}

function trigAt(deg, table) {
  let x = deg * (TRIG / 360);
  x = ((x % TRIG) + TRIG) % TRIG;
  const i = x | 0;
  const f = x - i;
  const j = i + 1 === TRIG ? 0 : i + 1;
  return table[i] + (table[j] - table[i]) * f;
}

function traceLat(ctx, ring, trig, frame) {
  if (ring.length < 2) return;
  let drawing = false;
  for (let i = 0; i < ring.length; i++) {
    const point = placeLat(ring[i][0], trig.sin[i], trig.cos[i], frame);
    if (point.z < 0) {
      drawing = false;
      continue;
    }
    if (!drawing) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
    drawing = true;
  }
  ctx.closePath();
}

function place(lon, lat, frame) {
  return placeLat(lon, Math.sin(lat * DEG), Math.cos(lat * DEG), frame);
}

function placeLat(lon, sinPhi, cosPhi, frame) {
  let delta = lon - frame.lon;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  const sinL = trigAt(delta, SIN);
  const cosL = trigAt(delta, COS);
  const x = cosPhi * sinL;
  const y = frame.cos0 * sinPhi - frame.sin0 * cosPhi * cosL;
  placed.delta = delta;
  placed.z = frame.sin0 * sinPhi + frame.cos0 * cosPhi * cosL;
  placed.x = frame.cx + x * frame.radius;
  placed.y = frame.cy - y * frame.radius;
  return placed;
}

function blit(ctx, image, sx, sy, sw, sh, dx, dy, dw, dh) {
  const width = image.width;
  let x = sx;
  while (x < 0) x += width;
  while (x >= width) x -= width;
  if (x + sw <= width) {
    ctx.drawImage(image, x, sy, sw, sh, dx, dy, dw, dh);
    return;
  }
  const left = width - x;
  const share = left / sw;
  ctx.drawImage(image, x, sy, left, sh, dx, dy, dw * share, dh);
  ctx.drawImage(image, 0, sy, sw - left, sh, dx + dw * share, dy, dw * (1 - share), dh);
}

function project(lon, lat, frame) {
  const point = place(lon, lat, frame);
  if (point.z < 0) return null;
  if (point.x < -20 || point.x > frame.cssW + 20 || point.y < -20 || point.y > frame.cssH + 20) return null;
  return { x: point.x, y: point.y };
}

function drawRoute(ctx, frame, plane) {
  const t = Math.max(0, Math.min(1, plane.t || 0));
  const steps = 64;
  const last = Math.max(0, Math.round(steps * t));
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 1; i <= last; i++) {
    const fromT = (i - 1) / steps;
    const toT = i === last ? t : i / steps;
    const start = along(plane.from, plane.to, fromT);
    const end = along(plane.from, plane.to, toT);
    const a = project(start[0], start[1], frame);
    const b = project(end[0], end[1], frame);
    if (!a || !b) continue;
    const fade = t <= 0 ? 1 : Math.min(1, toT / t);
    ctx.strokeStyle = `rgba(232, 184, 96, ${0.08 + 0.88 * fade})`;
    ctx.lineWidth = 1.05 + 1.15 * fade;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
  const here = along(plane.from, plane.to, t);
  const tip = project(here[0], here[1], frame);
  if (!tip) return;
  const aheadT = t < 0.96 ? Math.min(1, t + 0.04) : Math.max(0, t - 0.04);
  const ahead = along(plane.from, plane.to, aheadT);
  const aim = project(ahead[0], ahead[1], frame);
  let angle = 0;
  if (aim) angle = Math.atan2(aim.y - tip.y, aim.x - tip.x);
  if (t >= 0.96) angle += Math.PI;
  drawPlane(ctx, tip.x, tip.y, angle, planeScale(t));
}

function drawPin(ctx, x, y, on) {
  ctx.save();
  ctx.translate(x, y);
  if (on) {
    ctx.fillStyle = "rgba(16, 32, 51, 0.14)";
    ctx.beginPath();
    ctx.arc(0, 2.5, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#102033";
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#85ced1";
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(16, 32, 51, 0.08)";
    ctx.beginPath();
    ctx.arc(0, 1.6, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(16, 32, 51, 0.42)";
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(133, 206, 209, 0.9)";
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function smoother(u) {
  const x = Math.max(0, Math.min(1, u));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function planeScale(t) {
  const small = 0.4;
  const full = 1.16;
  if (t < 0.3) return small + (full - small) * smoother(t / 0.3);
  if (t > 0.7) return full + (small - full) * smoother((t - 0.7) / 0.3);
  return full;
}

async function loadPlane() {
  const image = new Image();
  image.decoding = "sync";
  image.src = new URL("./aereo.png", import.meta.url).href;
  try {
    if (image.decode) await image.decode();
    else await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
  } catch {
    return null;
  }
  return image.naturalWidth ? image : null;
}

function drawPlane(ctx, x, y, angle, scale) {
  if (!planeImage || !planeImage.naturalWidth) return;
  const width = 44;
  const height = width * (planeImage.naturalHeight / planeImage.naturalWidth);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(-scale, scale);
  ctx.drawImage(planeImage, -width / 2, -height / 2, width, height);
  ctx.restore();
}

export function routePoint(from, to, t) {
  return along(from, to, t);
}

function along(a, b, t) {
  const lon1 = a[0] * DEG;
  const lat1 = a[1] * DEG;
  const lon2 = b[0] * DEG;
  const lat2 = b[1] * DEG;
  const x1 = Math.cos(lat1) * Math.cos(lon1);
  const y1 = Math.cos(lat1) * Math.sin(lon1);
  const z1 = Math.sin(lat1);
  const x2 = Math.cos(lat2) * Math.cos(lon2);
  const y2 = Math.cos(lat2) * Math.sin(lon2);
  const z2 = Math.sin(lat2);
  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  if (omega < 1e-6) return [a[0], a[1]];
  const span = Math.sin(omega);
  const k1 = Math.sin((1 - t) * omega) / span;
  const k2 = Math.sin(t * omega) / span;
  const x = k1 * x1 + k2 * x2;
  const y = k1 * y1 + k2 * y2;
  const z = k1 * z1 + k2 * z2;
  return [Math.atan2(y, x) / DEG, Math.atan2(z, Math.hypot(x, y)) / DEG];
}
