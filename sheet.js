// Sheet model: cell addressing, storage, formulas and recalculation.
// No DOM access, so it runs in the browser (window.SheetModel) and in Node.
//
// Recalculation: every formula cell records the cells it reads (precedents);
// the sheet keeps the reverse edges (dependents). After an edit only the
// edited cells and everything downstream of them are recomputed, in
// topological order (Kahn's algorithm). Cells left over when the queue
// empties are on, or fed by, a cycle and get #CYCLE!.
(function (root) {
  'use strict';

  const F = typeof module !== 'undefined' && module.exports ? require('./formula.js') : root.Formula;
  const { CellError, FormulaError, parse, references, evaluate } = F;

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

  const isFormula = (raw) => raw.length > 1 && raw[0] === '=';

  class Sheet {
    constructor(rows = ROWS, cols = COLS) {
      this.rows = rows;
      this.cols = cols;
      this.cells = new Map();      // "A1" -> raw text; blank cells are absent
      this.values = new Map();     // "A1" -> computed value (formula cells only)
      this.formulas = new Map();   // "A1" -> { ast, error, refs:Set }
      this.dependents = new Map(); // "A1" -> Set of formula cells reading A1
    }

    inBounds(row, col) {
      return row >= 0 && col >= 0 && row < this.rows && col < this.cols;
    }

    key(ref) {
      const pos = parseRef(ref);
      if (!pos || !this.inBounds(pos.row, pos.col)) {
        throw new RangeError('Cell outside the sheet: ' + ref);
      }
      return toRef(pos.row, pos.col);
    }

    getRaw(ref) {
      return this.cells.get(ref) || '';
    }

    // Value as formulas see it: blank -> null, outside the sheet -> #REF!.
    lookup(ref) {
      const pos = parseRef(ref);
      if (!pos || !this.inBounds(pos.row, pos.col)) {
        return new CellError('#REF!', ref + ' is outside the sheet');
      }
      if (this.formulas.has(ref)) return this.values.get(ref);
      const raw = this.getRaw(ref);
      return raw === '' ? null : parseValue(raw);
    }

    // Display value: number, string, boolean or CellError ('' when blank).
    getValue(ref) {
      const v = this.lookup(ref);
      return v === null ? '' : v;
    }

    // Returns the refs whose value may have changed (empty when nothing did).
    setRaw(ref, raw) {
      return this.setMany([[ref, raw]]);
    }

    // Sets several cells, then recalculates once.
    setMany(entries) {
      const changed = [];
      for (const [ref, raw] of entries) {
        const key = this.key(ref);
        const text = String(raw).slice(0, MAX_LENGTH);
        if (text === this.getRaw(key)) continue;
        this.unlink(key);
        if (text === '') this.cells.delete(key);
        else this.cells.set(key, text);
        if (isFormula(text)) this.link(key, text);
        changed.push(key);
      }
      return changed.length ? this.recalc(changed) : [];
    }

    unlink(key) {
      const f = this.formulas.get(key);
      if (!f) return;
      for (const ref of f.refs) {
        const set = this.dependents.get(ref);
        set.delete(key);
        if (!set.size) this.dependents.delete(ref);
      }
      this.formulas.delete(key);
      this.values.delete(key);
    }

    link(key, text) {
      const f = { ast: null, error: null, refs: new Set() };
      try {
        f.ast = parse(text.slice(1));
        f.refs = references(f.ast);
      } catch (err) {
        if (!(err instanceof FormulaError)) throw err;
        f.error = new CellError(err.code, err.message);
      }
      for (const ref of f.refs) {
        if (!this.dependents.has(ref)) this.dependents.set(ref, new Set());
        this.dependents.get(ref).add(key);
      }
      this.formulas.set(key, f);
    }

    // Recompute the changed cells and everything downstream of them.
    recalc(changed) {
      const dirty = new Set();
      const stack = [...changed];
      while (stack.length) {
        const ref = stack.pop();
        if (dirty.has(ref)) continue;
        dirty.add(ref);
        for (const dep of this.dependents.get(ref) || []) stack.push(dep);
      }

      // In-degree counts only edges from dirty formula cells; a cell that
      // reads itself can never reach zero.
      const indegree = new Map();
      for (const ref of dirty) {
        const f = this.formulas.get(ref);
        if (!f) continue;
        let n = 0;
        for (const p of f.refs) {
          if (p === ref) n = Infinity;
          else if (dirty.has(p) && this.formulas.has(p)) n++;
        }
        indegree.set(ref, n);
      }

      const queue = [];
      for (const [ref, n] of indegree) if (n === 0) queue.push(ref);
      for (let i = 0; i < queue.length; i++) {
        const ref = queue[i];
        indegree.delete(ref);
        this.compute(ref);
        for (const dep of this.dependents.get(ref) || []) {
          if (!indegree.has(dep)) continue;
          const n = indegree.get(dep) - 1;
          indegree.set(dep, n);
          if (n === 0) queue.push(dep);
        }
      }
      for (const ref of indegree.keys()) {
        this.values.set(ref, new CellError('#CYCLE!', ref + ' is part of, or depends on, a circular reference'));
      }
      return [...dirty];
    }

    compute(ref) {
      const f = this.formulas.get(ref);
      if (f.error) {
        this.values.set(ref, f.error);
        return;
      }
      let value;
      try {
        value = evaluate(f.ast, (r) => this.lookup(r));
      } catch (err) {
        if (!(err instanceof FormulaError)) throw err;
        value = new CellError(err.code, err.message);
      }
      this.values.set(ref, value === null ? 0 : value); // =A1 on a blank cell shows 0
    }

    toJSON() {
      return { version: 1, cells: Object.fromEntries(this.cells) };
    }

    // Tolerant load: skips anything malformed instead of losing the sheet.
    static fromJSON(data) {
      const sheet = new Sheet();
      const cells = data && typeof data === 'object' ? data.cells : null;
      if (!cells || typeof cells !== 'object') return sheet;
      const entries = [];
      for (const [ref, raw] of Object.entries(cells)) {
        const pos = parseRef(ref);
        if (typeof raw === 'string' && pos && sheet.inBounds(pos.row, pos.col)) entries.push([ref, raw]);
      }
      sheet.setMany(entries);
      return sheet;
    }
  }

  const api = { COLS, ROWS, MAX_LENGTH, Sheet, colName, toRef, parseRef, parseValue, CellError };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SheetModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
