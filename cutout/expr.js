'use strict';
/*
 * Cutout number-field math (Sketch-style): what a typed "60/2" or "*2" or "50%" comes to.
 * No document, no UI: app.js's numField wires it to the text fields. tests/page/snap-tests.js
 * calls it directly.
 *
 * "60/2" → 30 · "(100+20)*2" → 240 · a leading operator is relative to the current value:
 * "*2", "/2", "+10" · "50%" → 50% of the current value · "×" or "x" multiplies, "÷" divides,
 * a comma is a decimal point. Anything else gives NaN (the field then keeps its value).
 * A tiny parser (numbers, + − * /, parentheses), never eval(): the page's content security
 * policy forbids it, and typed text must never run as code.
 */
(function () {
  /** The value of what was typed (str), given the field's current value (cur); NaN if it isn't math. */
  function evalExpr(str, cur) {
    let s = String(str).trim().replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/,/g, '.');
    if (!s) return NaN;
    if (/^[*/+]/.test(s)) s = `(${cur})${s}`;
    s = s.replace(/(\d*\.?\d+)\s*%/g, (_, n) => `(${cur}*${n}/100)`);
    if (!/^[\d+\-*/().\s]+$/.test(s)) return NaN;
    let i = 0;
    const peek = () => { while (s[i] === ' ') i++; return s[i]; };
    const num = () => {
      peek();
      const m = /^\d*\.?\d+/.exec(s.slice(i));
      if (!m) throw new Error('number expected');
      i += m[0].length;
      return parseFloat(m[0]);
    };
    const factor = () => {
      const c = peek();
      if (c === '-') { i++; return -factor(); }
      if (c === '+') { i++; return factor(); }
      if (c === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error(') expected'); i++; return v; }
      return num();
    };
    const term = () => {
      let v = factor();
      for (;;) {
        const c = peek();
        if (c === '*') { i++; v *= factor(); } else if (c === '/') { i++; v /= factor(); } else return v;
      }
    };
    const expr = () => {
      let v = term();
      for (;;) {
        const c = peek();
        if (c === '+') { i++; v += term(); } else if (c === '-') { i++; v -= term(); } else return v;
      }
    };
    try {
      const v = expr();
      return peek() === undefined && Number.isFinite(v) ? v : NaN;
    } catch (_) {
      return NaN;
    }
  }

  window.CutoutExpr = Object.freeze({ evalExpr });
})();
