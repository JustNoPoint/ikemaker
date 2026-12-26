'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function createIntakeReview() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palette-intake-'));
  const owned = new Map();
  const original = fs.lstatSync(dir);
  function checkDirectory(){
    const now=fs.lstatSync(dir);
    if(!now.isDirectory()||now.dev!==original.dev||now.ino!==original.ino)throw Error('Palette intake directory changed.');
  }

  function stage(target, bytes) {
    checkDirectory();
    const abs = path.resolve(target);
    const buf = Buffer.from(bytes);
    const digest = sha256(buf);
    const ext = path.extname(abs).toLowerCase();
    if (ext !== '.act' && ext !== '.png') throw new Error('unsupported intake type ' + ext);
    const tmp = path.join(dir, crypto.randomUUID() + ext);
    fs.writeFileSync(tmp, buf, { flag: 'wx' });
    owned.set(tmp, {digest,final:abs,stat:fs.lstatSync(tmp)});
    return tmp;
  }

  function commit(preflight, publish) {
    checkDirectory();
    const seen=new Set();
    const ready=preflight.assigned.map(a=>{
      const record=owned.get(a.source);
      if(!record||record.digest!==String(a.sourceSHA256).toLowerCase()||seen.has(record.final))
        throw Error('Unverified palette intake source.');
      seen.add(record.final);
      if(fs.lstatSync(record.final,{throwIfNoEntry:false}))throw Error('Palette intake destination already exists.');
      const st=fs.lstatSync(a.source);
      if(!st.isFile()||st.dev!==record.stat.dev||st.ino!==record.stat.ino)throw Error('Palette intake file replaced.');
      const bytes=fs.readFileSync(a.source);
      if(sha256(bytes)!==record.digest)throw Error('Palette intake changed before staging.');
      return {bytes,entry:{...a,source:record.final}};
    });
    for(const {bytes,entry} of ready)publish(entry.source,bytes);
    return {...preflight,assigned:ready.map(r=>r.entry)};
  }

  function cleanup(){
    checkDirectory();
    for(const [filename,{stat}] of owned){
      const now=fs.lstatSync(filename,{throwIfNoEntry:false});
      if(now?.isFile()&&now.dev===stat.dev&&now.ino===stat.ino)fs.unlinkSync(filename);
    }
    fs.rmdirSync(dir);
  }

  return { directory: dir, stage, commit, cleanup };
}

module.exports = { createIntakeReview };
