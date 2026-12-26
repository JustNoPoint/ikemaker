'use strict';

function identity(stat) {
  const exact=value=>Number.isSafeInteger(value)||typeof value==='bigint';
  return exact(stat?.dev)&&exact(stat?.ino)&&String(stat.ino)!=='0'?String(stat.dev)+':'+String(stat.ino):null;
}

function stamp(stat) {
  return [stat.size,stat.mtimeNs??stat.mtimeMs,stat.ctimeNs??stat.ctimeMs].map(String).join(':');
}

function publishExclusive(io, temporary, target, bytes, installed) {
  const source=io.lstatSync(temporary,{bigint:true});
  try {
    io.linkSync(temporary,target);
    installed({identity:identity(source)});
    return;
  } catch(error) {
    if(!['ENOSYS','ENOTSUP','EOPNOTSUPP','EPERM','EXDEV'].includes(error.code))throw error;
  }
  const fd=io.openSync(target,'wx'),ownership={identity:null};
  installed(ownership);
  try {
    ownership.identity=identity(io.fstatSync(fd,{bigint:true}));
    io.writeFileSync(fd,bytes);
  } catch(error) {
    ownership.partial=stamp(io.fstatSync(fd,{bigint:true}));
    throw error;
  } finally {io.closeSync(fd);}
}

function ownsCurrent(io, target, proof, expectedHash, hash) {
  const observed=io.lstatSync(target,{bigint:true});
  if(!observed.isFile()||!proof?.identity||identity(observed)!==proof.identity)return false;
  return proof.partial?stamp(observed)===proof.partial:hash(io.readFileSync(target))===expectedHash;
}

module.exports={publishExclusive,ownsCurrent};
