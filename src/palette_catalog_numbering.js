'use strict';
module.exports = { numberingLines };
function numberingLines(palettes) {
  if (!Array.isArray(palettes) || !palettes.length) return ['Catalog empty: no palette rows.'];
  var bad = [];
  for (var i = 0; i < palettes.length; i++) {
    var r = palettes[i];
    if (!r || !Number.isInteger(r.group) || r.group < 0 || r.group > 65535 ||
        !Number.isInteger(r.number) || r.number < 0 || r.number > 65535) bad.push(i+1);
  }
  if (bad.length) return ['Check catalog rows ' + bad.join(', ') + '.'];
  var s = palettes.slice().sort(function(a,b){return a.group-b.group||a.number-b.number;});
  var gOrder = [], gMap = {};
  for (var i = 0; i < s.length; i++) {
    var k = s[i].group;
    if (!gMap[k]) { gMap[k] = []; gOrder.push(k); }
    gMap[k].push(s[i]);
  }
  const u = values => [...new Set(values)];
  const f = (start,end) => start===end ? String(start) : start+'-'+end;
  function rng(numbers) {
    const ranges=[];
    let start=numbers[0],end=start;
    for(const number of numbers.slice(1)){
      if(number!==end+1){ ranges.push(f(start,end));start=number; }
      end=number;
    }
    ranges.push(f(start,end));
    return ranges.join(', ');
  }
  function gap(numbers) {
    const gaps=[];
    for(let i=1;i<numbers.length;i++){
      const first=numbers[i-1]+1,last=numbers[i]-1;
      if(first<=last)gaps.push(f(first,last));
    }
    return gaps.join(', ');
  }
  var lines = ['Catalog numbering report (' + s.length + ' rows)'];
  for (var gi = 0; gi < gOrder.length; gi++) {
    var g = gOrder[gi], rows = gMap[g], nums = u(rows.map(function(r){return r.number;}));
    lines.push('', 'Group ' + g + ':');
    var arch = rows.filter(function(r){return r.physicalIndex != null;});
    var stg = rows.filter(function(r){return r.physicalIndex == null;});
    if (arch.length) lines.push('  Archive IDs: ' + rng(u(arch.map(function(r){return r.number;}))));
    if (stg.length) lines.push('  Staged IDs: ' + rng(u(stg.map(function(r){return r.number;}))));
    lines.push('  Gaps: ' + (gap(nums) || 'none'));
    var dMap = {};
    for (var i = 0; i < rows.length; i++) { var n = rows[i].number; if (!dMap[n]) dMap[n] = []; dMap[n].push(rows[i]); }
    var dup = [];
    for (var n in dMap) {
      if (dMap[n].length > 1) dup.push('ID ' + n + ' [' + dMap[n].map(function(r){return r.physicalIndex != null ? 'archive row ' + (r.physicalIndex+1) : 'staged';}).join(', ') + ']');
    }
    lines.push('  Duplicate ID conflicts: ' + (dup.length ? dup.join('; ') : 'none'));
  }
  lines.push('', 'Gaps are between listed IDs. Review the destination before assigning an ID.');
  return lines;
}
