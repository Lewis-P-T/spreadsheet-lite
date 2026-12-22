# Spreadsheet Lite — Build Progress

- [x] 1. Skeleton: 26x50 grid, cell selection, in-cell + formula-bar editing, keyboard navigation, localStorage persistence
- [x] 2. Formula engine: tokenizer + recursive-descent parser for numbers, strings, operators, cell refs and comparison
- [x] 3. Dependency graph: topological recalculation of only affected cells, circular-reference detection, error values
- [ ] 4. Ranges and functions: SUM, AVERAGE, MIN, MAX, COUNT, IF, ROUND, CONCAT, plus autocomplete in the formula bar
- [ ] 5. Range selection (mouse + shift), copy/cut/paste with relative/absolute refs, fill down/right
- [ ] 6. Undo/redo history, insert/delete rows and columns with formula rewriting
- [ ] 7. Multiple sheets: tabs, add/rename/delete, cross-sheet references
- [ ] 8. Formatting: bold, alignment, number/currency/percent formats, resizable columns
- [ ] 9. CSV import/export and JSON workbook backup, with validation
- [ ] 10. Polish: dark/light theme, status bar (sum/average/count), sample workbook, shortcut help, README
