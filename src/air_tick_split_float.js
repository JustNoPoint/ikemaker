'use strict';

// Binary64 tables verified in the pinned stable and nightly AMD64 Atof paths.
// Parsing each constant as a decimal avoids substituting JS exponentiation for Go's table division.
const powers = Array.from({ length: 32 }, (_, exponent) => Number('1e' + exponent));
const negativePowers = Array.from({ length: 11 }, (_, index) => Number('1e-' + index * 32));
const plainDecimal = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;
const float32 = Math.fround;

function readSplitFloat(token, fallback, label) {
  if (!token) return fallback;
  if (token.length > 256 || !plainDecimal.test(token)) {
    throw new Error('The affected ' + label + ' needs a supported plain-decimal endpoint for exact interpolation review. Review it in AIR Source.');
  }
  const unsigned = token.replace(/^[+-]/, '');
  let value = 0, fractionDigits = 0, decimal = false;
  for (const digit of unsigned) {
    if (digit === '.') { decimal = true; continue; }
    value = value * 10 + (digit.charCodeAt(0) - 48);
    if (decimal) fractionDigits++;
  }
  if (decimal) value *= negativePowers[Math.floor(fractionDigits / 32)] / powers[fractionDigits % 32];
  const result = float32(token.startsWith('-') ? -value : value);
  if (!Number.isFinite(result)) throw new Error('The affected ' + label + ' exceeds the native float32 range.');
  return result;
}

function interpolateSplitFloat(from, to, progress) {
  // The stock function keeps the loaded endpoint and skips arithmetic at tick zero.
  return progress === 0 ? from : float32(from + float32(float32(to - from) * progress));
}

module.exports = { readSplitFloat, interpolateSplitFloat };
