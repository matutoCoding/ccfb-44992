// src/color/spectrum.ts
var LAMBDA_MIN = 400;
var LAMBDA_STEP = 10;
var N_BANDS = 31;
var WAVELENGTHS = Array.from(
  { length: N_BANDS },
  (_, i) => LAMBDA_MIN + i * LAMBDA_STEP
);
function makeSpectrum(fill = 0) {
  return new Float64Array(N_BANDS).fill(fill);
}
function g(lambda, mu, s1, s2) {
  const t = (lambda - mu) * (lambda < mu ? 1 / s1 : 1 / s2);
  return Math.exp(-0.5 * t * t);
}
function cmfX(lambda) {
  return 1.056 * g(lambda, 599.8, 37.9, 31) + 0.362 * g(lambda, 442, 16, 26.7) - 0.065 * g(lambda, 501.1, 20.4, 26.2);
}
function cmfY(lambda) {
  return 0.821 * g(lambda, 568.8, 46.9, 40.5) + 0.286 * g(lambda, 530.9, 16.3, 31.1);
}
function cmfZ(lambda) {
  return 1.217 * g(lambda, 437, 11.8, 36) + 0.681 * g(lambda, 459, 26, 13.8);
}
var CMF_X = new Float64Array(WAVELENGTHS.map(cmfX));
var CMF_Y = new Float64Array(WAVELENGTHS.map(cmfY));
var CMF_Z = new Float64Array(WAVELENGTHS.map(cmfZ));
function planckSPD(T) {
  const c2 = 14388e3;
  const out = makeSpectrum();
  let max = 0;
  for (let i = 0; i < N_BANDS; i++) {
    const l = WAVELENGTHS[i];
    const v = 1 / (Math.pow(l, 5) * (Math.exp(c2 / (l * T)) - 1));
    out[i] = v;
    if (v > max) max = v;
  }
  for (let i = 0; i < N_BANDS; i++) out[i] /= max;
  return out;
}
function emissionPeak(spd, mu, sigma, amp) {
  for (let i = 0; i < N_BANDS; i++) {
    const d = (WAVELENGTHS[i] - mu) / sigma;
    spd[i] += amp * Math.exp(-0.5 * d * d);
  }
}
function makeIlluminants() {
  const d65 = planckSPD(6504);
  const warm = planckSPD(3e3);
  const office = planckSPD(6500);
  for (let i = 0; i < N_BANDS; i++) office[i] *= 0.55;
  emissionPeak(office, 436, 4, 0.55);
  emissionPeak(office, 546, 5, 0.75);
  emissionPeak(office, 611, 6, 0.85);
  let m = 0;
  for (let i = 0; i < N_BANDS; i++) if (office[i] > m) m = office[i];
  for (let i = 0; i < N_BANDS; i++) office[i] /= m;
  return [
    { id: "D65", name: "D65 \u65E5\u5149", description: "\u6807\u51C6\u65E5\u5149(6504K \u9ED1\u4F53\u8FD1\u4F3C),\u914D\u8272\u57FA\u51C6\u5149\u6E90", spd: d65 },
    { id: "WARM", name: "\u5E97\u5185\u6696\u5149 3000K", description: "\u6696\u767D\u5C04\u706F/\u5364\u7D20\u706F,\u957F\u6CE2\u504F\u591A", spd: warm },
    { id: "OFFICE", name: "\u529E\u516C\u5BA4\u51B7\u767D\u8367\u5149\u706F", description: "6500K \u4E09\u57FA\u8272\u8367\u5149\u706F,\u5E26\u7A84\u5E26\u53D1\u5C04\u5CF0,\u6700\u5BB9\u6613\u66B4\u9732\u540C\u8272\u5F02\u8C31", spd: office }
  ];
}
var ILLUMINANTS = makeIlluminants();
var ILLUMINANT_MAP = new Map(ILLUMINANTS.map((i) => [i.id, i]));
function spectrumToXYZ(R, illum) {
  let X = 0, Y = 0, Z = 0, k = 0;
  for (let i = 0; i < N_BANDS; i++) {
    const s = illum.spd[i];
    X += R[i] * s * CMF_X[i];
    Y += R[i] * s * CMF_Y[i];
    Z += R[i] * s * CMF_Z[i];
    k += s * CMF_Y[i];
  }
  const f2 = 100 / k;
  return [X * f2, Y * f2, Z * f2];
}
function whitePoint(illum) {
  const R = makeSpectrum(1);
  return spectrumToXYZ(R, illum);
}

// src/color/km.ts
function reflectanceToKS(R) {
  R = Math.max(R, 1e-4);
  return (1 - R) * (1 - R) / (2 * R);
}
function ksToReflectance(ks) {
  ks = Math.max(0, ks);
  return 1 + ks - Math.sqrt(ks * ks + 2 * ks);
}
function mixKS(pigments2, weights) {
  const ks = makeSpectrum();
  let wSum = 0;
  for (let i = 0; i < weights.length; i++) wSum += weights[i];
  if (wSum <= 0) return ks;
  for (let i = 0; i < pigments2.length; i++) {
    const w = weights[i] / wSum;
    if (w === 0) continue;
    const p = pigments2[i];
    for (let j = 0; j < N_BANDS; j++) {
      const s = Math.max(p.S[j], 1e-6);
      ks[j] += w * (p.K[j] / s);
    }
  }
  return ks;
}
function mixReflectance(pigments2, weights) {
  const ks = mixKS(pigments2, weights);
  const R = makeSpectrum();
  for (let j = 0; j < N_BANDS; j++) R[j] = ksToReflectance(ks[j]);
  return R;
}

// src/color/pigments.ts
function edge(lambda, edgeNm, width, lo, hi) {
  const t = 1 / (1 + Math.exp(-(lambda - edgeNm) / width));
  return lo + (hi - lo) * t;
}
function dip(lambda, mu, sigma, depth) {
  const d = (lambda - mu) / sigma;
  return 1 - depth * Math.exp(-0.5 * d * d);
}
var SPECS = [
  {
    id: "ti-white",
    name: "\u949B\u767D\u6D46",
    code: "PW-01",
    scatter: 1,
    curve: () => 0.93,
    note: "\u906E\u76D6\u529B\u6700\u5F3A,\u8C03\u660E\u5EA6\u4E3B\u529B;\u8FC7\u91CF\u4F1A\u53D1\u7070\u53D1\u8721"
  },
  {
    id: "yellow-oxide",
    name: "\u9EC4\u6C27\u5316\u94C1\u6D46",
    code: "PY-42",
    scatter: 0.45,
    curve: (l) => edge(l, 520, 18, 0.06, 0.72) * dip(l, 430, 25, 0.4),
    note: "\u80A4\u8272\u4E3B\u9EC4,\u4E9A\u6D32\u80A4\u8272\u7528\u91CF\u6700\u5927"
  },
  {
    id: "red-oxide",
    name: "\u7EA2\u6C27\u5316\u94C1\u6D46",
    code: "PR-101",
    scatter: 0.4,
    curve: (l) => edge(l, 590, 14, 0.05, 0.58) * dip(l, 480, 40, 0.5),
    note: "\u80A4\u8272\u4E3B\u7EA2,\u6696\u8C03\u6765\u6E90"
  },
  {
    id: "capillary-red",
    name: "\u6BDB\u7EC6\u8840\u7BA1\u7EA2\u6D46",
    code: "PR-112",
    scatter: 0.25,
    curve: (l) => edge(l, 605, 10, 0.04, 0.75) * dip(l, 530, 30, 0.55),
    note: "\u6307\u5C16/\u8033\u5782\u900F\u7EA2\u3001\u8840\u8272\u5C42\u4E13\u7528,\u900F\u660E\u5EA6\u9AD8"
  },
  {
    id: "burnt-umber",
    name: "\u8D6D\u77F3\u68D5\u6D46",
    code: "PBr-7",
    scatter: 0.35,
    curve: (l) => edge(l, 560, 30, 0.05, 0.16),
    note: "\u538B\u6DF1\u3001\u8C03\u8910,\u6DF1\u80A4\u8272\u4E3B\u529B"
  },
  {
    id: "carbon-black",
    name: "\u70AD\u9ED1\u6D46",
    code: "PBk-7",
    scatter: 0.2,
    curve: () => 0.035,
    note: "\u5FAE\u91CF\u964D\u660E\u5EA6,\u624B\u8981\u7A33,\u5B81\u5C11\u52FF\u591A"
  },
  {
    id: "ultramarine",
    name: "\u7FA4\u9752\u6D46",
    code: "PB-29",
    scatter: 0.3,
    curve: (l) => 0.06 + 0.5 * Math.exp(-0.5 * Math.pow((l - 455) / 35, 2)) + (l > 650 ? 0.08 : 0),
    note: "\u8C03\u51B7\u8C03\u3001\u9759\u8109\u533A\u6CDB\u9752,\u5FAE\u91CF\u4F7F\u7528"
  },
  {
    id: "violet",
    name: "\u6C38\u56FA\u7D2B\u6D46",
    code: "PV-23",
    scatter: 0.28,
    curve: (l) => 0.05 + 0.35 * Math.exp(-0.5 * Math.pow((l - 430) / 30, 2)) + 0.3 * Math.exp(-0.5 * Math.pow((l - 690) / 40, 2)),
    note: "\u4FEE\u6B63\u53D1\u9EC4\u3001\u8001\u4EBA\u6591\u5E95\u8272"
  }
];
function buildPigmentLibrary() {
  return SPECS.map((spec) => {
    const K = makeSpectrum();
    const S = makeSpectrum();
    for (let i = 0; i < N_BANDS; i++) {
      const R = Math.min(Math.max(spec.curve(WAVELENGTHS[i]), 5e-3), 0.98);
      const ks = reflectanceToKS(R);
      S[i] = spec.scatter;
      K[i] = ks * spec.scatter;
    }
    return { id: spec.id, name: spec.name, code: spec.code, K, S, densityNote: spec.note };
  });
}

// src/color/convert.ts
var EPS = 216 / 24389;
var KAPPA = 24389 / 27;
function f(t) {
  return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}
function finv(t) {
  const t3 = t * t * t;
  return t3 > EPS ? t3 : (116 * t - 16) / KAPPA;
}
function xyzToLab(xyz, white) {
  const fx = f(xyz[0] / white[0]);
  const fy = f(xyz[1] / white[1]);
  const fz = f(xyz[2] / white[2]);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}
function labToXyz(lab, white) {
  const fy = (lab.L + 16) / 116;
  const fx = fy + lab.a / 500;
  const fz = fy - lab.b / 200;
  return [finv(fx) * white[0], finv(fy) * white[1], finv(fz) * white[2]];
}
function linearSrgbToXyz(rgb) {
  const [r, g2, b] = rgb;
  return [
    (0.4124564 * r + 0.3575761 * g2 + 0.1804375 * b) * 100,
    (0.2126729 * r + 0.7151522 * g2 + 0.072175 * b) * 100,
    (0.0193339 * r + 0.119192 * g2 + 0.9503041 * b) * 100
  ];
}
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
var D65_WHITE = [95.047, 100, 108.883];
function srgb255ToLab(r, g2, b, white = D65_WHITE) {
  const lin = [
    srgbToLinear(r / 255),
    srgbToLinear(g2 / 255),
    srgbToLinear(b / 255)
  ];
  return xyzToLab(linearSrgbToXyz(lin), white);
}

// src/color/deltaE.ts
function deltaE2000(l1, l2) {
  const { L: L1, a: a1, b: b1 } = l1;
  const { L: L2, a: a2, b: b2 } = l2;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const C7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(C7 / (C7 + Math.pow(25, 7))));
  const a1p = a1 * (1 + G);
  const a2p = a2 * (1 + G);
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = C1p === 0 ? 0 : (Math.atan2(b1, a1p) * 180 / Math.PI + 360) % 360;
  const h2p = C2p === 0 ? 0 : (Math.atan2(b2, a2p) * 180 / Math.PI + 360) % 360;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp;
  if (C1p * C2p === 0) dhp = 0;
  else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
  else dhp = h2p - h1p - Math.sign(h2p - h1p) * 360;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp / 2 * rad);
  const LbarP = (L1 + L2) / 2;
  const CbarP = (C1p + C2p) / 2;
  let hbarP;
  if (C1p * C2p === 0) hbarP = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbarP = (h1p + h2p) / 2;
  else hbarP = (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2;
  const T = 1 - 0.17 * Math.cos((hbarP - 30) * rad) + 0.24 * Math.cos(2 * hbarP * rad) + 0.32 * Math.cos((3 * hbarP + 6) * rad) - 0.2 * Math.cos((4 * hbarP - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hbarP - 275) / 25, 2));
  const CbarP7 = Math.pow(CbarP, 7);
  const RC = 2 * Math.sqrt(CbarP7 / (CbarP7 + Math.pow(25, 7)));
  const SL = 1 + 0.015 * Math.pow(LbarP - 50, 2) / Math.sqrt(20 + Math.pow(LbarP - 50, 2));
  const SC = 1 + 0.045 * CbarP;
  const SH = 1 + 0.015 * CbarP * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  const dL = dLp / SL;
  const dC = dCp / SC;
  const dH = dHp / SH;
  return Math.sqrt(dL * dL + dC * dC + dH * dH + RT * dC * dH);
}

// src/color/skinrecon.ts
function basis() {
  const b1 = makeSpectrum();
  const b2 = makeSpectrum();
  const b3 = makeSpectrum();
  for (let i = 0; i < N_BANDS; i++) {
    const l = WAVELENGTHS[i];
    b1[i] = 1;
    b2[i] = (l - 400) / 300;
    b3[i] = -(Math.exp(-0.5 * Math.pow((l - 545) / 22, 2)) + 0.8 * Math.exp(-0.5 * Math.pow((l - 580) / 22, 2)));
  }
  return [b1, b2, b3];
}
function reconstructSkinReflectance(target) {
  const d65 = ILLUMINANT_MAP.get("D65");
  const spd = d65.spd;
  const targetXyz = labToXyz(target, whitePoint(d65));
  const [b1, b2, b3] = basis();
  const B = [b1, b2, b3];
  const cmfs = [CMF_X, CMF_Y, CMF_Z];
  const A = [];
  for (let j = 0; j < 3; j++) {
    A.push(
      B.map((b) => {
        let s = 0;
        for (let i = 0; i < N_BANDS; i++) s += spd[i] * cmfs[j][i] * b[i];
        return s;
      })
    );
  }
  let k = 0;
  for (let i = 0; i < N_BANDS; i++) k += spd[i] * CMF_Y[i];
  const f2 = 100 / k;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) A[j][i] *= f2;
  const M = A.map((row, i) => [...row, targetXyz[i]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = M[r][col] / M[col][col];
      for (let c2 = col; c2 <= 3; c2++) M[r][c2] -= factor * M[col][c2];
    }
  }
  const c = [0, 1, 2].map((i) => M[i][3] / M[i][i]);
  const R = makeSpectrum();
  for (let i = 0; i < N_BANDS; i++) {
    R[i] = c[0] * b1[i] + c[1] * b2[i] + c[2] * b3[i];
  }
  for (let i = 0; i < N_BANDS; i++) R[i] = Math.min(Math.max(R[i], 0.015), 0.95);
  const reconLab = xyzToLab(spectrumToXYZ(R, d65), whitePoint(d65));
  return { R, residualDeltaE: deltaE2000(reconLab, target) };
}

// src/color/solver.ts
var D65 = () => ILLUMINANT_MAP.get("D65");
function labOfMix(pigments2, fracs, illum) {
  const R = mixReflectance(pigments2, fracs);
  return xyzToLab(spectrumToXYZ(R, illum), whitePoint(illum));
}
function makeResidualFn(pigments2, target, skinRecon) {
  const d65 = D65();
  const extra = [];
  if (skinRecon) {
    for (const id of ["WARM", "OFFICE"]) {
      const illum = ILLUMINANT_MAP.get(id);
      extra.push({
        illum,
        skinLab: xyzToLab(spectrumToXYZ(skinRecon, illum), whitePoint(illum))
      });
    }
  }
  return (logW) => {
    const fracs = logW.map(Math.exp);
    const lab = labOfMix(pigments2, fracs, d65);
    const r = [(lab.L - target.L) * 0.8, lab.a - target.a, lab.b - target.b];
    for (const e of extra) {
      const l2 = labOfMix(pigments2, fracs, e.illum);
      r.push((l2.L - e.skinLab.L) * 0.5, (l2.a - e.skinLab.a) * 0.6, (l2.b - e.skinLab.b) * 0.6);
    }
    return r;
  };
}
function solveOnce(pigments2, residualFn, initLogW, maxIter = 200) {
  const n = initLogW.length;
  let x = initLogW.slice();
  let r = residualFn(x);
  let cost = r.reduce((s, v) => s + v * v, 0);
  let lambda = 1e-3;
  let iter = 0;
  const m = r.length;
  for (; iter < maxIter; iter++) {
    const J = [];
    const h = 1e-4;
    for (let j = 0; j < n; j++) {
      const xp = x.slice();
      xp[j] += h;
      const rp = residualFn(xp);
      J.push(rp.map((v, k) => (v - r[k]) / h));
    }
    const A = Array.from({ length: n }, () => new Array(n).fill(0));
    const bvec = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        for (let k = 0; k < m; k++) A[i][j] += J[i][k] * J[j][k];
      }
      A[i][i] += lambda * (A[i][i] + 1e-6);
      for (let k = 0; k < m; k++) bvec[i] -= J[i][k] * r[k];
    }
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let row = col + 1; row < n; row++)
        if (Math.abs(A[row][col]) > Math.abs(A[piv][col])) piv = row;
      [A[col], A[piv]] = [A[piv], A[col]];
      [bvec[col], bvec[piv]] = [bvec[piv], bvec[col]];
      const d = A[col][col] || 1e-12;
      for (let row = col + 1; row < n; row++) {
        const f2 = A[row][col] / d;
        for (let k = col; k < n; k++) A[row][k] -= f2 * A[col][k];
        bvec[row] -= f2 * bvec[col];
      }
    }
    const delta = new Array(n);
    for (let row = n - 1; row >= 0; row--) {
      let s = bvec[row];
      for (let k = row + 1; k < n; k++) s -= A[row][k] * delta[k];
      delta[row] = s / (A[row][row] || 1e-12);
    }
    const xNew = x.map((v, i) => v + Math.max(-2, Math.min(2, delta[i])));
    const rNew = residualFn(xNew);
    const costNew = rNew.reduce((s, v) => s + v * v, 0);
    if (costNew < cost) {
      x = xNew;
      r = rNew;
      cost = costNew;
      lambda = Math.max(lambda / 3, 1e-9);
      if (Math.abs(costNew - cost) < 1e-12 && cost < 1e-6) {
        iter++;
        break;
      }
      if (cost < 1e-8) {
        iter++;
        break;
      }
    } else {
      lambda *= 4;
      if (lambda > 1e6) break;
    }
  }
  return { logW: x, cost, iterations: iter };
}
function solveRecipe(pigments2, targetLab, totalPigmentPct = 4, optimizeMetamerism = false) {
  const n = pigments2.length;
  const targetRecon = reconstructSkinReflectance(targetLab);
  const residualFn = makeResidualFn(
    pigments2,
    targetLab,
    optimizeMetamerism ? targetRecon.R : null
  );
  const inits = [
    new Array(n).fill(Math.log(1 / n)),
    pigments2.map((p) => Math.log(p.id === "ti-white" ? 0.7 : 0.3 / (n - 1))),
    pigments2.map((p) => Math.log(p.id === "burnt-umber" ? 0.4 : p.id === "ti-white" ? 0.2 : 0.4 / (n - 1)))
  ];
  let best = null;
  for (const init of inits) {
    const r = solveOnce(pigments2, residualFn, init);
    if (!best || r.cost < best.cost) best = r;
  }
  const fracsRaw = best.logW.map(Math.exp);
  const sum = fracsRaw.reduce((s, v) => s + v, 0);
  const fractions = fracsRaw.map((v) => v / sum);
  const reflectance = mixReflectance(pigments2, fractions);
  const perIlluminant = ["D65", "WARM", "OFFICE"].map((id) => {
    const illum = ILLUMINANT_MAP.get(id);
    const wp = whitePoint(illum);
    const lab = xyzToLab(spectrumToXYZ(reflectance, illum), wp);
    const skinLab = xyzToLab(spectrumToXYZ(targetRecon.R, illum), wp);
    return {
      id,
      name: illum.name,
      lab,
      deltaE: 0,
      metamericDeltaE: deltaE2000(lab, skinLab)
    };
  });
  const d65Lab = perIlluminant[0].lab;
  const d65DeltaE = deltaE2000(d65Lab, targetLab);
  for (const p of perIlluminant) p.deltaE = deltaE2000(p.lab, targetLab);
  const metamerismIndex = Math.max(...perIlluminant.slice(1).map((p) => p.metamericDeltaE));
  return {
    pigmentIds: pigments2.map((p) => p.id),
    fractions,
    gramsPer100g: pigments2.map((p, i) => ({
      id: p.id,
      grams: fractions[i] * totalPigmentPct * 100 / 100
      // 每100g基胶
    })),
    totalPigmentPct,
    targetLab,
    d65Lab,
    d65DeltaE,
    perIlluminant,
    metamerismIndex,
    reflectance,
    targetReflectance: targetRecon.R,
    targetReconResidual: targetRecon.residualDeltaE,
    iterations: best.iterations,
    converged: d65DeltaE < 2
  };
}

// test/solver-test.ts
var pigments = buildPigmentLibrary().filter(
  (p) => ["ti-white", "yellow-oxide", "red-oxide", "burnt-umber", "carbon-black", "capillary-red"].includes(p.id)
);
var tones = [
  ["\u6D45\u80A4\u8272", [232, 190, 172]],
  ["\u4E2D\u80A4\u8272", [198, 148, 118]],
  ["\u6DF1\u80A4\u8272", [122, 80, 60]]
];
var allOk = true;
for (const [name, rgb] of tones) {
  const target = srgb255ToLab(...rgb);
  for (const multi of [false, true]) {
    const res = solveRecipe(pigments, target, 4, multi);
    const ok = res.d65DeltaE < 2;
    allOk = allOk && ok;
    console.log(
      `${name}${multi ? "(\u591A\u5149\u6E90\u4F18\u5316)" : "(\u4EC5 D65)    "} \u76EE\u6807 L*${target.L.toFixed(1)} | D65 \u0394E00=${res.d65DeltaE.toFixed(3)} ${ok ? "OK" : "FAIL"} | \u540C\u8272\u5F02\u8C31\u0394E \u6696\u5149=${res.perIlluminant[1].metamericDeltaE.toFixed(2)} \u51B7\u5149=${res.perIlluminant[2].metamericDeltaE.toFixed(2)} | \u91CD\u5EFA\u6B8B\u5DEE=${res.targetReconResidual.toFixed(3)}`
    );
    console.log(
      "   \u914D\u6BD4: " + res.gramsPer100g.map((g2, i) => `${pigments[i].code}=${g2.grams.toFixed(3)}g`).join(" ")
    );
  }
}
process.exit(allOk ? 0 : 1);
