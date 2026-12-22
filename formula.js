// Formula engine: tokenizer, recursive-descent parser and evaluator.
// No DOM access, so it runs in the browser (window.Formula) and in Node.
//
// Precedence, loosest first (as in Excel):
//   comparison  = <> < > <= >=
//   concat      &
//   additive    + -
//   multiplic.  * /
//   power       ^            (left-associative: 2^3^2 = 64)
//   unary       + -          (binds tighter than ^: -2^2 = 4)
//   percent     postfix %
(function (root) {
  'use strict';

  const MAX_DEPTH = 100; // nesting limit, keeps deep brackets off the call stack

  const ERRORS = {
    '#ERROR!': 'The formula could not be read',
    '#DIV/0!': 'Division by zero',
    '#VALUE!': 'A value has the wrong type, e.g. text used in a sum',
    '#REF!': 'The formula refers to a cell outside the sheet',
    '#NAME?': 'Unknown name or function',
    '#NUM!': 'The result is too large to represent',
    '#CYCLE!': 'Circular reference: the formula depends on its own result',
  };

  class CellError {
    constructor(code, detail) {
      this.code = code;
      this.detail = detail || ERRORS[code] || code;
    }
    toString() { return this.code; }
  }

  // Thrown while parsing or evaluating; turned into a CellError value.
  class FormulaError extends Error {
    constructor(code, detail) {
      super(detail || ERRORS[code] || code);
      this.code = code;
    }
  }

  const fail = (code, detail) => { throw new FormulaError(code, detail); };

  // ---- Tokenizer ---------------------------------------------------------
  const NUMBER = /(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/iy;
  const WORD = /[$A-Za-z_][$A-Za-z0-9_.]*/y;
  const REF = /^\$?([A-Z]+)\$?([1-9]\d*)$/i;
  const OPERATORS = ['<=', '>=', '<>', '+', '-', '*', '/', '^', '&', '%', '=', '<', '>', '(', ')', ',', ':'];

  function tokenize(text) {
    const tokens = [];
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"') {
        let value = '';
        i++;
        for (;;) {
          if (i >= text.length) fail('#ERROR!', 'Unclosed text: missing "');
          if (text[i] === '"') {
            if (text[i + 1] === '"') { value += '"'; i += 2; continue; }
            i++;
            break;
          }
          value += text[i++];
        }
        tokens.push({ type: 'str', value });
        continue;
      }
      NUMBER.lastIndex = i;
      let m = NUMBER.exec(text);
      if (m) {
        tokens.push({ type: 'num', value: Number(m[0]) });
        i = NUMBER.lastIndex;
        continue;
      }
      WORD.lastIndex = i;
      m = WORD.exec(text);
      if (m) {
        const word = m[0];
        const ref = REF.exec(word);
        if (ref) tokens.push({ type: 'ref', value: (ref[1] + ref[2]).toUpperCase() });
        else tokens.push({ type: 'name', value: word.toUpperCase() });
        i = WORD.lastIndex;
        continue;
      }
      const op = OPERATORS.find((o) => text.startsWith(o, i));
      if (!op) fail('#ERROR!', 'Unexpected character: ' + ch);
      tokens.push({ type: 'op', value: op });
      i += op.length;
    }
    return tokens;
  }

  // ---- Parser -> AST -----------------------------------------------------
  // Nodes: {type:'num'|'str'|'bool', value} {type:'ref', ref}
  //        {type:'unary', op, arg} {type:'percent', arg} {type:'binary', op, left, right}
  function parse(text) {
    const tokens = tokenize(text);
    let pos = 0;
    let depth = 0;
    const peek = () => tokens[pos];
    const isOp = (...ops) => peek() && peek().type === 'op' && ops.includes(peek().value);

    function binaryLevel(ops, next) {
      return function () {
        let left = next();
        while (isOp(...ops)) {
          const op = tokens[pos++].value;
          left = { type: 'binary', op, left, right: next() };
        }
        return left;
      };
    }

    function primary() {
      const tok = tokens[pos++];
      if (!tok) fail('#ERROR!', 'The formula ends too early');
      switch (tok.type) {
        case 'num':
          if (!Number.isFinite(tok.value)) fail('#NUM!');
          return { type: 'num', value: tok.value };
        case 'str': return { type: 'str', value: tok.value };
        case 'ref': return { type: 'ref', ref: tok.value };
        case 'name':
          if (tok.value === 'TRUE' || tok.value === 'FALSE') return { type: 'bool', value: tok.value === 'TRUE' };
          return fail('#NAME?', 'Unknown name: ' + tok.value);
        default:
          if (tok.value === '(') {
            if (++depth > MAX_DEPTH) fail('#ERROR!', 'Too many nested brackets');
            const inner = comparison();
            if (!isOp(')')) fail('#ERROR!', 'Missing closing bracket');
            pos++;
            depth--;
            return inner;
          }
          return fail('#ERROR!', 'Unexpected "' + tok.value + '"');
      }
    }

    function percent() {
      let node = primary();
      while (isOp('%')) { pos++; node = { type: 'percent', arg: node }; }
      return node;
    }

    function unary() {
      const signs = [];
      while (isOp('+', '-')) signs.push(tokens[pos++].value);
      let node = percent();
      while (signs.length) node = { type: 'unary', op: signs.pop(), arg: node };
      return node;
    }

    const power = binaryLevel(['^'], unary);
    const multiplicative = binaryLevel(['*', '/'], power);
    const additive = binaryLevel(['+', '-'], multiplicative);
    const concat = binaryLevel(['&'], additive);
    const comparison = binaryLevel(['=', '<>', '<', '>', '<=', '>='], concat);

    if (!tokens.length) fail('#ERROR!', 'The formula is empty');
    const ast = comparison();
    if (pos < tokens.length) fail('#ERROR!', 'Unexpected "' + tokens[pos].value + '"');
    return ast;
  }

  // Every cell the AST reads (deduplicated, normalised "A1" form).
  function references(ast, out = new Set()) {
    if (!ast) return out;
    if (ast.type === 'ref') out.add(ast.ref);
    if (ast.arg) references(ast.arg, out);
    if (ast.left) { references(ast.left, out); references(ast.right, out); }
    return out;
  }

  // ---- Evaluation --------------------------------------------------------
  // Values: number | string | boolean | null (blank). Errors are thrown.
  function toNumber(v) {
    if (v === null || v === '') return 0;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const text = v.trim();
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) {
      const n = Number(text);
      if (Number.isFinite(n)) return n;
    }
    return fail('#VALUE!', 'Not a number: "' + v + '"');
  }

  function toText(v) {
    if (v === null) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') return formatNumber(v);
    return v;
  }

  function checked(n) {
    if (!Number.isFinite(n)) fail('#NUM!');
    return n;
  }

  // Excel ordering: numbers < text < booleans; text compares case-insensitively.
  function compare(a, b) {
    if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
    if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
    const rank = (v) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (typeof a === 'string') {
      a = a.toLowerCase();
      b = b.toLowerCase();
    }
    return a < b ? -1 : a > b ? 1 : 0;
  }

  // lookup(ref) returns the referenced cell's value, or a CellError.
  function evaluate(ast, lookup) {
    switch (ast.type) {
      case 'num': case 'str': case 'bool': return ast.value;
      case 'ref': {
        const v = lookup(ast.ref);
        if (v instanceof CellError) throw new FormulaError(v.code, v.detail);
        return v;
      }
      case 'percent': return toNumber(evaluate(ast.arg, lookup)) / 100;
      case 'unary': {
        const n = toNumber(evaluate(ast.arg, lookup));
        return ast.op === '-' ? -n : n;
      }
      default: break;
    }
    const a = evaluate(ast.left, lookup);
    const b = evaluate(ast.right, lookup);
    switch (ast.op) {
      case '+': return checked(toNumber(a) + toNumber(b));
      case '-': return checked(toNumber(a) - toNumber(b));
      case '*': return checked(toNumber(a) * toNumber(b));
      case '/': {
        const d = toNumber(b);
        if (d === 0) fail('#DIV/0!');
        return checked(toNumber(a) / d);
      }
      case '^': return checked(Math.pow(toNumber(a), toNumber(b)));
      case '&': return toText(a) + toText(b);
      case '=': return compare(a, b) === 0;
      case '<>': return compare(a, b) !== 0;
      case '<': return compare(a, b) < 0;
      case '>': return compare(a, b) > 0;
      case '<=': return compare(a, b) <= 0;
      case '>=': return compare(a, b) >= 0;
      default: return fail('#ERROR!');
    }
  }

  // Up to 12 significant digits, so 0.1+0.2 shows as 0.3.
  function formatNumber(n) {
    if (Object.is(n, -0)) return '0';
    return String(Number(n.toPrecision(12)));
  }

  function formatValue(v) {
    if (v instanceof CellError) return v.code;
    return toText(v);
  }

  const api = {
    ERRORS, CellError, FormulaError, tokenize, parse, references, evaluate, formatNumber, formatValue,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Formula = api;
})(typeof window !== 'undefined' ? window : globalThis);
