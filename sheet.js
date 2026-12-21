// Sheet model: cell addressing, storage and serialisation. No DOM access,
// so it runs in the browser (window.SheetModel) and in Node (require).
(function (root) {
  'use strict';

  const COLS = 26;
  const ROWS = 50;
  const MAX_LENGTH = 1000;

  // 0 -> A, 25 -> Z, 26 -> AA
  function colName(index) {
    let name = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    }
    return name;
  }

  function toRef(row, col) {
    return colName(col) + (row + 1);
  }

  // "b3" -> { row: 2, col: 1 }; null when malformed.
  function parseRef(ref) {
    const match = /^([A-Z]+)([1-9]\d*)$/.exec(String(ref).trim().toUpperCase());
    if (!match) return null;
    let col = 0;
    for (const ch of match[1]) col = col * 26 + ch.charCodeAt(0) - 64;
    return { row: Number(match[2]) - 1, col: col - 1 };
  }

  // Typed text -> value: a finite number where it looks like one, else text.
  function parseValue(raw) {
    const text = raw.trim();
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) {
      const number = Number(text);
      if (Number.isFinite(number)) return number;
    }
    return raw;
  }

  class Sheet {
    constructor(rows = ROWS, cols = COLS) {
      this.rows = rows;
      this.cols = cols;
      this.cells = new Map(); // "A1" -> raw text; blank cells are absent
    }

    inBounds(row, col) {
      return row >= 0 && col >= 0 && row < this.rows && col < this.cols;
    }

    getRaw(ref) {
      return this.cells.get(ref) || '';
    }

    // Returns true when the cell actually changed.
    setRaw(ref, raw) {
      const pos = parseRef(ref);
      if (!pos || !this.inBounds(pos.row, pos.col)) {
        throw new RangeError('Cell outside the sheet: ' + ref);
      }
      const key = toRef(pos.row, pos.col);
      const text = String(raw).slice(0, MAX_LENGTH);
      if (text === this.getRaw(key)) return false;
      if (text === '') this.cells.delete(key);
      else this.cells.set(key, text);
      return true;
    }

    getValue(ref) {
      return parseValue(this.getRaw(ref));
    }

    toJSON() {
      return { version: 1, cells: Object.fromEntries(this.cells) };
    }

    // Tolerant load: skips anything malformed instead of losing the sheet.
    static fromJSON(data) {
      const sheet = new Sheet();
      const cells = data && typeof data === 'object' ? data.cells : null;
      if (!cells || typeof cells !== 'object') return sheet;
      for (const [ref, raw] of Object.entries(cells)) {
        const pos = parseRef(ref);
        if (typeof raw === 'string' && pos && sheet.inBounds(pos.row, pos.col)) {
          sheet.setRaw(ref, raw);
        }
      }
      return sheet;
    }
  }

  const api = { COLS, ROWS, MAX_LENGTH, Sheet, colName, toRef, parseRef, parseValue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SheetModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
