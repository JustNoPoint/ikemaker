'use strict';

const bareName = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const unsignedNumber = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const numericExpression = /^[+\-]?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:\s*[+*/%\-]\s*[+\-]?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)*$/i;
const quotedName = /^"(?:\\.|[^"\\])*"$/;
const closers = {'(':')','[':']','{':'}'};
const { completeRedirectToken } = require('./collision_query_reference_authority');

function mapCalls(source, { legacy = false } = {}) {
  const text = String(source || ''), calls = [], stack = [];
  const openings = new Map([...text.matchAll(/(?<![\w.$])map\s*\(/gi)].map(match => [match.index+match[0].length-1,match.index]));
  if (!openings.size) return calls;
  for (let at=0;at<text.length;at++) {
    const character=text[at];
    if (character==='"'||character==="'") {
      while (++at<text.length) {
        if (text[at]==='\\') at++;
        else if (text[at]===character) break;
      }
      continue;
    }
    if (character==='#'||(legacy&&character===';')) break;
    if (Object.hasOwn(closers,character)) {
      let start=openings.get(at);
      if (start!==undefined&&!legacy) {
        let before=start;
        while (before>0&&/\s/.test(text[before-1])) before--;
        if (/(?:^|[^\w.$])call$/i.test(text.slice(Math.max(0,before-5),before))) start=undefined;
      }
      let previous=at;
      while(previous>0&&/\s/.test(text[previous-1]))previous--;
      const called=character==='('&&/[\w.$]/.test(text[previous-1]||'');
      stack.push({at,character,close:closers[character],start,commas:[],comma:false,called,invalid:false});
    } else if (character===','&&stack.length) {
      const frame=stack.at(-1);frame.comma=true;if(frame.start!==undefined)frame.commas.push(at);
    }
    else if (character===')'||character===']'||character==='}') {
      const frame=stack.pop();
      if(!frame)continue;
      const interval=frame.comma&&!frame.called&&((frame.character==='['&&character===')')||(frame.character==='('&&character===']'));
      if(frame.invalid||(frame.close!==character&&!interval)){if(stack.length)stack.at(-1).invalid=true;continue;}
      if(frame.start===undefined)continue;
      const comma=frame.commas[0], keySource=text.slice(frame.at+1,comma??at), key=keySource.trim();
      const index=comma===undefined?'':text.slice(comma+1,at).trim();
      if (!key||(comma!==undefined&&!text.slice(frame.commas.at(-1)+1,at).trim())) continue;
      if (frame.commas.slice(1).some((end,position)=>!completeRedirectToken(text.slice(frame.commas[position]+1,end)))) continue;
      const quoted=quotedName.test(key), bare=bareName.test(key)||unsignedNumber.test(key);
      const invalidKey=!bare&&!quoted&&numericExpression.test(key);
      const literalName=bare?(key.endsWith('.')?null:key):quoted&&key.length>2&&!key.includes('\\')?key.slice(1,-1):null;
      const start=frame.at+1+keySource.indexOf(key);
      const slot=comma===undefined?0:/^[+-]?\d+$/.test(index)?Number(index):null;
      const mutation=/^\s*(:=|\+=)/.exec(text.slice(at+1))?.[1];
      calls.push({ callStart:frame.start, end:at+1, start, nameStart:start+(quoted?1:0), key, literalName, invalidKey,
        bare, quoted, indexed:comma!==undefined, indexSource:index, indexStart:comma===undefined?null:comma+1, slot:Number.isSafeInteger(slot)?slot:null,
        access:mutation==='+='?'add':mutation?'write':'read' });
    }
  }
  return calls.sort((a,b)=>a.callStart-b.callStart);
}

function mapCallerScopeStart(calls, offset) {
  return calls.findLast(site=>site.indexed&&site.indexStart<=offset&&offset<site.end)?.indexStart||0;
}

function isIndexedMapControllerParameter(controller, parameter) {
  return String(parameter).toLowerCase()==='index'&&/^(?:parent|root|team)?map(?:set|add)$/i.test(String(controller));
}

module.exports = { mapCalls, mapCallerScopeStart, isIndexedMapControllerParameter };
