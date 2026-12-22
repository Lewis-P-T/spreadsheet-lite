// Self-check for the sheet model and formula engine. Run: node test.js
'use strict';
const assert = require('node:assert');
const { Sheet, colName, toRef, parseRef, parseValue, MAX_LENGTH } = require('./sheet.js');
const { parse, evaluate, formatNumber, CellError } = require('./formula.js');

// ---- Addressing & values ----
assert.deepStrictEqual([0, 25, 26, 51, 52, 701, 702].map(colName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
for (const [r, c] of [[0, 0], [49, 25], [9, 26], [99, 702]]) {
  assert.deepStrictEqual(parseRef(toRef(r, c)), { row: r, col: c });
}
assert.deepStrictEqual(parseRef(' b3 '), { row: 2, col: 1 });
for (const bad of ['', 'A', '3', 'A0', 'A-1', 'A1B', '1A']) assert.strictEqual(parseRef(bad), null);

assert.strictEqual(parseValue(' 42 '), 42);
assert.strictEqual(parseValue('-.5'), -0.5);
assert.strictEqual(parseValue('1e3'), 1000);
for (const text of ['', '  ', '1e999', '0x10', '12 apples', 'Infinity']) {
  assert.strictEqual(parseValue(text), text);
}

const sheet = new Sheet();
assert.deepStrictEqual(sheet.setRaw('a1', '10'), ['A1']);
assert.deepStrictEqual(sheet.setRaw('A1', '10'), []);
assert.strictEqual(sheet.getValue('A1'), 10);
sheet.setRaw('Z50', 'end');
assert.throws(() => sheet.setRaw('AA1', 'x'), RangeError);
assert.throws(() => sheet.setRaw('A51', 'x'), RangeError);
sheet.setRaw('B2', 'x'.repeat(MAX_LENGTH + 5));
assert.strictEqual(sheet.getRaw('B2').length, MAX_LENGTH);
sheet.setRaw('B2', '');
assert.strictEqual(sheet.cells.size, 2);

const copy = Sheet.fromJSON(JSON.parse(JSON.stringify(sheet)));
assert.deepStrictEqual([...copy.cells], [...sheet.cells]);
for (const bad of [null, 5, {}, { cells: null }, { cells: { A99: 'x', B1: 7, '?': 'x' } }]) {
  assert.strictEqual(Sheet.fromJSON(bad).cells.size, 0);
}

// ---- Formula engine ----
const calc = (text) => {
  try { return evaluate(parse(text), () => null); } catch (err) { return err.code; }
};
const cases = [
  ['1+2*3', 7], ['(1+2)*3', 9], ['2^3^2', 64], ['-2^2', 4], ['10-4-3', 3], ['12/4/3', 1],
  ['50%', 0.5], ['--3', 3], ['1+-2', -1], ['"a"&"b"&1', 'ab1'], ['"say ""hi"""', 'say "hi"'],
  ['1+2=3', true], ['"abc"="ABC"', true], ['2<"1"', true], ['TRUE>"z"', true], ['1<>1', false],
  ['3>=3', true], ['TRUE+1', 2], ['"5"*2', 10], ['" 4 "+1', 5], ['1&2+3', '15'],
  ['1/0', '#DIV/0!'], ['"x"+1', '#VALUE!'], ['FOO', '#NAME?'], ['SUM(1)', '#NAME?'], ['1+', '#ERROR!'],
  ['(1', '#ERROR!'], ['1)', '#ERROR!'], ['"open', '#ERROR!'], ['1 # 2', '#ERROR!'], ['', '#ERROR!'],
  ['10^400', '#NUM!'], ['1e999', '#NUM!'], ['A1+1', 1],
];
for (const [text, want] of cases) assert.strictEqual(calc(text), want, text);
assert.strictEqual(calc('('.repeat(150) + '1' + ')'.repeat(150)), '#ERROR!');
assert.strictEqual(calc('('.repeat(50) + '1' + ')'.repeat(50)), 1);
assert.strictEqual(formatNumber(0.1 + 0.2), '0.3');
assert.strictEqual(formatNumber(-0), '0');

// ---- Dependency graph & recalculation ----
const s = new Sheet();
s.setMany([['A1', '2'], ['A2', '=A1*10'], ['A3', '=A2+$A$1'], ['B1', '=a3&" units"']]);
assert.strictEqual(s.getValue('A2'), 20);
assert.strictEqual(s.getValue('A3'), 22);
assert.strictEqual(s.getValue('B1'), '22 units');
assert.deepStrictEqual(new Set(s.setRaw('A1', '5')), new Set(['A1', 'A2', 'A3', 'B1']));
assert.strictEqual(s.getValue('B1'), '55 units');
// Only affected cells recalculate: an unrelated edit touches just itself.
s.setRaw('C1', '=1+1');
assert.deepStrictEqual(s.setRaw('D1', '7'), ['D1']);

// Formulas entered before their inputs.
const t = new Sheet();
t.setMany([['C1', '=B1+1'], ['B1', '=A1+1'], ['A1', '1']]);
assert.strictEqual(t.getValue('C1'), 3);

// Blank refs read as 0 / "", errors propagate, refs off the sheet are #REF!.
const u = new Sheet();
u.setMany([['A1', '=Z9'], ['A2', '=1/0'], ['A3', '=A2+1'], ['A4', '=AA1'], ['A5', '=A99'], ['A6', '=Z9&"x"']]);
assert.strictEqual(u.getValue('A1'), 0);
assert.strictEqual(u.getValue('A3').code, '#DIV/0!');
assert.strictEqual(u.getValue('A4').code, '#REF!');
assert.strictEqual(u.getValue('A5').code, '#REF!');
assert.strictEqual(u.getValue('A6'), 'x');
u.setRaw('A2', '4');
assert.strictEqual(u.getValue('A3'), 5);

// Cycles: self, two-cell, three-cell plus a downstream cell; breaking one recovers.
const v = new Sheet();
v.setRaw('A1', '=A1+1');
assert.strictEqual(v.getValue('A1').code, '#CYCLE!');
v.setMany([['B1', '=B2'], ['B2', '=B1'], ['C1', '=C3+1'], ['C2', '=C1+1'], ['C3', '=C2+1'], ['D1', '=C2*2']]);
for (const ref of ['B1', 'B2', 'C1', 'C2', 'C3', 'D1']) assert.strictEqual(v.getValue(ref).code, '#CYCLE!', ref);
v.setRaw('C3', '10');
assert.strictEqual(v.getValue('C1'), 11);
assert.strictEqual(v.getValue('C2'), 12);
assert.strictEqual(v.getValue('D1'), 24);
v.setRaw('A1', '');
assert.strictEqual(v.formulas.has('A1'), false);
assert.strictEqual(v.dependents.has('A1'), false);

// Syntax errors are values, not crashes; "=" alone is plain text.
v.setRaw('E1', '=1+');
assert.ok(v.getValue('E1') instanceof CellError);
v.setRaw('E2', '=');
assert.strictEqual(v.getValue('E2'), '=');

// Reload from JSON gives the same values; a long chain recalculates fully.
const w = new Sheet();
const chain = [['A1', '1']];
for (let r = 2; r <= 50; r++) chain.push(['A' + r, '=A' + (r - 1) + '+1']);
w.setMany(chain);
const reloaded = Sheet.fromJSON(JSON.parse(JSON.stringify(w)));
assert.strictEqual(reloaded.getValue('A50'), 50);
assert.strictEqual(reloaded.setRaw('A1', '101').length, 50);
assert.strictEqual(reloaded.getValue('A50'), 150);

console.log('All checks passed');
