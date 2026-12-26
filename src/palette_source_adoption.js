"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const MAX_BYTES = 32 * 1024 * 1024;
const HEX64 = /^[0-9a-f]{64}$/;
const WIN = process.platform === "win32";

const canon = (p) => {
  const r = path.resolve(p);
  return WIN ? r.toLowerCase() : r;
};
const isHex = (h) => typeof h === "string" && HEX64.test(h.toLowerCase());

// lstat never follows symlinks; isFile() excludes symlinks, dirs and devices.
async function readChecked(file, expectedHash) {
  const st = await fs.lstat(file);
  if (!st.isFile()) throw new Error(`not a regular file: ${file}`);
  if (st.size > MAX_BYTES) throw new Error(`over 32 MiB: ${file}`);
  const buf = await fs.readFile(file);
  if (
    buf.length > MAX_BYTES ||
    createHash("sha256").update(buf).digest("hex") !== expectedHash
  )
    throw new Error(`bytes changed: ${file}`);
}

function createAdoption() {
  // Only results registered in this session are ever eligible for deletion.
  const entries = [];
  const seen = new Set();
  let released = false;
  let finalPromise = null;

  // Synchronous, trusted-host call right after one scratch commit.
  function register(result, checkScratch) {
    if (released) throw new Error("adoption already finalized");
    if (typeof checkScratch !== "function")
      throw new TypeError("checkScratch must be a function");
    const paths = result && result.paths;
    const receipt = result && result.receipt;
    if (!Array.isArray(paths) || !receipt || !Array.isArray(receipt.selected))
      throw new TypeError("bad commit result");
    const { source, sourceHash, selected } = receipt;
    if (
      typeof source !== "string" ||
      !path.isAbsolute(source) ||
      ![".psd", ".gif"].includes(path.extname(source).toLowerCase()) ||
      !isHex(sourceHash)
    )
      throw new TypeError("source must be an absolute PSD/GIF with a SHA256");
    if (selected.length === 0 || selected.length !== paths.length)
      throw new TypeError("paths/selected mismatch");

    // Clone into fresh objects; never retain host references.
    const files = selected.map((s) => {
      if (
        !s ||
        typeof s.filename !== "string" ||
        !path.isAbsolute(s.filename) ||
        path.extname(s.filename).toLowerCase() !== ".png" ||
        !isHex(s.byteHash)
      )
        throw new TypeError("selected entries must be absolute PNGs with SHA256");
      return { file: s.filename, key: canon(s.filename), hash: s.byteHash.toLowerCase() };
    });

    const scratchDir = path.dirname(files[0].file);
    const scratch = canon(scratchDir);
    const keys = new Set();
    for (const f of files) {
      if (canon(path.dirname(f.file)) !== scratch)
        throw new TypeError("selected PNGs must share one scratch parent");
      if (keys.has(f.key) || seen.has(f.key))
        throw new TypeError("duplicate PNG path");
      keys.add(f.key);
    }
    const a = paths
      .map((p) => {
        if (typeof p !== "string") throw new TypeError("bad path");
        return canon(p);
      })
      .sort();
    const b = files.map((f) => f.key).sort();
    if (a.some((v, i) => v !== b[i]))
      throw new TypeError("paths do not exactly match selected");
    const srcKey = canon(source);
    if (srcKey === scratch || srcKey.startsWith(scratch + path.sep))
      throw new TypeError("source must live outside the scratch folder");

    for (const k of keys) seen.add(k);
    entries.push({
      scratchDir,
      checkScratch,
      source,
      sourceHash: sourceHash.toLowerCase(),
      files,
    });
  }

  // Recheck everything just before adoption; first failure rejects.
  async function verify() {
    if (released) throw new Error("adoption already finalized");
    for (const e of entries) {
      await e.checkScratch();
      await readChecked(e.source, e.sourceHash);
      for (const f of e.files) await readChecked(f.file, f.hash);
    }
  }

  async function finalize(adopted) {
    const warnings = [];
    for (const e of entries) {
      try {
        await e.checkScratch();
      } catch {
        warnings.push(`scratch identity lost: ${e.scratchDir}`);
        continue;
      }
      for (const f of e.files) {
        if (adopted.has(f.key)) continue; // adopted work is never touched
        try {
          await readChecked(f.file, f.hash);
        } catch (err) {
          // Changed or missing files are never deleted.
          if (err.code !== "ENOENT") warnings.push(`skipped changed file: ${f.file}`);
          continue;
        }
        try {
          await fs.unlink(f.file);
        } catch (err) {
          warnings.push(`unlink failed (${err.code || err.message}): ${f.file}`);
        }
      }
      try {
        await e.checkScratch();
      } catch {
        warnings.push(`scratch identity lost before rmdir: ${e.scratchDir}`);
        continue;
      }
      try {
        // Non-recursive: refuses any directory still holding unknown files.
        await fs.rmdir(e.scratchDir);
      } catch (err) {
        if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes(err.code))
          warnings.push(`rmdir failed (${err.code || err.message}): ${e.scratchDir}`);
      }
    }
    return warnings;
  }

  // One-time, idempotent finalizer; repeat calls return the first result.
  async function releaseExcept(adoptedPaths = []) {
    if (!Array.isArray(adoptedPaths) || adoptedPaths.some((p) => typeof p !== "string"))
      throw new TypeError("adoptedPaths must be an array of path strings");
    if (!finalPromise) {
      released = true;
      finalPromise = finalize(new Set(adoptedPaths.map(canon)));
    }
    return [...(await finalPromise)];
  }

  return { register, verify, releaseExcept };
}

module.exports = { createAdoption };

