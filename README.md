# Spreadsheet Lite

A small spreadsheet that runs in the browser. Plain HTML/CSS/JS, no dependencies, data saved in localStorage.

**Live:** https://lewis-p-t.github.io/spreadsheet-lite/

Run locally: clone and open `index.html`. This is a work in progress (functions such as `SUM` and ranges come next). See `PROGRESS.md` for the build plan.

## Using it
- Click a cell and type, or press `F2` / double-click to edit what is there. The bar above the grid edits the same cell.
- `Enter` / `Tab` save and move (hold `Shift` to go back), `Esc` cancels, `Delete` clears.
- Arrow keys, `Page Up` / `Page Down` and `Home` move around. Type a reference such as `C12` in the left box and press `Enter` to jump there.

## Formulas
Start a cell with `=`. Supported now: numbers, `"text"` (`""` for a quote), `TRUE`/`FALSE`, cell references (`A1`, `$B$2`), `+ - * / ^ %`, `&` to join text, and comparisons `= <> < > <= >=`. Precedence follows Excel, so `-2^2` is 4 and `2^3^2` is 64.

Editing a cell recalculates only the cells that depend on it, in dependency order. Problems show as error values; select the cell to see why in the status bar:
`#ERROR!` unreadable formula · `#DIV/0!` · `#VALUE!` wrong type · `#REF!` cell off the sheet · `#NAME?` unknown name · `#NUM!` too large · `#CYCLE!` circular reference.

## Files
`formula.js` tokenizer, parser and evaluator · `sheet.js` cell model and dependency graph · `script.js` UI · `test.js` self-check (`node test.js`).
