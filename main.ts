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

const NON_G1_MOVES = [3, 5, 6, 8, 12, 14, 15, 17] as const;

type IntArrayLike = Int16Array | Uint16Array | Uint8Array;

function buildPrunTable2D(
  sizeA: number,
  sizeB: number,
  nMoves: number,
  moveA: IntArrayLike,
  moveB: IntArrayLike
): Uint8Array {
  const total = sizeA * sizeB;
  const prun = new Uint8Array((total + 1) >>> 1);
  prun.fill(0xff);
  setNibble(prun, 0, 0);

  let done = 1;
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 1;
  queue[0] = 0;

  let curDist = 0;
  let levelEnd = 1;

  // Forward BFS while frontier is sparse, then backward scan when most entries are filled
  while (head < tail && curDist < 8) {
    const idx = queue[head++];
    const a = (idx / sizeB) | 0;
    const b = idx - a * sizeB;
    const nd = curDist + 1;
    const aBase = a * nMoves;
    const bBase = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ni = moveA[aBase + m] * sizeB + moveB[bBase + m];
      if (getNibble(prun, ni) === 15) {
        setNibble(prun, ni, nd);
        queue[tail++] = ni;
        done++;
      }
    }
    if (head === levelEnd) {
      curDist++;
      levelEnd = tail;
      if (done * 2 > total) break;
    }
  }

  while (done < total && curDist < 14) {
    const nd = curDist + 1;
    let added = 0;
    for (let idx = 0; idx < total; idx++) {
      if (getNibble(prun, idx) !== curDist) continue;
      const a = (idx / sizeB) | 0;
      const b = idx - a * sizeB;
      const aBase = a * nMoves;
      const bBase = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const ni = moveA[aBase + m] * sizeB + moveB[bBase + m];
        if (getNibble(prun, ni) === 15) {
          setNibble(prun, ni, nd);
          done++;
          added++;
        }
      }
    }
    if (added === 0) break;
    curDist++;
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

  const sliceTwistPrun = buildPrunTable2D(N_SLICE, N_TWIST, 18, sliceMove, twistMove);
  const sliceFlipPrun = buildPrunTable2D(N_SLICE, N_FLIP, 18, sliceMove, flipMove);
  const twistFlipPrun = buildPrunTable2D(N_TWIST, N_FLIP, 18, twistMove, flipMove);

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

  const sliceCpPrun = buildPrunTable2D(N_SLICE_PERM, N_CP, 10, slicePermMove, cpMove);
  const sliceEpPrun = buildPrunTable2D(N_SLICE_PERM, N_EP8, 10, slicePermMove, ep8Move);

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
  tmpCpA: Uint8Array;
  tmpCpB: Uint8Array;
  tmpEpA: Uint8Array;
  tmpEpB: Uint8Array;
  bestTotal: number;
  bestPath: number[] | null;
  bestViewIdx: number;
  nodesVisited: number;
  viewBudget: number;
  p2NodesLeft: number;
};

function replayPhase1Perms(ctx: SearchContext, depth1: number): { sp: number; cp: number; ep8: number } {
  let cpSrc = ctx.tmpCpA;
  let cpDst = ctx.tmpCpB;
  let epSrc = ctx.tmpEpA;
  let epDst = ctx.tmpEpB;
  cpSrc.set(ctx.axisCube.cp);
  epSrc.set(ctx.axisCube.ep);

  for (let d = 0; d < depth1; d++) {
    const mc = MOVE_CUBES[ctx.p1Moves[d]];
    const mcp = mc.cp;
    const mep = mc.ep;
    for (let i = 0; i < 8; i++) cpDst[i] = cpSrc[mcp[i]];
    for (let i = 0; i < 12; i++) epDst[i] = epSrc[mep[i]];
    const tCp = cpSrc; cpSrc = cpDst; cpDst = tCp;
    const tEp = epSrc; epSrc = epDst; epDst = tEp;
  }

  return {
    cp: getPermCoord(cpSrc, 0, 8, 0),
    ep8: getPermCoord(epSrc, 0, 8, 0),
    sp: getPermCoord(epSrc, 8, 4, 8),
  };
}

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
  if (ctx.bestPath !== null) {
    if (ctx.nodesVisited >= ctx.viewBudget) return false;
    if (--ctx.p2NodesLeft < 0) return false;
  }
  const { sliceCpPrun, sliceEpPrun, slicePermMove, cpMove, ep8Move } = ctx.tables;
  const rem = maxDepth2 - depth2;
  const idx1 = sp * N_CP + cp;
  const h1 = (sliceCpPrun[idx1 >>> 1] >>> ((idx1 & 1) << 2)) & 0xf;
  if (h1 > rem) return false;
  const idx2 = sp * N_EP8 + ep8;
  const h2 = (sliceEpPrun[idx2 >>> 1] >>> ((idx2 & 1) << 2)) & 0xf;
  if (h2 > rem) return false;

  if (h1 === 0 && h2 === 0 && sp === 0 && cp === 0 && ep8 === 0) {
    return true;
  }
  if (depth2 >= maxDepth2) return false;

  const spBase = sp * 10;
  const cpBase = cp * 10;
  const epBase = ep8 * 10;
  for (let gm = 0; gm < 10; gm++) {
    const m = G1_MOVES[gm];
    const f = (m / 3) | 0;
    if (f === lastFace || (depth2 > 0 && f === lastFace - 3)) continue;
    ctx.p2Moves[depth2] = m;
    if (
      phase2Search(
        slicePermMove[spBase + gm],
        cpMove[cpBase + gm],
        ep8Move[epBase + gm],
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
  h: number,
  depth1: number,
  maxDepth1: number,
  lastFace: number,
  viewIdx: number,
  ctx: SearchContext
): boolean {
  ctx.nodesVisited++;
  if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.viewBudget) {
    return true;
  }

  const t = ctx.tables;
  if (h === 0 && depth1 < maxDepth1) return false;

  if (depth1 === maxDepth1) {
    if (sl !== 0 || tw !== 0 || fl !== 0) return false;
    const { sp, cp, ep8 } = replayPhase1Perms(ctx, depth1);

    const iA = sp * N_CP + cp;
    const hP2A = (t.sliceCpPrun[iA >>> 1] >>> ((iA & 1) << 2)) & 0xf;
    const iB = sp * N_EP8 + ep8;
    const hP2B = (t.sliceEpPrun[iB >>> 1] >>> ((iB & 1) << 2)) & 0xf;
    const minD2 = hP2A > hP2B ? hP2A : hP2B;

    const maxAllowedP2 = ctx.bestPath !== null ? 9 : 18;
    const allowedMaxD2 = Math.min(maxAllowedP2, ctx.bestTotal - 1 - depth1);
    if (minD2 > allowedMaxD2) return false;

    const prevLast = depth1 > 0 ? (ctx.p1Moves[depth1 - 1] / 3) | 0 : -1;
    for (let d2 = minD2; d2 <= allowedMaxD2; d2++) {
      ctx.p2NodesLeft = ctx.bestPath !== null ? 1200 : 20000000;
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

  const twistBase = tw * 18;
  const flipBase = fl * 18;
  const sliceBase = sl * 18;

  if (depth1 + 1 === maxDepth1) {
    for (let k = 0; k < 8; k++) {
      const m = NON_G1_MOVES[k];
      const f = (m / 3) | 0;
      if (lastFace !== -1 && (f === lastFace || f === lastFace - 3)) continue;
      if (t.twistMove[twistBase + m] !== 0 || t.flipMove[flipBase + m] !== 0 || t.sliceMove[sliceBase + m] !== 0) {
        continue;
      }
      ctx.p1Moves[depth1] = m;
      phase1Search(0, 0, 0, 0, depth1 + 1, maxDepth1, f, viewIdx, ctx);
      if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.viewBudget) return true;
    }
    return false;
  }

  const rem = maxDepth1 - (depth1 + 1);
  const { sliceTwistPrun, sliceFlipPrun, twistFlipPrun, twistMove, flipMove, sliceMove } = t;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (lastFace !== -1 && (f === lastFace || f === lastFace - 3)) continue;

    const ntw = twistMove[twistBase + m];
    const nfl = flipMove[flipBase + m];
    const nsl = sliceMove[sliceBase + m];

    const i1 = nsl * N_TWIST + ntw;
    const nh1 = (sliceTwistPrun[i1 >>> 1] >>> ((i1 & 1) << 2)) & 0xf;
    if (nh1 > rem) continue;
    const i2 = nsl * N_FLIP + nfl;
    const nh2 = (sliceFlipPrun[i2 >>> 1] >>> ((i2 & 1) << 2)) & 0xf;
    if (nh2 > rem) continue;
    const i3 = ntw * N_FLIP + nfl;
    const nh3 = (twistFlipPrun[i3 >>> 1] >>> ((i3 & 1) << 2)) & 0xf;
    if (nh3 > rem) continue;

    let nh = nh1 > nh2 ? nh1 : nh2;
    if (nh3 > nh) nh = nh3;

    ctx.p1Moves[depth1] = m;
    phase1Search(ntw, nfl, nsl, nh, depth1 + 1, maxDepth1, f, viewIdx, ctx);
    if (ctx.bestPath !== null && ctx.nodesVisited >= ctx.viewBudget) return true;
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

export function kociembaSolveWithStats(cube: CubeState, nodeBudget = 12000000): { solution: string; nodesUsed: number } {
  if (isSolved(cube)) return { solution: "", nodesUsed: 0 };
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

  const perViewBudget = Math.max(1, Math.floor(nodeBudget / 6));
  const viewNodes = new Int32Array(6);

  const ctx: SearchContext = {
    tables,
    axisCube: cube,
    p1Moves: new Int32Array(24),
    p2Moves: new Int32Array(24),
    tmpCpA: new Uint8Array(8),
    tmpCpB: new Uint8Array(8),
    tmpEpA: new Uint8Array(12),
    tmpEpB: new Uint8Array(12),
    bestTotal: 32,
    bestPath: null,
    bestViewIdx: 0,
    nodesVisited: 0,
    viewBudget: perViewBudget,
    p2NodesLeft: 20000000,
  };

  for (let maxD1 = 0; maxD1 <= 18; maxD1++) {
    if (ctx.bestPath !== null && maxD1 >= ctx.bestTotal) break;
    // Early deterministic cutoffs when an optimal/sub-par length is already secured
    if (ctx.bestTotal <= 14) break;
    let totalUsedNow = 0;
    for (let v = 0; v < 6; v++) totalUsedNow += viewNodes[v];
    if (ctx.bestTotal <= 15 && totalUsedNow >= Math.floor(nodeBudget * 0.25)) break;
    if (ctx.bestTotal <= 16 && totalUsedNow >= Math.floor(nodeBudget * 0.45)) break;

    let anyActive = false;
    for (let v = 0; v < 6; v++) {
      if (ctx.bestPath !== null && viewNodes[v] >= perViewBudget) continue;
      const vc = viewCoords[v];
      const i1 = vc.sl * N_TWIST + vc.tw;
      const h1 = (tables.sliceTwistPrun[i1 >>> 1] >>> ((i1 & 1) << 2)) & 0xf;
      const i2 = vc.sl * N_FLIP + vc.fl;
      const h2 = (tables.sliceFlipPrun[i2 >>> 1] >>> ((i2 & 1) << 2)) & 0xf;
      const i3 = vc.tw * N_FLIP + vc.fl;
      const h3 = (tables.twistFlipPrun[i3 >>> 1] >>> ((i3 & 1) << 2)) & 0xf;
      let h0 = h1 > h2 ? h1 : h2;
      if (h3 > h0) h0 = h3;
      if (h0 > maxD1) {
        anyActive = true;
        continue;
      }
      anyActive = true;
      ctx.axisCube = vc.cube;
      ctx.nodesVisited = viewNodes[v];
      phase1Search(vc.tw, vc.fl, vc.sl, h0, 0, maxD1, -1, v, ctx);
      viewNodes[v] = ctx.nodesVisited;
    }
    if (!anyActive) break;
  }

  if (ctx.bestPath === null) {
    throw new Error("Kociemba solver exceeded maximum search depth without finding a solution");
  }
  let nodesUsed = 0;
  for (let v = 0; v < 6; v++) nodesUsed += viewNodes[v];
  return { solution: mapViewSolutionToMoves(ctx.bestPath, ctx.bestViewIdx), nodesUsed };
}

export function kociembaSolve(cube: CubeState, nodeBudget = 12000000): string {
  return kociembaSolveWithStats(cube, nodeBudget).solution;
}

export function solve(cube: CubeState, nodeBudget = 12000000): string {
  validateCube(cube);
  const solution = kociembaSolve(cube, nodeBudget);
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
  let remainingGlobalBudget = 105000000;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const remainingCubes = ids.length - i;
    const cubeBudget = Math.min(13000000, Math.max(5000000, Math.floor((remainingGlobalBudget * 1.15) / remainingCubes)));
    const facelets = fs.readFileSync(`${inputRoot}/${id}/cube.txt`, "utf8").trim();
    const cube = parseFacelets(facelets);
    validateCube(cube);
    const { solution, nodesUsed } = kociembaSolveWithStats(cube, cubeBudget);
    const result = applyMoves(cube, solution);
    if (!isSolved(result)) {
      throw new Error("Solver verification failed");
    }
    remainingGlobalBudget = Math.max(0, remainingGlobalBudget - nodesUsed);
    fs.mkdirSync(`${outputRoot}/${id}`, { recursive: true });
    fs.writeFileSync(`${outputRoot}/${id}/solution.txt`, `${solution}\n`, "utf8");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main();
}
