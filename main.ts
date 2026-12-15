// Fastest Top-10 Word Frequency Sprint solver.
// Node standard library only; plain JavaScript-compatible code so it runs
// directly under Node's type stripping with `node main.ts`.
//
// Approach: one byte scan over the input Buffer. Words are counted in a
// custom open-addressing hash table held in typed arrays, keyed by a
// base-31 hash of the word's letters. No string is built for any token
// occurrence: a word is identified by (hash, length, start offset), and
// strings are materialised only for the final top 10. For words of up to
// six letters the base-31 value (digits 1..26) cannot collide between
// distinct words, so equality needs no byte comparison; longer words
// fall back to comparing bytes in the buffer on a hash+length match.
const fs = require("node:fs");

function solve(buf) {
  const n = buf.length;

  // Size the table from the input length: big enough that a vocabulary of
  // a few thousand words stays at a low load factor, small enough to stay
  // cache-resident. It doubles if the distinct count ever demands it.
  let cap = 1024;
  while (cap < 32768 && cap * 64 < n) cap <<= 1;
  let mask = cap - 1;
  let limit = (cap * 7) / 10;
  let size = 0;
  let hashes = new Int32Array(cap);
  let starts = new Int32Array(cap);
  let lens = new Int32Array(cap);
  let counts = new Int32Array(cap);

  let i = 0;
  while (i < n) {
    while (i < n && buf[i] <= 32) i++;
    if (i >= n) break;
    const start = i;
    let h = 0;
    while (i < n) {
      const c = buf[i];
      if (c <= 32) break;
      h = (Math.imul(h, 31) + (c - 96)) | 0;
      i++;
    }
    const len = i - start;

    let idx = Math.imul(h ^ (h >>> 13), 2654435761) & mask;
    for (;;) {
      const cnt = counts[idx];
      if (cnt === 0) {
        hashes[idx] = h;
        starts[idx] = start;
        lens[idx] = len;
        counts[idx] = 1;
        size++;
        if (size > limit) {
          // Grow: rehash every live entry into a table twice the size.
          const oldHashes = hashes;
          const oldStarts = starts;
          const oldLens = lens;
          const oldCounts = counts;
          const oldCap = cap;
          cap <<= 1;
          mask = cap - 1;
          limit = (cap * 7) / 10;
          hashes = new Int32Array(cap);
          starts = new Int32Array(cap);
          lens = new Int32Array(cap);
          counts = new Int32Array(cap);
          for (let k = 0; k < oldCap; k++) {
            const oc = oldCounts[k];
            if (oc === 0) continue;
            const oh = oldHashes[k];
            let j = Math.imul(oh ^ (oh >>> 13), 2654435761) & mask;
            while (counts[j] !== 0) j = (j + 1) & mask;
            hashes[j] = oh;
            starts[j] = oldStarts[k];
            lens[j] = oldLens[k];
            counts[j] = oc;
          }
        }
        break;
      }
      if (hashes[idx] === h && lens[idx] === len) {
        if (len <= 6) {
          counts[idx] = cnt + 1;
          break;
        }
        const s = starts[idx];
        let j = 0;
        while (j < len && buf[s + j] === buf[start + j]) j++;
        if (j === len) {
          counts[idx] = cnt + 1;
          break;
        }
      }
      idx = (idx + 1) & mask;
    }
  }

  return finish(buf, starts, lens, counts, cap);
}

// Pick the top 10 by (count descending, word ascending) with a tiny
// insertion-sorted list, so distinct words are never fully sorted.
// Lexicographic comparison reads bytes straight from the buffer.
function finish(buf, starts, lens, counts, cap) {
  function compareWords(aStart, aLen, bStart, bLen) {
    const m = aLen < bLen ? aLen : bLen;
    for (let j = 0; j < m; j++) {
      const d = buf[aStart + j] - buf[bStart + j];
      if (d !== 0) return d;
    }
    return aLen - bLen;
  }

  // Each entry is [count, start, len], kept best-first.
  const top = [];
  for (let idx = 0; idx < cap; idx++) {
    const cnt = counts[idx];
    if (cnt === 0) continue;
    const start = starts[idx];
    const len = lens[idx];
    if (top.length === 10) {
      const last = top[9];
      if (cnt < last[0]) continue;
      if (cnt === last[0] &&
          compareWords(start, len, last[1], last[2]) >= 0) continue;
    }
    let pos = top.length;
    while (pos > 0) {
      const prev = top[pos - 1];
      if (prev[0] > cnt) break;
      if (prev[0] === cnt &&
          compareWords(prev[1], prev[2], start, len) < 0) break;
      pos--;
    }
    top.splice(pos, 0, [cnt, start, len]);
    if (top.length > 10) top.pop();
  }

  let out = "";
  for (let k = 0; k < top.length; k++) {
    const e = top[k];
    out += buf.toString("latin1", e[1], e[1] + e[2]) + " " + e[0] + "\n";
  }
  return out;
}

// Driver: process every /input/<id>.in into /output/<id>.out. The two
// directory names can be overridden by environment variables for local
// testing; the defaults are the judged paths. A missing or empty input
// directory is a clean, silent exit.
const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

let names;
try {
  names = fs.readdirSync(inDir);
} catch {
  process.exit(0);
}

let madeOutDir = false;
for (let k = 0; k < names.length; k++) {
  const name = names[k];
  if (!name.endsWith(".in")) continue;
  if (!madeOutDir) {
    fs.mkdirSync(outDir, { recursive: true });
    madeOutDir = true;
  }
  const buf = fs.readFileSync(inDir + "/" + name);
  fs.writeFileSync(outDir + "/" + name.slice(0, -3) + ".out", solve(buf));
}
