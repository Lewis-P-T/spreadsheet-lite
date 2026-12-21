# Spreadsheet Lite

A small spreadsheet that runs in the browser. Plain HTML/CSS/JS, no dependencies, data saved in localStorage.

**Live:** https://lewis-p-t.github.io/spreadsheet-lite/

Run locally: clone and open `index.html`. This is a work in progress: formulas are the next step, so text starting with `=` is shown as typed for now. See `PROGRESS.md` for the build plan.

## Using it
- Click a cell and type, or press `F2` / double-click to edit what is there. The bar above the grid edits the same cell.
- `Enter` / `Tab` save and move (hold `Shift` to go back), `Esc` cancels, `Delete` clears.
- Arrow keys, `Page Up` / `Page Down` and `Home` move around. Type a reference such as `C12` in the left box and press `Enter` to jump there.

## Files
`sheet.js` cell model · `script.js` UI · `test.js` self-check (`node test.js`).
