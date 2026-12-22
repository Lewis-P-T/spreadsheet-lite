(function () {
  'use strict';

  const { Sheet, colName, toRef, parseRef, MAX_LENGTH, CellError } = window.SheetModel;
  const { formatValue } = window.Formula;
  const STORAGE_KEY = 'spreadsheet-lite';

  const table = document.getElementById('grid');
  const formula = document.getElementById('formula');
  const nameBox = document.getElementById('name-box');
  const status = document.getElementById('status');

  const sheet = load();
  const cellEls = new Map();
  let active = { row: 0, col: 0 };
  let editor = null; // in-cell <input> while editing
  let showingError = false; // status bar currently explains an error cell

  function load() {
    try {
      return Sheet.fromJSON(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    } catch {
      return new Sheet();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sheet));
      status.textContent = 'Saved';
    } catch {
      status.textContent = 'Could not save: browser storage is full or blocked';
    }
  }

  const activeRef = () => toRef(active.row, active.col);

  function buildGrid() {
    const head = table.createTHead().insertRow();
    head.appendChild(document.createElement('th'));
    for (let c = 0; c < sheet.cols; c++) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = colName(c);
      head.appendChild(th);
    }
    const body = table.createTBody();
    for (let r = 0; r < sheet.rows; r++) {
      const tr = body.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = r + 1;
      tr.appendChild(th);
      for (let c = 0; c < sheet.cols; c++) {
        const td = tr.insertCell();
        const ref = toRef(r, c);
        td.dataset.ref = ref;
        td.tabIndex = -1;
        cellEls.set(ref, td);
        renderCell(ref);
      }
    }
  }

  function renderCell(ref) {
    const td = cellEls.get(ref);
    const value = sheet.getValue(ref);
    const isError = value instanceof CellError;
    td.textContent = formatValue(value);
    td.classList.toggle('number', typeof value === 'number');
    td.classList.toggle('bool', typeof value === 'boolean');
    td.classList.toggle('error', isError);
    td.title = isError ? value.code + ': ' + value.detail : '';
  }

  function explainActive() {
    const value = sheet.getValue(activeRef());
    if (value instanceof CellError) {
      status.textContent = activeRef() + ' ' + value.code + ': ' + value.detail;
      showingError = true;
    } else if (showingError) {
      status.textContent = '';
      showingError = false;
    }
  }

  function select(row, col, focus = true) {
    cellEls.get(activeRef()).classList.remove('active');
    cellEls.get(activeRef()).tabIndex = -1;
    active = {
      row: Math.max(0, Math.min(sheet.rows - 1, row)),
      col: Math.max(0, Math.min(sheet.cols - 1, col)),
    };
    const td = cellEls.get(activeRef());
    td.classList.add('active');
    td.tabIndex = 0;
    nameBox.value = activeRef();
    formula.value = sheet.getRaw(activeRef());
    explainActive();
    if (focus) {
      td.focus({ preventScroll: true });
      td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function commit(ref, raw) {
    const changed = sheet.setRaw(ref, raw);
    if (changed.length) save();
    renderCell(ref);
    for (const r of changed) if (cellEls.has(r)) renderCell(r);
    if (ref === activeRef()) {
      formula.value = sheet.getRaw(ref);
      explainActive();
    }
  }

  function startEdit(initial) {
    if (editor) return;
    const ref = activeRef();
    const td = cellEls.get(ref);
    const input = document.createElement('input');
    input.className = 'editor';
    input.maxLength = MAX_LENGTH;
    input.setAttribute('aria-label', 'Edit ' + ref);
    input.value = initial === undefined ? sheet.getRaw(ref) : initial;
    editor = { input, ref };
    td.replaceChildren(input);
    formula.value = input.value;
    input.addEventListener('input', () => { formula.value = input.value; });
    input.addEventListener('blur', () => finishEdit(true));
    input.focus();
  }

  function finishEdit(keep) {
    if (!editor) return;
    const { input, ref } = editor;
    editor = null; // cleared first: removing the input fires blur again
    commit(ref, keep ? input.value : sheet.getRaw(ref));
  }

  const MOVES = {
    ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    PageUp: [-10, 0], PageDown: [10, 0],
  };

  function move(rows, cols) {
    select(active.row + rows, active.col + cols);
  }

  table.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const { key } = event;
    if (key === 'Enter' || key === 'Tab') {
      const step = event.shiftKey ? -1 : 1;
      event.preventDefault();
      finishEdit(true);
      if (key === 'Enter') move(step, 0);
      else move(0, step);
      return;
    }
    if (editor) {
      if (key === 'Escape') {
        event.preventDefault();
        finishEdit(false);
        move(0, 0);
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (MOVES[key]) {
      event.preventDefault();
      move(...MOVES[key]);
    } else if (key === 'Home') {
      event.preventDefault();
      select(active.row, 0);
    } else if (key === 'F2') {
      event.preventDefault();
      startEdit();
    } else if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      commit(activeRef(), '');
    } else if (key.length === 1) {
      event.preventDefault();
      startEdit(key);
    }
  });

  table.addEventListener('mousedown', (event) => {
    const td = event.target.closest('td');
    if (!td || event.target === (editor && editor.input)) return;
    event.preventDefault();
    finishEdit(true);
    // select() overwrites the formula bar, so keep any unsaved typing first.
    if (document.activeElement === formula) commit(activeRef(), formula.value);
    const { row, col } = parseRef(td.dataset.ref);
    select(row, col);
  });

  table.addEventListener('dblclick', (event) => {
    if (event.target.closest('td')) startEdit();
  });

  formula.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      commit(activeRef(), formula.value);
      move(1, 0);
    } else if (event.key === 'Escape') {
      formula.value = sheet.getRaw(activeRef());
      move(0, 0);
    }
  });
  formula.addEventListener('change', () => commit(activeRef(), formula.value));

  nameBox.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const pos = parseRef(nameBox.value);
    if (pos && sheet.inBounds(pos.row, pos.col)) {
      select(pos.row, pos.col);
    } else {
      status.textContent = 'No such cell: ' + nameBox.value;
      nameBox.value = activeRef();
    }
  });
  nameBox.addEventListener('blur', () => { nameBox.value = activeRef(); });

  document.getElementById('clear').addEventListener('click', () => {
    if (!sheet.cells.size || !confirm('Clear every cell in this sheet?')) return;
    const refs = [...sheet.cells.keys()];
    sheet.setMany(refs.map((ref) => [ref, '']));
    refs.forEach(renderCell);
    save();
    select(0, 0);
  });

  formula.maxLength = MAX_LENGTH;
  buildGrid();
  select(0, 0);
})();
