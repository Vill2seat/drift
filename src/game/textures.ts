import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBumpMap: THREE.CanvasTexture;
  asphaltTougeMap: THREE.CanvasTexture;
  asphaltPchMap: THREE.CanvasTexture;
  asphaltKamchatkaMap: THREE.CanvasTexture;
  shoulderMap: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  smokeMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  startBannerMap: THREE.CanvasTexture;
  finishBannerMap: THREE.CanvasTexture;
  driftZoneStripeMap: THREE.CanvasTexture;
  curveChevronMap: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  grilleMeshMap: THREE.CanvasTexture;
  intercoolerFinMap: THREE.CanvasTexture;
  gaugeClusterMap: THREE.CanvasTexture;
  getGaugeClusterMap: (preset: string) => THREE.CanvasTexture;
  tireSidewallMap: THREE.CanvasTexture;
  brakeRotorMap: THREE.CanvasTexture;
  serpentineBeltMap: THREE.CanvasTexture;
  brushedAlloyMap: THREE.CanvasTexture;
  carbonWeaveMap: THREE.CanvasTexture;
  showroomFloorMap: THREE.CanvasTexture;
  plateJdmMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function createRng(seedInit = 1337) {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const textures: THREE.Texture[] = [];
  const register = (t: THREE.CanvasTexture, srgb = true) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };

  const rand = createRng(1337);

  // Helper: realistic PBR asphalt variants per track biome
  const buildAsphalt = (
    baseHex: string,
    edgeColor: string,
    centerColor: string,
    doubleCenter: boolean,
    cracks: number,
  ) => {
    const [c, ctx] = makeCanvas(512, 512);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle aggregate & sheen variation patches
    for (let i = 0; i < 45; i++) {
      const px = rand() * 512;
      const py = rand() * 512;
      const r = 24 + rand() * 68;
      const g = ctx.createRadialGradient(px, py, 2, px, py, r);
      const bright = rand() > 0.5 ? 255 : 0;
      g.addColorStop(0, `rgba(${bright},${bright},${bright},0.05)`);
      g.addColorStop(1, `rgba(${bright},${bright},${bright},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }

    // Longitudinal tire polish tracks
    for (const cx of [145, 367]) {
      const g = ctx.createLinearGradient(cx - 56, 0, cx + 56, 0);
      g.addColorStop(0, 'rgba(10,12,16,0)');
      g.addColorStop(0.5, 'rgba(10,12,16,0.34)');
      g.addColorStop(1, 'rgba(10,12,16,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 56, 0, 112, 512);
    }

    // Crisp mineral aggregate grain
    for (let i = 0; i < 9500; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const shade = 36 + Math.floor(rand() * 44);
      ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},0.38)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Tar repair lines / micro-cracks
    ctx.strokeStyle = 'rgba(12,14,18,0.45)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < cracks; i++) {
      let x = 40 + rand() * 432;
      let y = rand() * 512;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (rand() - 0.5) * 32;
        y += 14 + rand() * 28;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Edge lines
    ctx.fillStyle = edgeColor;
    ctx.fillRect(16, 0, 11, 512);
    ctx.fillRect(485, 0, 11, 512);

    // Center line(s)
    ctx.fillStyle = centerColor;
    if (doubleCenter) {
      ctx.fillRect(244, 0, 8, 512);
      ctx.fillRect(260, 0, 8, 512);
    } else {
      for (let y = 20; y < 512; y += 128) {
        ctx.fillRect(250, y, 12, 72);
      }
    }

    const t = register(new THREE.CanvasTexture(c));
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  };

  const asphaltMap = buildAsphalt('#353941', 'rgba(240,238,228,0.88)', '#e5a93c', false, 6);
  const asphaltTougeMap = buildAsphalt('#24272d', 'rgba(230,230,226,0.72)', '#f59e0b', true, 10);
  const asphaltPchMap = buildAsphalt('#3d4045', 'rgba(245,244,236,0.9)', '#eab308', true, 4);
  const asphaltKamchatkaMap = buildAsphalt('#2d3138', 'rgba(218,224,232,0.68)', '#e2e8f0', false, 12);

  // Asphalt micro-bump map (linear data!)
  const [abCanvas, abCtx] = makeCanvas(256, 256);
  abCtx.fillStyle = '#808080';
  abCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 11000; i++) {
    const v = 92 + Math.floor(rand() * 88);
    abCtx.fillStyle = `rgb(${v},${v},${v})`;
    abCtx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  const asphaltBumpMap = register(new THREE.CanvasTexture(abCanvas), false);
  asphaltBumpMap.wrapS = THREE.RepeatWrapping;
  asphaltBumpMap.wrapT = THREE.RepeatWrapping;

  // Shoulder gravel / volcanic / sand texture
  const [sCanvas, sCtx] = makeCanvas(256, 256);
  sCtx.fillStyle = '#6f6556';
  sCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3800; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 64 + Math.floor(rand() * 76);
    sCtx.fillStyle = `rgb(${v + 10},${v},${v - 14})`;
    const sz = 1 + rand() * 3.5;
    sCtx.fillRect(x, y, sz, sz);
  }
  const shoulderMap = register(new THREE.CanvasTexture(sCanvas));
  shoulderMap.wrapS = THREE.RepeatWrapping;
  shoulderMap.wrapT = THREE.RepeatWrapping;

  // Stratified mountain rock texture
  const [rkCanvas, rkCtx] = makeCanvas(256, 256);
  rkCtx.fillStyle = '#6b6761';
  rkCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 6) {
    const v = 78 + Math.floor(rand() * 48);
    rkCtx.fillStyle = `rgba(${v + 4},${v},${v - 6},0.65)`;
    rkCtx.fillRect(0, y, 256, 3 + rand() * 6);
  }
  for (let i = 0; i < 1600; i++) {
    const v = 50 + Math.floor(rand() * 90);
    rkCtx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    rkCtx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 4, 2);
  }
  const rockMap = register(new THREE.CanvasTexture(rkCanvas));
  rockMap.wrapS = THREE.RepeatWrapping;
  rockMap.wrapT = THREE.RepeatWrapping;

  // Tire smoke puff
  const [mCanvas, mCtx] = makeCanvas(128, 128);
  const grad = mCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(246, 245, 242, 0.92)');
  grad.addColorStop(0.45, 'rgba(232, 232, 228, 0.54)');
  grad.addColorStop(0.8, 'rgba(210, 212, 216, 0.16)');
  grad.addColorStop(1, 'rgba(200, 204, 210, 0)');
  mCtx.fillStyle = grad;
  mCtx.fillRect(0, 0, 128, 128);
  const smokeMap = register(new THREE.CanvasTexture(mCanvas));

  // Soft oval contact shadow beneath vehicle
  const [cCanvas, cCtx] = makeCanvas(128, 256);
  cCtx.clearRect(0, 0, 128, 256);
  const cGrad = cCtx.createRadialGradient(64, 128, 14, 64, 128, 60);
  cGrad.addColorStop(0, 'rgba(0,0,0,0.82)');
  cGrad.addColorStop(0.58, 'rgba(0,0,0,0.46)');
  cGrad.addColorStop(1, 'rgba(0,0,0,0)');
  cCtx.save();
  cCtx.scale(1, 2);
  cCtx.fillStyle = cGrad;
  cCtx.fillRect(0, 0, 128, 128);
  cCtx.restore();
  const contactShadowMap = register(new THREE.CanvasTexture(cCanvas));

  // Start & Finish gantry banners
  const buildBanner = (text: string, accent: string, checkered: boolean) => {
    const [bCanvas, bCtx] = makeCanvas(1024, 160);
    bCtx.fillStyle = '#0f131a';
    bCtx.fillRect(0, 0, 1024, 160);
    if (checkered) {
      const sq = 20;
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 52; col++) {
          bCtx.fillStyle = (row + col) % 2 === 0 ? '#f3f4f6' : '#0f131a';
          bCtx.fillRect(col * sq, row * sq, sq, sq);
          bCtx.fillRect(col * sq, 120 + row * sq, sq, sq);
        }
      }
    } else {
      bCtx.fillStyle = accent;
      bCtx.fillRect(0, 0, 1024, 16);
      bCtx.fillRect(0, 144, 1024, 16);
    }
    bCtx.fillStyle = '#f9fafb';
    bCtx.font = 'bold 58px "Chakra Petch", sans-serif';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillText(text, 512, 82);
    return register(new THREE.CanvasTexture(bCanvas));
  };

  const startBannerMap = buildBanner('STREET DRIFT  ·  START', '#f59e0b', false);
  const finishBannerMap = buildBanner('FINISH  ·  SECTOR', '#22c55e', true);

  // Drift zone painted tarmac chevron strip
  const [dCanvas, dCtx] = makeCanvas(128, 256);
  dCtx.clearRect(0, 0, 128, 256);
  dCtx.fillStyle = 'rgba(245, 158, 11, 0.85)';
  for (let y = 0; y < 256; y += 64) {
    dCtx.beginPath();
    dCtx.moveTo(16, y + 48);
    dCtx.lineTo(64, y + 8);
    dCtx.lineTo(112, y + 48);
    dCtx.lineTo(94, y + 58);
    dCtx.lineTo(64, y + 32);
    dCtx.lineTo(34, y + 58);
    dCtx.closePath();
    dCtx.fill();
  }
  const driftZoneStripeMap = register(new THREE.CanvasTexture(dCanvas));
  driftZoneStripeMap.wrapS = THREE.ClampToEdgeWrapping;
  driftZoneStripeMap.wrapT = THREE.RepeatWrapping;

  // Curve warning chevron sign texture
  const [cvCanvas, cvCtx] = makeCanvas(128, 128);
  cvCtx.fillStyle = '#111827';
  cvCtx.fillRect(0, 0, 128, 128);
  cvCtx.fillStyle = '#f59e0b';
  cvCtx.beginPath();
  cvCtx.moveTo(22, 16);
  cvCtx.lineTo(74, 16);
  cvCtx.lineTo(112, 64);
  cvCtx.lineTo(74, 112);
  cvCtx.lineTo(22, 112);
  cvCtx.lineTo(62, 64);
  cvCtx.closePath();
  cvCtx.fill();
  const curveChevronMap = register(new THREE.CanvasTexture(cvCanvas));

  // Tire tread texture (realistic sport summer diagonal sipes)
  const [ttCanvas, ttCtx] = makeCanvas(256, 256);
  ttCtx.fillStyle = '#181a1f';
  ttCtx.fillRect(0, 0, 256, 256);
  // Circumferential grooves
  ttCtx.fillStyle = '#0c0d10';
  for (const gx of [46, 98, 158, 210]) {
    ttCtx.fillRect(gx - 5, 0, 10, 256);
  }
  // Angled shoulder blocks
  ttCtx.strokeStyle = '#0c0d10';
  ttCtx.lineWidth = 4;
  for (let y = 0; y < 256; y += 22) {
    ttCtx.beginPath();
    ttCtx.moveTo(0, y);
    ttCtx.lineTo(42, y + 12);
    ttCtx.moveTo(256, y);
    ttCtx.lineTo(214, y + 12);
    ttCtx.moveTo(52, y + 8);
    ttCtx.lineTo(94, y);
    ttCtx.moveTo(162, y);
    ttCtx.lineTo(204, y + 8);
    ttCtx.stroke();
  }
  const tireTreadMap = register(new THREE.CanvasTexture(ttCanvas));
  tireTreadMap.wrapS = THREE.ClampToEdgeWrapping;
  tireTreadMap.wrapT = THREE.RepeatWrapping;
  tireTreadMap.repeat.set(1, 5);

  // Dark honeycomb bumper grille mesh
  const [gmCanvas, gmCtx] = makeCanvas(128, 128);
  gmCtx.fillStyle = '#0b0d11';
  gmCtx.fillRect(0, 0, 128, 128);
  gmCtx.strokeStyle = '#272c36';
  gmCtx.lineWidth = 2;
  for (let y = 0; y <= 128; y += 16) {
    for (let x = 0; x <= 128; x += 16) {
      gmCtx.strokeRect(x + ((y / 16) % 2) * 8, y, 14, 14);
    }
  }
  const grilleMeshMap = register(new THREE.CanvasTexture(gmCanvas));
  grilleMeshMap.wrapS = THREE.RepeatWrapping;
  grilleMeshMap.wrapT = THREE.RepeatWrapping;
  grilleMeshMap.repeat.set(3, 1);

  // Front-mount intercooler / radiator fins
  const [icCanvas, icCtx] = makeCanvas(256, 128);
  icCtx.fillStyle = '#9aa3ad';
  icCtx.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y += 8) {
    icCtx.fillStyle = y % 16 === 0 ? '#cbd5e1' : '#6b7280';
    icCtx.fillRect(0, y, 256, 5);
  }
  icCtx.strokeStyle = 'rgba(30,36,44,0.45)';
  icCtx.lineWidth = 1;
  for (let x = 0; x < 256; x += 6) {
    icCtx.beginPath();
    icCtx.moveTo(x, 0);
    icCtx.lineTo(x, 128);
    icCtx.stroke();
  }
  const intercoolerFinMap = register(new THREE.CanvasTexture(icCanvas));

  // Glowing JDM instrument cluster texture (tachometer + speedometer)
  const [gcCanvas, gcCtx] = makeCanvas(512, 160);
  gcCtx.fillStyle = '#07090d';
  gcCtx.fillRect(0, 0, 512, 160);
  const drawDial = (cx: number, cy: number, r: number, redFrom: number, label: string) => {
    gcCtx.strokeStyle = '#334155';
    gcCtx.lineWidth = 5;
    gcCtx.beginPath();
    gcCtx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25);
    gcCtx.stroke();
    gcCtx.strokeStyle = '#ef4444';
    gcCtx.lineWidth = 6;
    gcCtx.beginPath();
    gcCtx.arc(cx, cy, r - 2, Math.PI * (0.75 + redFrom * 1.5), Math.PI * 2.25);
    gcCtx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.75 + (i / 10) * 1.5);
      gcCtx.strokeStyle = i >= Math.round(redFrom * 10) ? '#f87171' : '#e2e8f0';
      gcCtx.lineWidth = 3;
      gcCtx.beginPath();
      gcCtx.moveTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14));
      gcCtx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
      gcCtx.stroke();
    }
    // Amber needle
    const na = Math.PI * (0.75 + 0.32 * 1.5);
    gcCtx.strokeStyle = '#f59e0b';
    gcCtx.lineWidth = 4;
    gcCtx.beginPath();
    gcCtx.moveTo(cx, cy);
    gcCtx.lineTo(cx + Math.cos(na) * (r - 16), cy + Math.sin(na) * (r - 16));
    gcCtx.stroke();
    gcCtx.fillStyle = '#94a3b8';
    gcCtx.font = 'bold 14px sans-serif';
    gcCtx.textAlign = 'center';
    gcCtx.fillText(label, cx, cy + 30);
  };
  drawDial(135, 86, 58, 0.78, 'RPM ×1000');
  drawDial(275, 86, 54, 0.9, 'KM/H');
  // Small fuel & temp gauges
  gcCtx.fillStyle = '#1e293b';
  gcCtx.fillRect(380, 44, 92, 74);
  gcCtx.fillStyle = '#f59e0b';
  gcCtx.fillRect(392, 62, 68, 8);
  gcCtx.fillStyle = '#38bdf8';
  gcCtx.fillRect(392, 86, 48, 8);
  const gaugeClusterMap = register(new THREE.CanvasTexture(gcCanvas));

  // Showroom polished concrete tile floor texture
  const [sfCanvas, sfCtx] = makeCanvas(512, 512);
  sfCtx.fillStyle = '#1b1f27';
  sfCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 60; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const r = 30 + rand() * 80;
    const g = sfCtx.createRadialGradient(px, py, 2, px, py, r);
    const v = rand() > 0.5 ? 52 : 16;
    g.addColorStop(0, `rgba(${v},${v + 4},${v + 10},0.16)`);
    g.addColorStop(1, `rgba(${v},${v + 4},${v + 10},0)`);
    sfCtx.fillStyle = g;
    sfCtx.fillRect(px - r, py - r, r * 2, r * 2);
  }
  sfCtx.strokeStyle = 'rgba(255,255,255,0.06)';
  sfCtx.lineWidth = 2;
  sfCtx.strokeRect(0, 0, 256, 256);
  sfCtx.strokeRect(256, 0, 256, 256);
  sfCtx.strokeRect(0, 256, 256, 256);
  sfCtx.strokeRect(256, 256, 256, 256);
  const showroomFloorMap = register(new THREE.CanvasTexture(sfCanvas));
  showroomFloorMap.wrapS = THREE.RepeatWrapping;
  showroomFloorMap.wrapT = THREE.RepeatWrapping;
  showroomFloorMap.repeat.set(8, 8);

  // JDM-inspired stylized rear license plate
  const [plCanvas, plCtx] = makeCanvas(256, 128);
  plCtx.fillStyle = '#f1f5f9';
  plCtx.fillRect(0, 0, 256, 128);
  plCtx.strokeStyle = '#14532d';
  plCtx.lineWidth = 6;
  plCtx.strokeRect(4, 4, 248, 120);
  plCtx.fillStyle = '#14532d';
  plCtx.font = 'bold 24px sans-serif';
  plCtx.textAlign = 'center';
  plCtx.fillText('SDO 300', 128, 38);
  plCtx.font = 'bold 54px "Chakra Petch", monospace';
  plCtx.fillText('07-99', 128, 96);
  const plateJdmMap = register(new THREE.CanvasTexture(plCanvas));

  // Tire sidewall texture (subtle radial ribs + tire spec markings)
  const [swCanvas, swCtx] = makeCanvas(512, 512);
  swCtx.fillStyle = '#15171c';
  swCtx.fillRect(0, 0, 512, 512);
  const drawRingText = (text: string, radius: number, startAngle: number, step: number, color: string) => {
    swCtx.save();
    swCtx.translate(256, 256);
    swCtx.fillStyle = color;
    swCtx.font = 'bold 20px "Chakra Petch", sans-serif';
    swCtx.textAlign = 'center';
    swCtx.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      const a = startAngle + i * step;
      swCtx.save();
      swCtx.rotate(a);
      swCtx.fillText(text[i], 0, -radius);
      swCtx.restore();
    }
    swCtx.restore();
  };
  swCtx.strokeStyle = '#20242c';
  swCtx.lineWidth = 4;
  swCtx.beginPath();
  swCtx.arc(256, 256, 212, 0, Math.PI * 2);
  swCtx.stroke();
  swCtx.beginPath();
  swCtx.arc(256, 256, 178, 0, Math.PI * 2);
  swCtx.stroke();
  drawRingText('POTENZA  RE-01', 195, -0.55, 0.088, 'rgba(205,212,222,0.52)');
  drawRingText('RADIAL TUBELESS  SPORT', 195, Math.PI - 0.85, 0.082, 'rgba(148,163,184,0.34)');
  const tireSidewallMap = register(new THREE.CanvasTexture(swCanvas));

  // Brake rotor radial brushed steel + ventilation slots
  const [brCanvas, brCtx] = makeCanvas(256, 256);
  brCtx.fillStyle = '#8b95a3';
  brCtx.fillRect(0, 0, 256, 256);
  brCtx.translate(128, 128);
  for (let r = 46; r < 126; r += 2) {
    const shade = 118 + Math.floor(rand() * 48);
    brCtx.strokeStyle = `rgb(${shade},${shade + 4},${shade + 10})`;
    brCtx.lineWidth = 1.6;
    brCtx.beginPath();
    brCtx.arc(0, 0, r, 0, Math.PI * 2);
    brCtx.stroke();
  }
  // Subtle cooling slots
  brCtx.strokeStyle = 'rgba(22,26,34,0.65)';
  brCtx.lineWidth = 2.6;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    brCtx.beginPath();
    brCtx.moveTo(Math.cos(a) * 58, Math.sin(a) * 58);
    brCtx.lineTo(Math.cos(a + 0.24) * 114, Math.sin(a + 0.24) * 114);
    brCtx.stroke();
  }
  // Center mounting hat dark shadow ring
  brCtx.fillStyle = '#2d333d';
  brCtx.beginPath();
  brCtx.arc(0, 0, 48, 0, Math.PI * 2);
  brCtx.fill();
  const brakeRotorMap = register(new THREE.CanvasTexture(brCanvas));

  // Serpentine ribbed belt texture
  const [btCanvas, btCtx] = makeCanvas(128, 128);
  btCtx.fillStyle = '#121418';
  btCtx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 16) {
    btCtx.fillStyle = '#272b34';
    btCtx.fillRect(x, 0, 8, 128);
  }
  const serpentineBeltMap = register(new THREE.CanvasTexture(btCanvas));
  serpentineBeltMap.wrapS = THREE.RepeatWrapping;
  serpentineBeltMap.wrapT = THREE.RepeatWrapping;
  serpentineBeltMap.repeat.set(2, 6);

  // Subtle brushed aluminum texture for valve covers / intakes / strut bars
  const [baCanvas, baCtx] = makeCanvas(256, 256);
  baCtx.fillStyle = '#c8d0da';
  baCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = 180 + Math.floor(rand() * 40);
    baCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    baCtx.fillRect(0, y, 256, 1);
  }
  const brushedAlloyMap = register(new THREE.CanvasTexture(baCanvas));
  brushedAlloyMap.wrapS = THREE.RepeatWrapping;
  brushedAlloyMap.wrapT = THREE.RepeatWrapping;

  // Carbon weave texture (for interior trims / diffuser)
  const [cwCanvas, cwCtx] = makeCanvas(64, 64);
  cwCtx.fillStyle = '#161920';
  cwCtx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      cwCtx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#242934' : '#12151b';
      cwCtx.fillRect(x, y, 7, 7);
    }
  }
  const carbonWeaveMap = register(new THREE.CanvasTexture(cwCanvas));
  carbonWeaveMap.wrapS = THREE.RepeatWrapping;
  carbonWeaveMap.wrapT = THREE.RepeatWrapping;
  carbonWeaveMap.repeat.set(6, 6);

  // Per-model cached JDM instrument cluster generator
  const clusterCache = new Map<string, THREE.CanvasTexture>();
  const getGaugeClusterMap = (preset: string): THREE.CanvasTexture => {
    const existing = clusterCache.get(preset);
    if (existing) return existing;

    const [cc, cctx] = makeCanvas(512, 160);
    cctx.fillStyle = '#07090d';
    cctx.fillRect(0, 0, 512, 160);

    const drawAnalogDial = (
      cx: number,
      cy: number,
      r: number,
      redFrom: number,
      label: string,
      faceBg: string,
      tickColor: string,
      needleColor: string,
      ringColor: string,
      needleFrac = 0.22,
    ) => {
      cctx.fillStyle = faceBg;
      cctx.beginPath();
      cctx.arc(cx, cy, r, 0, Math.PI * 2);
      cctx.fill();
      cctx.strokeStyle = ringColor;
      cctx.lineWidth = 4;
      cctx.beginPath();
      cctx.arc(cx, cy, r, 0, Math.PI * 2);
      cctx.stroke();

      cctx.strokeStyle = '#ef4444';
      cctx.lineWidth = 6;
      cctx.beginPath();
      cctx.arc(cx, cy, r - 6, Math.PI * (0.75 + redFrom * 1.5), Math.PI * 2.25);
      cctx.stroke();

      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * (0.75 + (i / 10) * 1.5);
        cctx.strokeStyle = i >= Math.round(redFrom * 10) ? '#f87171' : tickColor;
        cctx.lineWidth = i % 2 === 0 ? 3.5 : 2;
        cctx.beginPath();
        cctx.moveTo(cx + Math.cos(a) * (r - 15), cy + Math.sin(a) * (r - 15));
        cctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
        cctx.stroke();
      }
      const na = Math.PI * (0.75 + needleFrac * 1.5);
      cctx.strokeStyle = needleColor;
      cctx.lineWidth = 4;
      cctx.beginPath();
      cctx.moveTo(cx, cy);
      cctx.lineTo(cx + Math.cos(na) * (r - 14), cy + Math.sin(na) * (r - 14));
      cctx.stroke();
      cctx.fillStyle = '#0f172a';
      cctx.beginPath();
      cctx.arc(cx, cy, 6, 0, Math.PI * 2);
      cctx.fill();
      cctx.fillStyle = tickColor;
      cctx.font = 'bold 12px sans-serif';
      cctx.textAlign = 'center';
      cctx.fillText(label, cx, cy + 28);
    };

    if (preset === 's2000') {
      // Iconic Honda S2000 AP1 digital sweeping orange LED tach bar!
      cctx.fillStyle = '#050608';
      cctx.fillRect(10, 12, 492, 136);
      for (let i = 0; i < 36; i++) {
        const x = 34 + i * 12.2;
        const arcY = 58 - Math.sin((i / 35) * Math.PI) * 28;
        cctx.fillStyle = i < 12 ? '#f59e0b' : i < 28 ? '#334155' : '#ef4444';
        cctx.fillRect(x, arcY, 9, 20 + (i / 35) * 10);
      }
      cctx.fillStyle = '#fb923c';
      cctx.font = 'bold 54px "Chakra Petch", monospace';
      cctx.textAlign = 'center';
      cctx.fillText('0', 256, 122);
      cctx.fillStyle = '#94a3b8';
      cctx.font = 'bold 13px sans-serif';
      cctx.fillText('KM/H   ·   9000 RPM REDLINE', 256, 144);
    } else if (preset === 'a80') {
      // Supra MK4 iconic huge central tach + flanking speedo/fuel pods
      drawAnalogDial(110, 84, 48, 0.9, 'KM/H', '#0b0e14', '#e2e8f0', '#f97316', '#334155', 0.08);
      drawAnalogDial(256, 82, 64, 0.78, 'RPM ×1000', '#0b0e14', '#f8fafc', '#ef4444', '#64748b', 0.16);
      drawAnalogDial(402, 84, 48, 0.85, 'BOOST/OIL', '#0b0e14', '#cbd5e1', '#f59e0b', '#334155', 0.45);
    } else if (preset === 'fd' || preset === 'fc') {
      const face = preset === 'fd' ? '#0e131b' : '#120d0a';
      const tick = preset === 'fd' ? '#86efac' : '#fdba74';
      const needle = preset === 'fd' ? '#f8fafc' : '#fb923c';
      drawAnalogDial(120, 84, 48, 0.92, 'KM/H', face, tick, needle, '#475569', 0.05);
      drawAnalogDial(256, 82, 62, 0.8, 'ROTARY RPM', face, tick, '#ef4444', '#94a3b8', 0.14);
      drawAnalogDial(392, 84, 48, 0.88, preset === 'fd' ? 'PRESS' : 'BOOST', face, tick, needle, '#475569', 0.5);
    } else if (preset === 'jzx100' || preset === 'jzx90') {
      // Toyota Optitron bright white / amber needles
      const face = preset === 'jzx100' ? '#13171f' : '#0b0f14';
      drawAnalogDial(135, 84, 56, 0.78, 'RPM ×1000', face, '#ffffff', '#f97316', '#94a3b8', 0.13);
      drawAnalogDial(276, 84, 56, 0.9, 'KM/H', face, '#ffffff', '#f97316', '#94a3b8', 0.06);
      drawAnalogDial(404, 84, 42, 0.88, 'FUEL/TMP', face, '#e2e8f0', '#f97316', '#64748b', 0.6);
    } else if (preset === 'r34' || preset === 'r33' || preset === 'r32') {
      const ring = preset === 'r34' ? '#38bdf8' : '#475569';
      drawAnalogDial(125, 84, 55, 0.78, 'RPM ×1000', '#0a0d14', '#bae6fd', '#f43f5e', ring, 0.14);
      drawAnalogDial(265, 84, 55, 0.9, 'KM/H', '#0a0d14', '#e0f2fe', '#f43f5e', ring, 0.05);
      drawAnalogDial(398, 84, 44, 0.84, 'BOOST', '#0a0d14', '#93c5fd', '#f59e0b', ring, 0.42);
    } else if (preset === 's15') {
      // S15 silver-faced Spec-R cluster!
      drawAnalogDial(140, 84, 56, 0.82, 'RPM ×1000', '#cbd5e1', '#0f172a', '#dc2626', '#475569', 0.14);
      drawAnalogDial(278, 84, 56, 0.9, 'KM/H', '#cbd5e1', '#0f172a', '#dc2626', '#475569', 0.06);
      drawAnalogDial(406, 84, 40, 0.85, 'TMP/F', '#cbd5e1', '#1e293b', '#dc2626', '#475569', 0.55);
    } else if (preset === 'ae86') {
      // Classic 80s amber wedge cluster
      drawAnalogDial(140, 84, 56, 0.76, 'RPM ×1000', '#110d0a', '#fcd34d', '#f97316', '#78350f', 0.15);
      drawAnalogDial(276, 84, 54, 0.9, 'KM/H', '#110d0a', '#fcd34d', '#f97316', '#78350f', 0.05);
      drawAnalogDial(402, 84, 40, 0.82, 'OIL/CHG', '#110d0a', '#fde68a', '#f97316', '#78350f', 0.55);
    } else if (preset === 'na') {
      // Classic chrome-bezel MX-5 roadster dials
      drawAnalogDial(140, 84, 56, 0.78, 'RPM ×1000', '#090f0c', '#86efac', '#f59e0b', '#cbd5e1', 0.14);
      drawAnalogDial(278, 84, 54, 0.9, 'KM/H', '#090f0c', '#86efac', '#f59e0b', '#cbd5e1', 0.05);
      drawAnalogDial(404, 84, 40, 0.85, 'OIL/TMP', '#090f0c', '#bbf7d0', '#f59e0b', '#cbd5e1', 0.52);
    } else {
      drawAnalogDial(135, 86, 58, 0.78, 'RPM ×1000', '#090c12', '#e2e8f0', '#f59e0b', '#475569', 0.14);
      drawAnalogDial(275, 86, 54, 0.9, 'KM/H', '#090c12', '#e2e8f0', '#f59e0b', '#475569', 0.05);
      drawAnalogDial(404, 84, 42, 0.85, 'TMP/F', '#090c12', '#cbd5e1', '#38bdf8', '#475569', 0.55);
    }

    const tex = register(new THREE.CanvasTexture(cc));
    clusterCache.set(preset, tex);
    return tex;
  };

  return {
    asphaltMap,
    asphaltBumpMap,
    asphaltTougeMap,
    asphaltPchMap,
    asphaltKamchatkaMap,
    shoulderMap,
    rockMap,
    smokeMap,
    contactShadowMap,
    startBannerMap,
    finishBannerMap,
    driftZoneStripeMap,
    curveChevronMap,
    tireTreadMap,
    grilleMeshMap,
    intercoolerFinMap,
    gaugeClusterMap,
    getGaugeClusterMap,
    tireSidewallMap,
    brakeRotorMap,
    serpentineBeltMap,
    brushedAlloyMap,
    carbonWeaveMap,
    showroomFloorMap,
    plateJdmMap,
    dispose: () => {
      textures.forEach((t) => t.dispose());
    },
  };
}
