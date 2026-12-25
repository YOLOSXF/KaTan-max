/* ---------- 棋盘绘制（美术资产：从参考站点包中解出的原始 SVG 路径数据，Path2D 复刻）---------- */
const cv = $('#board'), ctx = cv.getContext('2d');
let view = { scale: 40, ox: 0, oy: 0 };
let fitScale = 40;
let boardSize = { w: 0, h: 0 };
let geom = null, geomKey = '';
let robberMotion = null, robberFrame = null;
const ROBBER_DURATION = 760;
const ROBBER_PATH = new Path2D('M-33 32Q-32 6-16-9C-42-46 42-46 16-9Q32 6 33 32Z');

function robberPose(now = performance.now()) {
  const h = S?.map.hexes.find(h=>h.id===S.map.robber);
  if (!h) return null;
  if (!robberMotion) return {x:h.x,y:h.y,progress:1};
  if (robberMotion.game !== S.id || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    robberMotion = null; return {x:h.x,y:h.y,progress:1};
  }
  const t = Math.min(1,Math.max(0,(now-robberMotion.start)/ROBBER_DURATION));
  const ease = t*t*(3-2*t), m = robberMotion;
  const pose = {x:m.from.x+(m.to.x-m.from.x)*ease,y:m.from.y+(m.to.y-m.from.y)*ease-Math.sin(Math.PI*t)*.45,progress:t};
  if(t===1) robberMotion=null;
  return pose;
}

function syncRobberMotion(previous, next) {
  if(!previous || previous.id!==next.id || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    cancelAnimationFrame(robberFrame);robberFrame=null;robberMotion=null;return;
  }
  if(previous.map.robber===next.map.robber) return;
  const from=robberPose(),to=next.map.hexes.find(h=>h.id===next.map.robber);
  if(!from||!to) return;
  cancelAnimationFrame(robberFrame);
  robberMotion={game:next.id,from:{x:from.x,y:from.y},to:{x:to.x,y:to.y},start:performance.now()};
  const tick=()=>{robberFrame=null;if(!S) return;drawBoard();if(robberMotion) robberFrame=requestAnimationFrame(tick);};
  robberFrame=requestAnimationFrame(tick);
}

// 地形调色板：[描边、底色、受光面]
const PAL = {
  wood: ['#356b47', '#4f8c61', '#9bc783'],
  brick: ['#a45330', '#c77749', '#e7a77d'],
  sheep: ['#78963b', '#a6c66b', '#d4e5a2'],
  wheat: ['#b08425', '#d8b33e', '#f1d371'],
  ore: ['#536e8b', '#7895ad', '#b1c7d4'],
  desert: ['#b49776', '#cfb28a', '#ead5b4'],
};
let boardLayer = null;
const resourceImages = Object.fromEntries([...RES, 'desert'].map(r => {
  const img = new Image();
  img.onload = () => { boardLayer = null; if (S) drawBoard(); };
  img.src = r === 'desert' ? '/assets/desert.svg' : `/assets/resources/${r}.webp`;
  return [r,img];
}));
const TERRAIN_DRAW_WIDTH = Math.sqrt(3) * 198, TERRAIN_DRAW_HEIGHT = 198 * 2;
const terrainImages = Object.fromEntries([...RES, 'desert'].map(r => {
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => { boardLayer = null; if (S) drawBoard(); };
  img.src = `/assets/terrain/${r}.webp`;
  return [r, img];
}));
const oceanImage = new Image();
let oceanLayer = null;
oceanImage.decoding = 'async';
oceanImage.onload = () => { oceanLayer = null; if (S) drawBoard(); };
oceanImage.src = '/assets/terrain/ocean.webp';

// Shoreline under the tiles: wooden borders stay the main tile divider. The
// coast is painted from the transparent layer strips exported out of
// ui/海岸透明分层素材.png (see docs/superpowers/specs/2026-12-24-coastline-module-system.md).
// Each exposed hex edge receives one copy of every strip — anchored at the
// edge midpoint, long axis along the edge, art top facing the sea. The strips
// overlap well past the shared vertex (1.36L) so adjacent edges merge into one
// continuous painted band around convex corners without a separate corner
// patch, and the union clip trims their ends into a rounded corner.
const COAST_LAYERS = {};
for (const [name, file] of Object.entries({
  deep: 'water_bg', water: 'shallow_water_layer', sand: 'sand_layer', foam: 'foam_layer',
})) {
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => { boardLayer = null; if (S) drawBoard(); };
  img.src = `/assets/coastline/layers/${file}.png`;
  COAST_LAYERS[name] = img;
}

const COAST = {
  seeds: { small: .8, medium: 1.9, large: 3.2, epic: 4.4, twin: 5.7 },
  corners: [-90, -30, 30, 90, 150, 210].map(d => d * Math.PI / 180),
  // Neighbor directions in axial order and the matching hex edge (0 = upper-right
  // of the vertex sequence, 2 = lower-right).
  neighborEdges: [[[1,0],1],[[1,-1],0],[[0,-1],5],[[-1,0],4],[[-1,1],3],[[0,1],2]],
};
(() => {
  const p = COAST.corners.map(a => [Math.cos(a), Math.sin(a)]);
  COAST.normals = p.map((a, i) => {
    const b = p[(i + 1) % 6], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    return [dy / len, -dx / len];
  });
})();

function getOceanLayer(w, hgt, dpr) {
  const ready = !!(oceanImage.complete && oceanImage.naturalWidth);
  if (oceanLayer && oceanLayer.w === w && oceanLayer.h === hgt && oceanLayer.dpr === dpr && oceanLayer.ready === ready) return oceanLayer.canvas;
  const layer = document.createElement('canvas');
  layer.width = Math.max(1, Math.round(w * dpr));
  layer.height = Math.max(1, Math.round(hgt * dpr));
  const g = layer.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (ready) {
    const iw = oceanImage.naturalWidth, ih = oceanImage.naturalHeight;
    const scale = Math.max(w / iw, hgt / ih);
    const dw = iw * scale, dh = ih * scale;
    g.save();
    g.filter = 'saturate(.78) contrast(.85) brightness(1.05)';
    g.drawImage(oceanImage, (w - dw) / 2, (hgt - dh) / 2, dw, dh);
    g.restore();
    // Soften the painted waves so the island leads; a light cool glaze and a
    // gentle radial wash keep the sea calm without flattening its texture.
    g.fillStyle = 'rgba(120,170,180,.06)';
    g.fillRect(0, 0, w, hgt);
    const vignette = g.createRadialGradient(w / 2, hgt / 2, Math.min(w, hgt) * .18, w / 2, hgt / 2, Math.max(w, hgt) * .78);
    vignette.addColorStop(0, 'rgba(214,238,232,.16)');
    vignette.addColorStop(.46, 'rgba(120,196,204,.05)');
    vignette.addColorStop(.76, 'rgba(9,64,86,.045)');
    vignette.addColorStop(1, 'rgba(6,48,70,.14)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, w, hgt);
  } else {
    const sea = g.createLinearGradient(0, 0, w, hgt);
    sea.addColorStop(0, '#e4eeea'); sea.addColorStop(.5, '#dcece7'); sea.addColorStop(1, '#ceded8');
    g.fillStyle = sea; g.fillRect(0, 0, w, hgt);
    g.fillStyle = 'rgba(52,107,94,.08)';
    for (let x=18; x<w; x+=26) for(let y=18; y<hgt; y+=26) { g.beginPath();g.arc(x,y,.8,0,Math.PI*2);g.fill(); }
  }
  oceanLayer = { w, h: hgt, dpr, ready, canvas: layer };
  return layer;
}

// A tile buffered by `extra` pixels, sampled along its rounded sides and arcs
// so the shoreline can be gently displaced without per-tile joints. Filling all
// tile subpaths as one Path2D gives a seamless union for any 1/2/3-edge coast.
function wavyShoreSubpath(path, cx, cy, radius, extra, wobble, hex, seed) {
  let first = true;
  const addPoint = (lx, ly) => {
    const n = shoreNoise(hex.x + lx / radius, hex.y + ly / radius, seed);
    const len = Math.hypot(lx, ly) || 1;
    const x = cx + lx + lx / len * wobble * n;
    const y = cy + ly + ly / len * wobble * n;
    if (first) { path.moveTo(x, y); first = false; } else path.lineTo(x, y);
  };
  for (let i = 0; i < 6; i++) {
    const prev = COAST.normals[(i + 5) % 6], next = COAST.normals[i];
    const a0 = Math.atan2(prev[1], prev[0]);
    let da = Math.atan2(next[1], next[0]) - a0;
    if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
    const vx = Math.cos(COAST.corners[i]) * radius, vy = Math.sin(COAST.corners[i]) * radius;
    for (let j = 0; j <= 6; j++) {
      const a = a0 + da * j / 6;
      addPoint(vx + Math.cos(a) * extra, vy + Math.sin(a) * extra);
    }
    const nvx = Math.cos(COAST.corners[(i + 1) % 6]) * radius;
    const nvy = Math.sin(COAST.corners[(i + 1) % 6]) * radius;
    for (let k = 1; k < 4; k++) {
      const t = k / 4;
      addPoint(vx + (nvx - vx) * t + next[0] * extra,
        vy + (nvy - vy) * t + next[1] * extra);
    }
  }
  path.closePath();
}

function shoreNoise(x, y, seed) {
  return .47 * Math.sin(x * 2.05 + y * .55 + seed * 1.6)
    + .26 * Math.sin(y * 2.55 - x * .45 + seed)
    + .15 * Math.sin((x + y) * 4.2 - seed * 1.3)
    + .08 * Math.sin((x - y) * 6.6 + seed * .8)
    + .04 * Math.sin((x * 1.7 - y) * 9.4 + seed * 2.2);
}

// Radial layout of the painted strips, measured off the coastline module
// sheets: a thin gold beach, ragged foam lace at its seaward rim, the painted
// turquoise band and a deep outer edge that feathers into the sea. Distances
// run from the hex edge line seawards; negative margins tuck under the wooden
// border so the terrain art covers them. Ratios mirror coastline_config.json.
function shoreBands(s) {
  return {
    deep: [.13 * s, .25 * s],
    water: [-.01 * s, .17 * s],
    sand: [-.05 * s, .075 * s],
    foam: [.02 * s, .115 * s],
    outer: Math.max(.25 * s, 3),
  };
}

// The layered shoreline and terrain art are composed into one view-sized
// layer. Per-frame drawing is then just the ocean plus this layer; numbers,
// highlights, ports and pieces are drawn above it as before.
function getBoardLayer(w, hgt, dpr) {
  const key = [S.id || '', S.map.hexes.length, S.map.robber, view.scale, w, hgt, dpr].join('|');
  const padX = Math.ceil(w * .22), padY = Math.ceil(hgt * .22);
  if (boardLayer && boardLayer.key === key && boardLayer.padX === padX && boardLayer.padY === padY
    && Math.abs(view.ox - boardLayer.ox) <= padX && Math.abs(view.oy - boardLayer.oy) <= padY) return boardLayer.canvas;
  const cw = w + padX * 2, ch = hgt + padY * 2;
  const layer = document.createElement('canvas');
  layer.width = Math.max(1, Math.round(cw * dpr));
  layer.height = Math.max(1, Math.round(ch * dpr));
  const g = layer.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = view.scale, k = s / 202;
  const seed = COAST.seeds[S.settings?.mapSize] ?? (S.map.hexes.length * .173);
  const bands = shoreBands(s);
  const shore = S.map.hexes.map(h => {
    const [sx, sy] = W2S(h.x, h.y);
    return { h, cx: sx + padX, cy: sy + padY };
  });
  const occupied = new Set(S.map.hexes.map(h => `${h.q},${h.r}`));
  const openEdges = [];
  for (const t of shore) {
    const h = t.h;
    for (const [dir, edge] of COAST.neighborEdges) {
      if (occupied.has(`${h.q + dir[0]},${h.r + dir[1]}`)) continue;
      const c1 = COAST.corners[edge], c2 = COAST.corners[(edge + 1) % 6], nrm = COAST.normals[edge];
      openEdges.push({
        t, edge, nrm,
        lx1: Math.cos(c1) * s, ly1: Math.sin(c1) * s,
        lx2: Math.cos(c2) * s, ly2: Math.sin(c2) * s,
        phase: seed + h.x * .13 + h.y * .17 + edge * .31,
      });
    }
  }
  const seeded = (e, salt) => {
    const v = Math.sin((e.t.h.x * 17.3 + e.t.h.y * 31.7 + e.edge * 7.13
      + salt * 13.17 + seed * 41.9) * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  const stripsReady = ['deep', 'water', 'sand', 'foam']
    .every(n => COAST_LAYERS[n].complete && COAST_LAYERS[n].naturalWidth);

  // A faint union wash seats the painted strips on continuous colour even
  // while assets stream in: a gold rim under the beach, a soft turquoise
  // glow under the water. Both are buffered unions of every tile, so they
  // follow the island outline exactly and vanish under inland borders.
  const unionPath = (radius, wobble) => {
    const p = new Path2D();
    for (const t of shore) wavyShoreSubpath(p, t.cx, t.cy, s, radius, wobble * s, t.h, seed);
    return p;
  };
  g.fillStyle = 'rgba(96,186,194,.20)'; g.fill(unionPath(bands.water[1], .05));
  g.fillStyle = '#e6c084'; g.fill(unionPath(bands.sand[1], 0));

  if (stripsReady) {
    const drawBand = (name, ex, ey, ux, uy, len, shrink, alpha, flip) => {
      const img = COAST_LAYERS[name];
      const rIn = bands[name][0] * shrink, rOut = bands[name][1] * shrink;
      g.save();
      g.globalAlpha = alpha;
      g.translate(ex, ey);
      g.rotate(Math.atan2(uy, ux));
      if (flip) g.scale(-1, 1);
      g.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, -len / 2, -rOut, len, rOut - rIn);
      g.restore();
    };
    // Outside-in passes keep every layer's stacking identical along the whole
    // outline: deep water, turquoise band, gold beach, then foam lace on top
    // of the sand/water seam. Each strip runs 0.18L past both of its vertices
    // (1.36L total), so neighbouring edges overlap across convex corners and
    // cover the full clipped corner radius without a separate patch.
    for (const [name, alpha] of [['deep', .42], ['water', 1], ['sand', 1], ['foam', .92]]) {
      g.save();
      // Each layer gets the same single rounded corner outline as a straight
      // edge, at exactly its own outer band radius. This trims the miter where
      // two overlapping straight strips meet instead of letting their union
      // bulge past the band width.
      g.clip(unionPath(bands[name][1], 0));
      for (const e of openEdges) {
        const ex = e.t.cx + (e.lx1 + e.lx2) / 2, ey = e.t.cy + (e.ly1 + e.ly2) / 2;
        const ux = e.lx2 - e.lx1, uy = e.ly2 - e.ly1;
        const ul = Math.hypot(ux, uy) || 1;
        drawBand(name, ex, ey, ux / ul, uy / ul, s * 1.36, 1, alpha, seeded(e, 3.1) > .5);
      }
      g.restore();
    }
  }

  // Terrain art only: the coast stays outside the wooden tile borders.
  for (const h of S.map.hexes) {
    const [sx, sy] = W2S(h.x, h.y);
    const cx = sx + padX, cy = sy + padY;
    const blocked = h.id === S.map.robber;
    const pal = PAL[h.resource] || PAL.desert;
    const terrain = terrainImages[h.resource] || terrainImages.desert;
    g.save();
    g.translate(cx, cy); g.scale(k, k);
    if (terrain?.complete && terrain.naturalWidth) {
      g.save();
      g.shadowColor = 'rgba(72,49,23,.22)'; g.shadowBlur = 9; g.shadowOffsetY = 3;
      g.globalAlpha = blocked ? .68 : 1;
      g.drawImage(terrain, -TERRAIN_DRAW_WIDTH / 2, -TERRAIN_DRAW_HEIGHT / 2, TERRAIN_DRAW_WIDTH, TERRAIN_DRAW_HEIGHT);
      g.restore();
    } else {
      g.shadowColor = 'rgba(72,49,23,.18)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
      g.fillStyle = '#f6f2df'; g.fill(hexP(198));
      g.shadowBlur = 0; g.shadowOffsetY = 0;
      g.fillStyle = pal[0]; g.fill(hexP(187));
      const grad = g.createLinearGradient(-100, -160, 140, 140);
      grad.addColorStop(0, pal[2]); grad.addColorStop(1, pal[1]); g.fillStyle = grad; g.fill(hexP(181));
      g.strokeStyle = '#ffffff45'; g.lineWidth = 2; g.stroke(hexP(176));
      const img = resourceImages[h.resource];
      const iw = h.resource === 'desert' ? 160 : 140, ih = h.resource === 'desert' ? 134 : 140;
      if (img?.complete && img.naturalWidth) { g.globalAlpha = blocked ? .62 : 1; g.drawImage(img, -iw / 2, -149, iw, ih); g.globalAlpha = 1; }
    }
    g.restore();
  }
  boardLayer = { key, canvas: layer, ox: view.ox, oy: view.oy, padX, padY, cw, ch, dpr };
  return layer;
}

// Derive piece shading from the actual player color, keeping canvas and UI consistent.
const srOf = color => {
  const rgb = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  const mix = (target, amount) => '#' + rgb.map(v => Math.round(v+(target-v)*amount).toString(16).padStart(2,'0')).join('');
  return [mix(255,.12), color, mix(0,.38)];
};

// —— 原版路径数据 ——
const hexPCache = {};
function hexP(r) {
  if (!hexPCache[r]) {
    const pts = [];
    for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 90); pts.push(`${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`); }
    hexPCache[r] = new Path2D('M' + pts.join('L') + 'Z');
  }
  return hexPCache[r];
}
const P_VILL_F = new Path2D('M99,91L89,111H39L29,91L23,95L30,48L64,19L98,48L105,95Z');
const P_VILL_S = new Path2D('M99,91L87,111H39L31,91M64,19V65L23,95L30,48L64,19L98,48L105,95L64,65');
const P_CITY_F1 = new Path2D('M122,96L121,69L112,59H82L69,96Z');
const P_CITY_F2 = new Path2D('M43,10L8,29L2,80L9,76L23.4,112H109L116,96H69L77,76L84,80L78,29Z');
const P_CITY_S = new Path2D('M77,76L69,96H122L121,69L112,59H82M116,96L109,112H23.4L9,76M43,57L84,79.9L78,29L43,10L8,29L2,80L43,57L43,10');
const P_ROAD = new Path2D('M-20,85V-85L0,-96L20,-85V85L0,96Z');

function buildGeom() {
  const key = S.id || S.map.hexes.length + ':' + S.map.vertices.length;
  if (geomKey === key) return;
  geomKey = key;
  const vs = Object.fromEntries(S.map.vertices.map(v => [v.id, v]));
  geom = { vs, es: S.map.edges, hs: S.map.hexes };
  fitBoard();
}
function portPosition(port) {
  if (Number.isFinite(port.x) && Number.isFinite(port.y)) return [port.x, port.y];
  // Existing rooms created before fixed port anchors still render consistently.
  const a = geom.vs[port.a], b = geom.vs[port.b];
  const land = S.map.hexes.find(h => h.id === port.hex);
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const nx = mx - (land?.x ?? 0), ny = my - (land?.y ?? 0), len = Math.hypot(nx, ny) || 1;
  return [mx + nx / len * Math.sqrt(3) / 2, my + ny / len * Math.sqrt(3) / 2];
}
function fitBoard() {
  const w=cv.clientWidth,h=cv.clientHeight;
  const points=S.map.vertices.map(v=>[v.x,v.y]);
  for(const port of S.map.ports||[]) {
    const [x,y]=portPosition(port);
    points.push([x-.3,y-.3],[x+.3,y+.3]);
  }
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const landscape=w>h*1.8&&h<400,top=landscape?43:w<620?87:57,bottom=landscape?49:w<620?77:67;
  let scale=Math.max(1,Math.min((w-30)/(maxX-minX),(h-top-bottom)/(maxY-minY)));
  // The base fit already leaves ~15px of breathing room. Only reserve extra
  // room when the layered coast is wider than that, so small screens do not pay
  // for a slightly bigger shore by shrinking the whole board. The radii have
  // pixel floors, hence a couple of short fixed-point passes.
  for(let i=0;i<4;i++){
    const extra=Math.max(0,shoreBands(scale).outer-15)/scale;
    scale=Math.max(1,Math.min((w-30)/(maxX-minX+extra*2),(h-top-bottom)/(maxY-minY+extra*2)));
  }
  fitScale=scale;view={scale,ox:w/2-(minX+maxX)/2*scale,oy:top+(h-top-bottom)/2-(minY+maxY)/2*scale};
  boardSize={w,h};
}
function preserveBoardViewOnResize() {
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!boardSize.w || !boardSize.h || (boardSize.w === w && boardSize.h === h)) return;
  const centerX = (boardSize.w / 2 - view.ox) / view.scale;
  const centerY = (boardSize.h / 2 - view.oy) / view.scale;
  view.ox = w / 2 - centerX * view.scale;
  view.oy = h / 2 - centerY * view.scale;
  boardSize = { w, h };
}
const W2S = (x, y) => [x * view.scale + view.ox, y * view.scale + view.oy];
function zoomBoard(factor) {
  if (!S || !geom) return;
  const next = Math.max(fitScale, Math.min(fitScale * 3.5, view.scale * factor));
  const f = next / view.scale;
  const cx = cv.clientWidth / 2, cy = cv.clientHeight / 2;
  view.ox = cx - (cx - view.ox) * f;
  view.oy = cy - (cy - view.oy) * f;
  view.scale = next;
  drawBoard();
}
$('#zoomIn').onclick = () => zoomBoard(1.4);
$('#zoomOut').onclick = () => zoomBoard(1 / 1.4);
$('#zoomFit').onclick = () => { if (S) { fitBoard(); drawBoard(); } };
cv.addEventListener('wheel', e => { e.preventDefault(); zoomBoard(e.deltaY < 0 ? 1.18 : 1 / 1.18); }, { passive: false });

function targets() {
  if (!S) return { verts: new Set(), edges: new Set(), hexes: new Set() };
  const t = { verts: new Set(), edges: new Set(), hexes: new Set() };
  if (S.phase === 'setup' && S.legal?.setupPlayer === S.viewer) {
    if (S.legal.kind === 'settlement') S.legal.setup.forEach(v => t.verts.add(v));
    else S.legal.setup.forEach(e => t.edges.add(e));
  } else if (S.needMoveRobber && S.viewer === S.current) {
    S.map.hexes.forEach(h => { if (h.id !== S.map.robber) t.hexes.add(h.id); });
  } else if (S.viewer === S.current && !S.eventPending && (S.rolled || S.roadBuildLeft)) {
    const L = S.legal || {};
    if (!pickMode || pickMode === 'road') L.road?.forEach(e => t.edges.add(e));
    if (!S.roadBuildLeft && (!pickMode || pickMode === 'settlement')) L.settlement?.forEach(v => t.verts.add(v));
    if (!S.roadBuildLeft && (!pickMode || pickMode === 'city')) L.city?.forEach(v => t.verts.add(v));
  }
  return t;
}

function drawBoard() {
  if (!S) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(cv.clientWidth * dpr) || cv.height !== Math.round(cv.clientHeight * dpr)) {
    cv.width = Math.round(cv.clientWidth * dpr); cv.height = Math.round(cv.clientHeight * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = cv.clientWidth, hgt = cv.clientHeight;
  ctx.clearRect(0, 0, w, hgt);
  buildGeom();
  if (needResizeFit) { fitBoard(); needResizeFit = false; }
  else preserveBoardViewOnResize();
  ctx.drawImage(getOceanLayer(w, hgt, dpr), 0, 0, w, hgt);
  getBoardLayer(w, hgt, Math.min(dpr, 1.5));
  ctx.drawImage(boardLayer.canvas, -boardLayer.padX + view.ox - boardLayer.ox, -boardLayer.padY + view.oy - boardLayer.oy, boardLayer.cw, boardLayer.ch);
  const s = view.scale, k = s / 202, T = targets();
  const pulse = matchMedia('(prefers-reduced-motion: reduce)').matches ? .7 : .65 + .35 * Math.sin(Date.now()/380);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const h of S.map.hexes) {
    const [cx, cy] = W2S(h.x, h.y);
    ctx.save(); ctx.translate(cx, cy); ctx.scale(k, k);
    const blocked = h.id === S.map.robber;
    if (S.dice && S.rolled && h.number === S.dice.a + S.dice.b && !blocked) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,227,126,.12)'; ctx.fill(hexP(186));
      ctx.shadowColor = 'rgba(255,183,49,.95)'; ctx.shadowBlur = 16;
      ctx.strokeStyle = 'rgba(255,239,178,.98)'; ctx.lineWidth = 9; ctx.stroke(hexP(182));
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2.2; ctx.stroke(hexP(178));
      ctx.restore();
    }
    if (T.hexes.has(h.id)) {
      ctx.save();
      ctx.strokeStyle = 'rgba(39,97,74,.55)'; ctx.lineWidth = 13; ctx.stroke(hexP(186));
      ctx.strokeStyle = `rgba(151,224,173,${.5+.4*pulse})`; ctx.lineWidth = 6; ctx.stroke(hexP(186));
      ctx.restore();
    }
    if(h.number) {
      const hot=[6,8].includes(h.number), y=blocked?103:67;
      ctx.save();
      ctx.shadowColor = 'rgba(48,37,16,.3)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      ctx.beginPath();ctx.arc(0,y,42,0,Math.PI*2);ctx.fillStyle='#fffbea';ctx.fill();
      ctx.restore();
      ctx.beginPath();ctx.arc(0,y,42,0,Math.PI*2);ctx.strokeStyle='#b5a074';ctx.lineWidth=2.5;ctx.stroke();
      ctx.fillStyle=hot?'#b3604d':'#4c6250';ctx.font='600 54px Georgia, serif';ctx.fillText(String(h.number),0,y-4);
      const count=6-Math.abs(7-h.number);
      for(let i=0;i<count;i++){ctx.beginPath();ctx.arc((i-(count-1)/2)*10,y+25,2.9,0,Math.PI*2);ctx.fill();}
    }
    ctx.restore();
  }

  // 两段木码头沿海上六边形的半径伸出，终点留出港口徽章的空间。
  for (const port of S.map.ports || []) {
    const a = geom.vs[port.a], b = geom.vs[port.b];
    const [px, py] = W2S(...portPosition(port));
    for (const v of [a, b]) {
      const [vx, vy] = W2S(v.x, v.y);
      const len = Math.hypot(px-vx, py-vy), dx = (px-vx)/len, dy = (py-vy)/len;
      const start = s*.10, end = len-s*.34, width = Math.max(3, s*.13);
      ctx.save(); ctx.lineCap='butt';
      ctx.beginPath(); ctx.moveTo(vx+dx*start,vy+dy*start); ctx.lineTo(vx+dx*end,vy+dy*end);
      ctx.strokeStyle='#94794e';ctx.lineWidth=width+1.5;ctx.stroke();
      ctx.strokeStyle='#d9bc84';ctx.lineWidth=width;ctx.stroke();
      ctx.strokeStyle='#a58a59';ctx.lineWidth=Math.max(.65,s*.012);
      for(let d=start+s*.10;d<end;d+=s*.12){
        const x=vx+dx*d,y=vy+dy*d;
        ctx.beginPath();ctx.moveTo(x-dy*width/2,y+dx*width/2);ctx.lineTo(x+dy*width/2,y-dx*width/2);ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save(); ctx.translate(px, py); ctx.scale(k, k);
    ctx.beginPath(); ctx.arc(0, 0, 54, 0, 7); ctx.fillStyle = '#52756230'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 50, 0, 7); ctx.fillStyle = '#fffbed'; ctx.fill();
    ctx.strokeStyle = '#a8b89a'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#536b56';
    if (port.type === '3') { ctx.font = 'bold 40px system-ui'; ctx.fillText('3:1', 0, 2); }
    else {
      const portImage = resourceImages[port.type.slice(2)];
      if(portImage?.complete && portImage.naturalWidth) ctx.drawImage(portImage,-29,-45,58,58);
      ctx.font = 'bold 29px system-ui'; ctx.fillText('2:1', 0, 31);
    }
    ctx.restore();
  }

  // —— 道路（原版木板路径 + 渐变 + 描边）——
  for (const e of S.map.edges) {
    const a = geom.vs[e.a], b = geom.vs[e.b];
    const [x1, y1] = W2S(a.x, a.y), [x2, y2] = W2S(b.x, b.y);
    if (T.edges.has(e.id)) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = `rgba(51,126,91,${0.3 + 0.4 * pulse})`;
      ctx.lineWidth = Math.max(9, s * 0.26); ctx.lineCap = 'round'; ctx.stroke();
    }
    if (!e.owner) continue;
    const owner = S.players.find(p => p.id === e.owner); if (!owner) continue;
    const [light, main, dark] = srOf(playerColor(owner.color));
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save(); ctx.translate((x1 + x2) / 2, (y1 + y2) / 2); ctx.rotate(ang + Math.PI / 2); ctx.scale(k, k);
    const g = ctx.createLinearGradient(-23, 0, 23, 0);
    g.addColorStop(0, light); g.addColorStop(.4, main); g.addColorStop(.5, main); g.addColorStop(1, light);
    ctx.strokeStyle = '#fffbed'; ctx.lineWidth = 12; ctx.lineJoin = 'round'; ctx.stroke(P_ROAD);
    ctx.fillStyle = g; ctx.fill(P_ROAD);
    ctx.strokeStyle = dark; ctx.lineWidth = 4.8; ctx.stroke(P_ROAD);
    ctx.restore();
  }

  // —— 村庄 / 城市（原版 vill/city 路径 + 径向渐变）——
  for (const p of S.players) {
    for (const vid of p.settleVerts) drawHouse(geom.vs[vid], playerColor(p.color), false);
    for (const vid of p.cityVerts) drawHouse(geom.vs[vid], playerColor(p.color), true);
  }

  // —— 放置高亮 ——
  for (const vid of T.verts) {
    const v = geom.vs[vid]; const [x, y] = W2S(v.x, v.y);
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7);
    ctx.fillStyle = `rgba(51,126,91,${0.24 * pulse + 0.14})`; ctx.fill();
    ctx.strokeStyle = `rgba(51,126,91,${0.5 + 0.5 * pulse})`; ctx.lineWidth = 5; ctx.stroke();
    ctx.restore();
  }
  for (const eid of T.edges) {
    const e = S.map.edges.find(x => x.id === eid);
    const a = geom.vs[e.a], b = geom.vs[e.b];
    const [x, y] = W2S((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.beginPath(); ctx.arc(x, y, Math.max(5, s * 0.1), 0, 7);
    ctx.fillStyle = `rgba(65,126,76,${0.6 + 0.4 * pulse})`; ctx.fill();
  }
  if (hoverTarget || pendingBuild?.target) {
    const t=pendingBuild?.target || hoverTarget;
    const point=t.kind==='vert'?geom.vs[t.id]:t.kind==='hex'?S.map.hexes.find(h=>h.id===t.id):(()=>{const e=S.map.edges.find(e=>e.id===t.id),a=geom.vs[e.a],b=geom.vs[e.b];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};})();
    const [x,y]=W2S(point.x,point.y);
    ctx.beginPath(); ctx.arc(x, y, Math.max(8, s * 0.16), 0, 7);
    ctx.strokeStyle = '#2f7459'; ctx.lineWidth = 3; ctx.stroke();
  }

  // Draw once above the board, so travel between tiles stays visible.
  const pose = robberPose();
  if (pose) {
    if (robberMotion) {
      const [tx,ty]=W2S(robberMotion.to.x,robberMotion.to.y);
      ctx.save();ctx.strokeStyle=`rgba(157,112,51,${.25+.45*pose.progress})`;ctx.lineWidth=Math.max(1.5,s*.035);
      ctx.setLineDash([s*.08,s*.06]);ctx.beginPath();ctx.arc(tx,ty,s*(.40+.12*Math.sin(Math.PI*pose.progress)),0,Math.PI*2);ctx.stroke();ctx.restore();
    }
    const [x,y]=W2S(pose.x,pose.y);
    ctx.save();ctx.translate(x,y);ctx.scale(k,k);
    ctx.fillStyle='#34403725';ctx.beginPath();ctx.ellipse(0,38,34,10,0,0,Math.PI*2);ctx.fill();
    ctx.shadowColor='#34403750';ctx.shadowBlur=12;
    ctx.fillStyle='#394a44';ctx.strokeStyle='#f0ddb4';ctx.lineWidth=5;
    ctx.fill(ROBBER_PATH);ctx.stroke(ROBBER_PATH);ctx.shadowBlur=0;
    ctx.fillStyle='#7a6241';ctx.font='18px sans-serif';ctx.fillText('强盗',0,58);ctx.restore();
  }

  function drawHouse(v, color, city) {
    if (!v) return;
    const [x, y] = W2S(v.x, v.y);
    const [light, main, dark] = srOf(color);
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-64, -64);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fffbed'; ctx.lineWidth = 11;
    if (city) { ctx.stroke(P_CITY_F2); ctx.stroke(P_CITY_F1); }
    else ctx.stroke(P_VILL_F);
    if (city) {
      const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      g.addColorStop(0, light); g.addColorStop(1, main);
      ctx.fillStyle = g; ctx.fill(P_CITY_F2);
      const g2 = ctx.createLinearGradient(0, 59, 0, 96);
      g2.addColorStop(.26, light); g2.addColorStop(.4, main);
      ctx.fillStyle = g2; ctx.fill(P_CITY_F1);
      ctx.strokeStyle = dark; ctx.lineWidth = 4.8; ctx.stroke(P_CITY_S);
    } else {
      const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
      g.addColorStop(0, light); g.addColorStop(1, main);
      ctx.fillStyle = g; ctx.fill(P_VILL_F);
      ctx.strokeStyle = dark; ctx.lineWidth = 4.8; ctx.stroke(P_VILL_S);
    }
    ctx.restore();
  }
}
let needResizeFit = false;
let lastViewportWidth = window.innerWidth;
function resetBoardView() {
  if (window.innerWidth !== lastViewportWidth) { needResizeFit = true; lastViewportWidth = window.innerWidth; }
  hoverTarget = null;
  if (S) requestAnimationFrame(drawBoard);
}
window.addEventListener('resize', resetBoardView);
window.addEventListener('orientationchange', () => { needResizeFit = true; resetBoardView(); });
new ResizeObserver(() => { if (S) drawBoard(); }).observe($('#boardwrap'));

/* 高亮存在时的脉动动画 */
setInterval(() => {
  if (!S || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t = targets();
  if (t.verts.size || t.edges.size || t.hexes.size) drawBoard();
}, 66);

/* ---------- 交互 ---------- */
function evPos(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
// 资源不足时，村庄不会出现在 legal.settlement 里，但路口本身仍是可点击的建造意图：
// 点击这些位置应提示资源缺口，绝不能因为距离相邻道路更近就改建成道路。
function blockedSettlementTargets() {
  if (!S || S.phase !== 'play' || S.viewer !== S.current || !S.rolled || S.eventPending || S.roadBuildLeft) return new Set();
  if (pickMode && pickMode !== 'settlement') return new Set();
  const legal = new Set(S.legal?.settlement || []);
  return new Set((S.legal?.settlementSites || []).filter(id => !legal.has(id)));
}
function pickAt(mx, my) {
  const T=targets(), coarse=matchMedia('(pointer: coarse)').matches, hits=[];
  const vertexRadius=Math.max(coarse?17:12,view.scale*.2);
  for(const vid of T.verts) {
    const v=geom.vs[vid], [x,y]=W2S(v.x,v.y), d=Math.hypot(mx-x,my-y);
    if(d<vertexRadius) hits.push({kind:'vert',id:vid,screen:[x,y],d});
  }
  // 资源不足的路口按“点更靠近路口还是道路圆点”来判定意图，避免抢走本想点的相邻道路。
  const blocked=blockedSettlementTargets();
  if(blocked.size) {
    let nearestRoadDot=Infinity;
    for(const eid of T.edges) {
      const e=S.map.edges.find(x=>x.id===eid), a=geom.vs[e.a], b=geom.vs[e.b];
      const [ex,ey]=W2S((a.x+b.x)/2,(a.y+b.y)/2);
      nearestRoadDot=Math.min(nearestRoadDot,Math.hypot(mx-ex,my-ey));
    }
    let blockedHit=null;
    for(const vid of blocked) {
      const v=geom.vs[vid], [x,y]=W2S(v.x,v.y), d=Math.hypot(mx-x,my-y);
      if(d<vertexRadius && d<=nearestRoadDot && (!blockedHit || d<blockedHit.d)) blockedHit={kind:'vert',id:vid,screen:[x,y],d,blocked:true};
    }
    if(blockedHit) return blockedHit;
  }
  for(const eid of T.edges) {
    const e=S.map.edges.find(x=>x.id===eid), a=geom.vs[e.a],b=geom.vs[e.b];
    const [ax,ay]=W2S(a.x,a.y),[bx,by]=W2S(b.x,b.y),d=distSeg(mx,my,ax,ay,bx,by);
    if(d<Math.max(coarse?13:9,view.scale*.15)) hits.push({kind:'edge',id:eid,screen:[(ax+bx)/2,(ay+by)/2],d:d+2});
  }
  for(const hid of T.hexes) {
    const h=S.map.hexes.find(x=>x.id===hid),[x,y]=W2S(h.x,h.y),d=Math.hypot(mx-x,my-y);
    if(d<view.scale*.86) hits.push({kind:'hex',id:hid,screen:[x,y],d});
  }
  return hits.sort((a,b)=>a.d-b.d)[0] || null;
}
function renderBuildConfirm() {
  const el=$('#buildConfirm');
  if(pendingBuild) {
    const t=targets(), target=pendingBuild.target;
    const valid=target.kind==='vert'?t.verts.has(target.id):target.kind==='edge'?t.edges.has(target.id):t.hexes.has(target.id);
    if(!valid) pendingBuild=null;
  }
  el.hidden=!pendingBuild;
  if(pendingBuild) el.innerHTML=`<span>${pendingBuild.label}</span><button class="btn primary" onclick="confirmBoardAction()">确认</button><button class="text-btn" onclick="cancelBoardAction()">取消</button>`;
}
window.confirmBoardAction=()=>{ if(pendingBuild && act(pendingBuild.action)){pendingBuild=null;renderBuildConfirm();} };
window.cancelBoardAction=()=>{pendingBuild=null;renderBuildConfirm();drawBoard();};
function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}
cv.addEventListener('mousemove', e => {
  if (!S || !geom) return;
  const [mx, my] = evPos(e);
  hoverTarget = pickAt(mx, my);
  cv.style.cursor = hoverTarget ? 'pointer' : 'default';
});
let dragBoard=null, suppressBoardClick=false;
const touchPoints=new Map();
let pinch=null;
cv.addEventListener('pointerdown',e=>{
  touchPoints.set(e.pointerId,evPos(e));
  cv.setPointerCapture(e.pointerId);
  if(touchPoints.size===1) suppressBoardClick=false;
  if(touchPoints.size===2){
    const [a,b]=[...touchPoints.values()],cx=(a[0]+b[0])/2,cy=(a[1]+b[1])/2;
    pinch={distance:Math.hypot(a[0]-b[0],a[1]-b[1]),scale:view.scale,worldX:(cx-view.ox)/view.scale,worldY:(cy-view.oy)/view.scale};
    dragBoard=null;suppressBoardClick=true;
  }
  else if(view.scale>fitScale*1.01) dragBoard={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false};
});
cv.addEventListener('pointermove',e=>{
  if(!touchPoints.has(e.pointerId))return;
  touchPoints.set(e.pointerId,evPos(e));
  if(pinch && touchPoints.size===2){
    const [a,b]=[...touchPoints.values()],cx=(a[0]+b[0])/2,cy=(a[1]+b[1])/2;
    const next=Math.max(fitScale,Math.min(fitScale*3.5,pinch.scale*Math.hypot(a[0]-b[0],a[1]-b[1])/Math.max(1,pinch.distance)));
    view.ox=cx-pinch.worldX*next;view.oy=cy-pinch.worldY*next;view.scale=next;drawBoard();return;
  }
  if(!dragBoard)return;
  const dx=e.clientX-dragBoard.x,dy=e.clientY-dragBoard.y;
  if(Math.hypot(e.clientX-dragBoard.startX,e.clientY-dragBoard.startY)>5)dragBoard.moved=true;
  if(dragBoard.moved){view.ox+=dx;view.oy+=dy;drawBoard();}
  dragBoard.x=e.clientX;dragBoard.y=e.clientY;
});
function endPointer(e){
  touchPoints.delete(e.pointerId);
  if(pinch){suppressBoardClick=true;if(touchPoints.size<2)pinch=null;}
  if(dragBoard){suppressBoardClick=dragBoard.moved;dragBoard=null;}
  if(cv.hasPointerCapture(e.pointerId))cv.releasePointerCapture(e.pointerId);
}
cv.addEventListener('pointerup',endPointer);cv.addEventListener('pointercancel',endPointer);
cv.addEventListener('contextmenu',e=>{e.preventDefault();pendingBuild=null;pickMode=null;render();});
cv.addEventListener('click',e=>{
  if(suppressBoardClick){suppressBoardClick=false;return;}
  if(!S||!geom||e.button!==0)return;
  const [mx,my]=evPos(e),t=pickAt(mx,my);
  if(!t){pendingBuild=null;renderBuildConfirm();return;}
  if(t.blocked){pendingBuild=null;renderBuildConfirm();toast(actionReason('settlement')||'资源不足，暂时无法建造村庄');return;}
  let action,label;
  if(S.phase==='setup' && activePlayer()===S.viewer){
    if(S.legal.kind==='settlement'&&t.kind==='vert'){action={type:'placeSettlement',vertex:t.id};label='在此安放村庄';}
    if(S.legal.kind==='road'&&t.kind==='edge'){action={type:'placeRoad',edge:t.id};label='在此安放道路';}
  }else if(S.needMoveRobber&&S.viewer===S.current&&t.kind==='hex'){action={type:'moveRobber',hex:t.id};label='把强盗移到这里';}
  else if(S.viewer===S.current&&!S.eventPending){
    if(t.kind==='edge'&&S.legal?.road?.includes(t.id)){action={type:'buildRoad',edge:t.id};label=S.roadBuildLeft?'免费修建道路':'修建道路 · 木1 砖1';}
    else if(t.kind==='vert'&&S.legal?.city?.includes(t.id)){action={type:'buildCity',vertex:t.id};label='升级城市 · 麦2 矿3';}
    else if(t.kind==='vert'&&S.legal?.settlement?.includes(t.id)){action={type:'buildSettlement',vertex:t.id};label='建村庄 · 木砖羊麦各1';}
  }
  if(!action)return;
  if(matchMedia('(pointer: coarse)').matches){pendingBuild={action,label,target:t};renderBuildConfirm();drawBoard();}
  else act(action);
});
