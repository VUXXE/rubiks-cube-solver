import fs from "node:fs";
import { pathToFileURL } from "node:url";

export type CubeState = {
  cp: Uint8Array;
  co: Uint8Array;
  ep: Uint8Array;
  eo: Uint8Array;
};

const FACES = "URFDLB";
const MOVE_NAMES = [
  "U", "U2", "U'",
  "R", "R2", "R'",
  "F", "F2", "F'",
  "D", "D2", "D'",
  "L", "L2", "L'",
  "B", "B2", "B'",
] as const;

const G1_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16] as const;
const CORNER_FACELETS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
] as const;
const EDGE_FACELETS = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
] as const;
const CORNER_COLORS = ["URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB"] as const;
const EDGE_COLORS = ["UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"] as const;

const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
] as const;
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
] as const;
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
] as const;
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
] as const;

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_SLICE_PERM = 24;
const N_CP = 40320;
const N_EP8 = 40320;

const Cnk: number[][] = Array.from({ length: 13 }, () => new Array(13).fill(0));
for (let n = 0; n <= 12; n++) {
  Cnk[n][0] = 1;
  for (let k = 1; k <= n; k++) Cnk[n][k] = Cnk[n - 1][k - 1] + Cnk[n - 1][k];
}

function createSolvedCube(): CubeState {
  const cp = new Uint8Array(8);
  const co = new Uint8Array(8);
  const ep = new Uint8Array(12);
  const eo = new Uint8Array(12);
  for (let i = 0; i < 8; i++) cp[i] = i;
  for (let i = 0; i < 12; i++) ep[i] = i;
  return { cp, co, ep, eo };
}

function cloneCube(c: CubeState): CubeState {
  return {
    cp: new Uint8Array(c.cp),
    co: new Uint8Array(c.co),
    ep: new Uint8Array(c.ep),
    eo: new Uint8Array(c.eo),
  };
}

function multiplyCube(a: CubeState, b: CubeState, out: CubeState = createSolvedCube()): CubeState {
  for (let i = 0; i < 8; i++) {
    const fr = b.cp[i];
    out.cp[i] = a.cp[fr];
    const ori = a.co[fr] + b.co[i];
    out.co[i] = ori >= 3 ? ori - 3 : ori;
  }
  for (let i = 0; i < 12; i++) {
    const fr = b.ep[i];
    out.ep[i] = a.ep[fr];
    out.eo[i] = a.eo[fr] ^ b.eo[i];
  }
  return out;
}

const MOVE_CUBES: CubeState[] = [];
for (let f = 0; f < 6; f++) {
  const base: CubeState = {
    cp: Uint8Array.from(BASIC_CP[f]),
    co: Uint8Array.from(BASIC_CO[f]),
    ep: Uint8Array.from(BASIC_EP[f]),
    eo: Uint8Array.from(BASIC_EO[f]),
  };
  let cur = createSolvedCube();
  for (let p = 0; p < 3; p++) {
    cur = multiplyCube(cur, base);
    MOVE_CUBES.push(cur);
  }
}

export function isSolved(c: CubeState): boolean {
  for (let i = 0; i < 8; i++) {
    if (c.cp[i] !== i || c.co[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  }
  return true;
}

function permParity(arr: Uint8Array, len: number): number {
  let s = 0;
  for (let i = len - 1; i > 0; i--) {
    for (let j = i - 1; j >= 0; j--) {
      if (arr[j] > arr[i]) s ^= 1;
    }
  }
  return s;
}

export function validateCube(c: CubeState): void {
  if (!c || c.cp.length !== 8 || c.co.length !== 8 || c.ep.length !== 12 || c.eo.length !== 12) {
    throw new Error("Invalid cube array lengths");
  }
  const cSeen = new Uint8Array(8);
  let coSum = 0;
  for (let i = 0; i < 8; i++) {
    const p = c.cp[i];
    const o = c.co[i];
    if (p > 7 || cSeen[p]) throw new Error("Invalid or duplicate corner permutation");
    if (o > 2) throw new Error("Invalid corner orientation");
    cSeen[p] = 1;
    coSum += o;
  }
  if (coSum % 3 !== 0) throw new Error("Impossible corner twist parity");

  const eSeen = new Uint8Array(12);
  let eoSum = 0;
  for (let i = 0; i < 12; i++) {
    const p = c.ep[i];
    const o = c.eo[i];
    if (p > 11 || eSeen[p]) throw new Error("Invalid or duplicate edge permutation");
    if (o > 1) throw new Error("Invalid edge orientation");
    eSeen[p] = 1;
    eoSum += o;
  }
  if (eoSum % 2 !== 0) throw new Error("Impossible edge flip parity");

  if (permParity(c.cp, 8) !== permParity(c.ep, 12)) {
    throw new Error("Impossible corner/edge permutation parity mismatch");
  }
}

export function parseFacelets(s: string): CubeState {
  if (typeof s !== "string" || s.length !== 54) {
    throw new Error(`Expected 54-character facelet string, got ${typeof s === "string" ? s.length : typeof s}`);
  }
  const counts = new Uint8Array(6);
  for (let i = 0; i < 54; i++) {
    const idx = FACES.indexOf(s[i]);
    if (idx < 0) throw new Error(`Invalid sticker '${s[i]}' at index ${i}`);
    counts[idx]++;
  }
  for (let f = 0; f < 6; f++) {
    if (counts[f] !== 9) throw new Error(`Invalid sticker count for ${FACES[f]}: ${counts[f]}`);
    if (s[9 * f + 4] !== FACES[f]) throw new Error(`Center ${FACES[f]} must be ${FACES[f]}, got ${s[9 * f + 4]}`);
  }

  const c = createSolvedCube();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELETS[i][ori]] !== "U" && s[CORNER_FACELETS[i][ori]] !== "D") {
      ori++;
    }
    if (ori === 3) throw new Error(`Corner ${i} missing U/D sticker`);
    const col1 = s[CORNER_FACELETS[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELETS[i][(ori + 2) % 3]];
    const col0 = s[CORNER_FACELETS[i][ori]];
    let matched = -1;
    for (let j = 0; j < 8; j++) {
      if (CORNER_COLORS[j][0] === col0 && CORNER_COLORS[j][1] === col1 && CORNER_COLORS[j][2] === col2) {
        matched = j;
        break;
      }
    }
    if (matched < 0) throw new Error(`Invalid corner stickers at position ${i}: ${col0}${col1}${col2}`);
    c.cp[i] = matched;
    c.co[i] = ori;
  }

  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELETS[i][0]];
    const b = s[EDGE_FACELETS[i][1]];
    let matched = -1;
    for (let j = 0; j < 12; j++) {
      if (EDGE_COLORS[j][0] === a && EDGE_COLORS[j][1] === b) {
        matched = j;
        c.eo[i] = 0;
        break;
      }
      if (EDGE_COLORS[j][0] === b && EDGE_COLORS[j][1] === a) {
        matched = j;
        c.eo[i] = 1;
        break;
      }
    }
    if (matched < 0) throw new Error(`Invalid edge stickers at position ${i}: ${a}${b}`);
    c.ep[i] = matched;
  }

  validateCube(c);
  return c;
}

export function toFacelets(c: CubeState): string {
  const out = new Array<string>(54);
  for (let f = 0; f < 6; f++) out[9 * f + 4] = FACES[f];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELETS[i][(n + c.co[i]) % 3]] = CORNER_COLORS[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELETS[i][(n + c.eo[i]) % 2]] = EDGE_COLORS[c.ep[i]][n];
    }
  }
  return out.join("");
}

export function applyMoves(cube: CubeState, solution: string): CubeState {
  let cur = cloneCube(cube);
  const trimmed = solution.trim();
  if (!trimmed) return cur;
  const tokens = trimmed.split(/\s+/);
  for (const tok of tokens) {
    const f = FACES.indexOf(tok[0]);
    if (f < 0 || tok.length > 2) throw new Error(`Invalid move token: ${tok}`);
    let p = 0;
    if (tok.length === 2) {
      if (tok[1] === "2") p = 1;
      else if (tok[1] === "'") p = 2;
      else throw new Error(`Invalid move token: ${tok}`);
    }
    cur = multiplyCube(cur, MOVE_CUBES[f * 3 + p]);
  }
  return cur;
}

function getTwist(co: Uint8Array): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}

function setTwist(co: Uint8Array, t: number): void {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const d = t % 3;
    co[i] = d;
    parity += d;
    t = (t - d) / 3;
  }
  co[7] = (3 - (parity % 3)) % 3;
}

function getFlip(eo: Uint8Array): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = (v << 1) | eo[i];
  return v;
}

function setFlip(eo: Uint8Array, f: number): void {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const d = f & 1;
    eo[i] = d;
    parity ^= d;
    f >>= 1;
  }
  eo[11] = parity;
}

function getSlice(ep: Uint8Array): number {
  let a = 0;
  let x = 0;
  for (let j = 11; j >= 0; j--) {
    if (ep[j] >= 8) {
      a += Cnk[11 - j][x + 1];
      x++;
    }
  }
  return a;
}

function setSlice(ep: Uint8Array, a: number): void {
  let x = 4;
  let nonSlice = 0;
  let sliceIdx = 8;
  for (let j = 0; j < 12; j++) {
    const c = Cnk[11 - j][x];
    if (a >= c) {
      ep[j] = sliceIdx++;
      a -= c;
      x--;
    } else {
      ep[j] = nonSlice++;
    }
  }
}

function getPermCoord(arr: Uint8Array, offset: number, len: number, sub: number): number {
  let idx = 0;
  for (let i = len - 1; i > 0; i--) {
    let s = 0;
    const v = arr[offset + i] - sub;
    for (let j = i - 1; j >= 0; j--) {
      if (arr[offset + j] - sub > v) s++;
    }
    idx = (idx + s) * i;
  }
  return idx;
}

function setPermCoord(arr: Uint8Array, offset: number, len: number, idx: number, sub: number): void {
  const used = new Uint8Array(len);
  const digits = new Uint8Array(len);
  for (let i = 1; i < len; i++) {
    const d = idx % (i + 1);
    digits[i] = d;
    idx = (idx - d) / (i + 1);
  }
  for (let i = len - 1; i >= 0; i--) {
    let k = digits[i];
    let v = len - 1;
    while (true) {
      if (!used[v]) {
        if (k === 0) break;
        k--;
      }
      v--;
    }
    used[v] = 1;
    arr[offset + i] = v + sub;
  }
}

function getNibble(arr: Uint8Array, idx: number): number {
  const b = arr[idx >>> 1];
  return (idx & 1) === 0 ? b & 0xf : b >>> 4;
}

function setNibble(arr: Uint8Array, idx: number, val: number): void {
  const byteIdx = idx >>> 1;
  if ((idx & 1) === 0) {
    arr[byteIdx] = (arr[byteIdx] & 0xf0) | (val & 0xf);
  } else {
    arr[byteIdx] = (arr[byteIdx] & 0x0f) | ((val & 0xf) << 4);
  }
}

function rotFaceletsX(s: string): string {
  const out = new Array<string>(54);
  const m180 = [8, 7, 6, 5, 4, 3, 2, 1, 0];
  const cw = [6, 3, 0, 7, 4, 1, 8, 5, 2];
  const ccw = [2, 5, 8, 1, 4, 7, 0, 3, 6];
  for (let i = 0; i < 9; i++) {
    out[i] = s[18 + i];
    out[18 + i] = s[27 + i];
    out[27 + i] = s[45 + m180[i]];
    out[45 + i] = s[m180[i]];
    out[9 + i] = s[9 + cw[i]];
    out[36 + i] = s[36 + ccw[i]];
  }
  for (let i = 0; i < 54; i++) {
    const ch = out[i];
    if (ch === "F") out[i] = "U";
    else if (ch === "D") out[i] = "F";
    else if (ch === "B") out[i] = "D";
    else if (ch === "U") out[i] = "B";
  }
  return out.join("");
}

function rotFaceletsY(s: string): string {
  const out = new Array<string>(54);
  const cw = [6, 3, 0, 7, 4, 1, 8, 5, 2];
  const ccw = [2, 5, 8, 1, 4, 7, 0, 3, 6];
  for (let i = 0; i < 9; i++) {
    out[i] = s[cw[i]];
    out[27 + i] = s[27 + ccw[i]];
    out[36 + i] = s[18 + i];
    out[45 + i] = s[36 + i];
    out[9 + i] = s[45 + i];
    out[18 + i] = s[9 + i];
  }
  for (let i = 0; i < 54; i++) {
    const ch = out[i];
    if (ch === "F") out[i] = "L";
    else if (ch === "L") out[i] = "B";
    else if (ch === "B") out[i] = "R";
    else if (ch === "R") out[i] = "F";
  }
  return out.join("");
}

// 120-degree diagonal symmetry (U->B->R->U, F->L->D->F)
function rotCube120(c: CubeState): CubeState {
  return parseFacelets(rotFaceletsX(rotFaceletsY(toFacelets(c))));
}

function invertCube(c: CubeState): CubeState {
  const inv = createSolvedCube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
  }
  for (let i = 0; i < 8; i++) {
    const ori = c.co[inv.cp[i]];
    inv.co[i] = ori === 0 ? 0 : 3 - ori;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
  }
  for (let i = 0; i < 12; i++) {
    inv.eo[i] = c.eo[inv.ep[i]];
  }
  return inv;
}

// Move mapping back from axis k (0..2) to axis 0:
// rotFaceletsX(rotFaceletsY) maps faces: U(0)->B(5), R(1)->U(0), F(2)->L(4), D(3)->F(2), L(4)->D(3), B(5)->R(1)
// Therefore applying face f on rotated cube corresponds to origToZInv[f] on original cube.
const ROT120_FACE = [5, 0, 4, 2, 3, 1] as const; // f on orig -> ROT120_FACE[f] on rot1
const ROT240_FACE = [1, 5, 3, 4, 2, 0] as const; // f on orig -> ROT240_FACE[f] on rot2
const AXIS_UNMAP_FACE = [
  [0, 1, 2, 3, 4, 5],
  [1, 5, 3, 4, 2, 0], // inverse of ROT120_FACE
  [5, 0, 4, 2, 3, 1], // inverse of ROT240_FACE
] as const;

type Tables = {
  twistMove: Int16Array;
  flipMove: Int16Array;
  sliceMove: Int16Array;
  sliceTwistPrun: Uint8Array;
  sliceFlipPrun: Uint8Array;
  twistFlipPrun: Uint8Array;
  slicePermMove: Uint8Array;
  cpMove: Uint16Array;
  ep8Move: Uint16Array;
  sliceCpPrun: Uint8Array;
  sliceEpPrun: Uint8Array;
};

let cachedTables: Tables | null = null;

function buildPrunTable2D(
  sizeA: number,
  sizeB: number,
  nMoves: number,
  nextA: (a: number, m: number) => number,
  nextB: (b: number, m: number) => number
): Uint8Array {
  const total = sizeA * sizeB;
  const prun = new Uint8Array((total + 1) >>> 1);
  prun.fill(0xff);
  setNibble(prun, 0, 0);

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 1;
  queue[0] = 0;

  while (head < tail) {
    const idx = queue[head++];
    const dist = getNibble(prun, idx);
    if (dist >= 14) continue;
    const a = (idx / sizeB) | 0;
    const b = idx - a * sizeB;
    const nd = dist + 1;
    for (let m = 0; m < nMoves; m++) {
      const na = nextA(a, m);
      const nb = nextB(b, m);
      const ni = na * sizeB + nb;
      if (getNibble(prun, ni) === 15) {
        setNibble(prun, ni, nd);
        queue[tail++] = ni;
      }
    }
  }
  return prun;
}

function getTables(): Tables {
  if (cachedTables) return cachedTables;

  const twistMove = new Int16Array(N_TWIST * 18);
  const c = createSolvedCube();
  const tmp = createSolvedCube();
  for (let t = 0; t < N_TWIST; t++) {
    setTwist(c.co, t);
    for (let m = 0; m < 18; m++) {
      multiplyCube(c, MOVE_CUBES[m], tmp);
      twistMove[t * 18 + m] = getTwist(tmp.co);
    }
  }

  const flipMove = new Int16Array(N_FLIP * 18);
  for (let f = 0; f < N_FLIP; f++) {
    setFlip(c.eo, f);
    for (let m = 0; m < 18; m++) {
      multiplyCube(c, MOVE_CUBES[m], tmp);
      flipMove[f * 18 + m] = getFlip(tmp.eo);
    }
  }

  const sliceMove = new Int16Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    setSlice(c.ep, s);
    for (let m = 0; m < 18; m++) {
      multiplyCube(c, MOVE_CUBES[m], tmp);
      sliceMove[s * 18 + m] = getSlice(tmp.ep);
    }
  }

  const sliceTwistPrun = buildPrunTable2D(
    N_SLICE,
    N_TWIST,
    18,
    (s, m) => sliceMove[s * 18 + m],
    (t, m) => twistMove[t * 18 + m]
  );

  const sliceFlipPrun = buildPrunTable2D(
    N_SLICE,
    N_FLIP,
    18,
    (s, m) => sliceMove[s * 18 + m],
    (f, m) => flipMove[f * 18 + m]
  );

  const twistFlipPrun = buildPrunTable2D(
    N_TWIST,
    N_FLIP,
    18,
    (t, m) => twistMove[t * 18 + m],
    (f, m) => flipMove[f * 18 + m]
  );

  const slicePermMove = new Uint8Array(N_SLICE_PERM * 10);
  const g1Cube = createSolvedCube();
  for (let sp = 0; sp < N_SLICE_PERM; sp++) {
    setPermCoord(g1Cube.ep, 8, 4, sp, 8);
    for (let gm = 0; gm < 10; gm++) {
      multiplyCube(g1Cube, MOVE_CUBES[G1_MOVES[gm]], tmp);
      slicePermMove[sp * 10 + gm] = getPermCoord(tmp.ep, 8, 4, 8);
    }
  }

  const cpMove = new Uint16Array(N_CP * 10);
  for (let cp = 0; cp < N_CP; cp++) {
    setPermCoord(g1Cube.cp, 0, 8, cp, 0);
    for (let gm = 0; gm < 10; gm++) {
      multiplyCube(g1Cube, MOVE_CUBES[G1_MOVES[gm]], tmp);
      cpMove[cp * 10 + gm] = getPermCoord(tmp.cp, 0, 8, 0);
    }
  }

  const ep8Move = new Uint16Array(N_EP8 * 10);
  for (let ep8 = 0; ep8 < N_EP8; ep8++) {
    setPermCoord(g1Cube.ep, 0, 8, ep8, 0);
    for (let gm = 0; gm < 10; gm++) {
      multiplyCube(g1Cube, MOVE_CUBES[G1_MOVES[gm]], tmp);
      ep8Move[ep8 * 10 + gm] = getPermCoord(tmp.ep, 0, 8, 0);
    }
  }

  const sliceCpPrun = buildPrunTable2D(
    N_SLICE_PERM,
    N_CP,
    10,
    (sp, gm) => slicePermMove[sp * 10 + gm],
    (cp, gm) => cpMove[cp * 10 + gm]
  );

  const sliceEpPrun = buildPrunTable2D(
    N_SLICE_PERM,
    N_EP8,
    10,
    (sp, gm) => slicePermMove[sp * 10 + gm],
    (ep8, gm) => ep8Move[ep8 * 10 + gm]
  );

  cachedTables = {
    twistMove,
    flipMove,
    sliceMove,
    sliceTwistPrun,
    sliceFlipPrun,
    twistFlipPrun,
    slicePermMove,
    cpMove,
    ep8Move,
    sliceCpPrun,
    sliceEpPrun,
  };
  return cachedTables;
}

type SearchContext = {
  tables: Tables;
  axisCube: CubeState;
  p1Moves: Int32Array;
  p2Moves: Int32Array;
  // Stack-allocated permutation scratch per depth1 to avoid heap churn
  cpStack: Uint8Array[];
  epStack: Uint8Array[];
  bestTotal: number;
  bestPath: number[] | null;
  bestViewIdx: number;
  nodesVisited: number;
  nodeBudget: number;
};

function phase2Search(
  sp: number,
  cp: number,
  ep8: number,
  depth2: number,
  maxDepth2: number,
  lastFace: number,
  ctx: SearchContext
): boolean {
  ctx.nodesVisited++;
  if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.nodeBudget) return false;
  const { sliceCpPrun, sliceEpPrun, slicePermMove, cpMove, ep8Move } = ctx.tables;
  const h1 = getNibble(sliceCpPrun, sp * N_CP + cp);
  const h2 = getNibble(sliceEpPrun, sp * N_EP8 + ep8);
  const h = h1 > h2 ? h1 : h2;
  if (depth2 + h > maxDepth2) return false;
  if (h === 0 && sp === 0 && cp === 0 && ep8 === 0) {
    return true;
  }
  if (depth2 >= maxDepth2) return false;

  for (let gm = 0; gm < 10; gm++) {
    const m = G1_MOVES[gm];
    const f = (m / 3) | 0;
    if (f === lastFace || (depth2 > 0 && f === lastFace - 3)) continue;
    ctx.p2Moves[depth2] = m;
    if (
      phase2Search(
        slicePermMove[sp * 10 + gm],
        cpMove[cp * 10 + gm],
        ep8Move[ep8 * 10 + gm],
        depth2 + 1,
        maxDepth2,
        f,
        ctx
      )
    ) {
      return true;
    }
  }
  return false;
}

function phase1Search(
  tw: number,
  fl: number,
  sl: number,
  depth1: number,
  maxDepth1: number,
  lastFace: number,
  viewIdx: number,
  ctx: SearchContext
): boolean {
  ctx.nodesVisited++;
  if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.nodeBudget) {
    return true; // deterministic early stop once a valid solution exists
  }

  const t = ctx.tables;
  const h1 = getNibble(t.sliceTwistPrun, sl * N_TWIST + tw);
  const h2 = getNibble(t.sliceFlipPrun, sl * N_FLIP + fl);
  const h3 = getNibble(t.twistFlipPrun, tw * N_FLIP + fl);
  let h = h1 > h2 ? h1 : h2;
  if (h3 > h) h = h3;

  if (depth1 + h > maxDepth1) return false;

  if (depth1 === maxDepth1) {
    if (sl !== 0 || tw !== 0 || fl !== 0) return false;
    const cp = getPermCoord(ctx.cpStack[depth1], 0, 8, 0);
    const ep8 = getPermCoord(ctx.epStack[depth1], 0, 8, 0);
    const sp = getPermCoord(ctx.epStack[depth1], 8, 4, 8);

    const hP2A = getNibble(t.sliceCpPrun, sp * N_CP + cp);
    const hP2B = getNibble(t.sliceEpPrun, sp * N_EP8 + ep8);
    const minD2 = hP2A > hP2B ? hP2A : hP2B;
    const allowedMaxD2 = Math.min(18, ctx.bestTotal - 1 - depth1);
    if (minD2 > allowedMaxD2) return false;

    const prevLast = depth1 > 0 ? (ctx.p1Moves[depth1 - 1] / 3) | 0 : -1;
    // Prevent consecutive same-face across phase 1 -> phase 2 boundary if a P1+P2 join cancels:
    // Note: if phase2 allows lastFace at depth2=0, we could cancel moves, so we still permit or skip only after checking;
    // skipping same-face on depth2=0 is safe here because depth1 < bestTotal would have already checked shorter P1.
    for (let d2 = minD2; d2 <= allowedMaxD2; d2++) {
      if (phase2Search(sp, cp, ep8, 0, d2, prevLast, ctx)) {
        const total = depth1 + d2;
        if (total < ctx.bestTotal) {
          ctx.bestTotal = total;
          const sol: number[] = [];
          for (let i = 0; i < depth1; i++) sol.push(ctx.p1Moves[i]);
          for (let i = 0; i < d2; i++) sol.push(ctx.p2Moves[i]);
          ctx.bestPath = sol;
          ctx.bestViewIdx = viewIdx;
        }
        return ctx.bestTotal <= maxDepth1 + 1;
      }
    }
    return false;
  }

  const curCp = ctx.cpStack[depth1];
  const nextCp = ctx.cpStack[depth1 + 1];
  const curEp = ctx.epStack[depth1];
  const nextEp = ctx.epStack[depth1 + 1];

  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (lastFace !== -1 && (f === lastFace || f === lastFace - 3)) continue;

    const ntw = t.twistMove[tw * 18 + m];
    const nfl = t.flipMove[fl * 18 + m];
    const nsl = t.sliceMove[sl * 18 + m];

    const nh1 = getNibble(t.sliceTwistPrun, nsl * N_TWIST + ntw);
    const nh2 = getNibble(t.sliceFlipPrun, nsl * N_FLIP + nfl);
    const nh3 = getNibble(t.twistFlipPrun, ntw * N_FLIP + nfl);
    let nh = nh1 > nh2 ? nh1 : nh2;
    if (nh3 > nh) nh = nh3;
    if (depth1 + 1 + nh > maxDepth1) continue;

    const mc = MOVE_CUBES[m];
    for (let i = 0; i < 8; i++) nextCp[i] = curCp[mc.cp[i]];
    for (let i = 0; i < 12; i++) nextEp[i] = curEp[mc.ep[i]];
    ctx.p1Moves[depth1] = m;

    phase1Search(ntw, nfl, nsl, depth1 + 1, maxDepth1, f, viewIdx, ctx);
    if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.nodeBudget) return true;
  }
  return false;
}

function mapViewSolutionToMoves(moves: number[], viewIdx: number): string {
  const isInverse = viewIdx >= 3;
  const axis = viewIdx % 3;
  const mapped: number[] = [];
  if (!isInverse) {
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const f = AXIS_UNMAP_FACE[axis][(m / 3) | 0];
      mapped.push(f * 3 + (m % 3));
    }
  } else {
    // Inverse cube solved by M -> M^{-1} solves original cube (reverse order, invert power p <-> 2-p)
    for (let i = moves.length - 1; i >= 0; i--) {
      const m = moves[i];
      const f = AXIS_UNMAP_FACE[axis][(m / 3) | 0];
      mapped.push(f * 3 + (2 - (m % 3)));
    }
  }
  return mapped.map((m) => MOVE_NAMES[m]).join(" ");
}

export function kociembaSolve(cube: CubeState, nodeBudget = 2500000): string {
  if (isSolved(cube)) return "";
  const tables = getTables();

  const inv = invertCube(cube);
  const views: CubeState[] = [
    cube,
    rotCube120(cube),
    rotCube120(rotCube120(cube)),
    inv,
    rotCube120(inv),
    rotCube120(rotCube120(inv)),
  ];

  const viewCoords = views.map((vc) => ({
    cube: vc,
    tw: getTwist(vc.co),
    fl: getFlip(vc.eo),
    sl: getSlice(vc.ep),
  }));

  const cpStack = Array.from({ length: 24 }, () => new Uint8Array(8));
  const epStack = Array.from({ length: 24 }, () => new Uint8Array(12));

  const ctx: SearchContext = {
    tables,
    axisCube: cube,
    p1Moves: new Int32Array(24),
    p2Moves: new Int32Array(24),
    cpStack,
    epStack,
    bestTotal: 32,
    bestPath: null,
    bestViewIdx: 0,
    nodesVisited: 0,
    nodeBudget,
  };

  for (let maxD1 = 0; maxD1 <= 18; maxD1++) {
    if (ctx.bestPath !== null && (ctx.nodesVisited >= ctx.nodeBudget || maxD1 >= ctx.bestTotal)) {
      break;
    }
    for (let v = 0; v < 6; v++) {
      if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.nodeBudget) break;
      const vc = viewCoords[v];
      cpStack[0].set(vc.cube.cp);
      epStack[0].set(vc.cube.ep);
      phase1Search(vc.tw, vc.fl, vc.sl, 0, maxD1, -1, v, ctx);
    }
  }

  if (ctx.bestPath === null) {
    throw new Error("Kociemba solver exceeded maximum search depth without finding a solution");
  }
  return mapViewSolutionToMoves(ctx.bestPath, ctx.bestViewIdx);
}

export function solve(cube: CubeState): string {
  validateCube(cube);
  const solution = kociembaSolve(cube);
  const result = applyMoves(cube, solution);
  if (!isSolved(result)) {
    throw new Error("Solver verification failed");
  }
  return solution;
}

function main(): void {
  const inputRoot = "/input";
  const outputRoot = "/output";
  if (!fs.existsSync(inputRoot)) return;
  const ids = fs
    .readdirSync(inputRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const id of ids) {
    const facelets = fs.readFileSync(`${inputRoot}/${id}/cube.txt`, "utf8").trim();
    const cube = parseFacelets(facelets);
    const solution = solve(cube);
    fs.mkdirSync(`${outputRoot}/${id}`, { recursive: true });
    fs.writeFileSync(`${outputRoot}/${id}/solution.txt`, `${solution}\n`, "utf8");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main();
}
