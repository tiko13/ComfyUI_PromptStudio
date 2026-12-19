/*! RealPose
MIT License

Copyright (c) 2026 RealPose contributors

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

// src/core/fit.js
var rad = Math.PI / 180;
function searchFit(observations, width, { yaw = 60, pitch = 40, robust = true } = {}) {
  const n = observations.length;
  if (n < 2 || !(width > 1e-8 && Number.isFinite(width)) || ![yaw, pitch].every((v2) => Number.isFinite(v2) && v2 >= 0 && v2 <= 90)) return null;
  const u = new Float64Array(n), v = new Float64Array(n);
  const weights = observations.map((p) => p.weight ?? 1);
  const total2 = weights.reduce((a, b) => a + b, 0);
  if (!(total2 > 0) || weights.some((w) => w < 0)) return null;
  const transition = 0.03 * width;
  function trial(turn, nod, reweight = false) {
    const s = Math.sin(turn * rad), c = Math.cos(turn * rad);
    const t = Math.sin(nod * rad), d = Math.cos(nod * rad);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = observations[i].local;
      u[i] = c * x + s * (t * y + d * z);
      v[i] = d * y - t * z;
    }
    const residuals = [];
    let a, b, tx, ty, loss, squared;
    const passes = robust && reweight ? 3 : 1;
    for (let pass = 0; pass < passes; pass++) {
      let sx = 0, sy = 0, su = 0, sv = 0, wSum = 0, dot3 = 0, cross2 = 0, norm = 0;
      for (let i = 0; i < n; i++) {
        const { x, y } = observations[i];
        const w = pass === 0 ? weights[i] : weights[i] * Math.min(1, transition / residuals[i]);
        sx += w * x;
        sy -= w * y;
        su += w * u[i];
        sv += w * v[i];
        wSum += w;
        dot3 += w * (x * u[i] - y * v[i]);
        cross2 -= w * (y * u[i] + x * v[i]);
        norm += w * (u[i] ** 2 + v[i] ** 2);
      }
      norm -= (su * su + sv * sv) / wSum;
      if (!(norm > 1e-12)) return null;
      a = (dot3 - (sx * su + sy * sv) / wSum) / norm;
      b = (cross2 - (sy * su - sx * sv) / wSum) / norm;
      tx = (sx - a * su + b * sv) / wSum;
      ty = (sy - b * su - a * sv) / wSum;
      loss = squared = 0;
      for (let i = 0; i < n; i++) {
        const { x, y } = observations[i];
        const dist = Math.sqrt((a * u[i] - b * v[i] + tx - x) ** 2 + (b * u[i] + a * v[i] + ty + y) ** 2);
        residuals[i] = dist;
        squared += weights[i] * dist ** 2;
        loss += weights[i] * (robust && dist > transition ? transition * (2 * dist - transition) : dist ** 2);
      }
    }
    const scale = Math.hypot(a, b);
    if (!(scale > 1e-8) || !Number.isFinite(loss)) return null;
    return {
      baseline: { yaw: turn, pitch: nod, roll: -Math.atan2(b, a) / rad },
      scale,
      pivot: { x: tx, y: -ty },
      score: Math.sqrt(loss / total2) / width,
      rmsPx: Math.sqrt(squared / total2),
      residuals,
      ambiguous: false
    };
  }
  const coarse = [];
  const grid = (max) => Array.from({ length: Math.ceil(max / 2) + 1 }, (_, i) => Math.min(max, -max + i * 4));
  for (const turn of grid(yaw)) for (const nod of grid(pitch)) {
    const candidate = trial(turn, nod);
    if (candidate) coarse.push(candidate);
  }
  const byError = (a, b) => a.score - b.score;
  const separation = (a, b) => Math.max(Math.abs(a.baseline.yaw - b.baseline.yaw), Math.abs(a.baseline.pitch - b.baseline.pitch));
  const seeds = [];
  for (const candidate of coarse.sort(byError)) {
    if (seeds.every((other) => separation(other, candidate) >= 12)) seeds.push(candidate);
    if (seeds.length === 5) break;
  }
  if (!seeds.length) return null;
  function refine(center, radius, units) {
    const { yaw: y, pitch: p } = center.baseline;
    let best2 = trial(y, p, true) ?? center;
    for (let i = -radius; i <= radius; i++) for (let j = -radius; j <= radius; j++) {
      const turn = (Math.round(y * units) + i) / units, nod = (Math.round(p * units) + j) / units;
      if (Math.abs(turn) > yaw || Math.abs(nod) > pitch) continue;
      const candidate = trial(turn, nod, true);
      if (candidate && candidate.score < best2.score) best2 = candidate;
    }
    return best2;
  }
  const refined = seeds.map((seed) => refine(refine(seed, 4, 1), 7, 10)).sort(byError);
  const best = refined[0];
  best.ambiguous = refined.some((candidate) => separation(candidate, best) > 12 && candidate.score <= best.score + 5e-3);
  return best;
}

// src/core/index.js
function rotation({ yaw, pitch, roll }) {
  const rad3 = Math.PI / 180;
  const s = Math.sin(yaw * rad3), c = Math.cos(yaw * rad3);
  const t = Math.sin(pitch * rad3), d = Math.cos(pitch * rad3);
  const r = Math.sin(roll * rad3), e = Math.cos(roll * rad3);
  return [
    e * c,
    e * s * t + r * d,
    e * s * d - r * t,
    -r * c,
    -r * s * t + e * d,
    -r * s * d - e * t,
    -s,
    c * t,
    c * d
  ];
}
function mulVec(a, [x, y, z]) {
  return [a[0] * x + a[1] * y + a[2] * z, a[3] * x + a[4] * y + a[5] * z, a[6] * x + a[7] * y + a[8] * z];
}
function transpose(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}
function multiply(a, b) {
  const out = [];
  for (let i = 0; i < 9; i += 3) {
    for (let j = 0; j < 3; j++) out.push(a[i] * b[j] + a[i + 1] * b[j + 3] + a[i + 2] * b[j + 6]);
  }
  return out;
}
function oriented(rig, angles) {
  const local = rotation(angles);
  return rig.inherited ? multiply(rig.inherited, local) : local;
}
var identity = Object.freeze([1, 0, 0, 1, 0, 0]);
function transform([a, b, c, d, e, f], { x, y }) {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}
function compose([a, b, c, d, e, f], [u, v, w, x, y, z]) {
  return [a * u + c * v, b * u + d * v, a * w + c * x, b * w + d * x, a * y + c * z + e, b * y + d * z + f];
}
function inverse([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  if (!Number.isFinite(det) || !det) throw new RangeError("SINGULAR_TRANSFORM");
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
function validatePatch(patch, { width, height }, allowOutside = false) {
  if (![width, height].every((v) => Number.isFinite(v) && v > 0))
    return { ok: false, code: "INVALID_BOUNDS", refs: [] };
  const bad = [], outside = [];
  const epsilon = 1e-9;
  for (const { x, y, ref } of patch) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) bad.push(ref);
    else if (allowOutside !== true && (x < -epsilon || y < -epsilon || x > width + epsilon || y > height + epsilon)) outside.push(ref);
  }
  if (bad.length) return { ok: false, code: "NON_FINITE", refs: bad };
  return outside.length ? { ok: false, code: "OUT_OF_BOUNDS", refs: outside } : null;
}

// src/body/index.js
var zero = { yaw: 0, pitch: 0, roll: 0 };
var axes = Object.keys(zero);
var limbs = [
  [2, "rightArm", "rightForearm", "rightHand"],
  [5, "leftArm", "leftForearm", "leftHand"],
  [8, "rightThigh", "rightShin", null],
  [11, "leftThigh", "leftShin", null]
];
var depth = [0, 0.06, 0, -0.08, 0.16, 0, -0.08, 0.16, 0, 0.1, -0.04, 0, 0.1, -0.04];
var span = (a, b) => a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
var midpoint = (a, b) => a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
function fitBody(doc, id) {
  const body2 = doc.people.find((p2) => p2.id === id)?.parts.body ?? [];
  const p = body2.map((v, i) => i >= 1 && i <= 13 && v?.present ? v : null);
  const observed2 = p.filter(Boolean);
  const hips2 = midpoint(p[8], p[11]), shoulders = midpoint(p[2], p[5]);
  const top = p[1] ?? shoulders;
  const center = (key) => observed2.reduce((sum, v) => sum + v[key], 0) / observed2.length;
  const pivot = hips2 ?? p[8] ?? p[11] ?? top ?? { x: center("x"), y: center("y") };
  const extent = Math.max(0, ...observed2.map((v) => span(v, pivot)));
  if (observed2.length < 2 || extent < 1e-6)
    return { rig: null, quality: "unavailable", axes: [], warnings: ["Place at least two separated body joints in Joints mode."] };
  const scale = [span(pivot, top), span(p[2], p[5]), span(p[8], p[11]) * 1.5, extent].find((v) => v > 1e-6);
  const points = [];
  const segments = [];
  for (let i = 1; i <= 13; i++) if (p[i]) {
    const { x, y } = p[i];
    points.push({ ref: { part: "body", index: i }, x, y, local: [x - pivot.x, pivot.y - y, depth[i] * scale] });
  }
  if ((p[8] || p[11]) && p.slice(1, 8).some(Boolean)) segments.push("torso");
  for (const [i, upper, lower] of limbs) {
    if (p[i] && (p[i + 1] || p[i + 2])) segments.push(upper);
    if (p[i + 1] && p[i + 2]) segments.push(lower);
  }
  return {
    quality: "limited",
    axes: ["yaw", "pitch", "roll"],
    warnings: [],
    rig: {
      version: 1,
      templateVersion: 1,
      part: "body",
      quality: "limited",
      mirror: false,
      pivot: { x: pivot.x, y: pivot.y },
      scale,
      parent: [...identity],
      baseline: { ...zero },
      limits: { yaw: [-90, 90], pitch: [-90, 90], roll: [-360, 360] },
      points,
      segments
    }
  };
}
var add = (a, b) => a.map((v, i) => v + b[i]);
var sub = (a, b) => a.map((v, i) => v - b[i]);
var valid = (a) => a && typeof a === "object" && !Array.isArray(a) && Object.keys(a).every((k) => axes.includes(k) && Number.isFinite(a[k]));
function projectBody(rig, angles, bounds, segments = {}, allowOutside = false) {
  const fail2 = (code) => ({ ok: (
    /** @type {false} */
    false
  ), code, refs: [] });
  if (!rig || !valid(angles) || !axes.every((k) => Number.isFinite(angles[k]))) return fail2("INVALID_ANGLES");
  if (!segments || typeof segments !== "object" || Array.isArray(segments) || Object.keys(segments).some((k) => !rig.segments.includes(
    /** @type {Segment} */
    k
  ) || !valid(segments[k]))) return fail2("INVALID_CONTROL");
  for (const a of [angles, ...Object.values(segments)])
    if (Math.abs(a.yaw ?? 0) > 90 || Math.abs(a.pitch ?? 0) > 90) return fail2("ANGLE_LIMIT");
  const rest = [], positions = [], frames = {};
  const attachments = {};
  for (const p of rig.points) rest[p.ref.index] = p.local;
  const xy2 = ([x, y]) => ({ x: rig.pivot.x + x, y: rig.pivot.y - y });
  const root = rotation(angles);
  function branch(key, parent, origin2, position) {
    const matrix = multiply(parent, rotation({ ...zero, ...segments[key] }));
    frames[key] = { pivot: xy2(position), matrix };
    return { matrix, at: (v) => add(position, mulVec(matrix, sub(v, origin2))) };
  }
  const origin = [0, 0, 0];
  const torso2 = branch("torso", root, origin, origin);
  if (rest[1]) positions[1] = torso2.at(rest[1]);
  attachments.head = { anchor: xy2(positions[1] ?? origin), matrix: torso2.matrix };
  for (const [i, upper, lower, hand] of limbs) {
    const parent = hand ? torso2 : { matrix: root, at: (v) => mulVec(root, v) };
    if (rest[i]) positions[i] = parent.at(rest[i]);
    const proximal = rest[i] ? branch(upper, parent.matrix, rest[i], positions[i]) : parent;
    if (rest[i + 1]) positions[i + 1] = proximal.at(rest[i + 1]);
    const distal = rest[i + 1] ? branch(lower, proximal.matrix, rest[i + 1], positions[i + 1]) : proximal;
    if (rest[i + 2]) positions[i + 2] = distal.at(rest[i + 2]);
    if (hand) attachments[hand] = { anchor: xy2(positions[i + 2] ?? positions[i + 1] ?? positions[i] ?? origin), matrix: distal.matrix };
  }
  const patch = rig.points.map(({ ref, x, y, local }) => {
    const v = positions[ref.index];
    const point2 = v.every((n, i) => Math.abs(n - local[i]) < 1e-11) ? { x, y } : xy2(v);
    return { ref: { ...ref }, ...transform(rig.parent, point2) };
  });
  return validatePatch(patch, bounds, allowOutside) ?? { ok: true, angles: { ...angles }, warnings: [], patch, frames, attachments, positions };
}

// src/defaults/expressions.js
var neutral = Object.freeze({
  blinkLeft: 0,
  blinkRight: 0,
  browLeft: 0,
  browRight: 0,
  innerLeft: 0,
  innerRight: 0,
  smileLeft: 0,
  smileRight: 0,
  purse: 0,
  jaw: 0
});
var expressionPresets = Object.freeze({
  Smile: Object.freeze({ ...neutral, smileLeft: 1, smileRight: 1 }),
  Surprise: Object.freeze({ ...neutral, jaw: 1, browLeft: 1, browRight: 1, purse: 0.4 }),
  Wink: Object.freeze({ ...neutral, blinkRight: 1, browLeft: 0.7, smileRight: 0.7, smileLeft: 0.3 }),
  Frown: Object.freeze({ ...neutral, smileLeft: -1, smileRight: -1, innerLeft: 0.65, innerRight: 0.65 })
});

// src/expression/index.js
var definitions = [
  ["blink", "Blink", "Eyes", 0],
  ["brow", "Raise", "Brows", -1],
  ["inner", "Inner lift", "Brows", -1],
  ["smile", "Smile", "Mouth", -1]
];
var sides = [
  { side: "right", suffix: "Right", eye: 36, brow: 17, corner: 48, inner: 60, upper: 49, lower: 59, near: 61, far: 67, sign: -1 },
  { side: "left", suffix: "Left", eye: 42, brow: 22, corner: 54, inner: 64, upper: 53, lower: 55, near: 63, far: 65, sign: 1 }
];
function expressionControls(rig) {
  const has = new Set(rig?.points.filter((p) => p.ref.part === "face").map((p) => p.ref.index));
  const mouth = has.has(48) && has.has(54);
  const controls = [];
  for (const [prefix, label2, group, min] of definitions) {
    for (const { side: side2, suffix, eye, brow } of sides) {
      const corners = has.has(eye) && has.has(eye + 3);
      const available = prefix === "blink" ? has.has(eye + 1) && has.has(eye + 5) || has.has(eye + 2) && has.has(eye + 4) : prefix === "smile" ? mouth : corners && [0, 1, 2, 3, 4].some((i) => has.has(brow + i));
      controls.push({ key: prefix + suffix, label: label2, group, side: side2, min, max: 1, disabled: !available });
    }
  }
  controls.push({ key: "purse", label: "Purse", group: "Mouth", min: 0, max: 1, disabled: !mouth });
  controls.push({ key: "jaw", label: "Open", group: "Jaw", min: 0, max: 1, disabled: !has.has(8) || !has.has(57) });
  return (
    /** @type {Control[]} */
    controls
  );
}
function validExpression(expression) {
  return !!expression && typeof expression === "object" && !Array.isArray(expression) && Object.entries(expression).every(([key, v]) => Object.hasOwn(neutral, key) && Number.isFinite(v) && v <= 1 && v >= (/^(brow|inner|smile)/.test(key) ? -1 : 0));
}
function deformFace(rig, weights) {
  const rest = [];
  for (const p of rig.points) if (p.ref.part === "face") rest[p.ref.index] = p.local;
  const face2 = rest.map((p) => p.slice());
  const length = (i, j) => rest[i] && rest[j] ? Math.hypot(rest[i][0] - rest[j][0], rest[i][1] - rest[j][1]) : 0;
  const move = (i, dx, dy, dz = 0) => {
    if (face2[i]) {
      face2[i][0] += dx;
      face2[i][1] += dy;
      face2[i][2] += dz;
    }
  };
  const width = length(48, 54);
  const open = (weights.jaw ?? 0) * length(57, 8) * 0.25;
  const purse = weights.purse ?? 0;
  const midpoint2 = width ? (rest[48][0] + rest[54][0]) / 2 : 0;
  for (const { suffix, eye, brow, corner, inner, upper, lower, near, far, sign } of sides) {
    const blink = weights["blink" + suffix] ?? 0;
    const raise = weights["brow" + suffix] ?? 0;
    const lift2 = weights["inner" + suffix] ?? 0;
    const eyeWidth = length(eye, eye + 3);
    if (blink) for (const i of [1, 2]) {
      const a = face2[eye + i], b = face2[eye + 6 - i];
      if (!a || !b) continue;
      for (let k = 0; k < 3; k++) {
        const joint = 0.3 * a[k] + 0.7 * b[k];
        a[k] = (1 - blink) * a[k] + blink * joint;
        b[k] = (1 - blink) * b[k] + blink * joint;
      }
    }
    if (eyeWidth && (raise || lift2)) {
      let top = -Infinity;
      for (let i = 0; i < 4; i++) if (face2[eye + i]) top = Math.max(top, face2[eye + i][1]);
      for (let i = 0; i < 5; i++) {
        const p = face2[brow + i];
        if (!p) continue;
        const taper = sign < 0 ? i / 4 : 1 - i / 4;
        const delta = 0.15 * eyeWidth * (raise + lift2 * taper);
        p[1] += Math.max(delta, Math.min(0, top + 0.08 * eyeWidth - p[1]));
      }
    }
    const smile = weights["smile" + suffix] ?? 0;
    if (smile && width) {
      const dx = sign * (rig.mirror ? -1 : 1) * width * 0.05 * Math.max(0, smile);
      const dy = width * 0.12 * smile;
      for (const [i, factor] of [
        [corner, 1],
        [inner, 1],
        [upper, 0.62],
        [lower, 0.62],
        [near, 0.26],
        [far, 0.26],
        [upper - sign, 0.21],
        [lower + sign, 0.21]
      ]) move(i, dx * factor, dy * factor);
    }
  }
  if (open) {
    for (const i of [55, 56, 57, 58, 59, 65, 66, 67]) {
      const factor = i === 55 || i === 59 ? 0.55 : 1;
      move(i, 0, -open * factor, -open * factor * 0.15);
    }
    for (let i = 5; i <= 11; i++) {
      const amount = open * (1 - Math.abs(8 - i) / 4);
      move(i, 0, -amount, -amount * 0.2);
    }
  }
  if (width && purse) {
    for (let i = 48; i < 68; i++) {
      if (!face2[i]) continue;
      const x = rest[i][0] - midpoint2;
      move(i, -0.26 * x * purse, 0, 0.065 * width * purse * Math.max(0, 1 - 2 * Math.abs(x) / width));
    }
  }
  if (open || weights.smileLeft || weights.smileRight || purse) {
    for (const [i, j] of [[61, 67], [62, 66], [63, 65]]) {
      if (face2[i] && face2[j] && rest[i][1] >= rest[j][1] && face2[i][1] < face2[j][1])
        face2[i][1] = face2[j][1] = (face2[i][1] + face2[j][1]) * 0.5;
    }
  }
  return face2;
}

// src/head/template.js
var face = [];
function pair(i, j, x, y, z) {
  face[i] = [-x, y, z];
  face[j] = [x, y, z];
}
var jaw = [
  [0.995, 0.18],
  [0.985, -0.055],
  [0.955, -0.29],
  [0.87, -0.52],
  [0.78, -0.75],
  [0.64, -0.97],
  [0.45, -1.16],
  [0.23, -1.28],
  [0, -1.32]
];
jaw.forEach(([x, y], i) => pair(i, 16 - i, x, y, 0.06 + 0.52 * Math.sin(i * Math.PI / 16)));
pair(17, 26, 0.76, 0.44, 0.6);
pair(18, 25, 0.64, 0.54, 0.65);
pair(19, 24, 0.49, 0.56, 0.69);
pair(20, 23, 0.34, 0.53, 0.72);
pair(21, 22, 0.2, 0.47, 0.73);
face[27] = [0, 0.18, 0.72];
face[28] = [0, 0.02, 0.78];
face[29] = [0, -0.14, 0.86];
face[30] = [0, -0.29, 0.92];
pair(31, 35, 0.2, -0.35, 0.76);
pair(32, 34, 0.1, -0.39, 0.81);
face[33] = [0, -0.41, 0.84];
pair(36, 45, 0.63, 0.23, 0.665);
pair(37, 44, 0.53, 0.315, 0.695);
pair(38, 43, 0.36, 0.315, 0.71);
pair(39, 42, 0.25, 0.23, 0.71);
pair(40, 47, 0.36, 0.16, 0.71);
pair(41, 46, 0.53, 0.16, 0.695);
pair(48, 54, 0.34, -0.65, 0.7);
pair(49, 53, 0.22, -0.59, 0.75);
pair(50, 52, 0.09, -0.55, 0.785);
face[51] = [0, -0.575, 0.79];
pair(59, 55, 0.22, -0.75, 0.75);
pair(58, 56, 0.105, -0.795, 0.78);
face[57] = [0, -0.81, 0.79];
pair(60, 64, 0.28, -0.655, 0.714);
pair(61, 63, 0.115, -0.635, 0.78);
face[62] = [0, -0.645, 0.795];
pair(67, 65, 0.115, -0.695, 0.78);
face[66] = [0, -0.71, 0.795];
pair(68, 69, 0.44, 0.23, 0.7);
var body = { 0: [0, -0.29, 0.92], 14: face[68], 15: face[69], 16: [-1, 0, 0], 17: [1, 0, 0] };
for (const triple of [...face, ...Object.values(body)]) Object.freeze(triple);
var headTemplate = Object.freeze({ version: 1, body: Object.freeze(body), face: Object.freeze(face) });

// src/head/contour.js
function contourOffset(x, index, yaw) {
  const rad3 = yaw * Math.PI / 180;
  const c = Math.cos(rad3);
  return x * (Math.abs(index - 8) / 8) * (Math.hypot(c, 0.85 * Math.sin(rad3)) - c);
}
function edges(start, end, close = false) {
  const result = [];
  for (let i = start; i < end; i++) result.push([i, i + 1]);
  if (close) result.push([end, start]);
  return result;
}
var jaw2 = edges(0, 16);
var features = [edges(36, 41, true), edges(42, 47, true), edges(48, 59, true), edges(60, 67, true)];
var checks = [];
for (const loop of [jaw2, ...features]) {
  for (let i = 0; i < loop.length; i++) {
    for (let j = i + 1; j < loop.length; j++) {
      if (!loop[i].some((v) => loop[j].includes(v))) checks.push([...loop[i], ...loop[j]]);
    }
  }
}
for (const a of jaw2) for (const loop of features.slice(0, 3)) for (const b of loop) checks.push([...a, ...b]);
for (const outer of features[2]) for (const inner of features[3]) checks.push([...outer, ...inner]);
var side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function crosses(a, b, c, d, eps) {
  if (!a || !b || !c || !d) return false;
  const s = side(a, b, c), t = side(a, b, d);
  if (s * t >= 0 || Math.min(Math.abs(s), Math.abs(t)) <= eps) return false;
  const u = side(c, d, a), v = side(c, d, b);
  return u * v < 0 && Math.min(Math.abs(u), Math.abs(v)) > eps;
}
function crossingRefs(before, after, scale, unitScale) {
  const epsilon = 1e-10 * scale * scale;
  const current = epsilon * unitScale * unitScale;
  if (after.length) for (const [i, j, k, l] of checks) {
    if (crosses(after[i], after[j], after[k], after[l], current) && !crosses(before[i], before[j], before[k], before[l], epsilon))
      return [i, j, k, l].map((index) => ({ part: "face", index }));
  }
  return [];
}
var facePairs = [[0, 16], [36, 39], [39, 42], [42, 45], [48, 54], [60, 64]];
var bodyPairs = [[16, 14], [14, 15], [15, 17], [16, 17]];
function orderConflict(body2, face2, mirror) {
  for (const [part, points, pairs] of [["body", body2, bodyPairs], ["face", face2, facePairs]]) {
    for (const [a, b] of pairs) {
      const u = points[a], v = points[b];
      if (!u || !v) continue;
      const sign = mirror ? -1 : 1;
      if ((v[0] - u[0]) * sign > 1e-8 && (v[1] - u[1]) * sign < -1e-8)
        return [{ part, index: a }, { part, index: b }];
    }
  }
  return [];
}

// src/head/fit.js
var distance = (p, q) => p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
var flip = ([x, y, z], mirror) => [mirror ? -x : x, y, z];
var angleGap = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
var unavailable = (message2) => ({ rig: null, quality: (
  /** @type {const} */
  "unavailable"
), axes: [], warnings: [message2] });
function observe({ body: body2, face: face2 }, threshold) {
  const valid2 = (p) => p?.present && p.visible && p.confidence >= threshold;
  const get = (p) => valid2(p) ? p : null;
  const center = (a, b) => valid2(a) && valid2(b) ? {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    confidence: Math.min(a.confidence, b.confidence)
  } : null;
  const observations = [];
  function add3(p, local, label2, influence = 1) {
    if (p) observations.push({ x: p.x, y: p.y, weight: Math.min(1, p.confidence) * influence, local, label: label2 });
  }
  const earA = get(body2[16]), earB = get(body2[17]);
  const eyeA = get(body2[14]) ?? center(face2[36], face2[39]), eyeB = get(body2[15]) ?? center(face2[42], face2[45]);
  const nose = get(body2[0]) ?? get(face2[30]);
  add3(earA, headTemplate.body[16], "ear R");
  add3(earB, headTemplate.body[17], "ear L");
  if (!earA && !earB && !get(body2[14]) && !get(body2[15])) {
    for (const i of [36, 39, 42, 45]) add3(get(face2[i]), headTemplate.face[i], "eye " + i, 0.5);
    for (const i of [27, 31, 35]) add3(get(face2[i]), headTemplate.face[i], "nose " + i, 0.33);
  } else {
    add3(eyeA, headTemplate.body[14], "eye R");
    add3(eyeB, headTemplate.body[15], "eye L");
  }
  add3(nose, headTemplate.body[0], "nose");
  if (!earA && !earB && get(face2[0]) && get(face2[16])) {
    for (const i of [0, 16]) add3(face2[i], headTemplate.face[i], "outline " + i, 0.1);
  }
  const width = distance(earA, earB) || distance(eyeA, eyeB) / 0.44 || span2(observations);
  return { observations, width, earA, earB, eyeA, eyeB, bilateral: earA && earB || eyeA && eyeB, center: nose || get(face2[27]) };
}
function frontalFrame({ earA, earB, eyeA, eyeB }, mirror) {
  const ears = distance(earA, earB), eyes2 = distance(eyeA, eyeB);
  if (!ears && !eyes2) return null;
  const a = eyes2 ? eyeA : earA, b = eyes2 ? eyeB : earB;
  const parity = mirror ? -1 : 1;
  const turn = Math.atan2(parity * (b.y - a.y), parity * (b.x - a.x));
  const scale = ears ? ears / 2 : eyes2 / 0.88;
  const pivot = ears ? { x: (earA.x + earB.x) / 2, y: (earA.y + earB.y) / 2 } : { x: (a.x + b.x) / 2 - 0.23 * scale * Math.sin(turn), y: (a.y + b.y) / 2 + 0.23 * scale * Math.cos(turn) };
  return { scale, pivot, baseline: { yaw: 0, pitch: 0, roll: turn * 180 / Math.PI } };
}
function span2(points) {
  let d = 0;
  for (const a of points) for (const b of points) d = Math.max(d, distance(a, b));
  return d;
}
function spread(points) {
  let x = 0, y = 0, xx = 0, yy = 0, xy2 = 0, w = 0;
  for (const p of points) {
    x += p.weight * p.x;
    y += p.weight * p.y;
    w += p.weight;
    xx += p.weight * p.x * p.x;
    yy += p.weight * p.y * p.y;
    xy2 += p.weight * p.x * p.y;
  }
  xx -= x * x / w;
  yy -= y * y / w;
  xy2 -= x * y / w;
  const delta = Math.hypot(xx - yy, 2 * xy2);
  return (xx + yy - delta) / (xx + yy + delta);
}
function unstable(points, width, baseline, robust) {
  if (points.length < 5) return false;
  return points.some((_, i) => {
    const remaining = points.filter((_2, k) => k !== i);
    if (!(spread(remaining) > 0.01)) return false;
    const probe = searchFit(remaining, width, { robust });
    return !probe || ["yaw", "pitch"].some((k) => baseline[k] * probe.baseline[k] < 0 && Math.abs(baseline[k] - probe.baseline[k]) > 12);
  });
}
function grade(fit, observed2, points, options, tied, warnings) {
  if (options.frontal || options.baseline && options.scale && options.pivot) return "full";
  const { baseline, scale, rmsPx, residuals } = fit;
  const error = rmsPx / (2 * scale);
  const inliers = points.filter((p, i) => {
    if (residuals[i] <= 0.06 * observed2.width) return true;
    warnings.push("Outlying " + p.label + " anchor");
    return false;
  });
  const weak = points.length < 3 || !(spread(points) >= 0.01) || scale < 1;
  const boundary = Math.abs(baseline.yaw) >= 60 || Math.abs(baseline.pitch) >= 40;
  if (weak || tied || fit.ambiguous || boundary || error > 0.07) {
    warnings.push(weak ? "Insufficient anchor spread" : boundary ? "Fit reached the search boundary" : error > 0.07 ? "Large fit residual" : "Ambiguous orientation");
    return "rollOnly";
  }
  if (!observed2.bilateral || !observed2.center || inliers.length < 4 || error > 0.035 || !(spread(inliers) >= 0.01) || unstable(points, observed2.width, baseline, options.robust)) {
    warnings.push("Approximate fit. Confirm for 15\xB0 depth adjustments or calibrate.");
    return "limited";
  }
  return "full";
}
function fitHead(doc, personId, options = {}) {
  const parts3 = doc.people.find((p) => p.id === personId)?.parts;
  if (!parts3) return unavailable("Select a person");
  if (!options || typeof options !== "object" || Array.isArray(options) || ["mirror", "robust", "frontal", "confirmed"].some((k) => options[k] !== void 0 && typeof options[k] !== "boolean") || options.orientation !== void 0 && !Number.isFinite(options.orientation) || options.minConfidence !== void 0 && (!Number.isFinite(options.minConfidence) || options.minConfidence < 0 || options.minConfidence > 1) || options.pivot !== void 0 && ![options.pivot?.x, options.pivot?.y].every(Number.isFinite) || options.scale !== void 0 && (!Number.isFinite(options.scale) || options.scale <= 1e-8) || options.baseline !== void 0 && ![options.baseline?.yaw, options.baseline?.pitch, options.baseline?.roll].every(Number.isFinite))
    return unavailable("Invalid calibration. Check the orientation, mirror, scale, pivot and confidence.");
  const { body: body2 } = parts3;
  const observed2 = observe(parts3, options.minConfidence ?? 0.15);
  const { observations, width } = observed2;
  const warnings = [];
  const complete = options.pivot && options.scale !== void 0 && (options.baseline || options.frontal);
  const samples = [];
  for (const part of ["body", "face"]) {
    for (const key of Object.keys(headTemplate[part])) {
      const index = Number(key), p = parts3[part][index];
      if (p?.present) samples.push({ x: p.x, y: p.y, ref: { part, index } });
    }
  }
  if (!samples.length || !complete && (!(width > 1e-6) || span2(observations) < 1e-6))
    return unavailable("Place two separated ears or eyes, or supply a pivot, scale and orientation.");
  let mirror = options.mirror ?? false;
  let tied = false;
  const fixed = options.frontal || observations.length < 3;
  const config = fixed ? { yaw: 0, pitch: 0 } : { robust: options.robust };
  const reflected = observations.map((p) => ({ ...p, local: flip(p.local, true) }));
  let fit = searchFit(mirror ? reflected : observations, width, config);
  if (options.mirror === void 0) {
    const other = searchFit(reflected, width, config);
    if (other) {
      const rank = (f) => f.score + 0.025 * angleGap(f.baseline.roll, options.orientation ?? options.baseline?.roll ?? 0) / 180;
      tied = fit && Math.abs(rank(other) - rank(fit)) < 3e-3;
      if (!fit || rank(other) < rank(fit)) {
        mirror = true;
        fit = other;
      }
    }
  }
  if (!fit && !complete) return unavailable("No stable head frame. Check the eye or ear positions.");
  const known = options.frontal ? frontalFrame(observed2, mirror) : null;
  const pivot = options.pivot ?? known?.pivot ?? fit.pivot;
  const scale = options.scale ?? known?.scale ?? fit.scale;
  const baseline = options.baseline ?? known?.baseline ?? fit?.baseline ?? { yaw: 0, pitch: 0, roll: 0 };
  if (!(scale > 1e-8) || ![pivot.x, pivot.y, scale, baseline.yaw, baseline.pitch, baseline.roll].every(Number.isFinite) || Math.abs(baseline.yaw) > 90 || Math.abs(baseline.pitch) > 90)
    return unavailable("Invalid calibration. Check the scale, pivot and starting angles.");
  const quality = grade(fit, observed2, mirror ? reflected : observations, options, tied, warnings);
  const enabled = quality === "full" || quality === "limited" && options.confirmed;
  if (quality === "rollOnly") warnings.push("Check the pivot and calibrate for depth edits.");
  const range = (value, limit2) => {
    if (!enabled) return [0, 0];
    const step = quality === "limited" ? 15 : Infinity;
    if (Math.abs(value) > limit2) warnings.push("Initial view outside the tested range. Turn toward center.");
    return [Math.max(-step, Math.min(0, -limit2 - value)), Math.min(step, Math.max(0, limit2 - value))];
  };
  const r = rotation(baseline), rt = transpose(r);
  const points = samples.map(({ x, y, ref }) => {
    const { index, part } = ref;
    const depth2 = mulVec(r, flip(headTemplate[part][index], mirror))[2];
    const local = mulVec(rt, [(x - pivot.x) / scale, (pivot.y - y) / scale, depth2]);
    const point2 = { x, y, ref, local };
    if (part === "face" && index >= 68 && doc.topology === "dwpose68plus2") {
      const anchor = index - 54;
      if (body2[anchor]?.present) {
        if (x === body2[anchor].x && y === body2[anchor].y) point2.alias = anchor;
        else warnings.push("Eye alias " + index + " differs. Preserving its independent offset.");
      }
    }
    return point2;
  });
  if (!points.every((p) => p.local.every(Number.isFinite)))
    return unavailable("Calibration exceeds the numeric range.");
  const limits = { yaw: range(baseline.yaw, 30), pitch: range(baseline.pitch, 20), roll: [-360, 360] };
  return {
    rig: {
      part: "head",
      version: 1,
      templateVersion: 1,
      baseline: { ...baseline },
      pivot: { ...pivot },
      scale,
      mirror,
      parent: [...identity],
      points,
      quality,
      limits
    },
    quality,
    axes: enabled ? ["yaw", "pitch", "roll"] : ["roll"],
    warnings,
    rmsPx: fit?.rmsPx
  };
}

// src/head/index.js
function total(baseline, angles) {
  return { yaw: baseline.yaw + angles.yaw, pitch: baseline.pitch + angles.pitch, roll: baseline.roll + angles.roll };
}
function project(rig, point2, r, correction = 0, inherited = null) {
  const [x, y] = mulVec(r, point2);
  const dx = correction * (inherited?.[0] ?? 1), dy = correction * (inherited?.[3] ?? 0);
  return transform(rig.parent, { x: rig.pivot.x + rig.scale * (x + dx), y: rig.pivot.y - rig.scale * (y + dy) });
}
function createFace(rig, angles = { yaw: 0, pitch: 0, roll: 0 }) {
  const r = oriented(rig, total(rig.baseline, angles));
  return headTemplate.face.slice(0, 68).map(([x, y, z], index) => ({
    ref: { part: "face", index },
    ...project(rig, [rig.mirror ? -x : x, y, z], r)
  }));
}
function projectHead(rig, angles, bounds, expression = {}, options = {}) {
  if (!rig || !angles || ![angles.yaw, angles.pitch, angles.roll].every(Number.isFinite))
    return { ok: false, code: "INVALID_ANGLES", refs: [] };
  for (const key of ["yaw", "pitch"]) {
    const [min, max] = rig.limits[key];
    if (angles[key] < min - 1e-9 || angles[key] > max + 1e-9)
      return { ok: false, code: min === max ? "CALIBRATION_REQUIRED" : "ANGLE_LIMIT", refs: [] };
  }
  if (!validExpression(expression)) return { ok: false, code: "INVALID_EXPRESSION", refs: [] };
  const deformed = Object.values(expression).some(Boolean) ? deformFace(rig, expression) : null;
  const zero3 = !rig.inherited && !angles.yaw && !angles.pitch && !angles.roll;
  const view = total(rig.baseline, angles);
  const r = oriented(rig, view);
  const localView = rig.inherited ? rotation(view) : r;
  const patch = [], before = [], after = [], anchors2 = [], bodyOrder = [], faceOrder = [];
  const changed = deformed || angles.yaw || angles.pitch;
  const initialX = rotation({ ...rig.baseline, roll: 0 });
  const finalX = rotation({ ...view, roll: 0 });
  for (const point2 of rig.points) {
    const { index, part } = point2.ref;
    const face2 = part === "face";
    const local = face2 && deformed ? deformed[index] : point2.local;
    let pos, offset = 0;
    if (point2.alias != null && anchors2[point2.alias]) pos = anchors2[point2.alias];
    else if (zero3 && local.every((v, k) => v === point2.local[k])) pos = transform(rig.parent, point2);
    else {
      const x = point2.local[0];
      offset = options.contour && face2 && index <= 16 ? contourOffset(x, index, view.yaw) - contourOffset(x, index, rig.baseline.yaw) : 0;
      pos = project(rig, local, r, offset, rig.inherited);
    }
    if (face2) {
      before[index] = point2;
      after[index] = rig.inherited ? project(rig, local, localView, offset) : pos;
    } else anchors2[index] = pos;
    if (changed) {
      const order = face2 ? faceOrder : bodyOrder;
      order[index] = [mulVec(initialX, point2.local)[0], mulVec(finalX, local)[0]];
    }
    patch.push({ ref: { ...point2.ref }, x: pos.x, y: pos.y });
  }
  const failure2 = validatePatch(patch, bounds, options.allowOutside);
  if (failure2) return failure2;
  const warnings = [];
  if (Math.abs(view.yaw) > 30 + 1e-9 || Math.abs(view.pitch) > 20 + 1e-9) warnings.push("Outside tested range");
  if (changed) {
    const reversed = orderConflict(bodyOrder, faceOrder, rig.mirror);
    if (reversed.length) return { ok: false, code: "FEATURE_REVERSAL", refs: reversed };
    const refs = crossingRefs(before, after, rig.scale, Math.hypot(rig.parent[0], rig.parent[1]));
    if (refs.length) return { ok: false, code: "FEATURE_CROSSING", refs };
  }
  return { ok: true, angles: { ...angles }, warnings, patch };
}

// src/gesture/kinematics.js
var fingers = Object.freeze(["thumb", "index", "middle", "ring", "little"]);
var add2 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
var sub2 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
var dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
var clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
var rad2 = Math.PI / 180;
var identity3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function canonical(rig, point2) {
  const [x, y, z] = point2;
  return [x * rig.parity, y, z * rig.bendDirection];
}
function buildChains(rig, jointLimits) {
  const points = [];
  for (const { ref, local } of rig.points) points[ref.index] = canonical(rig, local);
  return fingers.map((name, i) => {
    const base = 1 + i * 4;
    const origin = points[base] ?? [];
    const chain = { name, base, origin, locked: false, lengths: [], rolls: [], frames: [], rest: [], limits: [] };
    let parent = identity3;
    for (let j = 0; j < 3; j++) {
      const a = points[base + j], b = points[base + j + 1];
      if (!a || !b) {
        chain.locked = true;
        break;
      }
      const [x, y, z] = mulVec(transpose(parent), sub2(b, a));
      const length = Math.hypot(x, y, z);
      if (length < 1e-6) {
        chain.locked = true;
        break;
      }
      const reverse = y < 0 && Math.abs(y) > Math.abs(x) * 0.25;
      const sign = reverse ? -1 : 1;
      const roll = Math.atan2(sign * x, sign * y) / rad2;
      let pitch = Math.atan2(z, sign * Math.hypot(x, y)) / rad2;
      if (pitch < -150) pitch += 360;
      const frame = rotation({ yaw: 0, pitch, roll });
      chain.frames.push(frame);
      chain.lengths.push(length);
      chain.rolls.push(roll);
      chain.rest.push(pitch);
      parent = multiply(parent, frame);
    }
    if (!chain.locked) {
      chain.rest.push(chain.rolls[0], 0);
      chain.limits = [
        ...i ? jointLimits : [[-30, 65], [-10, 75], [-10, 80]],
        i ? [-36, 36] : [-38, 88],
        i ? [0, 0] : [-15, 150]
      ].map(([lo, hi], k) => [Math.min(lo, chain.rest[k]), Math.max(hi, chain.rest[k])]);
    }
    return chain;
  });
}
function forward(chain, q) {
  let frame = rotation({ yaw: -q[4], pitch: 0, roll: 0 });
  const points = [chain.origin];
  for (let i = 0; i < 3; i++) {
    frame = multiply(frame, rotation({ yaw: 0, pitch: q[i], roll: i ? chain.rolls[i] : q[3] }));
    points.push(add2(points[i], times([frame[1], frame[4], frame[7]], chain.lengths[i])));
  }
  return points;
}
function solve3(m, v) {
  const a = Math.sqrt(m[0]), b = m[3] / a, c = m[6] / a;
  const d = Math.sqrt(m[4] - b * b), e = (m[7] - b * c) / d;
  const f = Math.sqrt(m[8] - c * c - e * e);
  const x = v[0] / a, y = (v[1] - b * x) / d, z = (v[2] - c * x - e * y) / f;
  const w = z / f, t = (y - e * w) / d;
  return [(x - b * t - c * w) / a, t, w];
}
function bentSeed(chain, q, target) {
  const d = sub2(target, chain.origin);
  let best = q, cost = Math.hypot(...sub2(forward(chain, q)[3], target));
  const samples = [[10, 14], [18, 30], [22, 52], [22, 70], [23, 80], [40, 80], [65, 60], [90, 60]];
  for (const [mid, end] of samples) {
    const trial = [0, clamp(mid, ...chain.limits[1]), clamp(end, ...chain.limits[2]), 0, 0];
    const [x, y, z] = sub2(forward(chain, trial)[3], chain.origin);
    if (Math.hypot(x, y, z) < 1e-8) continue;
    for (const opposition of chain.base === 1 ? [q[4], 0, 45, 95, 130] : [0]) {
      const [a, b, c] = mulVec(rotation({ yaw: opposition, pitch: 0, roll: 0 }), d);
      const projected = Math.sqrt(Math.max(0, a * a + b * b - x * x));
      const roll = (Math.atan2(a, b) - Math.atan2(x, projected)) / rad2;
      const pitch = (Math.atan2(c, projected) - Math.atan2(z, y)) / rad2;
      trial[0] = clamp(pitch, ...chain.limits[0]);
      trial[3] = clamp(roll, ...chain.limits[3]);
      trial[4] = opposition;
      const error = Math.hypot(...sub2(forward(chain, trial)[3], target));
      if (error < cost) {
        best = trial.slice();
        cost = error;
      }
    }
  }
  return best;
}
function reach(chains, initial2, target, tolerance) {
  let params = initial2.map((values) => values.slice());
  const tip2 = (i, q) => forward(chains[i], q)[3];
  const error = (q) => sub2(tip2(0, q[0]), chains.length === 1 ? target : tip2(1, q[1]));
  let delta = error(params);
  let seeded = false;
  for (let pass = 0; pass < 12 && Math.hypot(...delta) > tolerance; pass++) {
    const columns = [];
    for (let i = 0; i < params.length; i++) {
      const q = params[i], start = tip2(i, q);
      for (let j = 0; j < q.length; j++) {
        const [lo, hi] = chains[i].limits[j];
        if (hi === lo) continue;
        const test = q.slice();
        test[j] += 0.01;
        const v = times(sub2(tip2(i, test), start), (i ? -1 : 1) / (0.01 * rad2));
        columns.push({ i, j, lo, hi, v });
      }
    }
    let free = columns, step;
    while (true) {
      const m = timesIdentity(16e-4);
      for (const { v } of free) for (let j = 0; j < 9; j++) m[j] += v[Math.floor(j / 3)] * v[j % 3];
      step = solve3(m, delta);
      const kept = free.filter(({ i, j, lo, hi, v }) => {
        const d = -dot(step, v), q = params[i][j];
        return !(q <= lo && d < 0 || q >= hi && d > 0);
      });
      if (kept.length === free.length) break;
      free = kept;
    }
    let accepted = false;
    for (let amount = 1; amount >= 1 / 16; amount /= 2) {
      const trial = params.map((row) => row.slice());
      for (const { i, j, lo, hi, v } of free) {
        trial[i][j] = clamp(trial[i][j] - amount * clamp(dot(step, v) / rad2, -25, 25), lo, hi);
      }
      const next = error(trial);
      if (dot(next, next) < dot(delta, delta)) {
        accepted = true;
        params = trial;
        delta = next;
        break;
      }
    }
    if (!accepted || pass === 5) {
      if (!seeded && chains.length === 1 && Math.hypot(...delta) > tolerance) {
        seeded = true;
        const q = bentSeed(chains[0], params[0], target);
        if (q !== params[0]) {
          params = [q];
          delta = error(params);
          continue;
        }
      }
      if (!accepted) break;
    }
  }
  return { params, distance: Math.hypot(...delta) };
}
function timesIdentity(scale) {
  return [scale, 0, 0, 0, scale, 0, 0, 0, scale];
}
function segmentDistance(p, q, r, s) {
  const a = sub2(q, p), b = sub2(s, r), c = sub2(p, r);
  const aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), ac = dot(a, c), bc = dot(b, c);
  const det = aa * bb - ab * ab;
  let t = det > 1e-14 ? clamp((ab * bc - bb * ac) / det, 0, 1) : 0;
  const u = clamp((ab * t + bc) / bb, 0, 1);
  t = clamp((ab * u - ac) / aa, 0, 1);
  return Math.hypot(...sub2(add2(c, times(a, t)), times(b, u)));
}
function collision(chains, local, threshold, pinch) {
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
    if (chains[i].locked || chains[j].locked) continue;
    for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++) {
      if (pinch && i === 0 && j === 1 && m === 2 && n === 2) continue;
      const a = chains[i].base + m, b = chains[j].base + n;
      if (segmentDistance(local[a], local[a + 1], local[b], local[b + 1]) < threshold)
        return [chains[i].name, chains[j].name];
    }
  }
  return null;
}

// src/defaults/gestures.js
var names = Object.freeze(["Open", "Fist", "Point", "V sign", "Thumbs up", "Pinch"]);
function pose(name, i, curve) {
  if (i === 0) {
    switch (name) {
      case "Open":
        return [0, 0, 0, 56, 0];
      case "Thumbs up":
        return [0, 0, 0, 27, 0];
      case "Pinch":
        return [9, 20, 20, 26, 82];
      default:
        return [0, 20, 32, 55, 123];
    }
  }
  if (name === "Open") return [0, 0, 0, [0, 10, 0, -8, -18][i], 0];
  if (name === "Thumbs up") return [89, 83, 47, 0, 0];
  if (name === "Point" && i === 1) return [0, 0, 0, 2, 0];
  if (name === "V sign" && i <= 2) return [0, 0, 0, i === 1 ? 17 : -12, 0];
  if (name === "Pinch") return i === 1 ? [51, 76, 41, 4, 0] : [13, 14, 9, 6 - 4 * i, 0];
  return [...curve, 0, 0];
}

// src/gesture/index.js
var title = (s) => s[0].toUpperCase() + s.slice(1);
function gestureControls(rig) {
  const unavailable3 = (i) => !rig?.chains[i] || rig.chains[i].locked;
  const all = fingers.every((_, i) => unavailable3(i));
  const controls = [];
  function push(key, label2, group, disabled, min = -1, max = 1, step = 0.01) {
    controls.push({ key, label: label2, min, max, step, group, disabled });
  }
  push("intensity", "Preset blend", "Hand", all, 0);
  push("curl", "Master curl", "Hand", all);
  push("spread", "Spread", "Hand", all);
  push("opposition", "Thumb opposition", "Hand", unavailable3(0));
  fingers.forEach((name, i) => push(name, title(name), "Finger curl", unavailable3(i)));
  fingers.forEach((name, i) => {
    for (let j = 1; j <= 3; j++) {
      push(name + j, ["Base", "Middle", "Tip"][j - 1] + " flexion \xB0", title(name) + " joints", unavailable3(i), -110, 110, 1);
    }
  });
  return controls;
}
var descriptors = gestureControls(null);
var resetGesture = Object.freeze({
  ...Object.fromEntries(descriptors.map(({ key }) => [key, 0])),
  intensity: 1,
  preset: null,
  target: null
});
var gesturePresets = Object.freeze(Object.fromEntries(
  names.map((preset) => [preset, Object.freeze({ ...resetGesture, preset })])
));
var limit = (chain, q) => q.map((v, i) => clamp(v, ...chain.limits[i]));
function parameters(chain, i, g, curve) {
  const q = chain.rest.slice();
  if (g.preset) {
    const goal = limit(chain, pose(g.preset, i, curve));
    for (let j = 0; j < 5; j++) q[j] += (goal[j] - q[j]) * (g.intensity ?? 1);
  }
  const curl = clamp((g.curl ?? 0) + (g[chain.name] ?? 0), -1, 1);
  const flex = i ? curve : [5, 20, 35];
  for (let j = 0; j < 3; j++) q[j] += curl * flex[j] + (g[chain.name + (j + 1)] ?? 0);
  const openness = 1 - clamp(q[0] / 80, 0, 1);
  q[3] += (g.spread ?? 0) * [27, 16, 3, -10, -21][i] * openness;
  if (!i) q[4] += curl * 123 + (g.opposition ?? 0) * 135;
  return limit(chain, q);
}
function validGesture(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return false;
  if (g.preset != null && !names.includes(g.preset)) return false;
  if (g.target != null && (!isTip(g.target.index) || !Array.isArray(g.target.local) || g.target.local.length !== 3 || !g.target.local.every(Number.isFinite))) return false;
  for (const key of Object.keys(g)) {
    if (key === "target" || key === "preset") continue;
    const control = descriptors.find((c) => c.key === key);
    if (!control || !Number.isFinite(g[key]) || g[key] < control.min || g[key] > control.max) return false;
  }
  return true;
}
var isTip = (i) => [4, 8, 12, 16, 20].includes(i);
function solveGesture(rig, gesture = {}) {
  const local = [];
  for (const { ref, local: rest } of rig.points) local[ref.index] = rest;
  const angles = [], warnings = [];
  const result = { local, angles, warnings };
  if (!validGesture(gesture)) return { ...result, code: "INVALID_GESTURE" };
  const chains = rig.chains;
  for (const [i, chain] of chains.entries()) {
    angles[i] = chain.locked ? [] : parameters(chain, i, gesture, rig.curlCurve);
  }
  const tolerance = rig.palmWidth * 0.02;
  const pinch = gesture.preset === "Pinch" && (gesture.intensity ?? 1) > 0;
  if (pinch) {
    if (chains[0].locked || chains[1].locked) return { ...result, code: "INCOMPLETE_PINCH" };
    const full = [0, 1].map((i) => parameters(chains[i], i, { ...gesture, intensity: 1 }, rig.curlCurve));
    const { params, distance: distance3 } = reach(chains.slice(0, 2), full, [], tolerance);
    result.distance = distance3;
    if (distance3 > tolerance) warnings.push("Pinch out of reach. Showing the closest legal contact.");
    for (const i of [0, 1]) {
      angles[i] = limit(chains[i], angles[i].map((q, j) => q + (params[i][j] - full[i][j]) * (gesture.intensity ?? 1)));
    }
  }
  if (gesture.target) {
    const i = gesture.target.index / 4 - 1;
    if (chains[i].locked) return { ...result, code: "INCOMPLETE_FINGER" };
    const { params, distance: distance3 } = reach([chains[i]], [angles[i]], canonical(rig, gesture.target.local), tolerance);
    angles[i] = params[0];
    result.distance = distance3;
    if (distance3 > tolerance) warnings.push("Target out of reach at this depth. Showing the closest pose.");
  }
  let changed = false;
  for (const [i, chain] of chains.entries()) {
    if (chain.locked || angles[i].every((v, j) => v === chain.rest[j])) continue;
    const points = forward(chain, angles[i]);
    for (let j = 1; j <= 3; j++) local[chain.base + j] = canonical(rig, points[j]);
    changed = true;
  }
  if (changed) {
    const pair2 = collision(chains, local, rig.palmWidth * 0.025, pinch);
    if (pair2) warnings.push("Possible contact between " + pair2.join(" and ") + ".");
  }
  return result;
}
function gestureTarget(rig, angles, gesture, index, point2, depth2) {
  if (!isTip(index) || rig.chains[index / 4 - 1].locked) throw new RangeError("INCOMPLETE_FINGER");
  const p = transform(inverse(rig.parent), point2);
  const R = oriented(rig, {
    yaw: angles.yaw + rig.baseline.yaw,
    pitch: angles.pitch + rig.baseline.pitch,
    roll: angles.roll + rig.baseline.roll
  });
  const z = depth2 ?? mulVec(R, solveGesture(rig, gesture).local[index])[2];
  const local = mulVec(transpose(R), [(p.x - rig.pivot.x) / rig.scale, (rig.pivot.y - p.y) / rig.scale, z]);
  return { target: { index, local } };
}

// src/hand/template.js
var handTemplate = Object.freeze([
  [0, 0, 0],
  [0.38, 0.28, 0.09],
  [0.68, 0.49, 0.15],
  [0.89, 0.69, 0.19],
  [1.08, 0.88, 0.2],
  [0.32, 0.93, 0.025],
  [0.4, 1.42, 0.025],
  [0.45, 1.73, 0.025],
  [0.49, 1.97, 0.025],
  [0, 1, 0.065],
  [0, 1.55, 0.065],
  [0, 1.9, 0.065],
  [0, 2.17, 0.065],
  [-0.29, 0.94, 0.037],
  [-0.36, 1.44, 0.037],
  [-0.4, 1.76, 0.037],
  [-0.43, 2.01, 0.037],
  [-0.56, 0.79, -0.025],
  [-0.68, 1.18, -0.025],
  [-0.76, 1.42, -0.025],
  [-0.82, 1.61, -0.025]
].map((point2) => Object.freeze(point2)));
function handedness(part) {
  if (part !== "rightHand" && part !== "leftHand") throw new RangeError("INVALID_HAND");
  return part === "rightHand" ? 1 : -1;
}
function templateFor(parity, facing) {
  return handTemplate.map(([x, y, z]) => [x * parity, y, z * (facing === "palm" ? 1 : -1)]);
}
function createHand(part, pivot, scale, mirror = false, facing = "palm") {
  if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(pivot.x) || !Number.isFinite(pivot.y) || !["palm", "back"].includes(facing)) throw new RangeError("INVALID_PLACEMENT");
  const parity = handedness(part) * (mirror ? -1 : 1) * (facing === "palm" ? 1 : -1);
  return templateFor(parity, facing).map(([x, y], index) => ({
    ref: { part, index },
    x: pivot.x + x * scale,
    y: pivot.y - y * scale
  }));
}

// src/hand/index.js
var zero2 = { yaw: 0, pitch: 0, roll: 0 };
var anchors = [5, 9, 13, 17];
function cross(u, v) {
  const [x, y, z] = u, [a, b, c] = v;
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}
var normalized = (v) => times(v, 1 / Math.hypot(...v));
var validPoint = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
var validAngles = (a) => a && [a.yaw, a.pitch, a.roll].every(Number.isFinite);
function unavailable2(message2) {
  return { rig: null, quality: "unavailable", axes: [], warnings: [message2] };
}
function basisFrom(points, pivot, knuckles, threshold) {
  const delta = (p) => [p.x - pivot.x, pivot.y - p.y, 0];
  const mean = knuckles.reduce((v, i) => [v[0] + delta(points[i])[0], v[1] + delta(points[i])[1], 0], [0, 0, 0]);
  let long = knuckles.includes(9) ? delta(points[9]) : times(mean, 1 / (knuckles.length || 1));
  const scale = Math.hypot(...long);
  long = scale > threshold ? normalized(long) : [0, 1, 0];
  const across = knuckles.length >= 2 ? sub2(delta(points[knuckles[0]]), delta(points[knuckles.at(-1)])) : [0, 0, 0];
  const orthogonal = sub2(across, times(long, dot(across, long)));
  const span3 = Math.hypot(...orthogonal);
  const first = span3 > threshold ? normalized(orthogonal) : [long[1], -long[0], 0];
  const normal = normalized(cross(first, long));
  return {
    basis: [cross(long, normal), long, normal],
    parity: Math.sign(normal[2]),
    span: span3,
    scale,
    roll: Math.atan2(long[0], long[1]) / rad2
  };
}
function lift(points, part, pivot, scale, baseline, template, bendDirection) {
  const R = rotation(baseline), inv = transpose(R);
  const view = [];
  const result = [];
  for (let i = 0; i < 21; i++) {
    const p = points[i];
    if (!p?.present) continue;
    const x = (p.x - pivot.x) / scale, y = (pivot.y - p.y) / scale;
    let z = mulVec(R, template[i])[2];
    if (i > 1 && (i - 1) % 4 && view[i - 1]) {
      const prev = view[i - 1], length = Math.hypot(...sub2(template[i], template[i - 1]));
      const distance3 = Math.hypot(x - prev[0], y - prev[1]);
      const dz = z - mulVec(R, template[i - 1])[2];
      const w = Math.min(1, Math.max(0, (0.88 - Math.hypot(distance3, dz) / length) / 0.24));
      const stroke = (i - 1) % 4 === 3 && y < prev[1] ? -1 : 1;
      z = prev[2] + (1 - w) * dz + w * stroke * bendDirection * Math.sqrt(Math.max(0, length ** 2 - distance3 ** 2));
    }
    view[i] = [x, y, z];
    result.push({ ref: { part, index: i }, x: p.x, y: p.y, local: mulVec(inv, view[i]) });
  }
  return result;
}
function fitHand(doc, id, part, options = {}) {
  if (!["leftHand", "rightHand"].includes(part)) return unavailable2("Choose a left or right hand.");
  if (!options || typeof options !== "object" || Array.isArray(options) || ["mirror", "robust", "frontal", "confirmed"].some((k) => options[k] !== void 0 && typeof options[k] !== "boolean") || options.minConfidence !== void 0 && (!Number.isFinite(options.minConfidence) || options.minConfidence < 0 || options.minConfidence > 1) || options.pivot !== void 0 && !validPoint(options.pivot)) return unavailable2("Check the hand calibration values.");
  const person = doc.people.find((p) => p.id === id);
  if (!person) return unavailable2("Select a person first.");
  const points = person.parts[part] ?? [];
  if (!points.some((p) => p.present)) return unavailable2("Add a hand to edit this wrist.");
  const wrist = person.parts.body[part === "rightHand" ? 4 : 7];
  const pivot = points[0]?.present ? points[0] : options.pivot ?? (wrist?.present ? wrist : null);
  if (!validPoint(pivot)) return unavailable2("Place the wrist or choose a pivot.");
  const confidence = options.minConfidence ?? 0.1;
  const visible2 = (i) => points[i]?.present && points[i].visible && points[i].confidence >= confidence;
  const knuckles = anchors.filter(visible2);
  const threshold = 1e-6;
  const basis = basisFrom(points, pivot, knuckles, threshold);
  const extent = Math.max(0, ...points.filter((p) => p.present).map((p) => Math.hypot(p.x - pivot.x, p.y - pivot.y)));
  if (!(extent > threshold)) return unavailable2("Separate the palm landmarks before fitting.");
  const facing = options.facing ?? "palm", direction2 = facing === "palm" ? 1 : -1;
  const sense = handedness(part) * direction2;
  const mirror = options.mirror ?? (basis.span > threshold && basis.parity !== sense);
  const parity = sense * (mirror ? -1 : 1);
  const bendDirection = options.bendDirection ?? direction2;
  const template = templateFor(parity, facing);
  const observations = [
    { local: template[0], x: pivot.x, y: pivot.y, weight: 1 },
    ...knuckles.map((i) => ({ local: template[i], x: points[i].x, y: points[i].y, weight: points[i].confidence }))
  ];
  const covered = knuckles.length >= 3 && basis.scale > threshold && basis.span > 0.15 * basis.scale && parity === basis.parity;
  const result = covered && !options.frontal && !options.baseline ? searchFit(observations, basis.scale, { yaw: 60, pitch: 60, robust: options.robust }) : null;
  const scale = options.scale ?? result?.scale ?? (basis.scale > threshold ? basis.scale : extent / 2);
  const baseline = options.baseline ?? result?.baseline ?? { ...zero2, roll: basis.roll };
  const curlCurve = options.curlCurve ?? [65, 90, 55];
  const jointLimits = options.jointLimits ?? [[-25, 90], [-10, 110], [-10, 80]];
  if (!Number.isFinite(scale) || scale <= threshold || !validAngles(baseline) || Math.abs(baseline.pitch) > 90 || Math.abs(baseline.yaw) > 90 || !["palm", "back"].includes(facing) || ![-1, 1].includes(bendDirection) || !Array.isArray(curlCurve) || curlCurve.length !== 3 || !curlCurve.every((n) => Number.isFinite(n) && n >= 0 && n <= 180) || !Array.isArray(jointLimits) || jointLimits.length !== 3 || !jointLimits.every((pair2) => Array.isArray(pair2) && pair2.length === 2 && pair2.every(Number.isFinite) && pair2[0] <= 0 && pair2[1] >= 0 && pair2[0] >= -180 && pair2[1] <= 180))
    return unavailable2("Check the hand calibration values.");
  const warnings = [];
  if (!points[0]?.present) warnings.push("Using a virtual wrist. Hand point 0 remains missing.");
  if (!options.facing) warnings.push("Palm facing assumed. Choose Back if the fingers bend away.");
  const reliable = covered && result && result.rmsPx / scale <= 0.08 && Math.max(Math.abs(baseline.yaw), Math.abs(baseline.pitch)) < 60;
  const calibrated = options.frontal || options.baseline || options.confirmed;
  const quality = calibrated ? "full" : !reliable ? "rollOnly" : result.ambiguous || knuckles.length < 4 ? "limited" : "full";
  if (quality === "rollOnly") warnings.push("Palm width or depth is uncertain. Calibrate to enable turn and bend.");
  if (quality === "limited") warnings.push("Approximate palm orientation. Confirm calibration to use the full range.");
  const limit2 = quality === "full" ? 30 : quality === "limited" ? 15 : 0;
  const rig = {
    version: 1,
    templateVersion: 1,
    part,
    quality,
    pivot: { x: pivot.x, y: pivot.y },
    scale,
    baseline: { ...baseline },
    parent: [...identity],
    facing,
    mirror,
    parity,
    bendDirection,
    limits: { yaw: [-limit2, limit2], pitch: [-limit2, limit2], roll: [-360, 360] },
    points: lift(points, part, pivot, scale, baseline, template, bendDirection),
    basis: basis.basis,
    chains: [],
    palmWidth: 0.88,
    curlCurve: [...curlCurve]
  };
  const get = (i) => rig.points.find((p) => p.ref.index === i)?.local;
  if (get(5) && get(17)) rig.palmWidth = Math.max(0.1, Math.hypot(...sub2(get(5), get(17))));
  rig.chains = buildChains(rig, jointLimits);
  const missing = rig.chains.filter((chain) => chain.locked).map((c) => c.name);
  if (missing.length) warnings.push("Repair incomplete fingers to articulate " + missing.join(", ") + ".");
  return { rig, quality, axes: limit2 ? ["yaw", "pitch", "roll"] : ["roll"], warnings, ...result ? { rmsPx: result.rmsPx } : {} };
}
function orient(rig, angles) {
  return oriented(rig, { yaw: rig.baseline.yaw + angles.yaw, pitch: rig.baseline.pitch + angles.pitch, roll: rig.baseline.roll + angles.roll });
}
function project2(rig, R, local) {
  const [x, y] = mulVec(R, local);
  return transform(rig.parent, { x: rig.pivot.x + rig.scale * x, y: rig.pivot.y - rig.scale * y });
}
function repairHand(rig, replace2 = false, angles = zero2) {
  const template = templateFor(rig.parity, rig.facing), R = orient(rig, angles);
  const patch = [];
  const get = (i) => rig.points.find((p) => p.ref.index === i)?.local;
  for (let index = 0; index < 21; index++) {
    const chain = rig.chains[Math.floor((index - 1) / 4)];
    const collapsed = chain?.locked && [0, 1, 2, 3].every((j) => get(chain.base + j));
    if (!replace2 && get(index) && !collapsed) continue;
    let local = template[index];
    if (!replace2 && chain) {
      const base = chain.base;
      let a = index, b = index;
      while (a >= base && !get(a)) a--;
      while (b <= base + 3 && !get(b)) b++;
      if (collapsed) a = b = base;
      if (a >= base || b <= base + 3) {
        if (a < base) a = b;
        if (b > base + 3) b = a;
        const left = sub2(get(a), template[a]), right = sub2(get(b), template[b]);
        const t = a === b ? 0 : (index - a) / (b - a);
        local = local.map((n, i) => n + left[i] + (right[i] - left[i]) * t);
      }
    }
    patch.push({ ref: { part: rig.part, index }, ...project2(rig, R, local) });
  }
  return patch;
}
function projectHand(rig, angles, bounds, gesture = {}, allowOutside = false) {
  if (!rig || !validAngles(angles)) return { ok: false, code: "INVALID_ANGLES", refs: [] };
  for (const key of ["yaw", "pitch"]) {
    const [min, max] = rig.limits[key];
    if (angles[key] < min || angles[key] > max) return { ok: false, code: "ANGLE_LIMIT", refs: [] };
  }
  const R = orient(rig, angles), rest = !rig.inherited && !angles.yaw && !angles.pitch && !angles.roll;
  if (!gesture || typeof gesture !== "object" || Array.isArray(gesture))
    return { ok: false, code: "INVALID_GESTURE", refs: [] };
  const active = Object.keys(gesture).some((key) => !Object.hasOwn(resetGesture, key) || gesture[key] !== resetGesture[key]);
  const result = active ? solveGesture(rig, gesture) : null;
  if (result?.code) return { ok: false, code: result.code, refs: [] };
  const patch = rig.points.map((point2) => {
    const { ref } = point2;
    const local = result?.local[ref.index] ?? point2.local;
    const xy2 = rest && local === point2.local ? transform(rig.parent, point2) : project2(rig, R, local);
    return { ref: { ...ref }, ...xy2 };
  });
  return validatePatch(patch, bounds, allowOutside) ?? { ok: true, angles: { ...angles }, warnings: result?.warnings ?? [], patch };
}

// src/topology/index.js
var headIndices = Object.freeze([0, 14, 15, 16, 17]);
var wristIndices = Object.freeze({ leftHand: 7, rightHand: 4 });
var capacities = Object.freeze({ body: 18, face: 70, leftHand: 21, rightHand: 21 });
var parts = Object.freeze(Object.keys(capacities));
var rigParts = Object.freeze(["head", "leftHand", "rightHand", "body"]);
var keys = Object.freeze({
  body: "pose_keypoints_2d",
  face: "face_keypoints_2d",
  leftHand: "hand_left_keypoints_2d",
  rightHand: "hand_right_keypoints_2d"
});
function validRef(ref) {
  return !!ref && parts.includes(ref.part) && Number.isInteger(ref.index) && ref.index >= 0 && ref.index < capacities[ref.part];
}
function owner({ part, index }) {
  if (part === "body") return headIndices.includes(index) ? "head" : "body";
  return part === "face" ? "head" : part;
}
function resolveLayout(spec) {
  if (typeof spec === "string") {
    if (!["openpose18", "dwpose68plus2"].includes(spec)) throw new Error("UNKNOWN_TOPOLOGY");
    return { id: spec, keys, order: {}, eyeAliases: spec === "dwpose68plus2" };
  }
  if (!spec || !/^[a-z][a-z0-9_-]{0,62}$/i.test(spec.id) || typeof spec.id !== "string" || ["openpose18", "dwpose68plus2"].includes(spec.id)) throw new Error("UNKNOWN_TOPOLOGY");
  const names2 = { ...keys }, order = {};
  for (const part of parts) {
    const key = spec.keys?.[part] ?? keys[part];
    if (typeof key !== "string" || !/^[a-z][a-z0-9_-]{0,127}$/i.test(key) || Object.hasOwn(Object.prototype, key) || ["person_id", "id"].includes(key)) throw new Error("INVALID_KEY");
    names2[part] = key;
    const map = spec.order?.[part];
    if (map !== void 0) {
      if (!Array.isArray(map) || map.length !== capacities[part] || new Set(map).size !== map.length || !Array.from(map).every((i) => Number.isInteger(i) && i >= 0 && i < map.length)) throw new Error("INVALID_MAP");
      order[part] = map.slice();
    }
  }
  if (new Set(Object.values(names2)).size !== parts.length) throw new Error("DUPLICATE_KEY");
  return { id: spec.id, keys: names2, order, eyeAliases: spec.eyeAliases === true };
}

// src/adapters/index.js
function diagnostic(code, detail = "") {
  return Object.assign(new Error(detail ? code + " \xB7 " + detail : code), { code });
}
function dimension(n, max = 32768) {
  return Number.isFinite(n) && n > 0 && n <= max;
}
function checkData(obj, budget = 2e6) {
  function check2(v, depth2) {
    if (--budget < 0 || depth2 > 48) throw diagnostic("INPUT_LIMIT");
    if (v === null || typeof v === "boolean" || Number.isFinite(v)) return;
    if (typeof v === "string") {
      budget -= v.length;
      if (budget < 0) throw diagnostic("INPUT_LIMIT");
      return;
    }
    if (Array.isArray(v)) {
      if (v.length > budget) throw diagnostic("INPUT_LIMIT");
      for (let i = 0; i < v.length; i++) check2(v[i], depth2 + 1);
    } else if (typeof v === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(v))) {
      for (const k in v) if (Object.hasOwn(v, k)) {
        budget -= k.length;
        check2(v[k], depth2 + 1);
      }
    } else throw diagnostic(typeof v === "number" ? "NON_FINITE" : "INVALID_JSON");
  }
  check2(obj, 0);
}
function toPixel(v, size, units) {
  return units === "pixels" ? v : units === "signed" ? (v + 1) * size / 2 : v * size;
}
function fromPixel(v, size, units) {
  return units === "pixels" ? v : units === "signed" ? 2 * v / size - 1 : v / size;
}
function safeId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 128 && !Object.hasOwn(Object.prototype, id);
}
function sourceId(source) {
  const raw = source.id ?? source.person_id;
  return typeof raw === "string" || typeof raw === "number" && raw >= 0 ? String(raw) : "";
}
function blank() {
  return { x: 0, y: 0, confidence: 0, present: false, visible: true };
}
function readPose(input, options) {
  const { topology, coordinates, width = input?.canvas_width, height = input?.canvas_height, limits = {}, ids } = options ?? {};
  const layout = resolveLayout(topology);
  if (!["pixels", "normalized", "signed"].includes(coordinates)) throw diagnostic("UNKNOWN_COORDINATES");
  const { maxPeople = 256, maxDimension = 32768, maxValues = 2e6 } = limits;
  if (![maxPeople, maxDimension, maxValues].every((n) => Number.isSafeInteger(n) && n > 0)) throw diagnostic("INVALID_LIMIT");
  if (!dimension(width, maxDimension) || !dimension(height, maxDimension)) throw diagnostic("INVALID_DIMENSIONS");
  if (!Array.isArray(input?.people) || input.people.length > maxPeople) throw diagnostic("INVALID_PEOPLE");
  if (ids !== void 0 && (!Array.isArray(ids) || ids.length !== input.people.length || !Array.from(ids).every(safeId) || new Set(ids).size !== ids.length))
    throw diagnostic("INVALID_IDS");
  checkData(input, maxValues);
  const { people, ...source } = structuredClone(input);
  const used = /* @__PURE__ */ new Set();
  const decoded = people.map((raw, i) => {
    if (!raw || Array.isArray(raw) || typeof raw !== "object") throw diagnostic("INVALID_PERSON");
    let id = ids?.[i] ?? sourceId(raw);
    if (!safeId(id) || used.has(id)) {
      let n = i + 1;
      while (used.has("person-" + n)) n++;
      id = "person-" + n;
    }
    used.add(id);
    const result = { body: [], face: [], leftHand: [], rightHand: [] };
    for (const part of parts) {
      const field2 = layout.keys[part], data = raw[field2];
      if (data === void 0) continue;
      if (!Array.isArray(data) || !{ body: [0, 54], face: [0, 204, 210], leftHand: [0, 63], rightHand: [0, 63] }[part].includes(data.length))
        throw diagnostic("INVALID_LENGTH", field2);
      const count = data.length / 3;
      for (let j = 0; j < count; j++) {
        const slot = layout.order[part]?.[j] ?? j;
        if (slot >= count) throw diagnostic("INVALID_MAP");
        const x = toPixel(data[slot * 3], width, coordinates), y = toPixel(data[slot * 3 + 1], height, coordinates);
        const confidence = data[slot * 3 + 2];
        if (![data[slot * 3], data[slot * 3 + 1], confidence, x, y].every(Number.isFinite) || confidence < 0 || confidence > 1)
          throw diagnostic("INVALID_TRIPLET", field2 + "[" + slot + "]");
        result[part].push({ x, y, confidence, present: confidence > 0, visible: true });
      }
    }
    return { id, parts: result, source: raw };
  });
  return { width, height, topology: layout.eyeAliases ? "dwpose68plus2" : layout.id, layout, coordinates, people: decoded, source };
}
function writePose(doc, options = {}) {
  const { width, height, coordinates, layout } = doc;
  const out = structuredClone(doc.source);
  if (options.includeDimensions || Object.hasOwn(out, "canvas_width")) out.canvas_width = width;
  if (options.includeDimensions || Object.hasOwn(out, "canvas_height")) out.canvas_height = height;
  out.people = doc.people.map((person) => {
    const raw = structuredClone(person.source);
    for (const part of parts) {
      const points = person.parts[part], key = layout.keys[part];
      if (!points.length) continue;
      const data = raw[key] ??= [];
      points.forEach((p, index) => {
        const k = 3 * (layout.order[part]?.[index] ?? index);
        if (p.present && options.flattenVisibility && (!p.visible || p.occluded)) {
          data[k] = data[k + 1] = data[k + 2] = 0;
        } else if (p.present) {
          if (toPixel(data[k], width, coordinates) !== p.x) data[k] = fromPixel(p.x, width, coordinates);
          if (toPixel(data[k + 1], height, coordinates) !== p.y) data[k + 1] = fromPixel(p.y, height, coordinates);
          data[k + 2] = p.confidence;
        } else if (data[k + 2] !== 0) data[k] = data[k + 1] = data[k + 2] = 0;
      });
    }
    return raw;
  });
  return (
    /** @type {Pose} */
    out
  );
}
function withPerson(doc, id, person) {
  const index = doc.people.findIndex((p) => p.id === id);
  if (index < 0) throw diagnostic("UNKNOWN_PERSON");
  const people = doc.people.slice();
  people[index] = person;
  return { ...doc, people };
}
function applyPatch(doc, id, patch, allowOutside = false) {
  const person = doc.people.find((p) => p.id === id);
  if (!person) throw diagnostic("UNKNOWN_PERSON");
  const bad = validatePatch(patch, doc, allowOutside);
  if (bad) throw Object.assign(diagnostic(bad.code), { refs: bad.refs });
  const touched = /* @__PURE__ */ new Set(), next = { ...person.parts };
  let changed = false;
  for (const { ref, x, y } of patch) {
    if (!validRef(ref)) throw diagnostic("INVALID_REFERENCE");
    const { part, index } = ref, p = person.parts[part][index], key = part + index;
    if (!p?.present || touched.has(key)) throw diagnostic(touched.has(key) ? "DUPLICATE_REFERENCE" : "MISSING_POINT");
    touched.add(key);
    if (p.x === x && p.y === y) continue;
    if (next[part] === person.parts[part]) next[part] = next[part].slice();
    next[part][index] = { ...p, x, y };
    changed = true;
  }
  return changed ? withPerson(doc, id, { ...person, parts: next }) : doc;
}
function readPoints(arrays, options) {
  const raw = {}, layout = resolveLayout("openpose18");
  for (const [part, values] of Object.entries(arrays)) {
    if (!parts.includes(part) || !Array.isArray(values) || values.length > 70) throw diagnostic("INVALID_PART");
    raw[layout.keys[part]] = values.flatMap((v) => {
      if (v === null) return [0, 0, 0];
      if (!Array.isArray(v) || ![2, 3].includes(v.length)) throw diagnostic("INVALID_POINT");
      return [v[0], v[1], v.length === 2 ? 1 : v[2]];
    });
  }
  return readPose({ people: [raw] }, { ...options, topology: "openpose18" });
}

// src/session/model.js
var success = Object.freeze({ ok: true });
function fail(code, refs = []) {
  return { ok: false, code, refs };
}
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const k of Object.keys(value)) freeze(value[k]);
  }
  return value;
}
function lookup(doc, id) {
  const person = doc.people.find((p) => p.id === id);
  if (!person) throw diagnostic("UNKNOWN_PERSON");
  return person;
}
function same(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
function similarity(m) {
  if (!Array.isArray(m) || m.length !== 6 || !Array.from(m).every(Number.isFinite)) return false;
  const [a, b, c, d] = m, scale = Math.hypot(a, b);
  return scale > 1e-8 && scale < 1e8 && Math.abs(a * c + b * d) < 1e-10 * scale ** 2 && Math.abs(scale - Math.hypot(c, d)) < 1e-10 * scale;
}
function translate(x, y) {
  return [1, 0, 0, 1, x, y];
}
function around({ x, y }, degrees, scale = 1) {
  const a = scale * Math.cos(degrees * Math.PI / 180), b = scale * Math.sin(degrees * Math.PI / 180);
  return [a, b, -b, a, x - x * a + y * b, y - x * b - y * a];
}
var neutral2 = Object.fromEntries(expressionControls(null).map((c) => [c.key, 0]));
function capture(parts3, part) {
  const out = [];
  for (const key of part === "body" ? ["body"] : part === "head" ? ["body", "face"] : ["body", part]) {
    parts3[key].forEach((p, index) => {
      if (p.present && (owner({ part: key, index }) === part || key === "body" && index === wristIndices[part]))
        out.push([key, index, p.x, p.y, p.confidence, p.visible]);
    });
  }
  return out;
}
function model(doc, id, part, options = {}) {
  const fit = part === "body" ? fitBody(doc, id) : part === "head" ? fitHead(doc, id, options) : fitHand(doc, id, part, options);
  const angles = { yaw: 0, pitch: 0, roll: 0 };
  const body2 = fit.rig && "segments" in fit.rig ? { segments: Object.fromEntries(fit.rig.segments.map((k) => [k, { ...angles }])), bindings: {} } : {};
  return {
    ...fit,
    ...body2,
    angles,
    expression: { ...neutral2 },
    gesture: { ...resetGesture },
    contour: false,
    options: structuredClone(options),
    rest: capture(lookup(doc, id).parts, part)
  };
}
function modelsFor(doc, id, options = {}) {
  return Object.fromEntries(rigParts.map((part) => [part, model(doc, id, part, options)]));
}
function initial(doc, options = {}) {
  return freeze({ doc, models: Object.fromEntries(doc.people.map(({ id }) => [id, modelsFor(doc, id, options)])) });
}
function setState(frame, id, part, value) {
  const models = { ...frame.models[id], [part]: value };
  if (models.body?.bindings?.[part] && frame.models[id][part].rest !== value.rest) {
    const bindings = { ...models.body.bindings };
    delete bindings[part];
    models.body = { ...models.body, bindings };
  }
  return { ...frame, models: { ...frame.models, [id]: models } };
}
function evaluate(state, doc, allowOutside = false) {
  const { rig, angles, gesture, contour, expression } = state;
  if (rig.part === "body") return projectBody(rig, angles, doc, state.segments, allowOutside);
  return rig.part === "head" ? projectHead(rig, angles, doc, expression, { contour, allowOutside }) : projectHand(rig, angles, doc, gesture, allowOutside);
}
function parameters2(state, changes) {
  const { angles, expression, gesture, contour } = changes;
  const head = state.rig?.part === "head";
  const body2 = state.rig?.part === "body";
  if (Object.keys(changes).some((k) => !["angles", ...body2 ? ["segments", "allowOutside"] : head ? ["expression", "contour"] : ["gesture"]].includes(k)) || changes.allowOutside !== void 0 && typeof changes.allowOutside !== "boolean" || contour !== void 0 && typeof contour !== "boolean") throw diagnostic("INVALID_CONTROL");
  for (const key of ["angles", "expression", "gesture"]) {
    const values = changes[key];
    if (values !== void 0 && (!values || typeof values !== "object" || Array.isArray(values) || Object.keys(values).some((k) => !Object.hasOwn(state[key], k)))) throw diagnostic("INVALID_CONTROL");
  }
  const next = {
    ...state,
    angles: { ...state.angles, ...angles },
    expression: { ...state.expression, ...expression },
    gesture: { ...state.gesture, ...structuredClone(gesture) },
    contour: contour ?? state.contour
  };
  if (changes.segments !== void 0) {
    const groups = changes.segments;
    if (!groups || typeof groups !== "object" || Array.isArray(groups)) throw diagnostic("INVALID_CONTROL");
    next.segments = { ...state.segments };
    for (const [key, value] of Object.entries(groups)) {
      if (!Object.hasOwn(state.segments, key) || !value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((k) => !Object.hasOwn(state.angles, k))) throw diagnostic("INVALID_CONTROL");
      next.segments[key] = { ...state.segments[key], ...value };
    }
  }
  if (Object.keys(changes).every((k) => same(state[k], next[k]))) return state;
  return next;
}
function allPoints(person, part = "person") {
  const patch = [];
  for (const key of parts) person.parts[key].forEach((p, index) => {
    const ref = { part: key, index };
    if (p.present && (part === "person" || owner(ref) === part)) patch.push({ ref, x: p.x, y: p.y });
  });
  return patch;
}
function carry(frame, id, m, part = "person", allowOutside = false, fixed = null) {
  if (part === "body") part = "person";
  if (!similarity(m)) throw diagnostic("INVALID_TRANSFORM");
  if (part !== "person" && !rigParts.includes(part)) throw diagnostic("UNKNOWN_PART");
  const person = lookup(frame.doc, id);
  if (same(m, [1, 0, 0, 1, 0, 0])) return frame;
  let next = frame;
  if (frame.models[id].body.bindings?.[part]) {
    const body2 = frame.models[id].body, bindings = { ...body2.bindings };
    delete bindings[part];
    next = setState(next, id, "body", { ...body2, bindings });
  }
  const patch = [];
  const moved = /* @__PURE__ */ new Set();
  for (const key of rigParts) {
    if (part !== "person" && key !== part) continue;
    const state = frame.models[id][key];
    if (!state.rig) continue;
    const parent = compose(m, state.rig.parent);
    if (!similarity(parent)) throw diagnostic("INVALID_TRANSFORM");
    const value = { ...state, rig: { ...state.rig, parent } };
    const result = evaluate(value, frame.doc, allowOutside);
    if (!result.ok) throw result;
    next = setState(next, id, key, value);
    moved.add(key);
    patch.push(...result.patch);
  }
  for (const point2 of allPoints(person, part)) if (!moved.has(owner(point2.ref)))
    patch.push({ ref: point2.ref, ...transform(m, point2) });
  if (fixed) for (const p of patch) {
    const original = person.parts[p.ref.part][p.ref.index];
    if (original.x === fixed.x && original.y === fixed.y) {
      p.x = fixed.x;
      p.y = fixed.y;
    }
  }
  const doc = applyPatch(frame.doc, id, patch, allowOutside);
  return doc === next.doc ? next : { ...next, doc };
}
function insertPoints(doc, id, patch, erase = false, allowOutside = false) {
  const person = lookup(doc, id), next = { ...person.parts };
  const bad = erase ? null : validatePatch(patch, doc, allowOutside);
  if (bad) throw bad;
  for (const { ref, x, y } of patch) {
    if (!validRef(ref)) throw diagnostic("INVALID_REFERENCE");
    const { part, index } = ref;
    if (next[part] === person.parts[part]) next[part] = next[part].slice();
    const points = next[part], old = points[index];
    const size = part === "face" && index < 68 ? 68 : capacities[part];
    while (points.length < size) points.push(blank());
    points[index] = erase ? blank() : { x, y, present: true, confidence: old?.confidence || 1, visible: old?.visible ?? true };
  }
  return withPerson(doc, id, { ...person, parts: next });
}
function reachPoint(frame, id, { ref, x, y, flip: flip2 = false }) {
  const end = ref?.index;
  if (ref?.part !== "body" || ![4, 7, 10, 13].includes(end) || ![x, y].every(Number.isFinite))
    throw diagnostic("INVALID_REFERENCE");
  const [a, b, c] = lookup(frame.doc, id).parts.body.slice(end - 2, end + 1);
  if (![a, b, c].every((p) => p?.present && p.visible)) throw diagnostic("MISSING_LIMB");
  const l = Math.hypot(b.x - a.x, b.y - a.y), r = Math.hypot(c.x - b.x, c.y - b.y);
  if (Math.min(l, r) < 1e-6) throw diagnostic("MISSING_LIMB");
  if (!flip2 && x === c.x && y === c.y) return frame;
  const distance3 = Math.hypot(x - a.x, y - a.y);
  const angle = distance3 > 1e-6 ? Math.atan2(y - a.y, x - a.x) : Math.atan2(c.y - a.y, c.x - a.x);
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const d = Math.min(l + r, Math.max(Math.abs(l - r), distance3, 1e-6));
  const along = (l * l - r * r + d * d) / (2 * d);
  const cross2 = (c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x);
  const bend = Math.abs(cross2) > 1e-6 ? Math.sign(cross2) : end === 4 || end === 10 ? 1 : -1;
  const across = Math.sqrt(Math.max(0, l * l - along * along)) * bend * (flip2 ? -1 : 1);
  const next = movePoint(frame, id, {
    ref: { part: "body", index: end - 1 },
    x: a.x + along * ux - across * uy,
    y: a.y + along * uy + across * ux
  });
  return movePoint(next, id, { ref, x: a.x + d * ux, y: a.y + d * uy });
}
function movePoint(frame, id, { ref, x, y }) {
  if (!validRef(ref)) throw diagnostic("INVALID_REFERENCE");
  const point2 = lookup(frame.doc, id).parts[ref.part][ref.index];
  if (!point2?.present) throw diagnostic("MISSING_POINT");
  if (point2.x === x && point2.y === y) return frame;
  const doc = applyPatch(frame.doc, id, [{ ref, x, y }]);
  const part = ref.part === "body" && Object.keys(wristIndices).find((k) => wristIndices[k] === ref.index);
  const next = { ...frame, doc };
  return part ? carry(next, id, translate(x - point2.x, y - point2.y), part) : next;
}

// src/session/joints.js
var limbs2 = [[1, 2, 3, 4], [1, 5, 6, 7], [1, 8, 9, 10], [1, 11, 12, 13]];
var fingers2 = Array.from({ length: 5 }, (_, i) => [0, 1 + i * 4, 2 + i * 4, 3 + i * 4, 4 + i * 4]);
function rotationPlan(parts3, ref) {
  const { part, index } = ref;
  const points = parts3[part], point2 = points[index];
  if (!point2?.present) return null;
  if (owner(ref) === "head" || part === "body" && index === 1)
    return { pivot: point2, indices: [], attached: "head" };
  if (part !== "body" && index === 0) return { pivot: point2, indices: [], attached: part };
  const chain = (part === "body" ? limbs2 : fingers2).find((path) => path.includes(index));
  const at = chain.indexOf(index);
  const indices = chain.slice(at + 1).filter((i) => points[i]?.present);
  const attached = part === "body" ? Object.keys(wristIndices).find((key) => wristIndices[key] === chain.at(-1)) : null;
  if (indices.length || attached && parts3[attached].some((p) => p.present))
    return { pivot: point2, indices, attached };
  const parent = chain.slice(0, at).reverse().find((i) => points[i]?.present);
  return parent === void 0 ? null : { pivot: points[parent], indices: [index], attached: null };
}
function rotateJoint(frame, id, { ref, degrees, allowOutside = false }) {
  if (!validRef(ref)) throw diagnostic("INVALID_REFERENCE");
  if (!Number.isFinite(degrees) || typeof allowOutside !== "boolean") throw diagnostic("INVALID_CONTROL");
  const { parts: parts3 } = lookup(frame.doc, id);
  const plan = rotationPlan(parts3, ref);
  if (!plan) throw diagnostic(parts3[ref.part][ref.index]?.present ? "MISSING_PARENT" : "MISSING_POINT");
  const angle = degrees % 360;
  if (Math.abs(angle) < 1e-10 || 360 - Math.abs(angle) < 1e-10) return { draft: frame };
  const { pivot, indices, attached } = plan;
  const m = around(pivot, angle), part = ref.part;
  const patch = indices.map((index) => ({ ref: { part, index }, ...transform(m, parts3[part][index]) }));
  const doc = applyPatch(frame.doc, id, patch, allowOutside);
  let draft = doc === frame.doc ? frame : { ...frame, doc };
  if (attached) draft = carry(draft, id, m, attached, allowOutside, pivot);
  return { draft, rebase: doc !== frame.doc ? part : null };
}

// src/session/body.js
var unit = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function validOrientation(m) {
  if (!Array.isArray(m) || m.length !== 9 || !m.every(Number.isFinite)) return false;
  const [a, b, c, d, e, f, g, h, i] = m;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) > 0 && multiply(m, transpose(m)).every((n, i2) => Math.abs(n - unit[i2]) < 1e-8);
}
function bind(frame, id, part, source, parent) {
  const { rig } = frame.models[id][part], inv = inverse(parent);
  if (!rig) return { ...source, points: allPoints(lookup(frame.doc, id), part).map((p) => ({ ref: p.ref, ...transform(inv, p) })) };
  return { ...source, parent: compose(inv, rig.parent), inherited: rig.inherited ?? null };
}
function attach(binding, target, parent, rig) {
  const delta = same(binding.matrix, target.matrix) ? unit : multiply(target.matrix, transpose(binding.matrix));
  const move = (p) => {
    const [x, y] = mulVec(delta, [p.x - binding.anchor.x, binding.anchor.y - p.y, 0]);
    return { x: target.anchor.x + x, y: target.anchor.y - y };
  };
  if (!rig) return binding.points.map((p) => ({ ref: p.ref, ...transform(parent, move(p)) }));
  const local = binding.parent;
  const [a, b, c, d] = local;
  const scale = Math.hypot(a, b);
  const basis = [a / scale, -c / scale, 0, -b / scale, d / scale, 0, 0, 0, 1];
  const next = { ...rig, parent: compose(parent, local) };
  delete next.inherited;
  if (binding.inherited) next.inherited = binding.inherited;
  if (delta !== unit) {
    const relative = multiply(transpose(basis), multiply(delta, basis));
    next.inherited = multiply(relative, binding.inherited ?? unit);
  }
  if (delta !== unit || !same(binding.anchor, target.anchor)) {
    const p = transform(local, rig.pivot), to = move(p);
    const shifted = [a, b, c, d, local[4] + (to.x - p.x), local[5] + (to.y - p.y)];
    next.parent = compose(parent, shifted);
  }
  if (!similarity(next.parent)) throw diagnostic("INVALID_TRANSFORM");
  return next;
}
function skeleton(state, doc) {
  const result = projectBody(state.rig, state.angles, doc, state.segments, true);
  if (!result.ok) throw result;
  return result;
}
function poseBody(frame, id, value, allowOutside = false) {
  const body2 = frame.models[id].body;
  const from = skeleton(body2, frame.doc), to = skeleton(value, frame.doc);
  const bindings = { ...body2.bindings }, parent = value.rig.parent;
  let next = frame;
  const patch = to.patch.filter(({ x, y }, i) => x !== from.patch[i].x || y !== from.patch[i].y);
  for (const part of Object.keys(to.attachments)) {
    const source = from.attachments[part], target = to.attachments[part];
    if (same(source, target)) continue;
    const child = frame.models[id][part];
    const binding = bindings[part] ??= bind(frame, id, part, source, parent);
    const attached = attach(binding, target, parent, child.rig);
    if (!child.rig) patch.push(...attached);
    else {
      const state = { ...child, rig: attached };
      const projected = evaluate(state, frame.doc, true);
      if (!projected.ok) throw projected;
      patch.push(...projected.patch);
      next = setState(next, id, part, state);
    }
    if (same(binding.anchor, target.anchor) && same(binding.matrix, target.matrix)) delete bindings[part];
  }
  const doc = applyPatch(frame.doc, id, patch, allowOutside);
  return setState({ ...next, doc }, id, "body", { ...value, bindings });
}
function restoreBindings(body2, models, doc, person, bindings, equivalent2) {
  const { attachments } = skeleton(body2, doc);
  if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)) throw diagnostic("INVALID_BINDINGS");
  for (const [part, b] of Object.entries(bindings)) {
    if (!Object.hasOwn(attachments, part) || !validOrientation(b.matrix) || ![b.anchor.x, b.anchor.y].every(Number.isFinite)) throw diagnostic("INVALID_BINDINGS");
    const { rig } = models[part];
    if (rig) {
      if (!similarity(b.parent) || b.inherited !== null && !validOrientation(b.inherited) || !equivalent2(attach(b, attachments[part], body2.rig.parent, rig), rig)) throw diagnostic("STALE_BINDING");
    } else {
      if (!Array.isArray(b.points) || b.points.length > 75 || !equivalent2(attach(b, attachments[part], body2.rig.parent, null), allPoints(person, part)))
        throw diagnostic("STALE_BINDING");
    }
  }
  body2.bindings = structuredClone(bindings);
}

// src/session/presets.js
var xy = (p) => p?.present ? [p.x, p.y] : null;
var point = (p) => p && { x: p[0], y: p[1] };
var distance2 = (a, b) => a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
var direction = (a, b) => distance2(a, b) > 1e-6 ? Math.atan2(b.y - a.y, b.x - a.x) : 0;
var middle = (a, b) => a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
var hips = (b) => middle(b[8], b[11]);
var torso = (b) => distance2(hips(b), b[1]);
var eyes = (f) => [middle(f[36], f[39]), middle(f[42], f[45])];
var usableFace = (f) => distance2(...eyes(f)) > 1e-6 && f[48] && f[54];
var usableHand = (h) => distance2(h[0], h[9]) > 1e-6 && h.every(Boolean);
var sides2 = Object.keys(wristIndices);
function presetFromPerson(person, states) {
  const { body: body2, face: face2 } = person.parts;
  const preset = {};
  const skeleton2 = body2.map(xy);
  if (torso(skeleton2.map(point)) > 1e-6) preset.body = skeleton2;
  const expression = states?.head?.expression;
  const features2 = face2.slice(0, 68).map(xy);
  if (expression && Object.values(expression).some(Boolean)) preset.expression = { controls: expression };
  else if (usableFace(features2.map(point))) preset.expression = { points: features2 };
  for (const side2 of sides2) {
    const gesture = states?.[side2]?.gesture;
    const points = person.parts[side2].map(xy);
    if (gesture && !same(gesture, resetGesture)) preset[side2] = { controls: gesture };
    else if (usableHand(points.map(point))) preset[side2] = { points };
  }
  return preset;
}
function readShape(values, length) {
  if (!Array.isArray(values) || values.length !== length || values.some((v) => v !== null && (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)))) throw diagnostic("INVALID_PRESET");
  return values.map(point);
}
var presetFileLimit = 65536;
function readPresetFile(data) {
  const invalid = () => {
    throw Error("Invalid preset file.");
  };
  try {
    checkData(data, 16e3);
  } catch {
    invalid();
  }
  if (data?.version !== 1 || typeof data.name !== "string" || !data.name.trim() || data.name.length > 60 || /[\x00-\x1f]/.test(data.name) || Object.keys(data).length !== 3 || !data.preset) invalid();
  const { preset } = data;
  if (!Object.keys(preset).length) invalid();
  for (const [key, value] of Object.entries(preset)) {
    try {
      if (key === "body") {
        if (!(torso(readShape(value, 18)) > 1e-6)) invalid();
        continue;
      }
      const face2 = key === "expression";
      if (!face2 && !sides2.includes(key) || !value || Object.keys(value).length !== 1) invalid();
      if (value.points) {
        const points = readShape(value.points, face2 ? 68 : 21);
        if (!(face2 ? usableFace(points) : usableHand(points))) invalid();
      } else {
        const controls = value.controls;
        if (!(face2 ? validExpression(controls) : validGesture(controls))) invalid();
        if (controls.target && Object.keys(controls.target).length !== 2) invalid();
      }
    } catch {
      invalid();
    }
  }
  return { version: 1, name: data.name.trim(), preset };
}
function presetFilename(name) {
  const slug = name.normalize("NFC").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");
  return "pose-" + (slug || "custom") + ".preset.json";
}
function align(from, to, angle = 0, scale = 1) {
  const a = scale * Math.cos(angle), b = scale * Math.sin(angle);
  return [a, b, -b, a, to.x - a * from.x + b * from.y, to.y - b * from.x - a * from.y];
}
function replace(frame, id, part, patch, options = {}) {
  const doc = insertPoints(frame.doc, id, patch, false, true);
  return setState({ ...frame, doc }, id, part, model(doc, id, part, options));
}
function parts2(frame, id) {
  return lookup(frame.doc, id).parts;
}
var observed = (points) => points.map((p) => p.present ? p : null);
function completeHead(frame, id) {
  const head = frame.models[id].head, { rig } = head;
  if (!rig || headIndices.some((i) => parts2(frame, id).body[i]?.present)) return frame;
  const { baseline, scale, pivot, mirror, parent, inherited } = rig;
  const matrix = rotation(baseline);
  const patch = headIndices.map((index) => {
    const [x, y, z] = headTemplate.body[index];
    const [dx, dy] = mulVec(matrix, [mirror ? -x : x, y, z]);
    return { ref: { part: "body", index }, x: pivot.x + dx * scale, y: pivot.y - dy * scale };
  });
  const doc = insertPoints(frame.doc, id, patch, false, true);
  const rest = insertPoints(doc, id, head.rest.map(([part, index, x, y]) => ({ ref: { part, index }, x, y })), false, true);
  const fit = model(rest, id, "head", { ...head.options, baseline, scale, pivot, mirror });
  if (!fit.rig) throw diagnostic("UNAVAILABLE");
  fit.rig.parent = parent;
  if (inherited) Object.assign(fit.rig, { inherited });
  const state = parameters2(fit, { angles: head.angles, expression: head.expression, contour: head.contour });
  const result = evaluate(state, doc, true);
  if (!result.ok) throw result;
  return setState({ ...frame, doc: applyPatch(doc, id, result.patch, true) }, id, "head", state);
}
function setBody(frame, id, values) {
  const src = readShape(values, 18), size = torso(src);
  if (!(size > 1e-6)) throw diagnostic("MISSING_TORSO");
  const old = observed(parts2(frame, id).body), { width, height } = frame.doc;
  const scale = (torso(old) || Math.min(height * 0.26, width * 0.62)) / size;
  const matrix = align(hips(src), hips(old) ?? { x: width / 2, y: height * 0.5 }, 0, scale);
  const target = src.map((p) => p && transform(matrix, p));
  for (const start of [2, 5, 8, 11]) for (let i = start; i < start + 3; i++) {
    if (target[i] || !old[i]) continue;
    const parent = i === start ? 1 : i - 1;
    if (old[parent] && target[parent]) target[i] = transform(align(old[parent], target[parent]), old[i]);
  }
  const addHead = !allPoints(lookup(frame.doc, id), "head").length;
  const patch = [];
  target.forEach((p, index) => {
    if (p && (addHead || !headIndices.includes(index))) patch.push({ ref: { part: "body", index }, ...p });
  });
  let next = replace(frame, id, "body", patch);
  if (addHead) next = setState(next, id, "head", model(next.doc, id, "head", { frontal: true }));
  else if (old[1]) {
    const turn = old[0] && target[0] ? direction(target[1], target[0]) - direction(old[1], old[0]) : hips(old) ? direction(hips(target), target[1]) - direction(hips(old), old[1]) : 0;
    next = carry(next, id, align(old[1], target[1], turn), "head", true);
  } else {
    const { rig } = frame.models[id].head;
    if (rig) {
      const pivot = transform(rig.parent, rig.pivot);
      const size2 = rig.scale * Math.hypot(rig.parent[0], rig.parent[1]);
      const at = middle(target[16], target[17]) ?? target[0] ?? { x: target[1].x, y: target[1].y - 0.36 * torso(target) };
      next = carry(next, id, align(pivot, at, 0, torso(target) * 0.17 / size2), "head", true);
    }
  }
  for (const side2 of sides2) {
    const i = wristIndices[side2], wrist = old[i] ?? observed(parts2(frame, id)[side2])[0];
    if (!wrist || !target[i]) continue;
    const turn = target[i - 1] ? direction(target[i - 1], target[i]) - (old[i - 1] ? direction(old[i - 1], wrist) : -Math.PI / 2) : 0;
    const { rig } = frame.models[id][side2];
    const resize = !old[i] && rig ? torso(target) * 0.16 / (rig.scale * Math.hypot(rig.parent[0], rig.parent[1])) : 1;
    next = carry(next, id, align(wrist, target[i], turn, resize), side2, true);
  }
  return completeHead(next, id);
}
function ensurePart(frame, id, part) {
  const { width, height } = frame.doc, person = parts2(frame, id), body2 = observed(person.body);
  const { rig, angles } = frame.models[id][part];
  const head = part === "head", points = head ? person.face : person[part];
  if (rig && points.length >= (head ? 68 : 21) && points.slice(0, head ? 68 : 21).every((p) => p.present)) return frame;
  let patch;
  if (head) {
    if (rig) patch = createFace(rig, angles);
    else {
      const scale = torso(body2) * 0.17 || Math.min(width, height) * 0.14;
      const center = body2[0] ? { x: body2[0].x, y: body2[0].y - 0.29 * scale } : body2[1] ? { x: body2[1].x, y: body2[1].y - 2 * scale } : { x: width * 0.5, y: height * 0.32 };
      patch = headTemplate.face.slice(0, 68).map(([x, y], index) => ({
        ref: { part: "face", index },
        x: center.x + scale * x,
        y: center.y - scale * y
      }));
    }
  } else if (rig) patch = repairHand(rig, false, angles);
  else {
    const i = wristIndices[part];
    const wrist = body2[i] ?? { x: width * (i === 7 ? 0.74 : 0.26), y: height * 0.75 };
    const turn = body2[i - 1] ? direction(body2[i - 1], wrist) + Math.PI / 2 : 0;
    const m = align(wrist, wrist, turn);
    patch = createHand(part, wrist, torso(body2) * 0.16 || Math.min(width, height) * 0.14).map((p) => ({ ref: p.ref, ...transform(m, p) }));
  }
  return replace(frame, id, part, patch.filter((p) => !points[p.ref.index]?.present), { frontal: true });
}
function transplant(frame, id, part, values) {
  const head = part === "head", layer = head ? "face" : part;
  const src = readShape(values, head ? 68 : 21), dest = observed(parts2(frame, id)[layer]);
  const valid2 = head ? usableFace : usableHand;
  if (!valid2(src) || !valid2(dest)) throw diagnostic("INCOMPLETE_PRESET");
  const axis = (p) => head ? eyes(p) : [p[0], p[9]];
  const [a, b] = axis(src), [c, d] = axis(dest);
  const parity = (a2, b2, p) => Math.sign((b2.x - a2.x) * (p.y - a2.y) - (b2.y - a2.y) * (p.x - a2.x));
  const k = head ? 48 : 5;
  const reflect = parity(a, b, src[k]) * parity(c, d, dest[k]) < 0;
  const angle = direction(c, d) - (reflect ? -1 : 1) * direction(a, b);
  const m = align(a, c, angle, distance2(c, d) / distance2(a, b));
  const patch = [];
  src.forEach((p, index) => {
    if (!p || (head ? index < 17 || index >= 27 && index < 36 : index === 0)) return;
    const pos = transform(m, reflect ? { x: p.x, y: 2 * a.y - p.y } : p);
    patch.push({ ref: { part: layer, index }, ...pos });
  });
  return replace(frame, id, part, patch, { frontal: true });
}
function fitCanvas(frame, id) {
  const { width, height } = frame.doc, points = allPoints(lookup(frame.doc, id));
  if (!validatePatch(points, frame.doc)) return frame;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  const scale = Math.min(1, 0.94 * width / (r - l), 0.94 * height / (b - t));
  const dx = Math.max(0.03 * width - l * scale, Math.min(0, 0.97 * width - r * scale));
  const dy = Math.max(0.03 * height - t * scale, Math.min(0, 0.97 * height - b * scale));
  return carry(frame, id, [scale, 0, 0, scale, dx, dy]);
}
function composePreset(frame, id, preset) {
  lookup(frame.doc, id);
  checkData(preset, 16e3);
  if (!preset || !Object.keys(preset).length || Object.keys(preset).some((k) => !["body", "expression", ...sides2].includes(k) || !preset[k]))
    throw diagnostic("INVALID_PRESET");
  let next = preset.body ? setBody(frame, id, preset.body) : frame;
  const warnings = [];
  for (const key of ["expression", ...sides2]) {
    const entry = preset[key];
    if (!entry) continue;
    const part = key === "expression" ? "head" : key;
    next = ensurePart(next, id, part);
    const state = next.models[id][part];
    if (!state.rig) throw diagnostic("UNAVAILABLE");
    if (typeof entry !== "object" || Object.keys(entry).length !== 1) throw diagnostic("INVALID_PRESET");
    if (entry.points) next = transplant(next, id, part, entry.points);
    else {
      if (!entry.controls) throw diagnostic("INVALID_PRESET");
      const value = parameters2(state, { [part === "head" ? "expression" : "gesture"]: entry.controls });
      if (state === value) continue;
      const result = evaluate(value, next.doc, true);
      if (!result.ok) throw result;
      warnings.push(...result.warnings);
      const doc = applyPatch(next.doc, id, result.patch, true);
      next = setState({ ...next, doc }, id, part, value);
    }
    if (!preset.body) {
      const bad = validatePatch(allPoints(lookup(next.doc, id), part), next.doc);
      if (bad) throw bad;
    }
  }
  if (preset.body) next = fitCanvas(next, id);
  return { frame: next, warnings };
}

// src/session/session.js
function failure(e) {
  if (!e?.code) throw e;
  return fail(e.code, e.refs);
}
function rebase(frame, id, part, options = {}) {
  if (!part) return frame;
  const config = {};
  if (part !== "head") {
    const previous = frame.models[id][part].options;
    for (const key of ["facing", "bendDirection", "curlCurve", "jointLimits"])
      if (previous[key] !== void 0) config[key] = previous[key];
  }
  const fitted = model(frame.doc, id, part, { ...config, ...options });
  fitted.warnings = ["Manual edit set a new starting pose.", ...fitted.warnings];
  return setState(frame, id, part, fitted);
}
function checkPart(frame, id, part) {
  lookup(frame.doc, id);
  if (!rigParts.includes(part)) throw diagnostic("UNKNOWN_PART");
}
var Session = class _Session {
  /** @type {Frame} */
  #current;
  /** @type {Frame} */
  #original;
  /** @type {Frame[]} */
  #past = [];
  /** @type {Frame[]} */
  #future = [];
  /** @type {{id:string,part:string,draft:Frame,rebase?:string,mode?:string}|null} */
  #tx = null;
  #listeners = /* @__PURE__ */ new Set();
  // Keep the exact preimage of a reflection for its inverse. A floating-point
  // subtraction such as width - (width - x) can otherwise lose low bits of x.
  #reflections = /* @__PURE__ */ new WeakMap();
  #revision = 0;
  #usedIds = /* @__PURE__ */ new Set();
  #limit;
  #onCommit;
  /** @param {Document} doc @param {SessionOptions} [options] */
  constructor(doc, options = {}) {
    const { historyLimit = 100, onCommit, frontal, mirror } = options;
    if (!Number.isSafeInteger(historyLimit) || historyLimit < 0) throw diagnostic("INVALID_HISTORY_LIMIT");
    this.#limit = onCommit ? 0 : historyLimit;
    this.#onCommit = onCommit;
    const config = { ...frontal === void 0 ? {} : { frontal }, ...mirror === void 0 ? {} : { mirror } };
    this.#original = this.#current = initial(structuredClone(doc), config);
    for (const { id } of doc.people) this.#usedIds.add(id);
  }
  get document() {
    return (this.#tx?.draft ?? this.#current).doc;
  }
  get revision() {
    return this.#revision;
  }
  get active() {
    return !!this.#tx;
  }
  get canUndo() {
    return this.#past.length > 0;
  }
  get canRedo() {
    return this.#future.length > 0;
  }
  get ownsHistory() {
    return this.#limit > 0;
  }
  /** @param {string} id @param {string} part @returns {State} */
  state(id, part) {
    const frame = this.#tx?.draft ?? this.#current;
    checkPart(frame, id, part);
    return frame.models[id][part];
  }
  /** @param {()=>void} callback */
  subscribe(callback) {
    this.#listeners.add(callback);
    return () => {
      this.#listeners.delete(callback);
    };
  }
  #emit() {
    for (const listener of [...this.#listeners]) listener();
  }
  /** Opaque immutable snapshot for host-managed undo. Excludes an active draft. */
  snapshot() {
    return this.#current;
  }
  original() {
    return this.#original;
  }
  /** @param {Frame} snapshot */
  restore(snapshot) {
    this.#tx = null;
    for (const { id } of snapshot.doc.people) this.#usedIds.add(id);
    this.#current = freeze(snapshot);
    this.#past = [];
    this.#future = [];
    this.#revision++;
    this.#emit();
    return success;
  }
  /** @param {Session} other */
  replace(other) {
    this.#original = other.original();
    this.#usedIds = new Set(other.#usedIds);
    return this.restore(other.snapshot());
  }
  /** Extract only this person's current state. Exclude input metadata,
   * other people, and the original drawing from reusable presets.
   * @param {string} id */
  isolate(id) {
    const { doc, models } = this.#current;
    const person = { ...lookup(doc, id), source: {} };
    const isolated = { ...doc, source: {}, people: [person] };
    const session = new _Session(isolated);
    session.restore({ doc: isolated, models: { [id]: models[id] } });
    return session;
  }
  /** Replace one person, preserving rig controls, target identity and history.
   * @param {string} id @param {Session} source */
  applyPerson(id, source) {
    return this.#change((frame) => {
      const { doc, models } = source.snapshot();
      if (doc.people.length !== 1 || source.active) throw diagnostic("EXPECTED_SINGLE_PERSON");
      const target = lookup(frame.doc, id), person = doc.people[0];
      const w = frame.doc.width, h = frame.doc.height, k = Math.min(w / doc.width, h / doc.height);
      const next = {
        doc: withPerson(frame.doc, id, { ...target, parts: person.parts }),
        models: { ...frame.models, [id]: models[person.id] }
      };
      return carry(next, id, [k, 0, 0, k, (w - doc.width * k) / 2, (h - doc.height * k) / 2], "person", true);
    });
  }
  #accept(frame) {
    if (frame === this.#current) return;
    const before = this.#current;
    if (this.#limit) {
      this.#past.push(before);
      if (this.#past.length > this.#limit) this.#past.shift();
    }
    this.#future = [];
    this.#current = freeze(frame);
    this.#revision++;
    this.#onCommit?.({ before, after: this.#current, revision: this.#revision });
  }
  /** @param {(frame:Frame)=>Frame} action @returns {Result} */
  #change(action) {
    const active = this.active;
    this.#tx = null;
    let next;
    try {
      next = action(this.#current);
    } catch (e) {
      if (active) this.#emit();
      return failure(e);
    }
    const changed = next !== this.#current;
    this.#accept(next);
    if (active || changed) this.#emit();
    return success;
  }
  /** @param {string} id @param {string} part @returns {Result} */
  begin(id, part) {
    if (this.active) this.cancel();
    if (!this.document.people.some((p) => p.id === id)) return fail("UNKNOWN_PERSON");
    if (part !== "person" && !rigParts.includes(part)) return fail("UNKNOWN_PART");
    this.#tx = { id, part, draft: this.#current };
    return success;
  }
  /** @param {Changes} changes @returns {Result} */
  preview(changes) {
    const tx = this.#tx;
    if (!tx) return fail("NO_TRANSACTION");
    const { id, part } = tx;
    const base = this.#current;
    let warnings = [];
    try {
      if (changes?.rotate) {
        if (part !== "person" || tx.mode && tx.mode !== "rotate" || Object.keys(changes).length !== 1) return fail("INVALID_CONTROL");
        const { draft, rebase: rebase2 } = rotateJoint(base, id, changes.rotate);
        tx.draft = freeze(draft);
        tx.rebase = rebase2;
        tx.mode = "rotate";
      } else if (changes?.translate) {
        if (part !== "person" || tx.mode && tx.mode !== "translate" || Object.keys(changes).length !== 1) return fail("INVALID_CONTROL");
        const { dx, dy, layer } = changes.translate;
        tx.draft = freeze(carry(base, id, [1, 0, 0, 1, dx, dy], layer));
        tx.mode = "translate";
      } else if (changes?.reach) {
        if (part !== "person" || tx.mode && tx.mode !== "reach" || Object.keys(changes).length !== 1) return fail("INVALID_CONTROL");
        const draft = reachPoint(base, id, changes.reach);
        tx.draft = freeze(draft);
        tx.rebase = draft === base ? null : "body";
        tx.mode = "reach";
      } else if (changes?.move) {
        if (tx.mode && tx.mode !== "move" || Object.keys(changes).length !== 1) return fail("INVALID_CONTROL");
        const draft = movePoint(base, id, changes.move);
        tx.draft = freeze(draft);
        tx.rebase = draft !== base ? owner(changes.move.ref) : null;
        tx.mode = "move";
      } else {
        if (!changes || tx.mode === "move" || part === "person") return fail("INVALID_CONTROL");
        const state = tx.draft.models[id][part];
        if (!state.rig) return fail("UNAVAILABLE");
        const value = parameters2(state, changes);
        if (state === value) return success;
        const original = base.models[id][part];
        if (["angles", "segments", "expression", "gesture", "contour"].every((k) => same(original[k], value[k]))) tx.draft = base;
        else if (part === "body") tx.draft = freeze(poseBody(base, id, value, changes.allowOutside));
        else {
          const result = evaluate(value, base.doc);
          if (!result.ok) return result;
          const doc = applyPatch(base.doc, id, result.patch);
          tx.draft = freeze(setState({ ...base, doc }, id, part, value));
          warnings = result.warnings;
        }
        tx.mode = "rig";
      }
    } catch (e) {
      return failure(e);
    }
    this.#emit();
    return { ok: true, warnings };
  }
  /** @returns {Result} */
  commit() {
    const tx = this.#tx;
    if (!tx) return fail("NO_TRANSACTION");
    this.#tx = null;
    const { draft, id, rebase: part } = tx;
    this.#accept(part ? rebase(draft, id, part) : draft);
    this.#emit();
    return part ? { ok: true, warnings: ["Manual edit set a new starting pose."] } : success;
  }
  cancel() {
    if (this.#tx) {
      this.#tx = null;
      this.#emit();
    }
    return success;
  }
  /** @param {string} id @param {string} part @param {Changes} changes @returns {Result} */
  edit(id, part, changes) {
    const start = this.begin(id, part);
    if (!start.ok) return start;
    const result = this.preview(changes);
    if (!result.ok) {
      this.cancel();
      return result;
    }
    const end = this.commit();
    return end.warnings ? end : result;
  }
  #travel(from, to) {
    this.#tx = null;
    if (from.length) {
      to.push(this.#current);
      this.#current = from.pop();
      this.#revision++;
    }
    this.#emit();
    return success;
  }
  undo() {
    return this.#travel(this.#past, this.#future);
  }
  redo() {
    return this.#travel(this.#future, this.#past);
  }
  reset() {
    return this.#change(() => this.#original);
  }
  /** @param {string} id */
  capturePreset(id) {
    const frame = this.#tx?.draft ?? this.#current;
    return presetFromPerson(lookup(frame.doc, id), frame.models[id]);
  }
  /** @param {string} id @param {import('./presets.js').PosePreset} preset
   * @returns {Result & {document?:Document}} */
  previewPreset(id, preset) {
    try {
      const { frame, warnings } = composePreset(this.#current, id, preset);
      return { ok: true, document: freeze(frame.doc), warnings };
    } catch (e) {
      return failure(e);
    }
  }
  /** @param {string} id @param {import('./presets.js').PosePreset} preset */
  applyPreset(id, preset) {
    let warnings = [];
    const result = this.#change((frame) => {
      const candidate = composePreset(frame, id, preset);
      warnings = candidate.warnings;
      return candidate.frame;
    });
    return result.ok ? { ...result, warnings } : result;
  }
  /** @param {string} id @param {string} part @param {Calibration} [options] */
  calibrate(id, part, options = {}) {
    return this.#change((frame) => {
      checkPart(frame, id, part);
      const next = model(frame.doc, id, part, options);
      if (!next.rig) throw diagnostic("INVALID_CALIBRATION");
      return same(next, frame.models[id][part]) ? frame : setState(frame, id, part, next);
    });
  }
  /** @param {string} id @param {readonly number[]} matrix @param {string} [part] */
  transform(id, matrix, part = "person") {
    return this.#change((frame) => {
      const reflection = Array.isArray(matrix) && matrix.length === 6 && matrix[0] === -1 && matrix[1] === 0 && matrix[2] === 0 && matrix[3] === 1 && matrix[5] === 0;
      if (!reflection) return carry(frame, id, matrix, part);
      const prev = this.#reflections.get(frame);
      if (prev && prev.id === id && prev.part === part && prev.offset === matrix[4])
        return { doc: withPerson(frame.doc, id, prev.person), models: { ...frame.models, [id]: prev.models } };
      const next = carry(frame, id, matrix, part);
      if (next !== frame) this.#reflections.set(next, {
        id,
        part,
        offset: matrix[4],
        person: lookup(frame.doc, id),
        models: frame.models[id]
      });
      return next;
    });
  }
  /** @param {string} id @param {number} [axisX] */
  mirror(id, axisX = this.document.width / 2) {
    return this.transform(id, [-1, 0, 0, 1, 2 * axisX, 0]);
  }
  /** @param {string} id @param {Ref} ref @param {number} degrees */
  rotateJoint(id, ref, degrees, allowOutside = false) {
    return this.edit(id, "person", { rotate: { ref, degrees, allowOutside } });
  }
  /** @param {string} id @param {number} degrees @returns {Result} */
  swing(id, degrees, allowOutside = false) {
    const neck = this.document.people.find((p) => p.id === id)?.parts.body[1];
    return neck?.present ? this.rotateJoint(id, { part: "body", index: 1 }, degrees, allowOutside) : fail("MISSING_NECK");
  }
  /** Apply a forearm similarity around the elbow, carrying the wrist and hand together.
   * @param {string} id @param {string} part @param {number} degrees */
  rotateForearm(id, part, degrees, allowOutside = false) {
    return this.#change((frame) => {
      const body2 = lookup(frame.doc, id).parts.body, index = wristIndices[part];
      if (!body2[index]?.present || !body2[index - 1]?.present) throw diagnostic("MISSING_ARM");
      const result = rotateJoint(frame, id, { ref: { part: "body", index: index - 1 }, degrees, allowOutside });
      return rebase(result.draft, id, result.rebase);
    });
  }
  /** @param {number} x @param {number} y @param {number} width @param {number} height
   * @param {number} [scale] @param {boolean} [allowOutside] @returns {Result} */
  crop(x, y, width, height, scale = 1, allowOutside = false) {
    if (![x, y, scale].every(Number.isFinite) || scale <= 0 || !dimension(width) || !dimension(height)) return fail("INVALID_DIMENSIONS");
    return this.#change((frame) => {
      let next = { ...frame, doc: { ...frame.doc, width, height } };
      if (!x && !y && scale === 1 && width === frame.doc.width && height === frame.doc.height) return frame;
      for (const { id } of frame.doc.people) {
        if (!x && !y && scale === 1) {
          const bad = validatePatch(allPoints(lookup(frame.doc, id)), next.doc, allowOutside);
          if (bad) throw bad;
        }
        next = carry(next, id, [scale, 0, 0, scale, -x * scale, -y * scale], "person", allowOutside);
      }
      return next;
    });
  }
  /** @param {string} id @param {Ref} ref @param {number} x @param {number} y */
  move(id, ref, x, y) {
    return this.edit(id, "person", { move: { ref, x, y } });
  }
  /** @param {string} id @param {Ref} ref @param {boolean} visible */
  visibility(id, ref, visible2) {
    return this.#change((frame) => {
      const person = lookup(frame.doc, id);
      if (!validRef(ref) || typeof visible2 !== "boolean") throw diagnostic("INVALID_REFERENCE");
      const points = person.parts[ref.part].slice(), p = points[ref.index];
      if (!p?.present) throw diagnostic("MISSING_POINT");
      if (p.visible === visible2) return frame;
      points[ref.index] = { ...p, visible: visible2 };
      const doc = withPerson(frame.doc, id, { ...person, parts: { ...person.parts, [ref.part]: points } });
      return { ...frame, doc };
    });
  }
  #point(id, ref, x, y, erase) {
    return this.#change((frame) => {
      const person = lookup(frame.doc, id);
      if (!validRef(ref)) throw diagnostic("INVALID_REFERENCE");
      if (!!person.parts[ref.part][ref.index]?.present !== erase) throw diagnostic(erase ? "MISSING_POINT" : "POINT_EXISTS");
      const doc = insertPoints(frame.doc, id, [{ ref, x, y }], erase);
      const wrist = ref.part === "body" && Object.keys(wristIndices).find((k) => wristIndices[k] === ref.index);
      const next = rebase({ ...frame, doc }, id, owner(ref));
      return wrist && !person.parts[wrist][0]?.present ? rebase(next, id, wrist) : next;
    });
  }
  /** @param {string} id @param {Ref} ref @param {number} x @param {number} y */
  place(id, ref, x, y) {
    return this.#point(id, ref, x, y, false);
  }
  /** @param {string} id @param {Ref} ref */
  erase(id, ref) {
    return this.#point(id, ref, 0, 0, true);
  }
  /** @param {string} id @param {boolean} [replace] @returns {Result} */
  previewFace(id, replace2 = false) {
    try {
      const { rig, angles } = this.state(id, "head");
      if (!rig || rig.part !== "head") return fail("UNAVAILABLE");
      const face2 = lookup(this.document, id).parts.face;
      const patch = createFace(
        /** @type {import('../head/fit.js').HeadRig} */
        rig,
        angles
      ).filter((p) => replace2 || !face2[p.ref.index]?.present);
      return validatePatch(patch, this.document) ?? { ok: true, patch };
    } catch (e) {
      return failure(e);
    }
  }
  /** @param {string} id @param {boolean} [replace] */
  addFace(id, replace2 = false) {
    this.cancel();
    const result = this.previewFace(id, replace2);
    if (!result.ok || !result.patch.length) return result;
    return this.#change((frame) => rebase({ ...frame, doc: insertPoints(frame.doc, id, result.patch) }, id, "head"));
  }
  /** @param {string} id @param {string} part @param {Calibration & {replace?:boolean}} [options] @returns {Result} */
  previewHand(id, part, options = {}) {
    try {
      if (!Object.hasOwn(wristIndices, part)) return fail("INVALID_HAND");
      const { rig, angles } = this.state(id, part);
      const { body: body2, ...hands } = lookup(this.document, id).parts;
      const wrist = body2[wristIndices[part]], pivot = options.pivot ?? (wrist?.present ? wrist : null);
      if (!rig && !pivot) return fail("MISSING_WRIST");
      const scale = options.scale ?? Math.min(this.document.width, this.document.height) * 0.065;
      const patch = rig ? repairHand(
        /** @type {import('../hand/index.js').HandRig} */
        rig,
        !!options.replace,
        angles
      ) : createHand(part, pivot, scale, options.mirror, options.facing).filter((p) => options.replace || !hands[part][p.ref.index]?.present);
      return validatePatch(patch, this.document) ?? { ok: true, patch };
    } catch (e) {
      return e instanceof RangeError ? fail("INVALID_PLACEMENT") : failure(e);
    }
  }
  /** @param {string} id @param {string} part @param {Calibration & {replace?:boolean}} [options] */
  addHand(id, part, options = {}) {
    this.cancel();
    const result = this.previewHand(id, part, options);
    if (!result.ok || !result.patch.length) return result;
    const { replace: replace2, ...config } = options;
    return this.#change((frame) => rebase({ ...frame, doc: insertPoints(frame.doc, id, result.patch) }, id, part, config));
  }
  #append(sourceId2, points = {}) {
    let n = 1;
    while (this.#usedIds.has("person-" + n)) n++;
    const id = "person-" + n;
    const result = this.#change((frame) => {
      if (frame.doc.people.length >= 256) throw diagnostic("INPUT_LIMIT");
      const { width, height } = frame.doc;
      const person = sourceId2 === null ? { id, source: {}, parts: readPoints(points, { width, height, coordinates: "pixels" }).people[0].parts } : { ...structuredClone(lookup(frame.doc, sourceId2)), id };
      if ("id" in person.source) person.source.id = id;
      if (["string", "number"].includes(typeof person.source.person_id)) person.source.person_id = id;
      const doc = { ...frame.doc, people: [...frame.doc.people, person] };
      const models = { ...frame.models, [id]: sourceId2 === null ? modelsFor(doc, id) : structuredClone(frame.models[sourceId2]) };
      this.#usedIds.add(id);
      return { doc, models };
    });
    return result.ok ? { ...result, id } : result;
  }
  /** Append one independently fitted person from canonical pixel coordinates.
   * @param {Record<string,(number[]|null)[]>} [points] */
  add(points = {}) {
    return this.#append(null, points);
  }
  /** @param {string} id */
  duplicate(id) {
    return this.#append(id);
  }
  /** @param {string} id */
  remove(id) {
    return this.#change((frame) => {
      lookup(frame.doc, id);
      const models = { ...frame.models };
      delete models[id];
      return { doc: { ...frame.doc, people: frame.doc.people.filter((p) => p.id !== id) }, models };
    });
  }
  /** @param {string} id @param {number} index */
  reorder(id, index) {
    return this.#change((frame) => {
      const person = lookup(frame.doc, id), people = frame.doc.people.slice();
      if (!Number.isInteger(index) || index < 0 || index >= people.length) throw diagnostic("INVALID_INDEX");
      if (people[index] === person) return frame;
      people.splice(people.indexOf(person), 1);
      people.splice(index, 0, person);
      return { ...frame, doc: { ...frame.doc, people } };
    });
  }
};
function createSession(doc, options = {}) {
  return new Session(doc, options);
}

// src/session/project.js
var plain = (v) => JSON.parse(JSON.stringify(v));
function signature(value) {
  let hash = 2166136261;
  const s = JSON.stringify(value, (_key, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
  for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
function meta(doc) {
  return {
    topologyId: doc.layout.id,
    ...!["openpose18", "dwpose68plus2"].includes(doc.layout.id) ? { layout: doc.layout } : {},
    coordinateConvention: doc.coordinates,
    canvas: { width: doc.width, height: doc.height },
    personOrder: doc.people.map((p) => p.id)
  };
}
function hidden(person) {
  const refs = [];
  for (const part of parts) person.parts[part].forEach((p, index) => {
    if (!p.visible) refs.push({ part, index });
  });
  return refs;
}
function saveProject(session) {
  if (session.active) throw diagnostic("ACTIVE_TRANSACTION");
  const { doc, models } = session.snapshot(), start = session.original();
  const currentPose = writePose(doc), originalPose = writePose(start.doc);
  const metadata = meta(doc);
  const flattened = decode(currentPose, metadata);
  const editsByPerson = Object.fromEntries(doc.people.map((person, i) => {
    const record = { hidden: hidden(person), sourceId: signature([currentPose.people[i].id, currentPose.people[i].person_id]) };
    for (const part of rigParts) {
      const state = models[person.id][part];
      if (!state.rig) continue;
      record[part] = { ...state, currentPointSignature: signature(allPoints(flattened.people[i], part)) };
    }
    return [person.id, record];
  }));
  const original = {
    ...meta(start.doc),
    hidden: start.doc.people.map(hidden),
    options: start.doc.people.map((p) => start.models[p.id].head.options),
    signature: signature(originalPose)
  };
  const data = plain({
    schemaVersion: 1,
    ...metadata,
    currentPose,
    originalPose,
    original,
    editsByPerson,
    signature: signature([metadata, original])
  });
  checkData(data, 32e6);
  return data;
}
function decode(pose2, info, useIds = true) {
  return readPose(pose2, {
    topology: info.layout ?? info.topologyId,
    coordinates: info.coordinateConvention,
    width: info.canvas?.width,
    height: info.canvas?.height,
    ids: useIds ? info.personOrder : void 0
  });
}
function showHidden(person, refs) {
  if (!Array.isArray(refs) || !refs.every((r) => validRef(r) && person.parts[r.part][r.index]?.present))
    throw diagnostic("INVALID_VISIBILITY");
  for (const ref of refs) person.parts[ref.part][ref.index].visible = false;
}
function equivalent(left, right) {
  if (typeof left === "number") return Number.isFinite(right) && Math.abs(left - right) <= 1e-8;
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object" || Array.isArray(left) !== Array.isArray(right)) return false;
  return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every((k) => Object.hasOwn(right, k) && equivalent(left[k], right[k]));
}
function restorePart(doc, person, part, saved) {
  const { rig, options, rest, angles, gesture, expression, contour } = saved;
  if (saved.currentPointSignature !== signature(allPoints(person, part)) || rig?.version !== 1 || rig.templateVersion !== 1 || rig.part !== part || !similarity(rig.parent) || !Array.isArray(rest) || rest.length > 75 || !options || typeof options !== "object") throw diagnostic("INVALID_RIG");
  const restored = { body: [], face: [], leftHand: [], rightHand: [] };
  for (const [key, index, x, y, confidence, visible2] of rest) {
    if (!validRef({ part: key, index }) || ![x, y, confidence].every(Number.isFinite) || confidence <= 0 || confidence > 1 || typeof visible2 !== "boolean") throw diagnostic("INVALID_REST");
    const arr = restored[key];
    while (arr.length <= index) arr.push(blank());
    arr[index] = { x, y, confidence, visible: visible2, present: true };
    if (owner({ part: key, index }) === part && person.parts[key][index]?.confidence !== confidence) throw diagnostic("STALE_POINT");
  }
  const fitted = model({ ...doc, people: [{ ...person, parts: restored }] }, person.id, part, options);
  if (rig.inherited !== void 0) {
    if (part === "body" || !validOrientation(rig.inherited)) throw diagnostic("INVALID_ORIENTATION");
    Object.assign(fitted.rig, { inherited: [...rig.inherited] });
  }
  if (!fitted.rig || !equivalent({ ...fitted.rig, parent: rig.parent }, rig) || !equivalent(fitted.rest, rest))
    throw diagnostic("STALE_RIG");
  fitted.rig.parent = [...rig.parent];
  const state = parameters2(fitted, part === "body" ? { angles, segments: saved.segments } : part === "head" ? { angles, expression, contour } : { angles, gesture });
  const result = evaluate(state, doc, true);
  if (!result.ok || result.patch.length !== allPoints(person, part).length) throw diagnostic("STALE_PROJECTION");
  for (const { ref, x, y } of result.patch) {
    const point2 = person.parts[ref.part][ref.index];
    if (!point2?.present || Math.hypot(point2.x - x, point2.y - y) > 1e-6) throw diagnostic("STALE_PROJECTION");
  }
  return state;
}
function loadProject(project3, options = {}) {
  if (!project3?.currentPose) throw diagnostic("MISSING_POSE");
  const warnings = [];
  let doc;
  try {
    doc = decode(project3.currentPose, project3, false);
  } catch (e) {
    doc = decode(project3.currentPose, { ...project3, canvas: void 0 }, false);
    warnings.push("Invalid project canvas. Opened the saved pose.");
  }
  const fallback = () => {
    const raw = project3.currentPose;
    if (raw.canvas_width !== void 0 && raw.canvas_height !== void 0 && (doc.width !== raw.canvas_width || doc.height !== raw.canvas_height)) {
      try {
        doc = decode(raw, { ...project3, canvas: void 0 }, false);
      } catch {
      }
    }
    return { session: new Session(doc, options), warnings };
  };
  try {
    checkData(project3, 32e6);
    if (warnings.length || project3.schemaVersion !== 1 || !Array.isArray(project3.personOrder) || !project3.personOrder.every(safeId) || !project3.editsByPerson) throw diagnostic("INVALID_METADATA");
    const candidate = decode(project3.currentPose, project3);
    if (signature([meta(candidate), project3.original]) !== project3.signature || signature(project3.originalPose) !== project3.original.signature) throw diagnostic("STALE_METADATA");
    const start = decode(project3.originalPose, project3.original);
    start.people.forEach((p, i) => showHidden(p, project3.original.hidden[i]));
    const first = project3.original.options[0];
    const session = new Session(start, { ...options, frontal: first?.frontal, mirror: first?.mirror });
    for (const p of candidate.people) {
      const record = project3.editsByPerson[p.id];
      if (!record || record.sourceId !== signature([p.source.id, p.source.person_id])) throw diagnostic("IDENTITY_MISMATCH");
      showHidden(p, record.hidden);
    }
    const models = {};
    for (const p of candidate.people) {
      models[p.id] = {};
      for (const part of rigParts) {
        const saved = project3.editsByPerson[p.id][part];
        if (saved) {
          try {
            const state = restorePart(candidate, p, part, saved);
            if (part === "body") restoreBindings(state, models[p.id], candidate, p, saved.bindings, equivalent);
            models[p.id][part] = state;
            continue;
          } catch {
            warnings.push(p.id + " \xB7 " + part + " changed or incompatible. Kept the saved points and refitted.");
          }
        }
        models[p.id][part] = model(candidate, p.id, part);
      }
    }
    session.restore({ doc: candidate, models });
    return { session, warnings };
  } catch {
    warnings.push("Unsupported or invalid project metadata. Opened the saved 2D pose.");
    return fallback();
  }
}

// src/defaults/poses.js
function stance(right, left, legs = [[-22, 100], [-24, 187], [-27, 274], [22, 100], [24, 187], [27, 274]]) {
  const b = [null, [0, 0], [-38, 3], ...right, [38, 3], ...left, ...legs];
  for (const i of headIndices) {
    const [x, y] = headTemplate.body[i];
    b[i] = [x * 17, -36 - y * 17];
  }
  return b;
}
var down = [[-44, 58], [-43, 111]];
var relaxed = [[44, 58], [43, 111]];
var bodyPresets = freeze({
  Standing: stance(down, relaxed),
  Wave: stance(down, [[80, 37], [86, -16]]),
  "Hands on hips": stance([[-76, 44], [-30, 71]], [[76, 44], [30, 71]]),
  "Arms out": stance([[-93, 3], [-146, 3]], [[93, 3], [146, 3]]),
  "Arms raised": stance([[-70, -42], [-92, -90]], [[70, -42], [92, -90]]),
  Stride: stance(
    [[-67, 50], [-38, 94]],
    [[66, 50], [18, 72]],
    [[-21, 100], [-61, 177], [-94, 257], [21, 100], [74, 169], [63, 255]]
  ),
  Sitting: stance(
    [[-53, 56], [-24, 107]],
    [[53, 56], [24, 107]],
    [[-22, 100], [-54, 123], [-51, 210], [22, 100], [54, 123], [51, 210]]
  )
});

// src/controls/theme.js
var theme = `
:host{display:block;width:100%;height:100%;color-scheme:dark;container-type:size;font:14px/1.45 "Segoe UI",system-ui,sans-serif;--bg:#151619;--pane:#1a1b1f;--soft:#24262c;--fg:#f1f2f6;--muted:#a3a6b0;--stroke:#303238;--accent:#ff9965;--tint:#402d27;--good:#81dabb;color:var(--fg);background:var(--bg);font-variant-numeric:tabular-nums}
*{box-sizing:border-box}
button,input,select{font:inherit;color:inherit;min-width:0;margin:0}
button,select{cursor:pointer;user-select:none;transition:background .12s,color .12s}
button,input:not([type=range],[type=checkbox],[type=file]),select{background:var(--soft);border:1px solid #393b43;border-radius:8px;min-height:34px;padding:5px 10px}
button{display:inline-flex;align-items:center;justify-content:center;gap:7px;line-height:1.15;font-size:13px;font-weight:550;white-space:nowrap}
button.plain{background:none;border-color:transparent;color:var(--muted)}
button.icon{padding:0;width:34px;min-height:34px;flex-shrink:0}
button:hover:enabled,select:hover:enabled{background:#32353d;color:white}
button.primary{color:#28180e;background:var(--accent);border:0;font-weight:650;padding-inline:16px}
button.primary:hover:enabled{background:#ffb18a;color:#27130b}
button[aria-pressed=true],button.on,button.on:hover:enabled{background:var(--tint);color:var(--accent)}
button.danger{color:#ff998b}
button:disabled,select:disabled,input:disabled,.disabled{cursor:default;opacity:.38}
:focus-visible{outline:2px solid #fda168;outline-offset:1px}
svg{display:block;width:18px;height:18px;flex-shrink:0}
[hidden]{display:none!important}
h1,h2,h3,p{margin:0}
h1,h2{font-size:20px;letter-spacing:-.55px;font-weight:600}
h3{font-size:14px;font-weight:600}
small,.small{font-size:12px;color:var(--muted)}
small svg{width:14px;height:14px}
label.check{font-size:13px;color:#c7c9cf;display:flex;align-items:center;gap:8px;cursor:pointer}
input[type=checkbox]{accent-color:var(--accent);width:15px;height:15px;flex-shrink:0}
input[type=number]{appearance:textfield;-moz-appearance:textfield;text-align:right}
input::-webkit-inner-spin-button{appearance:none}
.row{display:flex;align-items:center;gap:8px}
.wrap{flex-wrap:wrap}
.between{justify-content:space-between}
.fill{flex:1}
.stack{display:grid;gap:14px;min-width:0}
.divide{height:20px;border-left:1px solid var(--stroke);margin:0 4px}
.app{height:100%;display:grid;grid-template-areas:"bar bar" "stage inspector" "foot foot";grid-template-rows:62px minmax(0,1fr) 32px;grid-template-columns:1fr clamp(310px,26cqw,366px);overflow:hidden}
#drop{position:absolute;inset:10px;z-index:5;pointer-events:none;display:grid;place-items:center;background:#121316dc;border:2px dashed var(--accent);border-radius:14px;color:var(--accent);font-size:clamp(16px,3cqw,25px);font-weight:600}
header{grid-area:bar;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--stroke);padding:0 20px;gap:8px}
.logo{font-size:19px;font-weight:650;letter-spacing:-.7px;gap:10px}
.logo b{color:var(--accent);font-weight:550}
.logo svg{width:30px;height:30px;color:var(--accent)}
nav,.tabs{display:flex;gap:3px;border-radius:10px;background:#101114;padding:3px;border:1px solid #2b2d32}
nav button,.tabs button{flex:1;min-height:32px;padding:5px 14px}
.tabs button.on{background:#303239;color:white;box-shadow:0 1px 3px #0005}
aside{grid-area:inspector;min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;background:var(--pane);border-left:1px solid var(--stroke);scrollbar-width:thin;scrollbar-color:#484b53 transparent}
aside label:has(select){display:grid;gap:6px;color:var(--muted);font-size:13px}
aside select{color:var(--fg)}
section{padding:21px 22px;display:grid;gap:17px}
section+section,details.settings{border-top:1px solid var(--stroke)}
summary{cursor:pointer;color:var(--muted);font-size:13px;user-select:none}
summary:hover{color:white}
details.settings{padding:16px 22px}
details>div{margin-top:14px}
.badge,.tag{font-size:11px;line-height:1.3;font-weight:550;color:var(--good);background:#19352f;border-radius:20px;padding:5px 9px}
.warn{color:#ffc585;background:#402d20}
.tag{color:#bec0cc;background:#2c2d33;border-radius:4px;padding:2px 6px;font-family:monospace}
.axis{gap:7px}
.axis label{font-size:14px;font-weight:600}
.axis small{font-size:11px}
.axis .icon{min-height:28px;width:27px}
.axis svg{width:15px;height:15px}
.number{position:relative}
.number input[type=number]{padding:4px 18px 4px 4px;min-height:31px;width:79px;font-size:13px}
.number span{position:absolute;top:50%;right:7px;transform:translateY(-50%);pointer-events:none;color:var(--muted)}
input[type=range]{appearance:none;display:block;width:100%;height:22px;cursor:pointer;touch-action:none;background:linear-gradient(to right,#42454e var(--l),var(--accent) var(--l),var(--accent) var(--r),#42454e var(--r)) center/100% 4px no-repeat}
input[type=range]::-webkit-slider-thumb{appearance:none;background:var(--accent);border-radius:50%;width:14px;height:14px;box-shadow:0 0 0 2px var(--pane)}
input[type=range]::-moz-range-thumb{background:var(--accent);border-radius:50%;width:14px;height:14px;border:none}
.extents{color:#8f929d;font-size:11px;margin-top:-5px}
.group{gap:10px}
.group h3{color:var(--muted)}
.preset{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.preset button{font-size:12px;padding:4px}
.tip{display:flex;align-items:flex-start;gap:8px;font-size:12px;line-height:1.6;color:var(--muted)}
.tip svg{color:var(--accent);margin-top:2px;width:16px;height:16px}
.stage{grid-area:stage;position:relative;min-width:0;min-height:0;overflow:hidden;background:#101114;isolation:isolate}
canvas{display:block;width:100%;height:100%;touch-action:none;user-select:none}
canvas:focus-visible{outline-offset:-3px}
.float{position:absolute;background:#1a1b20f7;border:1px solid #383a42;box-shadow:0 3px 14px #0003;border-radius:11px;padding:3px;gap:1px}
option{background:var(--pane)}
.people{top:18px;left:18px;max-width:calc(100% - 160px)}
#people{display:flex;gap:2px;min-width:0;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;scrollbar-color:#555861 transparent}
#people button{flex:none}
#people button:focus-visible{outline-offset:-2px}
#people [aria-selected=true]{color:var(--accent);background:var(--tint)}
#people:not(:empty){border-right:1px solid var(--stroke);padding-right:3px;margin-right:2px}
.view{top:18px;right:18px}
.zoom{bottom:18px;left:50%;transform:translateX(-50%)}
#scale{font-size:12px;text-align:center;min-width:52px;color:#d4d7df}
#toast{position:absolute;bottom:70px;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:9px;background:#262932;color:white;max-width:90%;width:max-content;font-size:13px;box-shadow:0 3px 12px #0004;pointer-events:none}
footer{grid-area:foot;border-top:1px solid var(--stroke);padding:0 18px;gap:18px!important;color:var(--muted);font-size:12px}
#status{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#meta{white-space:nowrap;font-size:11px}
kbd{font:11px "Segoe UI",sans-serif;border:1px solid #464953;border-radius:4px;padding:0 5px}
dialog{background:var(--pane);color:var(--fg);border:1px solid #3c3e46;border-radius:16px;width:min(410px,95vw);max-height:92dvh;overflow:auto;padding:21px;box-shadow:0 12px 64px #0008}
dialog::backdrop{background:#06080c99;backdrop-filter:blur(3px)}
dialog p{font-size:13px;color:var(--muted)}
dialog .fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
dialog label{font-size:12px;color:#c7c9cf;display:grid;gap:5px}
dialog .choice{justify-content:flex-start;text-align:left;white-space:normal;gap:14px;padding:12px}
dialog .choice svg{color:var(--accent)}
dialog .choice small{display:block;font-weight:400;margin-top:6px}
dialog canvas{height:172px;border-radius:8px;background:#101114}
dialog:has(#mixer){width:min(640px,96vw)}
dialog:has(#mixer) .stack{grid-template-columns:minmax(0,1fr)}
#mixer,#saveMix{min-width:0;overflow-wrap:anywhere}
#mixer{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;align-items:center}
#mixer canvas{height:auto;background:none}
#mixer select{width:100%;color:var(--fg)}
#mixer .fill,#mixer label{min-width:0}
#mixer .row{align-items:flex-end}
#mixer .layers{gap:9px;border-top:1px solid var(--stroke);padding-top:12px}
#mixInfo{min-height:36px}
#saveMix summary{color:var(--accent)}
@media(max-width:560px){
 dialog:has(#mixer){padding:14px}
 #mixer{grid-template-columns:100%;gap:12px}
 #mixer canvas{height:145px;width:auto;justify-self:center}
 dialog:has(#mixer) .layers{grid-template-columns:repeat(2,minmax(0,1fr))}
}
#error{color:#ffb59b;overflow-wrap:anywhere}
@container(max-width:980px){
  header{padding:0 12px}.logo span{display:none}
  .people,.view{top:10px}.people{left:10px}.view{right:10px}
  nav button{padding:4px 10px}
}
@container(max-width:795px){
 .hide-narrow{display:none!important}
 header .library span{display:none}
 header .library{padding:4px 6px}
 header button{padding:5px 8px}header .primary{padding-inline:10px}
 .app{grid-template-columns:1fr 290px}
 section,details.settings{padding:15px}
 footer{padding:0 10px}
}
@container(max-width:695px){
 .app{grid-template-areas:"bar" "stage" "inspector" "foot";grid-template-columns:100%;grid-template-rows:52px minmax(0,1fr) min(42cqh,370px) 28px}
 aside{border:0;border-top:1px solid var(--stroke)}
 header{padding:0 8px}
 header .row{gap:2px}
 nav button{padding:4px 8px}
 .zoom{bottom:8px}
 .people,.view{top:7px}
 .people{left:7px}.view{right:7px}
 section{gap:10px;padding:12px 16px}
 .axis{gap:3px}
 .axis small{display:none}
 .tip{font-size:12px}
 h2{font-size:17px}
 .float button.icon{width:30px;min-height:30px}
 .people{max-width:calc(100% - 122px)}
 #people button{min-height:30px;font-size:12px;padding:4px 8px}
}
@container(max-width:680px){
 .logo,nav button span,.export-label,#meta{display:none}
 nav button{padding:4px 7px}
}
@container(max-width:370px){
 nav{gap:0}nav button{padding:4px 6px}
 header,header .row{gap:0}
 header{padding:0 3px}
 header .icon{width:30px!important}
 header .library{padding:4px}
 .float button.icon{width:28px}
}
`;

// src/canvas/index.js
var bodyEdges = [
  [1, 2],
  [1, 5],
  [2, 3],
  [3, 4],
  [5, 6],
  [6, 7],
  [1, 8],
  [8, 9],
  [9, 10],
  [1, 11],
  [11, 12],
  [12, 13],
  [1, 0],
  [0, 14],
  [14, 16],
  [0, 15],
  [15, 17]
];
var faceLoops = [[0, 16], [17, 21], [22, 26], [27, 30], [31, 35], [36, 41, 1], [42, 47, 1], [48, 59, 1], [60, 67, 1]];
var handEdges = Array.from({ length: 20 }, (_, i) => [i % 4 ? i : 0, i + 1]);
var visible = (p) => p?.present && p.visible !== false && !p.occluded;
var hue = (i) => `hsl(${i * 20},100%,55%)`;
function line(ctx, a, b, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}
function dot2(ctx, p, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
}
function drawFaceLines(ctx, face2, color, width) {
  for (const [a, b, closed] of faceLoops) {
    for (let i = a; i < b + (closed || 0); i++) {
      const p = face2[i], q = face2[i === b ? a : i + 1];
      if (visible(p) && visible(q)) line(ctx, p, q, color, width);
    }
  }
}
function drawPose(ctx, doc, options = {}) {
  const {
    background = "#000",
    size = Math.max(1, Math.min(doc.width, doc.height) / 150),
    body: body2 = true,
    hands = true,
    face: face2 = true
  } = options;
  ctx.save();
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, doc.width, doc.height);
  }
  ctx.lineCap = "round";
  for (const person of doc.people) {
    const parts3 = person.parts;
    if (body2) {
      ctx.save();
      ctx.globalAlpha *= 0.68;
      bodyEdges.forEach(([a, b], i) => {
        if (visible(parts3.body[a]) && visible(parts3.body[b]))
          line(ctx, parts3.body[a], parts3.body[b], hue(i), size * 1.65);
      });
      ctx.restore();
      parts3.body.forEach((p, i) => {
        if (visible(p)) dot2(ctx, p, size * 1.12, hue(i));
      });
    }
    if (hands) for (const points of [parts3.leftHand, parts3.rightHand]) {
      handEdges.forEach(([a, b], i) => {
        if (visible(points[a]) && visible(points[b]))
          line(ctx, points[a], points[b], `hsl(${i * 18},96%,51%)`, size * 0.52);
      });
      for (const p of points) if (visible(p)) dot2(ctx, p, size * 0.51, "#ff4242");
    }
    if (face2) {
      for (const p of parts3.face) if (visible(p)) dot2(ctx, p, size * 0.48, "#fff");
    }
  }
  ctx.restore();
}
function hitTest(doc, position, radius, { id = void 0, hidden: hidden2 = false, filter = (_ref, _id) => Boolean(true) } = {}) {
  let nearest = null;
  for (const person of doc.people) {
    if (id !== void 0 && person.id !== id) continue;
    for (const part of ["body", "face", "rightHand", "leftHand"]) {
      person.parts[part].forEach((p, index) => {
        if (!p.present || !hidden2 && !visible(p) || !filter({ part, index }, person.id)) return;
        const dist = Math.hypot(position.x - p.x, position.y - p.y);
        if (dist < radius) {
          nearest = { id: person.id, ref: { part, index }, point: p, distance: dist };
          radius = dist;
        }
      });
    }
  }
  return nearest;
}
function rigFrame(rig, angles, view) {
  const [a, b, c, d] = rig.parent;
  const pivot = transform(view, transform(rig.parent, rig.pivot));
  const roll = (angles.roll + rig.baseline.roll) * Math.PI / 180;
  const up = [Math.sin(roll), Math.cos(roll), 0];
  const [x, upY] = rig.inherited ? mulVec(rig.inherited, up) : up;
  const y = -upY;
  const tilt = Math.atan2(a * x + c * y, -b * x - d * y);
  const scale = rig.scale * Math.hypot(a, b) * Math.hypot(view[0], view[1]);
  return { pivot, scale, radius: Math.max(42, scale * 1.62), tilt, sign: a * d - b * c < 0 ? -1 : 1 };
}

// src/controls/stage.js
var accent = "#ff9965";
function stage(canvas, ui, session, state, person) {
  const ctx = canvas.getContext("2d");
  let w = 0, h = 0, k = 1, view = [1, 0, 0, 1, 0, 0], auto = "focus";
  const center = () => ({ x: w / 2, y: h / 2 });
  const matrix = () => view;
  function jointFrame() {
    if (ui.reach || ui.dragLayer !== "joint") return null;
    const selected = person();
    if (ui.mode !== "joints" || !ui.showRing || ui.placing || !selected) return null;
    const plan = rotationPlan(selected.parts, ui.ref);
    if (!plan) return null;
    return { pivot: transform(view, plan.pivot), radius: 48, endpoint: plan.pivot !== selected.parts[ui.ref.part][ui.ref.index] };
  }
  function frame() {
    const s = state();
    if (ui.mode === "body" && s?.rig) {
      const { rig, angles, segments, rootAngles } = s;
      const projection = projectBody(rig, rootAngles, session.document, segments, true);
      if (!projection.ok) return null;
      const joint = projection.frames[ui.segment];
      const f = rigFrame({ ...rig, pivot: joint?.pivot ?? rig.pivot }, angles, view);
      const large = ui.segment === "whole" || ui.segment === "torso";
      const radius = Math.max(42, Math.min(Math.min(w, h) * 0.3, f.scale * (large ? 0.82 : 0.48)));
      const matrix2 = joint?.matrix ?? rotation(rootAngles);
      const [a, b, c, d] = rig.parent, unit2 = Math.hypot(a, b);
      const forward2 = { x: (a * matrix2[2] - c * matrix2[5]) / unit2, y: (b * matrix2[2] - d * matrix2[5]) / unit2 };
      return { ...f, radius, forward: forward2 };
    }
    return s?.rig ? rigFrame(s.rig, s.angles, view) : null;
  }
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const delta = { x: (rect.width - w) / 2, y: (rect.height - h) / 2 };
    w = rect.width;
    h = rect.height;
    k = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    if (auto === "fit") fit();
    else if (auto === "focus") focusPart();
    else setView({ x: view[4] + delta.x, y: view[5] + delta.y });
  }
  const getView = () => ({ zoom: view[0], x: view[4], y: view[5] });
  function setView({ zoom = view[0], x = view[4], y = view[5] }, mode = null) {
    if (![zoom, x, y].every(Number.isFinite) || zoom <= 0 || zoom > 1e6) return;
    auto = mode;
    view = [zoom, 0, 0, zoom, x, y];
    render();
  }
  function zoomBy(factor, p = center()) {
    const z = Math.max(1e-3, Math.min(4096, view[0] * factor));
    const local = transform(inverse(view), p);
    setView({ zoom: z, x: p.x - local.x * z, y: p.y - local.y * z });
  }
  function fit() {
    const doc = session.document;
    const z = Math.max(1e-3, Math.min((w - 26) / doc.width, (h - Math.min(h * 0.28, 128)) / doc.height));
    setView({ zoom: z, x: (w - doc.width * z) / 2, y: (h - doc.height * z) / 2 }, "fit");
  }
  function focusPart() {
    if (ui.mode === "joints" || ui.mode === "body") return fit();
    const s = state();
    if (!s?.rig) return fit();
    const c = transform(s.rig.parent, s.rig.pivot);
    const points = s.rig.points.map((p) => transform(s.rig.parent, p));
    const r = frame().scale / view[0];
    const head = ui.part === "head";
    const bounds = (axis) => points.map((p) => p[axis]);
    const x = head ? c.x : (Math.min(c.x, ...bounds("x")) + Math.max(c.x, ...bounds("x"))) / 2;
    const y = head ? c.y : (Math.min(c.y, ...bounds("y")) + Math.max(c.y, ...bounds("y"))) / 2;
    const rx = head ? 1.82 * r : Math.max(r, ...points.map((p) => Math.abs(p.x - x))) * 1.25;
    const ry = head ? 1.82 * r : Math.max(r, ...points.map((p) => Math.abs(p.y - y))) * 1.25;
    const z = Math.min(w / (2 * rx), (h - Math.min(h * 0.28, 110)) / (2 * ry));
    setView({ zoom: z, x: w / 2 - x * z, y: h / 2 - y * z }, "focus");
  }
  function circle(x, y, r, stroke, fill = "transparent", width = 1) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function ring({ pivot: { x, y }, radius: r, tilt, forward: forward2 = null }, showRing) {
    ctx.save();
    ctx.translate(x, y);
    if (forward2 && Math.hypot(forward2.x, forward2.y) * r > 12) {
      const dx = forward2.x * r * 0.82, dy = forward2.y * r * 0.82;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dx, dy);
      ctx.strokeStyle = "#ffb18ae6";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      circle(dx, dy, 4, accent, "#141519", 2);
    }
    ctx.rotate(tilt);
    if (showRing) {
      circle(0, 0, r, "#ff996585");
      ctx.strokeStyle = "#ffae84a8";
      for (let i = 0; i < 72; i++) {
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(0, -r + (i % 3 ? 3 : 8));
        ctx.stroke();
        ctx.rotate(Math.PI / 36);
      }
      circle(0, -r, 7, "#101114", accent, 2);
      circle(0, -r, 2, "#311809", "#311809");
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -22);
    ctx.lineTo(-4, -17);
    ctx.moveTo(0, -22);
    ctx.lineTo(4, -17);
    ctx.stroke();
    circle(0, 0, 6, accent, "#141519", 1.5);
    circle(0, 0, 1.5, accent, accent);
    ctx.restore();
  }
  function jointRing({ pivot: { x, y }, radius: r, endpoint }) {
    const start = ui.turn?.start ?? -Math.PI / 2;
    const delta = (ui.turn?.degrees ?? 0) * Math.PI / 180;
    ctx.save();
    ctx.translate(x, y);
    if (endpoint) circle(0, 0, 6, accent, "#141519", 2);
    circle(0, 0, r, "#101114d9", "transparent", 5);
    circle(0, 0, r, "#ffb18acc", "transparent", 1.5);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      ctx.moveTo(0, -r);
      ctx.lineTo(0, -r + (i % 6 ? 4 : 9));
      ctx.rotate(Math.PI / 12);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r, start, start + delta, delta < 0);
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.rotate(start + delta);
    circle(r, 0, 8, "#101114", accent, 2);
    circle(r, 0, 2, "#311809", "#311809");
    ctx.restore();
  }
  function grid() {
    const step = 2 ** Math.round(Math.log2(34 / view[0])) * view[0];
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#929aaf13";
    ctx.beginPath();
    for (let x = view[4] % step; x < w; x += step) {
      ctx.moveTo(Math.floor(x) + 0.5, 0);
      ctx.lineTo(Math.floor(x) + 0.5, h);
    }
    for (let y = view[5] % step; y < h; y += step) {
      ctx.moveTo(0, Math.floor(y) + 0.5);
      ctx.lineTo(w, Math.floor(y) + 0.5);
    }
    ctx.stroke();
  }
  function render() {
    const doc = session.document, s = state(), selected = person();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = "#101114";
    ctx.fillRect(0, 0, w, h);
    const dim = { x: view[4], y: view[5], width: doc.width * view[0], height: doc.height * view[0] };
    ctx.fillStyle = ui.guide ? "black" : "#14161b";
    ctx.fillRect(dim.x, dim.y, dim.width, dim.height);
    if (!ui.guide) {
      if (ui.image) {
        ctx.save();
        ctx.globalAlpha = ui.opacity;
        ctx.drawImage(ui.image, dim.x, dim.y, dim.width, dim.height);
        ctx.restore();
      }
      if (ui.grid) grid();
      ctx.strokeStyle = "#424651";
      ctx.lineWidth = 1;
      ctx.strokeRect(dim.x, dim.y, dim.width, dim.height);
    }
    ctx.save();
    ctx.transform(...view);
    if ((ui.mode === "joints" || ui.mode === "body") && !ui.guide && selected) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-view[4] / view[0], -view[5] / view[0], w / view[0], h / view[0]);
      ctx.rect(0, 0, doc.width, doc.height);
      ctx.clip("evenodd");
      ctx.globalAlpha = 0.43;
      drawPose(ctx, { ...doc, people: [selected] }, { background: null });
      ctx.restore();
    }
    ctx.beginPath();
    ctx.rect(0, 0, doc.width, doc.height);
    ctx.clip();
    if (!ui.guide && selected && doc.people.length > 1) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      drawPose(ctx, { ...doc, people: doc.people.filter((p) => p !== selected) }, { background: null });
      ctx.restore();
      drawPose(ctx, { ...doc, people: [selected] }, { background: null });
    } else drawPose(ctx, doc, { background: null });
    if (!ui.guide && selected) drawFaceLines(ctx, selected.parts.face, "#e1e8ff80", 1.25 / view[0]);
    ctx.restore();
    canvas.parentElement.querySelector("#scale").textContent = +(view[0] * 100).toFixed(1) + "%";
    if (ui.guide || !selected) return;
    if (ui.mode === "joints") {
      for (const points of Object.values(selected.parts)) for (
        const p2 of
        /** @type {any[]} */
        points
      ) {
        if (p2.present && !p2.visible) {
          const { x, y } = transform(view, p2);
          circle(x, y, 4, "#aaa", "#ffffff22");
        }
      }
      const p = selected.parts[ui.ref.part][ui.ref.index];
      if (p?.present) {
        const { x, y } = transform(view, p);
        const f = jointFrame();
        if (f) jointRing(f);
        circle(x, y, 10, accent, "transparent", 2);
      }
    } else if (s?.rig) {
      if (ui.ghost) for (const p of s.rig.points) {
        const { x, y } = transform(view, transform(s.rig.parent, p));
        circle(x, y, 2, "#c7c9dc77", "#c7c9dc55");
      }
      if (ui.tab === "gesture") {
        for (const chain of s.rig.chains) {
          const p = selected.parts[ui.part][chain.base + 3];
          if (!chain.locked && p?.visible) {
            const { x, y } = transform(view, p);
            circle(x, y, 11, accent, "transparent", 1.5);
          }
        }
      } else {
        if (ui.mode === "body") {
          const b = selected.parts.body;
          for (const [index, name] of Object.entries(bodyHandles)) {
            const p = b[index];
            if (!p?.present || !p.visible || !s.segments[name]) continue;
            const { x, y } = transform(view, p);
            circle(x, y, 7, name === ui.segment ? accent : "#ffffff88", "transparent", 1.5);
          }
        }
        ring(frame(), ui.mode !== "hand");
      }
    }
    if (ui.limit) {
      const p = selected.parts[ui.limit.part]?.[ui.limit.index];
      if (p?.present) {
        const { x, y } = transform(view, p);
        circle(x, y, 12, "#ff756b", "#ff756b45", 2);
      }
    }
  }
  return { render, fit, focusPart, getView, setView, resize, frame, jointFrame, matrix, zoomBy };
}
var bodyHandles = {
  1: "torso",
  2: "rightArm",
  3: "rightForearm",
  5: "leftArm",
  6: "leftForearm",
  8: "rightThigh",
  9: "rightShin",
  11: "leftThigh",
  12: "leftShin"
};

// src/controls/ui.js
var paths = {
  presets: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7",
  body: "M14.5 4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0 M3 8l6 1h6l6-1 M9 9l1 5-3 8 M15 9l-1 5 3 8 M10 14h4",
  logo: "M5 6L12 3 19 6 20 15 12 21 4 15Z M5 6L12 13 19 6 M12 13V21 M4 15L12 13 20 15",
  head: "M17 21v-3c3-3 4-6 3-10a8 8 0 0 0-15-1l-2 6h3v3c0 1 1 2 2 2h2v3 M10 9h.01",
  hand: "M9 10V4a1.5 1.5 0 0 0-3 0v9L4 11c-2-2-4 0-2 2l5 6c2 2 3 3 7 3 5 0 7-3 7-7V8a1.5 1.5 0 0 0-3 0v3-6a1.5 1.5 0 0 0-3 0v5-7a1.5 1.5 0 0 0-3 0v7",
  joints: "M6 17L10 8M14 7l4 4 M7 19a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0 M14.5 5a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0 M22 13a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0",
  undo: "M9 4L3 10l6 6M3 10h11c5 0 7 3 7 8",
  redo: "M15 4l6 6-6 6M21 10H10c-5 0-7 3-7 8",
  open: "M3 19V5h7l2 3h8v3 M3 19l3-8h16l-3 8Z",
  export: "M12 16V3m-5 5 5-5 5 5M4 13v7h16v-7",
  close: "M5 5l14 14M19 5L5 19",
  more: "M5 12h.2M12 12h.2M19 12h.2",
  mirror: "M12 3v18M8 5L2 17h6ZM16 5l6 12h-6Z",
  grid: "M4 4h16v16H4zM4 12h16M12 4v16",
  guide: "M2 12Q12 -3 22 12Q12 27 2 12M15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0",
  image: "M3 4h18v16H3ZM4 17l5-5 4 4 3-3 5 5 M16 9a1.3 1.3 0 1 0 .1 0",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  fit: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  focus: "M12 2v5m0 10v5M2 12h5m10 0h5M19 12a7 7 0 1 0-14 0 7 7 0 1 0 14 0",
  reset: "M4 5v6h6M4 11a8 8 0 1 1 2 7",
  move: "M2 12h20M12 2v20M5 9l-3 3 3 3M19 9l3 3-3 3M9 5l3-3 3 3M9 19l3 3 3-3",
  save: "M4 3h13l4 4v14H4ZM8 3v6h8V3M8 21v-7h9v7",
  code: "M7 6l-5 6 5 6M17 6l5 6-5 6M14 4l-4 16",
  copy: "M8 8h13v13H8ZM16 5V3H3v13h2",
  trash: "M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7",
  tool: "M3 8h4m4 0h10M3 16h10m4 0h4M7 6h4v4H7zm6 8h4v4h-4z",
  help: "M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2M12 17h.1"
};
var icon = (name) => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (name === "more" ? 3.5 : 1.75) + '" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[name] + '"/></svg>';
var btn = (action, text, symbol = "", style = "", title2 = text) => '<button type="button" class="' + style + '" data-action="' + action + '" title="' + title2 + '" aria-label="' + title2 + '">' + (symbol ? icon(symbol) : "") + (text ? "<span>" + text + "</span>" : "") + "</button>";
var ib = (action, symbol, title2, style = "") => btn(action, "", symbol, "icon plain " + style, title2);
var check = (name, label2, checked = false) => '<label class="check"><input type="checkbox" name="' + name + '" ' + (checked ? "checked" : "") + ">" + label2 + "</label>";
var field = (name, label2, value, step = "any") => "<label>" + label2 + '<input name="' + name + '" type="number" step="' + step + '" required value="' + value + '"></label>';
var select = (name, label2, choices, current) => "<label>" + label2 + '<select name="' + name + '">' + choices.map(([v, t]) => '<option value="' + v + '" ' + (current === v ? "selected" : "") + ">" + t + "</option>").join("") + "</select></label>";
var tip = (text) => '<div class="tip">' + icon("move") + "<span>" + text + "</span></div>";
var shell = () => `
<div class="app">
<header>
<div class="logo row">${icon("logo")}<span>Real<b>Pose</b></span></div>
<nav aria-label="Editing mode">${btn("body", "Body", "body", "plain") + btn("head", "Head", "head", "plain") + btn("hand", "Hands", "hand", "plain") + btn("joints", "Joints", "joints", "plain")}</nav>
<div class="row">
${btn("presets", "Presets", "presets", "library")}
${ib("undo", "undo", "Undo (Ctrl+Z)") + ib("redo", "redo", "Redo (Ctrl+Shift+Z)")}
<div class="divide hide-narrow"></div>
${ib("open", "open", "Open or create pose")}
<button class="primary" data-action="export" aria-label="Export" title="Export">${icon("export")}<span class="export-label">Export</span></button>
</div></header>
<div class="stage">
<canvas tabindex="0" aria-label="Pose canvas. Use the controls to adjust selected landmarks."></canvas>
<div class="float row people"><div id="people" role="tablist" aria-label="People"></div>
${ib("mirror", "mirror", "Mirror person") + ib("person", "more", "Person options")}</div>
<div class="float row view">
${ib("image", "image", "Reference image") + ib("grid", "grid", "Show grid") + ib("guide", "guide", "Clean preview")}</div>
<div class="float row zoom">
${ib("pan", "hand", "Pan canvas (Space)")}<div class="divide"></div>
${ib("minus", "minus", "Zoom out")}<span id="scale"></span>${ib("plus", "plus", "Zoom in")}
<div class="divide"></div>${ib("fit", "fit", "Fit canvas (F)") + ib("focus", "focus", "Focus selection (C)")}</div>
<div id="toast" hidden></div></div>
<aside id="inspector" role="tabpanel" aria-label="Inspector"></aside>
<footer class="row"><span id="status" role="status" class="fill"></span><span class="hide-narrow"><kbd>Shift</kbd> Snap 15\xB0</span><span id="meta"></span>${ib("help", "help", "Keyboard shortcuts")}</footer>
<dialog><form class="stack"><div class="row between"><h2></h2>${ib("close", "close", "Close")}</div><div class="stack" id="fields"></div><p id="error" role="alert" hidden></p><button class="primary" type="submit"></button></form></dialog>
</div>`;
var round = (n) => +n.toFixed(5);
var signed = (n) => n > 0 ? "+" + round(n) : String(round(n));
function channels(ui, state) {
  const { rig, angles } = state;
  if (!rig) return [];
  if (ui.tab === "gesture") return gestureControls(rig).map((c2) => ({ ...c2, section: "gesture" }));
  if (ui.tab === "expression") {
    const controls = expressionControls(rig);
    return controls.flatMap((c2) => {
      const match = ui.link && c2.side ? controls.find((other) => c2.side !== other.side && other.label === c2.label && !other.disabled) : null;
      if (match && (c2.disabled || c2.side === "right")) return [];
      return [{ ...c2, section: "expression", link: match?.key, label: c2.side && !match ? c2.label + " \xB7 " + c2.side : c2.label }];
    });
  }
  const head = ui.part === "head", body2 = ui.part === "body";
  const [a, b, c, d] = rig.parent;
  return ["yaw", "pitch", "roll"].map((key, i) => {
    const sign = i === 1 || a * d - b * c > 0 ? 1 : -1;
    let [min, max] = rig.limits[key];
    if (sign < 0) [min, max] = [-max, -min];
    if (i === 2) {
      min = Math.min(min, angles.roll * sign);
      max = Math.max(max, angles.roll * sign);
    }
    return {
      key,
      min,
      max,
      sign,
      section: "angles",
      disabled: !state.axes.includes(key) || min === max,
      label: body2 ? ["Turn", "Pitch", "Tilt"][i] : [head ? "Turn" : "Twist", head ? "Nod" : "Bend", head ? "Tilt" : "Rotate"][i],
      hint: head || body2 ? ["Right", "Down", "Clockwise"][i] : ["Long axis", "Across palm", "Clockwise"][i],
      axis: "YXZ"[i]
    };
  });
}
var valueOf = (state, c) => (state[c.section]?.[c.key] ?? (c.key === "intensity" ? 1 : 0)) * (c.sign ?? 1);
function change(c, v) {
  const g = c.section === "gesture" ? { target: null } : {};
  g[c.key] = v * (c.sign ?? 1);
  if (c.link) g[c.link] = v;
  return { [c.section]: g };
}
function slider(c) {
  const disabled = c.disabled ? " disabled" : "", unit2 = c.axis ? "\xB0" : "";
  const attr = ' min="' + c.min + '" max="' + c.max + '" data-control="' + c.key + '" step="any" ' + disabled;
  return `<div class="axis stack${c.disabled ? " disabled" : ""}">
    <div class="row">
    ${c.axis ? '<span class="tag">' + c.axis + "</span>" : ""}<label for="r-${c.key}">${c.label}</label>
    ${c.axis ? "<small>+ " + c.hint + "</small>" : ""}<div class="fill"></div>
    <div class="number"><input aria-label="${c.label} value" type="number"${attr}><span>${unit2}</span></div>
    ${ib("reset-" + c.key, "reset", "Reset " + c.label)}</div>
    <input id="r-${c.key}" type="range"${attr}>
    ${c.axis ? '<div class="row between extents"><span>' + signed(c.min) + "\xB0</span><span>0\xB0</span><span>" + signed(c.max) + "\xB0</span></div>" : ""}
    </div>`;
}
var bodyLabels = {
  whole: "Whole body",
  torso: "Torso",
  leftArm: "Left upper arm",
  leftForearm: "Left forearm",
  rightArm: "Right upper arm",
  rightForearm: "Right forearm",
  leftThigh: "Left thigh",
  leftShin: "Left shin",
  rightThigh: "Right thigh",
  rightShin: "Right shin"
};
function selectionChange(ui, changes) {
  if (ui.mode !== "body") return changes;
  const target = ui.segment === "whole" ? changes : { segments: { [ui.segment]: changes.angles } };
  return { ...target, allowOutside: ui.allowOutside };
}
function bodyInspector(ui, state) {
  const heading = '<section><div class="row between"><h2>Body</h2><span class="badge warn">Estimated depth</span></div>';
  if (!state.rig) return heading + '<small id="warnings"></small>' + btn("joints", "Place joints", "joints") + "</section>";
  const options = Object.entries(bodyLabels).filter(([key]) => key === "whole" || state.segments[key]);
  return heading + select("segment", "Rotate", options, ui.segment) + "</section><section>" + ui.channels.map(slider).join("") + btn("clear", "Reset rotation", "reset") + btn("clearBody", "Reset all body rotations") + "</section><section>" + tip("Select a joint or choose a part above. Drag inside the ring to turn or pitch. Drag its edge to tilt.") + check("ghost", "Show starting points", ui.ghost) + check("allowOutside", "Allow rotation outside the frame", ui.allowOutside) + '<small id="warnings" hidden></small></section>';
}
function inspector(ui, state) {
  if (ui.mode === "body") return bodyInspector(ui, state);
  const { rig, quality } = state;
  const head = ui.part === "head", other = head ? "expression" : "gesture";
  const titles = { full: "Full fit", limited: "Approximate", rollOnly: "Roll only", unavailable: "No fit" };
  const rotate = ui.tab === "angles";
  const title2 = head ? "Head" : ui.part === "leftHand" ? "Left hand" : "Right hand";
  let html = '<section><div class="row between"><h2>' + title2 + '</h2><span class="badge ' + (quality === "full" ? "" : "warn") + '">' + titles[quality] + "</span></div>";
  if (!head) html += '<div class="tabs">' + ["leftHand", "rightHand"].map((part) => btn(part, part === "leftHand" ? "Left hand" : "Right hand", "", "plain " + (part === ui.part ? "on" : ""))).join("") + "</div>";
  html += '<div class="tabs">' + btn("angles", "Rotation", "", "plain " + (rotate ? "on" : "")) + btn(other, head ? "Expression" : "Gesture", "", "plain " + (!rotate ? "on" : "")) + "</div></section>";
  if (rig) {
    if (rotate) {
      html += "<section>" + ui.channels.map(slider).join("") + btn("clear", "Reset rotation", "reset") + "</section>";
      html += "<section>" + tip(head ? "Drag the head to turn or nod. Drag the outer ring to tilt." : "Drag over the palm to twist or bend. Use Rotate for a wrist turn.") + check("ghost", "Show starting points", ui.ghost) + (head ? check("contour", "Adjust jaw outline", state.contour) : "") + "</section>";
    } else {
      const presets = head ? expressionPresets : gesturePresets;
      html += "<section>" + (head ? check("link", "Link left and right", ui.link) : tip("Drag a fingertip to reach a target. Sliders release the target.")) + '<div class="preset">' + Object.keys(presets).map((name) => btn("preset-" + name, name)).join("") + "</div>" + btn("clear", head ? "Reset expression" : "Reset to import", "reset") + "</section>";
      for (const group of new Set(ui.channels.map((c) => c.group))) {
        html += '<section class="group"><div class="row between"><h3>' + group + "</h3>" + ib("group-" + group, "reset", "Reset " + group) + "</div>" + ui.channels.filter((c) => c.group === group).map(slider).join("") + "</section>";
      }
    }
  } else html += "<section><small>" + (head ? "Place eyes, ears and a nose in Joints mode, or set a pivot and scale." : "Add a hand at the wrist, or choose a pivot and scale.") + "</small></section>";
  html += '<section><small id="warnings" hidden></small>';
  if (quality === "limited" && !state.axes.includes("yaw")) html += btn("confirm", "Use approximate fit");
  html += btn("calibrate", "Calibrate", "tool");
  if (!head || rig) html += btn("add", head ? "Add or restore face" : "Add or repair hand", "plus");
  html += "</section>";
  return html;
}
function download(data, name) {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(data);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3e4);
}

// src/controls/input.js
var clamp2 = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
var isText = (t) => t.matches("input:not([type=range],[type=checkbox]),textarea,select,[contenteditable]");
var snap = (v, e) => e.shiftKey ? Math.round(v / 15) * 15 : v;
function bindInput({ root, canvas, ui, session, stage: stage2, state, action, report, refresh, select: select2, signal }) {
  let drag = null, frame = 0, last = null, space = false;
  const on = (t, event, callback) => t.addEventListener(event, callback, { signal, passive: false });
  const local = (e, rect) => ({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  const channel = (t) => ui.channels.find((c) => c.key === t.dataset.control);
  function finish(ok = false, e = null) {
    if (!drag) return;
    const d = drag;
    cancelAnimationFrame(frame);
    frame = 0;
    if (ok && e && d.sample) d.sample(e);
    drag = null;
    ui.turn = null;
    if (d.element?.hasPointerCapture(d.pointerId)) d.element.releasePointerCapture(d.pointerId);
    if (d.pan) {
      if (!ok) stage2.setView(d.start);
    } else if (session.active) report(ok ? session.commit() : session.cancel());
    ui.limit = null;
    refresh();
  }
  function capture2(element, e, sample, pan = false) {
    if (element !== canvas || e.pointerType !== "touch") e.preventDefault();
    element.focus({ preventScroll: true });
    if (!pan && !report(session.begin(ui.id, ui.mode === "joints" ? "person" : ui.part))) return;
    element.setPointerCapture(e.pointerId);
    drag = { element, pointerId: e.pointerId, sample, pan, start: stage2.getView() };
  }
  function preview2(changes) {
    report(session.preview(selectionChange(ui, changes)));
  }
  function onJointRing(f, p, touch, hit, zoom) {
    if (!f || hit?.distance * zoom < (touch ? 11 : 6)) return false;
    return Math.abs(Math.hypot(p.x - f.pivot.x, p.y - f.pivot.y) - f.radius) < (touch ? 18 : 9);
  }
  function dragAngle(e, rect, pivot, update) {
    const angle = (evt) => {
      const p = local(evt, rect);
      return Math.atan2(p.y - pivot.y, p.x - pivot.x);
    };
    const start = angle(e);
    let prev = start, delta = 0;
    capture2(canvas, e, (evt) => {
      const next = angle(evt), diff = next - prev;
      delta += Math.atan2(Math.sin(diff), Math.cos(diff)) * 180 / Math.PI;
      prev = next;
      update(delta, evt, start);
    });
  }
  function down2(e) {
    if (drag || !e.isPrimary || !(e.button === 0 || e.button === 1)) return;
    const t = e.target;
    if (t.matches("input[type=range][data-control]:enabled")) {
      const c = channel(t), rect2 = t.getBoundingClientRect();
      const start2 = valueOf(state(), c), span3 = Math.max(1, rect2.width - 14);
      const thumb = rect2.left + 7 + span3 * (start2 - c.min) / (c.max - c.min);
      const onThumb = Math.abs(e.clientX - thumb) <= 7;
      const offset = onThumb ? e.clientX - thumb : 0;
      let moved = false;
      const sample = (evt) => {
        if (onThumb && evt.clientX === e.clientX) {
          if (moved) preview2(initial2);
          return;
        }
        moved = true;
        const pct = (evt.clientX - offset - rect2.left - 7) / span3;
        const step = c.step ?? (c.axis ? 1 : 0.01);
        const v = Math.round((c.min + pct * (c.max - c.min)) / step) * step;
        preview2(change(c, clamp2(c.axis ? snap(v, evt) : v, c.min, c.max)));
      };
      const initial2 = { [c.section]: state()[c.section] };
      capture2(t, e, sample);
      if (drag) sample(e);
      return;
    }
    if (t !== canvas) return;
    const rect = canvas.getBoundingClientRect();
    const start = local(e, rect), view = stage2.matrix(), toDoc = inverse(view);
    const p0 = transform(toDoc, start);
    const doc = session.document;
    const radius = (e.pointerType === "touch" ? 21 : 12) / view[0];
    const pan = () => {
      const v = stage2.getView();
      capture2(t, e, (evt) => stage2.setView({ x: v.x + evt.clientX - e.clientX, y: v.y + evt.clientY - e.clientY }), true);
    };
    if (space || e.button === 1 || ui.pan || ui.guide) return pan();
    const hit = hitTest(doc, p0, radius, { hidden: ui.mode === "joints" });
    if (ui.mode === "joints") {
      if (ui.placing) {
        if (report(session.place(ui.id, ui.ref, p0.x, p0.y))) {
          ui.placing = false;
          ui.showRing = true;
          refresh();
        }
        return;
      }
      const f2 = stage2.jointFrame();
      if (ui.dragLayer === "joint" && !ui.reach && onJointRing(f2, start, e.pointerType === "touch", hit, view[0])) {
        const { ref, allowOutside } = ui;
        return dragAngle(e, rect, f2.pivot, (delta, evt, start2) => {
          const degrees = snap(delta, evt), previous = ui.turn;
          ui.turn = { start: start2, degrees };
          const result = session.preview({ rotate: { ref, degrees, allowOutside } });
          if (!result.ok) ui.turn = previous;
          report(result);
        });
      }
      if (ui.reach && hit && (hit.ref.part !== "body" || ![4, 7, 10, 13].includes(hit.ref.index))) return;
      if (!hit) {
        ui.showRing = false;
        refresh();
        return pan();
      }
      if (hit.id !== ui.id) select2(hit.id, "joints", false);
      ui.ref = hit.ref;
      ui.showRing = !ui.reach && ui.dragLayer === "joint";
      refresh();
      capture2(t, e, (evt) => {
        const { x, y } = transform(toDoc, local(evt, rect));
        if (ui.dragLayer !== "joint") return preview2({ translate: {
          dx: x - p0.x,
          dy: y - p0.y,
          layer: ui.dragLayer === "person" ? "person" : hit.ref.part
        } });
        const point2 = { ref: hit.ref, x: hit.point.x + (x - p0.x), y: hit.point.y + (y - p0.y) };
        preview2(ui.reach ? { reach: { ...point2, flip: evt.altKey } } : { move: point2 });
      });
      return;
    }
    let s = state(), f = stage2.frame();
    if (ui.mode === "body" && f) {
      const distance3 = Math.hypot(start.x - f.pivot.x, start.y - f.pivot.y);
      const handle = distance3 < 9 ? null : hitTest(doc, p0, radius, { id: ui.id, filter: (r) => r.part === "body" && !!s.segments[bodyHandles[r.index]] });
      const edge = Math.abs(distance3 - f.radius) < (e.pointerType === "touch" ? 15 : 9);
      if (edge && !handle) return dragAngle(e, rect, f.pivot, (delta, evt) => {
        const roll = Math.abs(delta) < 1e-10 ? s.angles.roll : snap(s.angles.roll + delta * f.sign, evt);
        preview2({ angles: { roll } });
      });
      if (handle) {
        ui.segment = bodyHandles[handle.ref.index];
        refresh();
        s = state();
        f = stage2.frame();
      }
      if (handle || distance3 < f.radius) {
        const { angles } = s;
        const gain = 45 / f.radius;
        const bounded = (axis, d, evt) => clamp2(d === 0 ? angles[axis] : snap(angles[axis] + d, evt), -90, 90);
        return capture2(t, e, (evt) => preview2({ angles: {
          yaw: bounded("yaw", (evt.clientX - e.clientX) * gain * f.sign, evt),
          pitch: bounded("pitch", (evt.clientY - e.clientY) * gain, evt)
        } }));
      }
      return pan();
    }
    if (s?.rig && ui.tab === "gesture") {
      const tip2 = hitTest(doc, p0, radius * 1.35, { id: ui.id, filter: (r) => r.part === ui.part && r.index > 0 && r.index % 4 === 0 && !s.rig.chains[r.index / 4 - 1].locked });
      if (tip2) return capture2(t, e, (evt) => {
        const { x, y } = transform(toDoc, local(evt, rect));
        const gesture = x === p0.x && y === p0.y ? { target: s.gesture.target ?? null } : gestureTarget(s.rig, s.angles, s.gesture, tip2.ref.index, { x: tip2.point.x + (x - p0.x), y: tip2.point.y + (y - p0.y) });
        preview2({ gesture });
      });
    }
    if (f && ui.tab !== "gesture") {
      const distance3 = Math.hypot(start.x - f.pivot.x, start.y - f.pivot.y);
      if (ui.mode === "head" && Math.abs(distance3 - f.radius) < (e.pointerType === "touch" ? 18 : 9)) {
        return dragAngle(e, rect, f.pivot, (delta, evt) => {
          const roll = Math.abs(delta) < 1e-10 ? s.angles.roll : snap(s.angles.roll + delta * f.sign, evt);
          preview2({ angles: { roll } });
        });
      }
      if (ui.mode === "head" && distance3 < f.radius || ui.mode === "hand" && (distance3 < Math.max(f.scale * 1.3, 28) || hit?.ref.part === ui.part && hit.id === ui.id)) {
        const { rig, angles } = s;
        const localMatrix = inverse(compose(view, rig.parent));
        const roll = (rig.baseline.roll + angles.roll) * Math.PI / 180;
        const a = Math.cos(roll) / rig.scale, b = Math.sin(roll) / rig.scale;
        const origin = transform(localMatrix, start);
        return capture2(t, e, (evt) => {
          const p = transform(localMatrix, local(evt, rect)), dx = p.x - origin.x, dy = p.y - origin.y;
          const bounded = (axis, d) => clamp2(d === 0 ? angles[axis] : snap(angles[axis] + d, evt), ...rig.limits[axis]);
          preview2({ angles: { yaw: bounded("yaw", 30 * (dx * a + dy * b)), pitch: bounded("pitch", (ui.mode === "head" ? 20 : 30) * (-dx * b + dy * a)) } });
        });
      }
    }
    if (hit) {
      const r = hit.ref;
      const part = r.part === "body" ? r.index === 0 || r.index >= 14 ? "head" : "joints" : r.part === "face" ? "head" : r.part;
      ui.ref = r;
      select2(hit.id, part, false);
      if (part === "joints") {
        ui.showRing = true;
        refresh();
      }
    } else pan();
  }
  on(root, "pointerdown", down2);
  on(root, "pointermove", (e) => {
    if (drag && drag.pointerId === e.pointerId) {
      if (!drag.element.hasPointerCapture(e.pointerId)) return finish();
      last = e;
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        drag?.sample(last);
      });
    } else if (!drag && e.target === canvas) {
      const p = local(e, canvas.getBoundingClientRect());
      if (space || ui.pan || ui.guide) canvas.style.cursor = "grab";
      else if (ui.mode === "joints") {
        const f = stage2.jointFrame(), view = stage2.matrix();
        const hit = f && hitTest(session.document, transform(inverse(view), p), 12 / view[0], { hidden: true });
        canvas.style.cursor = onJointRing(f, p, false, hit, view[0]) ? "alias" : hit ? "move" : "crosshair";
      } else {
        const f = stage2.frame(), dist = f ? Math.hypot(p.x - f.pivot.x, p.y - f.pivot.y) : Infinity;
        canvas.style.cursor = ui.mode !== "hand" && Math.abs(dist - f?.radius) < 10 ? "alias" : dist < f?.radius ? "move" : "grab";
      }
    }
  });
  on(root, "pointerup", (e) => {
    if (drag?.pointerId === e.pointerId) finish(drag.element.hasPointerCapture(e.pointerId), e);
  });
  for (const name of ["pointercancel", "lostpointercapture"]) on(root, name, (e) => {
    if (drag?.pointerId === e.pointerId) finish();
  });
  on(canvas, "wheel", (e) => {
    e.preventDefault();
    if (!drag) stage2.zoomBy(Math.exp(clamp2(-e.deltaY * 15e-4 * (e.deltaMode ? 20 : 1), -0.5, 0.5)), local(e, canvas.getBoundingClientRect()));
  });
  on(root, "change", (e) => {
    const t = e.target;
    if (!t.dataset.control || drag) return;
    const c = channel(t);
    if (!t.value || !t.validity.valid) report({ ok: false, code: "VALUE_OUT_OF_RANGE" });
    else report(session.edit(ui.id, ui.part, selectionChange(ui, change(c, t.valueAsNumber))));
    refresh();
  });
  on(root, "keydown", (e) => {
    if (root.querySelector("dialog").open) return;
    if (e.key === "Escape") {
      if (drag) {
        e.preventDefault();
        e.stopPropagation();
        finish();
      } else if (ui.placing) {
        ui.placing = false;
        refresh();
      } else if (ui.showRing) {
        ui.showRing = false;
        refresh();
      }
      return;
    }
    const t = e.target;
    if (isText(t)) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (session.ownsHistory === false) return;
      if (["z", "y"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
        if (!drag) action(e.key.toLowerCase() === "y" || e.shiftKey ? "redo" : "undo");
      }
      return;
    }
    if (t === canvas && ui.mode === "joints" && e.key.startsWith("Arrow")) {
      e.preventDefault();
      if (drag) return;
      const { ref, id } = ui, step = e.shiftKey ? 10 : 1;
      const point2 = session.document.people.find((p) => p.id === id)?.parts[ref.part][ref.index];
      if (!point2?.present) return;
      const x = point2.x + step * ((e.key === "ArrowRight" ? 1 : 0) - (e.key === "ArrowLeft" ? 1 : 0));
      const y = point2.y + step * ((e.key === "ArrowDown" ? 1 : 0) - (e.key === "ArrowUp" ? 1 : 0));
      if (ui.dragLayer !== "joint") return report(session.edit(id, "person", { translate: {
        dx: x - point2.x,
        dy: y - point2.y,
        layer: ui.dragLayer === "person" ? "person" : ref.part
      } }));
      return report(session.edit(id, "person", ui.reach ? { reach: { ref, x, y, flip: e.altKey } } : { move: { ref, x, y } }));
    }
    if (e.altKey) return;
    if (e.code === "Space" && t === canvas) {
      space = true;
      e.preventDefault();
    }
    if (t.matches("input[type=range][data-control]") && e.key.startsWith("Arrow")) {
      e.preventDefault();
      if (!drag) {
        if (!report(session.begin(ui.id, ui.part))) return;
        drag = { keyboard: t };
      }
      if (drag.keyboard !== t) return;
      const c = channel(t), dir = ["ArrowUp", "ArrowRight"].includes(e.key) ? 1 : -1;
      const step = c.step ?? (c.axis ? 1 : 0.01);
      const adjusted = valueOf(state(), c) + step * dir * (e.shiftKey ? 5 : 1);
      preview2(change(c, clamp2(+adjusted.toFixed(8), c.min, c.max)));
    } else if (!drag && !e.repeat) {
      if (e.key.toLowerCase() === "f") action("fit");
      if (e.key.toLowerCase() === "c") action("focus");
    }
  });
  on(root, "keyup", (e) => {
    if (e.code === "Space") space = false;
    if (drag?.keyboard && e.key.startsWith("Arrow")) finish(true);
  });
  on(root, "focusout", (e) => {
    if (drag?.keyboard === e.target) finish(true);
  });
  on(window, "blur", () => {
    space = false;
    finish();
  });
  return { cancel: () => finish(), invalidate: () => {
    if (drag && !drag.pan && !session.active) finish();
  } };
}

// src/controls/presets.js
async function library(method = "GET", data = void 0) {
  const res = await fetch("/api/presets", {
    method,
    mode: "same-origin",
    cache: "no-store",
    headers: { "X-RealPose": "presets", "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Cannot access the preset folder.");
  return result;
}
var labels = { body: "Full pose", expression: "Expression", leftHand: "Left hand", rightHand: "Right hand" };
var keys2 = Object.keys(labels);
var gestures = { ...gesturePresets, "Rest hand": resetGesture };
var builtins = { body: bodyPresets, expression: { ...expressionPresets, "Rest face": neutral }, leftHand: gestures, rightHand: gestures };
function drawPreview(canvas, person) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const { parts: parts3 } = person;
  function panel(layer, x, y, w, h, title2) {
    ctx.fillStyle = "#101114";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.fillStyle = "#c7c9cf";
    ctx.font = "500 22px system-ui";
    ctx.fillText(title2, x + 18, y + 32);
    const points = (layer ? parts3[layer] : Object.values(parts3).flat()).filter((p) => p.present && p.visible);
    if (!points.length) return;
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const l = Math.min(...xs), t = Math.min(...ys), r = Math.max(...xs), b = Math.max(...ys);
    const scale = Math.min((w - 46) / Math.max(1, r - l), (h - 80) / Math.max(1, b - t));
    const subset = layer ? { body: [], face: [], leftHand: [], rightHand: [], [layer]: parts3[layer] } : parts3;
    ctx.save();
    ctx.clip();
    ctx.translate(x + w / 2 - (l + r) * scale / 2, y + (h + 34) / 2 - (t + b) * scale / 2);
    ctx.scale(scale, scale);
    if (layer === "face") drawFaceLines(ctx, parts3.face, "#adb5c2", 2 / scale);
    drawPose(ctx, { people: [{ parts: subset }] }, { background: null, size: (layer ? 6 : 8) / scale });
    ctx.restore();
  }
  panel(null, 0, 0, 314, 650, "Preview");
  panel("face", 324, 0, 208, 210, "Expression");
  panel("leftHand", 324, 220, 208, 210, "Left hand");
  panel("rightHand", 324, 440, 208, 210, "Right hand");
}
var button = (id, name, symbol) => '<button type="button" id="' + id + '">' + icon(symbol) + name + "</button>";
function addOption(select2, value, label2, group = "") {
  let parent = select2;
  if (group) {
    parent = Array.from(select2.children).find((el) => el.label === group && el.tagName === "OPTGROUP");
    if (!parent) {
      parent = document.createElement("optgroup");
      parent.label = group;
      select2.append(parent);
    }
  }
  const option = new Option(label2, value);
  parent.append(option);
  return option;
}
function presetDialog({ session, ui, form, submit, show, error, select: select2, refresh, report, signal, extractPose, photoDetails, presetFiles, localPresets, provider }) {
  const request = provider || library;
  if (provider) {
    localPresets = true;
    presetFiles = true;
  }
  const opened = [];
  return () => {
    const id = ui.id, doc = session.document;
    const q = (s) => form.querySelector(s);
    const target = doc.people.findIndex((p) => p.id === id);
    const sources = [], saved = [];
    let writing = false;
    const fields = '<div id="mixer"><canvas width="532" height="650" aria-label="Preset preview"></canvas><div class="stack">' + (extractPose ? '<div class="row">' + (photoDetails ? '<div class="fill">' + select(
      "photoMode",
      "Detect in photo",
      [["person", "Person"], ["face", "Face"], ["hands", "Hands"]],
      "person"
    ) + "</div>" : "") + button("photoButton", "Load photo", "image") + '<input type="file" id="photoFile" accept="image/*" hidden></div>' : "") + (presetFiles ? button("openPreset", "Open preset file", "open") + '<input type="file" id="presetFile" accept=".json,application/json" hidden>' : "") + '<div class="row"><div class="fill">' + select("source", "Use all available parts", [], "") + '</div><button type="button" id="removePreset" class="icon danger" aria-label="Delete saved preset" hidden>' + icon("trash") + '</button></div><div class="stack layers">' + keys2.map((k) => select(k, labels[k], [], "")).join("") + '</div><small id="mixInfo" role="status"></small></div></div><small id="libraryInfo" role="status" hidden></small><details id="saveMix"' + (presetFiles ? "" : " hidden") + '><summary>Save a reusable preset</summary><div class="stack"><p>Choose what to save. Keep current uses the selected person\u2019s own landmarks or controls.</p>' + (provider ? check("complete", "Complete editable pose") : "") + '<div class="fields">' + keys2.map((k) => check("save-" + k, labels[k])).join("") + '</div><div class="row"><input class="fill" id="presetName" maxlength="60" placeholder="Preset name" aria-label="Preset name">' + button("savePreset", localPresets ? "Save preset" : "Save JSON", "save") + "</div>" + (provider ? select("manage", "Manage personal presets", [], "") + '<div class="row" style="flex-wrap:wrap">' + button("updatePreset", "Update", "save") + button("renamePreset", "Rename", "move") + button("copyPreset", "Duplicate", "copy") + button("exportPreset", "Export", "export") + "</div>" : "") + '<small id="storageInfo"></small></div></details>';
    const valid2 = show("Presets \xB7 Person " + (target + 1), fields, "Apply to person", () => {
      const mix = selection();
      const exact = source()?.project;
      const result = exact ? session.applyPerson(id, loadProject(exact).session) : session.applyPreset(id, mix);
      if (result.ok) {
        const part = exact || mix.body || Object.keys(mix).length > 1 ? "body" : mix.expression ? "head" : Object.keys(mix)[0];
        if (mix.expression) {
          const e = session.state(id, "head").expression;
          if (["brow", "blink", "inner", "smile"].some((k) => e[k + "Left"] !== e[k + "Right"])) ui.link = false;
        }
        select2(id, part);
        if (part !== "body") {
          ui.tab = part === "head" ? "expression" : "gesture";
          refresh();
        }
        report(result);
      }
      return result;
    });
    const els = form.elements, info = q("#mixInfo"), remove = q("#removePreset");
    const save = q("#savePreset"), status = q("#libraryInfo");
    q("#storageInfo").textContent = provider ? "For a complete pose, save the current person or preview. Update replaces the selected preset with the checked parts. To edit, apply a preset, adjust the person, then reopen Presets and update. Rename and Duplicate use the name above." : localPresets ? "Saves a JSON file in local/presets/." : "Downloads a JSON file. Use Open preset file to load it again.";
    const current = () => doc.people[target];
    const captured = session.capturePreset(id);
    const selection = () => {
      const mix = {};
      for (const key of keys2) {
        const value = els[key].value;
        if (!value) continue;
        if (value.startsWith("s")) mix[key] = sources[+value.slice(1)].preset[key];
        else {
          const data = builtins[key][value.slice(1)];
          mix[key] = key === "body" ? data : { controls: data };
        }
      }
      return mix;
    };
    function preview2() {
      error("");
      const mix = selection(), has = Object.keys(mix).length > 0;
      let result = has ? session.previewPreset(id, mix) : null;
      const exact = source()?.project;
      if (exact) {
        try {
          const loaded = loadProject(exact);
          const isolated = session.isolate(id);
          result = isolated.applyPerson(id, loaded.session);
          if (result.ok) result = { ok: true, document: { people: { [target]: isolated.document.people[0] } }, warnings: loaded.warnings };
        } catch {
          result = { ok: false, code: "INVALID_PROJECT" };
        }
      }
      if (provider) {
        els.complete.checked = !!exact;
        els.complete.onchange = () => {
          q("#saveMix .fields").hidden = els.complete.checked;
        };
        els.complete.onchange();
      }
      for (const key of keys2) {
        const box = els["save-" + key];
        box.disabled = !mix[key] && !captured[key];
        box.checked = !!mix[key] || !has && !box.disabled;
      }
      submit.disabled = !result?.ok;
      remove.hidden = !source()?.saved;
      remove.title = "Delete saved preset";
      drawPreview(q("#mixer canvas"), result?.document?.people[target] ?? current());
      if (result && !result.ok) error(result.code === "OUT_OF_BOUNDS" ? "The selection extends outside the canvas. Move or scale the person first." : result.code.replaceAll("_", " "));
      info.textContent = result?.warnings?.join(" ") || (exact ? "Complete pose replaces the selected person including editable controls." : null) || (mix.body ? "The figure will fit the canvas. The head and hands follow the body." : "Choose one or more parts. Keep current leaves that part unchanged.");
    }
    function source() {
      return els.source.value ? sources[+els.source.value.slice(1)] : null;
    }
    function useAll(value) {
      els.source.value = value;
      if (provider && source()?.saved) {
        els.manage.value = source().saved.id;
        els.manage.onchange();
      }
      for (const key of keys2) els[key].value = source()?.preset[key] ? value : "";
      preview2();
    }
    function addSource(item, group) {
      if (item.project) item = { ...item, preset: {}, name: item.name + " \xB7 Complete" };
      if (!item.project && !keys2.some((k) => item.preset[k])) return "";
      if (provider && item.saved) addOption(els.manage, item.saved.id, item.name);
      const value = "s" + sources.length;
      sources.push(item);
      addOption(els.source, value, item.name, group);
      for (const key of keys2) if (item.preset[key]) addOption(els[key], value, item.name, group);
      for (const [from, to] of [["leftHand", "rightHand"], ["rightHand", "leftHand"]]) {
        const hand = item.preset[from];
        if (!hand) continue;
        const other = "s" + sources.length;
        const mirrored = structuredClone(hand);
        if (Array.isArray(mirrored.controls?.target?.local)) mirrored.controls.target.local[0] *= -1;
        sources.push({ preset: { [to]: mirrored } });
        addOption(els[to], other, item.name + " \xB7 " + labels[from], group).dataset.source = value;
      }
      return value;
    }
    addOption(els.source, "", "Choose a source\u2026");
    for (const key of keys2) {
      addOption(els[key], "", "Keep current");
      for (const name of Object.keys(builtins[key])) addOption(els[key], "b" + name, name, "Built-in");
      els[key].onchange = () => {
        els.source.value = "";
        preview2();
      };
    }
    for (const s of opened) addSource(s, "Files");
    if (provider) {
      addOption(els.manage, "", "Choose a preset to manage\u2026");
      els.manage.onchange = () => {
        const selected = saved.find((item) => item.id === els.manage.value);
        q("#presetName").value = selected?.name || "";
        if (selected) {
          els.complete.checked = !!selected.project;
          q("#saveMix .fields").hidden = els.complete.checked;
          for (const key of keys2) {
            const box = els["save-" + key];
            box.checked = !box.disabled && !!selected.preset?.[key];
          }
        }
        for (const key of ["update", "rename", "copy", "export"]) q("#" + key + "Preset").disabled = !selected;
      };
      els.manage.onchange();
    }
    if (localPresets) {
      save.disabled = true;
      request("GET").then(({ entries, skipped }) => {
        if (!valid2()) return;
        for (const s of entries) {
          saved.push(s);
          addSource({ ...s, saved: s }, "Saved");
        }
        if (skipped) {
          status.hidden = false;
          status.textContent = "Skipped " + skipped + " unreadable or invalid preset file(s).";
        }
      }).catch(() => {
        status.hidden = false;
        status.textContent = provider ? "Could not load personal presets. Reopen Presets to retry." : "Could not load local/presets/. Check the server and reopen Presets.";
      }).finally(() => {
        save.disabled = false;
      });
    }
    doc.people.forEach((p, i) => {
      if (i !== target) addSource({ name: "Person " + (i + 1), preset: session.capturePreset(p.id) }, "Canvas");
    });
    els.source.onchange = () => useAll(els.source.value);
    preview2();
    remove.onclick = async () => {
      if (writing) return;
      if (remove.title !== "Confirm deletion") {
        remove.title = "Confirm deletion";
        info.textContent = "Click again to delete " + (source().saved.file || source().saved.name) + ".";
        return;
      }
      const value = els.source.value, entry = source().saved;
      writing = remove.disabled = true;
      try {
        await request("DELETE", { id: entry.id, ...provider ? { revision: entry.revision } : {} });
        if (!valid2()) return;
      } catch (ex) {
        if (remove.isConnected) error(ex.message);
        return;
      } finally {
        writing = remove.disabled = false;
      }
      saved.splice(saved.indexOf(entry), 1);
      useAll("");
      for (const option of form.querySelectorAll("option")) {
        if (option.value === value || option.dataset.source === value) option.remove();
      }
      if (provider) {
        Array.from(els.manage.options).find((o) => o.value === entry.id)?.remove();
        els.manage.onchange();
      }
      info.textContent = "Preset deleted.";
    };
    if (!presetFiles) return;
    const input = q("#presetName"), picker = q("#presetFile");
    q("#openPreset").onclick = () => picker.click();
    picker.onchange = async () => {
      const file2 = picker.files[0];
      picker.value = "";
      if (!file2) return;
      try {
        if (file2.size > (provider ? 524288 : presetFileLimit)) throw Error("Preset file too large.");
        const raw = JSON.parse(await file2.text());
        let entry;
        if (provider && raw.project && raw.version === 1 && typeof raw.name === "string") {
          const loaded = loadProject(raw.project);
          if (loaded.warnings.length || loaded.session.document.people.length !== 1) throw Error("Invalid pose");
          entry = { version: 1, name: raw.name, project: saveProject(loaded.session.isolate(loaded.session.document.people[0].id)) };
        } else entry = readPresetFile(raw);
        if (!valid2()) return;
        opened.push(entry);
        useAll(addSource(entry, "Files"));
        input.value = entry.name;
      } catch {
        if (picker.isConnected) error("Could not open this preset. Choose a valid preset JSON file.");
      }
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        q("#savePreset").click();
      }
    };
    if (provider) {
      const selected = () => saved.find((item) => item.id === els.manage.value);
      const content = (item) => item.project ? { project: item.project } : { preset: item.preset };
      q("#exportPreset").onclick = () => {
        const item = selected();
        if (!item) return;
        const data = { version: 1, name: item.name, ...content(item) };
        download(new Blob([JSON.stringify(data) + "\n"], { type: "application/json" }), presetFilename(item.name));
      };
      for (const op of ["update", "rename", "copy"]) q("#" + op + "Preset").onclick = () => store(op, selected());
    }
    save.onclick = () => store("create", null);
    async function store(op, previous) {
      if (writing) return;
      try {
        if (!valid2()) return;
        const name = input.value.trim(), mix = selection();
        if (!name) return error("Enter a preset name.");
        const editing = op === "update" || op === "rename";
        if (saved.some((s) => s.name === name && (!editing || s !== previous))) return error("That name is already in use.");
        const preset = {};
        for (const key of keys2) if (els["save-" + key].checked) preset[key] = mix[key] ?? captured[key];
        let data;
        if (op === "rename" || op === "copy") data = { version: 1, name, ...previous.project ? { project: previous.project } : { preset: previous.preset } };
        else if (provider && els.complete.checked) {
          const local = session.isolate(id);
          if (Object.keys(mix).length) {
            const result = local.applyPreset(id, mix);
            if (!result.ok) return error(result.code.replaceAll("_", " "));
          }
          const project3 = op === "create" && source()?.project || saveProject(local);
          data = { version: 1, name, project: project3 };
        } else {
          if (!Object.keys(preset).length) return error("Choose a pose, expression or gesture first.");
          data = readPresetFile({ version: 1, name, preset: structuredClone(preset) });
        }
        let value, message2;
        if (localPresets) {
          writing = save.disabled = true;
          const entry = editing ? await request("PUT", { ...data, id: previous.id, revision: previous.revision }) : await request("POST", data);
          if (!valid2()) return;
          if (editing) {
            saved.splice(saved.indexOf(previous), 1);
            const token = "s" + sources.findIndex((s) => s.saved === previous);
            for (const option of form.querySelectorAll("option")) {
              if (option.value === token || option.dataset.source === token || option.value === previous.id) option.remove();
            }
          }
          saved.push(entry);
          value = addSource({ ...entry, saved: entry }, "Saved");
          message2 = provider ? "Saved " + entry.name : "Saved local/presets/" + entry.file;
        } else {
          const file2 = presetFilename(name);
          download(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }), file2);
          opened.push(data);
          value = addSource(data, "Files");
          message2 = "Download requested for " + file2;
        }
        if (editing || op === "copy" || "project" in data || keys2.every((key) => preset[key] === mix[key])) useAll(value);
        else error("");
        q("#saveMix").open = false;
        if (!provider) input.value = "";
        info.textContent = message2;
      } catch (ex) {
        if (save.isConnected) error(ex.message);
      } finally {
        writing = save.disabled = false;
      }
    }
    if (!extractPose) return;
    const pick = q("#photoButton"), file = q("#photoFile");
    pick.onclick = () => file.click();
    file.onchange = async () => {
      const photo = file.files[0], mode = els.photoMode?.value;
      if (!photo) return;
      file.value = "";
      let image;
      pick.disabled = true;
      info.textContent = "Detecting landmarks locally\u2026";
      error("");
      try {
        image = await createImageBitmap(photo);
        if (!valid2()) return;
        const points = await extractPose(image, doc, signal, mode);
        if (!valid2()) return;
        if (!points) throw Error("No " + (mode === "hands" ? "hands" : mode ?? "person") + " detected. Try a clearer photo.");
        const person = readPoints(points, { width: doc.width, height: doc.height, coordinates: "pixels" }).people[0];
        const preset = presetFromPerson(person);
        const value = addSource({ name: photo.name + (mode && mode !== "person" ? " \xB7 " + mode : ""), preset }, "Photos");
        if (!value) throw Error("No usable torso, face or complete hand was detected.");
        if (!Object.keys(selection()).length) useAll(value);
        else {
          els.source.value = "";
          for (const key of Object.keys(preset)) {
            if (mode === "face" || mode === "hands" || !els[key].value) els[key].value = value;
          }
          preview2();
        }
        info.textContent = "Available from " + photo.name + " \xB7 " + Object.keys(preset).map((k) => labels[k]).join(", ");
      } catch (ex) {
        if (file.isConnected && form.closest("dialog").open) {
          info.textContent = "";
          error(ex.message);
        }
      } finally {
        image?.close();
        pick.disabled = false;
      }
    };
  };
}

// src/controls/dialogs.js
var choice = (name, label2, detail, symbol) => '<button type="button" class="choice" data-action="' + name + '">' + icon(symbol) + "<span>" + label2 + "<small>" + detail + "</small></span></button>";
function preview(canvas, patch) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!patch.length) return;
  const xs = patch.map((p) => p.x), ys = patch.map((p) => p.y);
  const l = Math.min(...xs), t = Math.min(...ys), w = Math.max(...xs) - l, h = Math.max(...ys) - t;
  const s = Math.min((canvas.width - 30) / Math.max(1, w), (canvas.height - 30) / Math.max(1, h));
  ctx.fillStyle = "#ff9965";
  for (const p of patch) {
    ctx.beginPath();
    ctx.arc(canvas.width / 2 + (p.x - l - w / 2) * s, canvas.height / 2 + (p.y - t - h / 2) * s, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}
function message(error) {
  return (error?.message || error?.code || "Could not complete the operation").replaceAll("_", " ");
}
function dialogs({ root, session, state, person, ui, stage: stage2, report, select: select2, refresh, signal, extractPose, photoDetails, presetFiles, localPresets, options }) {
  const q = (s) => root.querySelector(s), dialog = q("dialog"), form = q("form"), submit = q("button[type=submit]");
  const error = (text) => {
    q("#error").textContent = text;
    q("#error").hidden = !text;
  };
  let ticket = 0;
  const close = () => {
    ticket++;
    dialog.close();
  };
  function show(title2, fields, label2 = "", callback = null) {
    const key = ++ticket;
    const revision = session.revision, selected = ui.id, selectedPart = ui.part;
    const current = () => key === ticket && dialog.open && !signal.aborted;
    const valid2 = () => {
      if (!current()) return false;
      if (session.active || revision !== session.revision || selected !== ui.id || selectedPart !== ui.part)
        throw new Error("Selection or pose changed. Reopen this dialog.");
      return true;
    };
    q("dialog h2").textContent = title2;
    q("#fields").innerHTML = fields;
    submit.textContent = label2;
    submit.hidden = !label2;
    submit.disabled = false;
    error("");
    form.oninput = null;
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!callback || submit.disabled) return;
      submit.disabled = true;
      try {
        if (!valid2()) return;
        const result = await callback(form.elements, valid2);
        if (!current()) return;
        if (result?.ok === false) error(message(result));
        else close();
      } catch (ex) {
        if (current()) error(message(ex));
      } finally {
        if (current()) submit.disabled = false;
      }
    };
    if (!dialog.open) dialog.showModal();
    return valid2;
  }
  const presets = presetDialog({ session, ui, form, submit, show, error, select: select2, refresh, report, signal, extractPose, photoDetails, presetFiles, localPresets, provider: options.presetProvider });
  dialog.addEventListener("cancel", () => {
    ticket++;
  }, { signal });
  function openPose(next, warnings = [], blank2 = false) {
    const result = session.replace(next);
    if (result?.ok === false) return result;
    ui.image?.close();
    ui.image = null;
    ui.guide = ui.pan = false;
    ui.ref = { part: "body", index: 0 };
    select2(session.document.people[0]?.id, blank2 ? "joints" : "head", false);
    stage2.fit();
    if (warnings.length) report({ ok: true, warnings });
    return result;
  }
  function exportFile(kind) {
    const doc = session.document;
    try {
      if (kind === "png") {
        if (doc.width * doc.height > 67108864) throw new Error("Guide exceeds 64 megapixels. Reduce the canvas size first.");
        const canvas = document.createElement("canvas");
        canvas.width = doc.width;
        canvas.height = doc.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("No canvas available");
        drawPose(ctx, doc);
        const revision = session.revision, key = ticket;
        canvas.toBlob((blob) => {
          if (signal.aborted || key !== ticket || !dialog.open) return;
          if (!blob || session.revision !== revision) return error("Guide changed or could not be encoded. Try again.");
          download(blob, "pose.png");
          close();
        });
        return;
      }
      const project3 = kind === "project";
      const data = project3 ? saveProject(session) : writePose(doc, { includeDimensions: true, flattenVisibility: form.elements.flatten.checked });
      download(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), project3 ? "pose.realpose.json" : "pose.json");
      close();
    } catch (ex) {
      error(message(ex));
    }
  }
  const facing = (value) => select("facing", "Facing", [["palm", "Palm"], ["back", "Back"]], value);
  return (name) => {
    const { id, part } = ui, doc = session.document;
    const s = state(), rig = s?.rig, head = part === "head";
    const frame = rig ? rigFrame(rig, s.angles, [1, 0, 0, 1, 0, 0]) : null;
    const wrist = person()?.parts.body[part === "leftHand" ? 7 : 4];
    const pivot = frame?.pivot ?? (!head && wrist?.present ? wrist : { x: doc.width / 2, y: doc.height / 2 });
    const scale = frame?.scale ?? Math.min(doc.width, doc.height) / (head ? 6 : 9);
    const mirror = frame?.sign === -1 ? !rig.mirror : rig?.mirror;
    const dimensions = '<div class="fields">' + field("w", "Width (px)", 900, "1") + field("h", "Height (px)", 1e3, "1") + "</div>";
    const calibration = '<div class="fields">' + field("x", "Pivot X", round(pivot.x)) + field("y", "Pivot Y", round(pivot.y)) + field("s", head ? "Half ear span (px)" : "Palm scale (px)", round(scale));
    const values = (els) => ({ pivot: { x: +els.x.value, y: +els.y.value }, scale: +els.s.value, mirror: els.mirror.checked });
    switch (name) {
      case "presets":
        return presets();
      case "close":
        return close();
      case "help":
        return show("Keyboard shortcuts", "<p>F \xB7 Fit canvas<br>C \xB7 Focus selection<br>Space + drag or middle button \xB7 Pan<br>Wheel \xB7 Zoom around pointer<br>Shift + drag \xB7 Snap to 15\xB0<br>Arrows on rotation sliders \xB7 Adjust 1\xB0<br>Shift + arrows \xB7 Adjust 5\xB0<br>Escape \xB7 Cancel drag<br>Ctrl / \u2318 + Z \xB7 Undo<br>Ctrl / \u2318 + Shift + Z \xB7 Redo</p>");
      case "open":
        return show("Open or create", choice("import", "Open JSON", "Editable project or 2D landmark file", "open") + choice("new", "New drawing", "Start with an empty figure", "plus") + "<p>Opening replaces the current draft and its history. Export a project first to keep your edits.</p>" + (q("#drop") ? "<p>To add a person to this drawing, drop a photo anywhere in the window. Pose detection runs locally.</p>" : ""));
      case "new":
        return show("New drawing", dimensions, "Create drawing", (els) => openPose(createSession(readPose({ people: [{}] }, { width: +els.w.value, height: +els.h.value, topology: "openpose18", coordinates: "pixels" })), [], true));
      case "import":
        return show(
          "Open JSON",
          '<input name="file" aria-label="Pose or project" type="file" accept=".json,application/json" required><p>Projects use saved settings. For ordinary poses, choose the source layout and units. Enter dimensions only if missing from the file.</p>' + select("layout", "Layout", [["openpose18", "OpenPose 18"], ["dwpose68plus2", "DWPose 68+2"]], "openpose18") + select("units", "Coordinates", [["pixels", "Pixels"], ["normalized", "Normalized [0, 1]"], ["signed", "Signed [\u22121, 1]"]], "pixels") + dimensions,
          "Open file",
          async (els, current) => {
            const file = els.file.files[0];
            if (file.size > 64 * 1024 * 1024) throw new Error("File exceeds 64 MB");
            const raw = JSON.parse(await file.text());
            if (!current()) return;
            if (raw?.schemaVersion !== void 0 && raw?.currentPose) {
              const loaded = loadProject(raw);
              return openPose(loaded.session, loaded.warnings);
            }
            return openPose(createSession(readPose(raw, {
              width: raw?.canvas_width ?? +els.w.value,
              height: raw?.canvas_height ?? +els.h.value,
              topology: els.layout.value,
              coordinates: els.units.value
            })));
          }
        );
      case "export":
        return show("Export", choice("project", "Editable project", "JSON with original pose, rigs and controls", "save") + choice("pose", "2D landmarks", "JSON in the source layout and units", "code") + check("flatten", "Zero hidden confidence in 2D landmarks") + choice("png", "Clean pose guide", "PNG on black without overlays", "image"));
      case "project":
      case "pose":
      case "png":
        return exportFile(name);
      case "image": {
        show("Reference image", '<input name="file" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Reference image" ' + (ui.image ? "" : "required") + '><label>Opacity<input type="range" min="0" max="1" step=".01" name="opacity" style="--l:0%;--r:100%" value="' + ui.opacity + '"></label><p>Fills the pose canvas. This image stays local and is excluded from all exports.</p>' + (ui.image ? btn("removeImage", "Remove image", "trash") : ""), "Apply", async (els, current) => {
          if (els.file.files.length) {
            const image = await createImageBitmap(els.file.files[0]);
            try {
              if (!current()) return image.close();
            } catch (ex) {
              image.close();
              throw ex;
            }
            ui.image?.close();
            ui.image = image;
          }
          ui.opacity = +els.opacity.value;
          stage2.render();
        });
        return;
      }
      case "removeImage":
        ui.image?.close();
        ui.image = null;
        stage2.render();
        return close();
      case "person":
        return show("Person options", options.single ? btn("transform", "Move, scale or rotate", "move") + btn("reset", "Reset entire pose", "reset") : btn("newPerson", "Add person", "plus") + (person() ? btn("duplicate", "Duplicate person", "copy") + btn("transform", "Move, scale or rotate", "move") + '<div class="row">' + btn("earlier", "Move earlier", "", "fill") + btn("later", "Move later", "", "fill") + "</div>" + btn("delete", "Delete person", "trash", "danger") : "") + (options.fixedCanvas ? "" : btn("crop", "Crop or resize canvas", "fit")) + btn("reset", "Reset entire pose", "reset"));
      case "delete":
        return show("Delete person?", "<p>Remove the selected person and their editing controls.</p>", "Delete person", () => session.remove(id));
      case "reset":
        return show("Reset entire pose?", "<p>Restore all people and landmarks from the original drawing.</p>", "Reset pose", () => session.reset());
      case "newPerson":
      case "duplicate": {
        if (session.document.people.length >= options.maxPeople) return error("Maximum number of people reached.");
        const result = name === "newPerson" ? session.add() : session.duplicate(id);
        if (!report(result)) return error(message(result));
        select2(result.id, name === "newPerson" ? "joints" : part, false);
        close();
        if (name === "newPerson") stage2.fit();
        else showTransform();
        return;
      }
      case "earlier":
      case "later": {
        const index = doc.people.indexOf(person());
        if (report(session.reorder(id, Math.max(0, Math.min(doc.people.length - 1, index + (name === "later" ? 1 : -1)))))) close();
        return;
      }
      case "transform":
        return showTransform();
      case "crop":
        return show("Crop or resize", '<p>Set the source origin, then enter the final canvas dimensions. Scale applies to every person. Clipping a point cancels the entire change.</p><div class="fields">' + field("x", "Left (px)", 0) + field("y", "Top (px)", 0) + field("w", "Width (px)", doc.width, "1") + field("h", "Height (px)", doc.height, "1") + field("scale", "Scale", 1) + "</div>" + (ui.image ? "<p>The local reference image will be cleared.</p>" : ""), "Apply", (els) => {
          const result = session.crop(+els.x.value, +els.y.value, +els.w.value, +els.h.value, +els.scale.value);
          if (result.ok) {
            ui.image?.close();
            ui.image = null;
            stage2.fit();
          }
          return result;
        });
      case "position": {
        const ref = ui.ref, p = person().parts[ref.part][ref.index];
        const x = p?.present ? p.x : doc.width / 2, y = p?.present ? p.y : doc.height / 2;
        return show(
          "Point coordinates",
          '<div class="fields">' + field("x", "X (px)", x) + field("y", "Y (px)", y) + "</div>",
          p?.present ? "Move point" : "Place point",
          (els) => {
            ui.placing = false;
            return session[p?.present ? "move" : "place"](id, ref, +els.x.value, +els.y.value);
          }
        );
      }
      case "arm":
        return show("Forearm rotation", select("arm", "Side", [["leftHand", "Left"], ["rightHand", "Right"]], part) + field("angle", "Rotate around the elbow \xB0", 0), "Apply", (els) => session.rotateForearm(id, els.arm.value, +els.angle.value, ui.allowOutside));
      case "calibrate": {
        const yaw = rig ? (rig.baseline.yaw + s.angles.yaw) * frame.sign : 0, pitch = rig ? rig.baseline.pitch + s.angles.pitch : 0;
        show("Calibrate " + (head ? "head" : "hand"), "<p>Use current points as the new zero. This resets the controls for this part. The drawing stays in place.</p>" + calibration + field("roll", "Initial tilt \xB0", round((frame?.tilt ?? 0) * 180 / Math.PI)) + field("yaw", "Initial turn \xB0", round(yaw)) + field("pitch", "Initial bend \xB0", round(pitch)) + (head ? "" : facing(rig?.facing) + select("bend", "Finger bend", [["1", "Toward"], ["-1", "Away"]], String(rig?.bendDirection ?? 1))) + "</div>" + check("mirror", "Mirrored anatomy", mirror) + check("frontal", "Use frontal rest (zero turn and bend)") + btn("refit", "Estimate again", "reset"), "Calibrate", (els) => session.calibrate(id, part, {
          ...values(els),
          ...head ? {} : { facing: els.facing.value, bendDirection: +els.bend.value },
          frontal: els.frontal.checked,
          baseline: { yaw: els.frontal.checked ? 0 : +els.yaw.value, pitch: els.frontal.checked ? 0 : +els.pitch.value, roll: +els.roll.value }
        }));
        form.oninput = (event) => {
          const fields = form.elements;
          if (event.target === fields.facing) {
            fields.mirror.checked = !fields.mirror.checked;
            fields.bend.value = fields.facing.value === "palm" ? "1" : "-1";
          }
          fields.yaw.disabled = fields.pitch.disabled = fields.frontal.checked;
        };
        return;
      }
      case "refit":
        if (report(session.calibrate(id, part, {}))) close();
        return;
      case "add": {
        const args = () => head ? form.elements.replace.checked : { ...rig ? { facing: rig.facing, bendDirection: rig.bendDirection } : { ...values(form.elements), facing: form.elements.facing.value }, replace: form.elements.replace.checked };
        const revision = session.revision;
        show(head ? "Add or restore face" : "Add or repair hand", '<canvas width="640" height="344"></canvas><p id="count"></p>' + (!head && !rig ? calibration + facing(rig?.facing) + "</div>" + check("mirror", "Mirrored anatomy", mirror) : "") + check("replace", "Replace existing points") + "<p>Preview shows changed points. Applying sets a new zero for this part.</p>", "Apply", () => {
          if (revision !== session.revision) throw new Error("Pose changed. Reopen this preview.");
          const result = head ? session.addFace(id, args()) : session.addHand(id, part, args());
          if (result.ok) stage2.focusPart();
          return result;
        });
        const update = () => {
          const result = head ? session.previewFace(id, args()) : session.previewHand(id, part, args());
          const patch = result.patch ?? [];
          preview(q("dialog canvas"), patch);
          submit.disabled = !result.ok || !patch.length;
          q("#count").textContent = result.ok ? patch.length ? patch.length + " points to apply" : "No points missing." : message(result);
        };
        form.oninput = update;
        update();
        return;
      }
      case "swing":
        return show("Neck swing", field("angle", "Rotate around the neck \xB0", 0), "Apply", (els) => session.swing(id, +els.angle.value, ui.allowOutside));
    }
    function showTransform() {
      const selected = ui.id;
      show("Transform person", '<p>Rotate and scale around canvas center, then move in pixels.</p><div class="fields">' + field("dx", "Move X", 0) + field("dy", "Move Y", 0) + field("scale", "Scale", 1) + field("angle", "Rotate \xB0", 0) + "</div>", "Apply", (els) => {
        if (+els.scale.value <= 0) throw new Error("Scale must be positive");
        const theta = +els.angle.value * Math.PI / 180;
        const a = Math.cos(theta) * els.scale.value, b = Math.sin(theta) * els.scale.value;
        const x = doc.width / 2, y = doc.height / 2;
        return session.transform(selected, [a, b, -b, a, x - x * a + y * b + +els.dx.value, y - x * b - y * a + +els.dy.value]);
      });
    }
  };
}

// src/controls/people.js
function personTabs(list, choose, signal) {
  const tabs = /* @__PURE__ */ new Map();
  let selected;
  list.addEventListener("click", (e) => {
    if (e.target.matches("[role=tab]") && e.target.value !== selected) choose(e.target.value);
  }, { signal });
  list.addEventListener("keydown", (e) => {
    const tab = e.target;
    const next = {
      ArrowLeft: tab.previousElementSibling ?? list.lastElementChild,
      ArrowRight: tab.nextElementSibling ?? list.firstElementChild,
      Home: list.firstElementChild,
      End: list.lastElementChild
    }[e.key];
    if (!next || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (next !== tab) choose(next.value);
    next.focus();
  }, { signal });
  list.addEventListener("wheel", (e) => {
    if (!e.deltaY || e.deltaX || e.ctrlKey || list.scrollWidth <= list.clientWidth) return;
    e.preventDefault();
    list.scrollLeft += e.deltaY * (e.deltaMode ? 32 : 1);
  }, { signal, passive: false });
  let previous;
  return (people, id) => {
    if (previous === people && selected === id) return;
    const changed = previous?.length !== people.length || people.some((p, i) => previous[i].id !== p.id);
    previous = people;
    if (changed) {
      const focused = list.contains(list.getRootNode().activeElement);
      tabs.clear();
      list.replaceChildren(...people.map((p, i) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "plain";
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", "inspector");
        tab.textContent = "Person " + (i + 1);
        tab.value = p.id;
        tabs.set(p.id, tab);
        return tab;
      }));
      if (focused) tabs.get(id)?.focus();
    } else if (id === selected) return;
    selected = id;
    for (const [key, tab] of tabs) {
      tab.tabIndex = key === id ? 0 : -1;
      tab.setAttribute("aria-selected", String(key === id));
    }
    const active = tabs.get(id);
    if (active) {
      const bounds = list.getBoundingClientRect(), tab = active.getBoundingClientRect();
      if (tab.left < bounds.left) list.scrollLeft += tab.left - bounds.left;
      else if (tab.right > bounds.right) list.scrollLeft += tab.right - bounds.right;
    }
  };
}

// src/controls/drop.js
function bindDrop({ root, session, signal, extractPose, select: select2, dialog, notice }) {
  const overlay = document.createElement("div");
  overlay.id = "drop";
  overlay.hidden = true;
  overlay.textContent = "Drop images to add people";
  root.querySelector(".app").appendChild(overlay);
  const on = (event, listener) => window.addEventListener(event, listener, { capture: true, signal });
  const files = (e) => e.dataTransfer?.types.includes("Files");
  function over(e) {
    if (!files(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    overlay.hidden = false;
  }
  on("dragenter", over);
  on("dragover", over);
  on("dragleave", (e) => {
    if (!e.relatedTarget) overlay.hidden = true;
  });
  on("dragend", () => {
    overlay.hidden = true;
  });
  on("blur", () => {
    overlay.hidden = true;
  });
  const queue = [];
  let busy = false;
  async function process() {
    if (busy) return;
    busy = true;
    let added = 0, skipped = 0, reason;
    while (queue.length && !signal.aborted) {
      const { file, original } = queue.shift();
      if (original !== session.original()) continue;
      let image;
      try {
        notice("Extracting pose\u2026", true);
        try {
          image = await createImageBitmap(file);
        } catch {
          throw new Error("Could not read the image. Try a PNG, JPEG or WebP file.");
        }
        if (signal.aborted || original !== session.original()) continue;
        const doc = session.document;
        const points = await extractPose(image, doc, signal);
        if (signal.aborted || original !== session.original()) continue;
        if (!points) throw new Error("No pose found. Try a clearer view of the person.");
        if (session.active || session.document.width !== doc.width || session.document.height !== doc.height)
          throw new Error("Canvas changed during detection. Drop the image again.");
        const result = session.add(points);
        if (!result.ok) throw new Error(result.code === "INPUT_LIMIT" ? "The drawing already has 256 people." : "Could not add this pose.");
        select2(result.id, session.state(result.id, "body").rig ? "body" : "joints");
        root.querySelector("#people [aria-selected=true]")?.focus({ preventScroll: true });
        added++;
      } catch (error) {
        skipped++;
        reason = error.message;
      } finally {
        image?.close();
      }
    }
    busy = false;
    if (signal.aborted) return;
    if (!added && !skipped) return notice("");
    if (!added) return notice(reason);
    const success2 = added === 1 ? "Added 1 person" : "Added " + added + " people";
    notice(skipped ? success2 + " \xB7 " + skipped + " skipped. " + reason : success2);
  }
  on("drop", (e) => {
    overlay.hidden = true;
    if (!files(e)) return;
    e.preventDefault();
    const images = Array.from(e.dataTransfer.files).filter((file) => !file.type || file.type === "application/octet-stream" || file.type.startsWith("image/"));
    if (!images.length) return notice("Drop an image to add a person.");
    if (root.querySelector("dialog").open) dialog("close");
    for (const file of images) queue.push({ file, original: session.original() });
    process();
  });
}

// src/controls/index.js
var joints = ["Nose", "Neck", "Right shoulder", "Right elbow", "Right wrist", "Left shoulder", "Left elbow", "Left wrist", "Right hip", "Right knee", "Right ankle", "Left hip", "Left knee", "Left ankle", "Right eye", "Left eye", "Right ear", "Left ear"];
var modes = ["body", "head", "hand", "joints"];
var label = (ref) => ref.part === "body" ? joints[ref.index] : ref.part.replace("Hand", " hand") + " " + ref.index;
var describe = (s) => s?.includes("_") ? s.toLowerCase().replaceAll("_", " ") : s;
function jointPanel(ui, person) {
  const { part, index } = ui.ref;
  const p = person.parts[part][index];
  const choices = Array.from({ length: capacities[part] }, (_, i) => [i, (part === "body" ? joints[i] : "Point " + i) + (person.parts[part][i]?.present ? "" : " \xB7 missing")]);
  return "<section><h2>Joints</h2>" + select("jointPart", "Layer", [["body", "Body"], ["face", "Face"], ["leftHand", "Left hand"], ["rightHand", "Right hand"]], part) + select("jointIndex", "Landmark", ui.reach ? choices.filter(([i]) => [4, 7, 10, 13].includes(Number(i))) : choices, index) + select("dragLayer", "Drag", [["joint", "Move point"], ["person", "Move person"], ["part", "Move part"]], ui.dragLayer) + btn("reach", ui.reach ? "Move joint" : "Move limb", "move", ui.reach ? "primary" : "") + (p?.present ? '<small id="position"></small>' : btn("place", ui.placing ? "Cancel placement" : "Place on canvas", "plus", "primary")) + check("allowOutside", "Allow rotation outside the frame", ui.allowOutside) + tip(ui.dragLayer !== "joint" ? "Drag a landmark to translate the person or part. Body moves the whole person." : ui.reach ? "Drag a wrist or ankle or use arrow keys. Alt reverses the bend." : ui.placing ? "Click the canvas to place this point. Press Escape to cancel." : "Drag a point to move it. Drag the ring to rotate connected joints. Hold Shift to snap to 15\xB0.") + btn("position", "Set coordinates", "focus") + (p?.present ? btn("visibility", p.visible ? "Hide point" : "Show point", "guide") + btn("erase", "Remove point", "trash", "danger") : "") + "</section><section>" + btn("arm", "Forearm rotation", "hand") + (person.parts.body[1]?.present ? btn("swing", "Neck swing", "reset") : "") + btn("transform", "Transform person", "move") + "</section>";
}
function mountEditor(element, session, options = {}) {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<style>" + theme + "</style>" + shell();
  element.appendChild(host);
  const q = (selector) => root.querySelector(selector);
  const button2 = (action2) => q('[data-action="' + action2 + '"]');
  const canvas = q(".stage canvas"), aside = q("aside"), people = q("#people");
  const controller = new AbortController(), signal = controller.signal;
  const ui = {
    id: options.personId ?? session.document.people[0]?.id,
    part: String(options.part === "joints" ? "head" : options.part ?? "head"),
    mode: options.part?.endsWith("Hand") ? "hand" : options.part ?? "head",
    segment: "whole",
    tab: "angles",
    link: true,
    ghost: options.ghost ?? false,
    grid: options.grid ?? true,
    guide: false,
    pan: false,
    image: null,
    opacity: 0.5,
    channels: [],
    limit: null,
    placing: false,
    ref: { part: "body", index: 0 },
    dragLayer: "joint",
    reach: false,
    allowOutside: false,
    showRing: false,
    turn: null
  };
  if (options.files === false || options.single || options.fixedCanvas) button2("open").hidden = button2("export").hidden = true;
  const person = () => session.document.people.find((p) => p.id === ui.id);
  const state = () => {
    if (!person()) return null;
    const s = session.state(ui.id, ui.part);
    if (ui.mode !== "body") return s;
    if (!s.segments?.[ui.segment]) ui.segment = "whole";
    return { ...s, rootAngles: s.angles, angles: s.segments?.[ui.segment] ?? s.angles };
  };
  const stage2 = stage(canvas, ui, session, state, person);
  const updatePeople = personTabs(people, (id) => select2(id, ui.mode === "joints" ? "joints" : ui.part), signal);
  let panelKey = "", timer = 0, input;
  const ready = () => ui.placing ? "Click to place " + label(ui.ref) : ui.guide ? "Clean preview \xB7 click the eye to return" : ui.pan ? "Pan active \xB7 click the hand to return" : ui.mode === "body" ? "Select a joint \xB7 drag inside the ring to turn \xB7 edge to tilt" : ui.mode === "joints" ? "Select a joint \xB7 drag the ring to rotate" : ui.tab === "gesture" ? "Drag a fingertip to reach a target" : ui.mode === "head" ? "Drag to turn or nod \xB7 ring to tilt" : "Drag the palm to twist or bend";
  function notice(text, pending2 = false) {
    clearTimeout(timer);
    const toast = q("#toast");
    toast.hidden = !text;
    toast.textContent = text;
    q("#status").textContent = text || ready();
    timer = pending2 ? -1 : text ? window.setTimeout(() => {
      notice("");
      ui.limit = null;
      stage2.render();
    }, 4e3) : 0;
  }
  function report(result) {
    if (!result) return true;
    ui.limit = result.refs?.[0];
    const warning = result.warnings?.map(describe).join(" ");
    const text = result.ok ? warning : (result.code === "OUT_OF_BOUNDS" ? "Outside canvas" : describe(result.code) || "Edit rejected") + (ui.limit ? " \xB7 " + label(ui.limit) : "");
    if (text) {
      notice(text);
      stage2.render();
    }
    return result.ok;
  }
  function sync(s) {
    for (const c of ui.channels) {
      const v = valueOf(s, c), t = q("#r-" + c.key);
      const n = t.parentNode.querySelector("[type=number]");
      if (c.key === "roll") {
        c.min = Math.min(-360, v);
        c.max = Math.max(360, v);
        t.min = n.min = c.min;
        t.max = n.max = c.max;
        const ext = t.nextElementSibling;
        ext.firstChild.textContent = round(c.min) + "\xB0";
        ext.lastChild.textContent = "+" + round(c.max) + "\xB0";
      }
      t.value = v;
      n.value = round(v);
      const percent = (x) => 100 * (x - c.min) / (c.max - c.min || 1) + "%";
      t.style.setProperty("--l", percent(Math.min(v, 0)));
      t.style.setProperty("--r", percent(Math.max(v, 0)));
      button2("reset-" + c.key).disabled = c.disabled || v === (c.key === "intensity" ? 1 : 0) && (!c.link || !s[c.section][c.link]);
    }
    if (ui.tab === "gesture") for (const name of Object.keys(gesturePresets)) button2("preset-" + name)?.setAttribute("aria-pressed", String(s.gesture.preset === name));
    const outline = q("[name=contour]");
    if (outline) outline.checked = s.contour;
  }
  function refresh() {
    if (signal.aborted) return;
    input?.invalidate();
    const doc = session.document;
    if (!person()) ui.id = doc.people[0]?.id;
    const s = state(), selected = person();
    updatePeople(doc.people, ui.id);
    button2("mirror").disabled = !selected;
    button2("presets").disabled = !selected;
    button2("undo").disabled = !session.canUndo;
    button2("redo").disabled = !session.canRedo;
    for (const name of [...modes, "grid", "guide", "pan"]) button2(name).setAttribute("aria-pressed", String(modes.includes(name) ? ui.mode === name : ui[name]));
    const p = selected?.parts[ui.ref.part][ui.ref.index];
    const key = JSON.stringify([
      ui.id,
      ui.mode,
      ui.part,
      ui.segment,
      ui.tab,
      ui.link,
      ui.dragLayer,
      ui.reach,
      ui.placing,
      ui.ref,
      p?.present,
      p?.visible,
      ui.mode === "joints" ? null : [s?.quality, s?.axes, s?.rig?.limits, s?.rig?.parent, s?.rig?.points.map((p2) => p2.ref), s?.rig && "chains" in s.rig ? s.rig.chains.map((c) => c.locked) : null]
    ]);
    if (panelKey !== key) {
      const previous = root.activeElement?.getAttribute("data-action");
      const scroll = aside.scrollTop;
      panelKey = key;
      ui.channels = s && ui.mode !== "joints" ? channels(ui, s) : [];
      aside.innerHTML = !selected ? "<section><h2>No people</h2>" + btn("newPerson", "Add person", "plus") + "</section>" : ui.mode === "joints" ? jointPanel(ui, selected) : inspector(ui, s);
      if (ui.reach && q("[name=jointPart]")) q("[name=jointPart]").disabled = true;
      if (previous && button2(previous)) button2(previous).focus({ preventScroll: true });
      aside.scrollTop = scroll;
    }
    if (s && ui.mode !== "joints") {
      sync(s);
      q("#warnings").hidden = !s.warnings?.length;
      q("#warnings").textContent = s.warnings?.map(describe).join(" ");
    } else if (q("#position") && p) q("#position").textContent = "X " + round(p.x) + "   \xB7   Y " + round(p.y) + (ui.turn ? "   \xB7   " + round(ui.turn.degrees) + "\xB0" : "");
    if (!timer) q("#status").textContent = ready();
    q("#meta").textContent = doc.width + " \xD7 " + doc.height + " px";
    stage2.render();
  }
  function select2(id, part = "head", focus = true) {
    input?.cancel();
    if (id !== void 0 && !session.document.people.some((p) => p.id === id)) throw new RangeError("UNKNOWN_PERSON");
    if (!["body", "head", "leftHand", "rightHand", "joints"].includes(part)) throw new RangeError("UNKNOWN_PART");
    ui.id = id;
    ui.mode = part.endsWith("Hand") ? "hand" : part;
    ui.segment = "whole";
    if (part !== "joints") ui.part = part;
    ui.dragLayer = "joint";
    ui.reach = ui.placing = ui.guide = ui.pan = ui.showRing = false;
    ui.limit = null;
    ui.tab = "angles";
    refresh();
    aside.scrollTop = 0;
    if (focus) stage2.focusPart();
  }
  let pending = Promise.resolve();
  const extractPose = options.extractPose && options.files !== false ? async (image, doc, signal2, mode = void 0) => {
    const result = pending.then(() => {
      signal2.throwIfAborted();
      return options.extractPose(image, doc, signal2, mode);
    });
    pending = result.then(() => {
    }, () => {
    });
    return result;
  } : null;
  const dialog = dialogs({
    root,
    session,
    state,
    person,
    ui,
    stage: stage2,
    report,
    select: select2,
    refresh,
    signal,
    extractPose,
    photoDetails: options.photoDetails,
    options,
    presetFiles: options.presetFiles ?? options.files !== false,
    localPresets: options.files !== false && options.localPresets
  });
  if (extractPose && !options.single && !options.maxPeople) bindDrop({ root, session, signal, extractPose, select: select2, dialog, notice });
  function edit(changes) {
    return report(session.edit(ui.id, ui.part, selectionChange(ui, changes)));
  }
  function action(name) {
    input.cancel();
    const { id, part, ref, tab } = ui;
    if (name.startsWith("reset-")) {
      const c = ui.channels.find((c2) => c2.key === name.slice(6));
      return edit(change(c, c.key === "intensity" ? 1 : 0));
    }
    if (name.startsWith("preset-")) {
      const key = name.slice(7);
      if (tab === "expression" && key === "Wink") ui.link = false;
      return edit({ [tab]: (tab === "expression" ? expressionPresets : gesturePresets)[key] });
    }
    if (name.startsWith("group-") || name === "clear") {
      const controls = tab === "expression" ? expressionControls(
        /** @type {import('../head/fit.js').HeadRig} */
        state().rig
      ) : ui.channels;
      const defaults = tab === "gesture" ? resetGesture : {};
      const values = Object.fromEntries(controls.filter((c) => name === "clear" || c.group === name.slice(6)).map((c) => [c.key, defaults[c.key] ?? 0]));
      if (tab === "gesture") Object.assign(values, { target: null }, name === "clear" || name === "group-Hand" ? { preset: null } : {});
      return edit({ [tab]: values });
    }
    switch (name) {
      case "reach":
        ui.dragLayer = "joint";
        ui.reach = !ui.reach;
        ui.placing = ui.showRing = false;
        if (ui.reach) ui.ref = { part: "body", index: ref.part === "body" && [4, 7, 10, 13].includes(ref.index) ? ref.index : 4 };
        break;
      case "clearBody": {
        const angles = { yaw: 0, pitch: 0, roll: 0 };
        const segments = Object.fromEntries(Object.keys(state().segments).map((key) => [key, angles]));
        return report(session.edit(id, "body", { angles, segments, allowOutside: ui.allowOutside }));
      }
      case "undo":
      case "redo":
        return report(session[name]());
      case "mirror":
        return report(session.mirror(id));
      case "minus":
      case "plus":
        return stage2.zoomBy(name === "minus" ? 1 / 1.25 : 1.25);
      case "focus":
        return stage2.focusPart();
      case "fit":
        return stage2.fit();
      case "grid":
      case "guide":
      case "pan":
        ui[name] = !ui[name];
        break;
      case "body":
      case "head":
      case "joints":
      case "hand":
      case "leftHand":
      case "rightHand": {
        const chosen = name === "hand" ? part.endsWith("Hand") ? part : id && session.state(id, "leftHand")?.rig ? "leftHand" : "rightHand" : name;
        const previous = tab === "gesture" && chosen.endsWith("Hand");
        select2(id, chosen);
        if (previous) ui.tab = "gesture";
        break;
      }
      case "angles":
      case "expression":
      case "gesture":
        ui.tab = name;
        aside.scrollTop = 0;
        break;
      case "confirm":
        return report(session.calibrate(id, part, { confirmed: true }));
      case "visibility":
        return report(session.visibility(id, ref, !person().parts[ref.part][ref.index].visible));
      case "place":
        ui.placing = !ui.placing;
        ui.pan = ui.guide = false;
        break;
      case "erase":
        return report(session.erase(id, ref));
      default:
        return dialog(name);
    }
    refresh();
  }
  input = bindInput({ root, canvas, ui, session, stage: stage2, state, action, report, refresh, select: select2, signal });
  root.addEventListener("click", (e) => {
    const button3 = (
      /** @type {HTMLElement} */
      e.target.closest("button[data-action]")
    );
    if (button3) action(button3.getAttribute("data-action"));
  }, { signal });
  root.addEventListener("change", (e) => {
    const t = (
      /** @type {HTMLInputElement} */
      e.target
    );
    if (t.closest("dialog") || t.dataset.control) return;
    switch (t.name) {
      case "segment":
        input.cancel();
        ui.segment = t.value;
        break;
      case "contour":
        edit({ contour: t.checked });
        break;
      case "ghost":
      case "link":
      case "allowOutside":
        ui[t.name] = t.checked;
        break;
      case "dragLayer":
        input.cancel();
        ui.dragLayer = t.value;
        ui.reach = ui.placing = ui.showRing = false;
        break;
      case "jointPart":
        input.cancel();
        ui.ref = { part: t.value, index: 0 };
        ui.placing = false;
        ui.showRing = true;
        break;
      case "jointIndex":
        input.cancel();
        ui.ref = { ...ui.ref, index: +t.value };
        ui.placing = false;
        ui.showRing = !ui.reach;
        break;
    }
    refresh();
  }, { signal });
  const unsub = session.subscribe(refresh);
  const observer = new ResizeObserver(() => {
    input.cancel();
    stage2.resize();
  });
  observer.observe(canvas);
  refresh();
  stage2.resize();
  if (options.fit || session.document.people.length > 1) stage2.fit();
  return {
    element: host,
    session,
    select: select2,
    getView: stage2.getView,
    setView: stage2.setView,
    fit: stage2.fit,
    focusPart: stage2.focusPart,
    /** Takes ownership of the supplied bitmap. */
    setBackground(image, opacity = 0.35) {
      if (signal.aborted) {
        image?.close();
        return;
      }
      ui.image?.close();
      ui.image = image;
      ui.opacity = opacity;
      stage2.render();
    },
    dispose() {
      if (signal.aborted) return;
      input.cancel();
      controller.abort();
      observer.disconnect();
      unsub();
      clearTimeout(timer);
      ui.image?.close();
      host.remove();
    }
  };
}
export {
  createSession,
  loadProject,
  mountEditor,
  readPose,
  readPresetFile,
  saveProject,
  writePose
};
