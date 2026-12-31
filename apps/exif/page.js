/* /apps/exif/ — the metadata inspector.
   A simulation of the app's editor (1.2.0) on a sample photo. Like the app
   it stages removals and edits, lists them before saving, and afterwards
   says what changed and what is still in the file. Wording and rules follow
   the app's app_en.arb and metadata_edit.dart. Dependency-free; no timers
   run unless a visitor acts. */
(function () {
  'use strict';

  var root = document.getElementById('ix');
  if (!root) return;

  var $ = function (id) { return document.getElementById(id); };
  var all = function (sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); };
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  var KINDS = ['location', 'device', 'dates', 'text'];
  var NAMES = { location: 'Location', device: 'Camera and device', dates: 'Date and time', text: 'Text and author' };
  var EXACT = '35.1532°\u00a0N, 129.1187°\u00a0E';
  var ROUGH = '35.2000°\u00a0N, 129.1000°\u00a0E';
  var DEVICE = 'Google Pixel 8';

  var ui = {
    reveals: $('ix-reveals'), clean: $('ix-clean'), save: $('ix-save'), reset: $('ix-reset'),
    dialog: $('ix-dialog'), dialogTitle: $('ix-dialog-title'), dialogBody: $('ix-dialog-body'),
    cancel: $('ix-cancel'), confirm: $('ix-confirm'),
    receipt: $('ix-receipt'), status: $('ix-status'),
    count: $('ix-count'), countWord: $('ix-count-word'),
    chips: $('ix-chips'), kwInput: $('f-kw'), kwAdd: $('ix-kw-add'),
    map: $('ix-map'), mapCoord: $('ix-map-coord'), mapNote: $('ix-map-note'),
    approx: $('ix-approx'), date: $('f-date'), time: $('f-time')
  };

  // Same order and labels as the app's text fields.
  var textFields = [
    { key: 'title', label: 'Title' },
    { key: 'description', label: 'Description' },
    { key: 'artist', label: 'Creator' },
    { key: 'copyright', label: 'Copyright' },
    { key: 'comment', label: 'Comment' }
  ].map(function (f) { f.el = $('f-' + f.key); return f; });

  var rows = all('.ix-row').map(function (el) {
    var row = {
      el: el,
      val: el.querySelector('.ix-val'),
      kinds: el.getAttribute('data-kind').split(' ').filter(Boolean),
      tags: el.getAttribute('data-tags').split(' ').length,
      field: el.getAttribute('data-field')
    };
    if (!row.field) row.html = row.val.innerHTML;
    return row;
  });
  var coordsRow = rows.filter(function (r) { return r.el.id === 'ix-coords'; })[0];
  var altitudeRow = rows.filter(function (r) { return r.el.id === 'ix-altitude'; })[0];
  var tiles = {};
  all('.tile').forEach(function (el) {
    tiles[el.getAttribute('data-kind')] = { el: el, val: el.querySelector('.tile-val'), btn: el.querySelector('.tile-btn') };
  });

  // a dash for the date row once it has been removed (date inputs can't show placeholders)
  (function () {
    var gone = document.createElement('span');
    gone.className = 'ix-gone';
    gone.textContent = '–';
    ui.date.parentNode.appendChild(gone);
  })();

  /* ---------- state ----------
     `file` is what the photo holds; the inputs, `keywords`, `rough` and
     `removing` are what the visitor has staged on top of it. */

  var keywords = Array.prototype.map.call(ui.chips.querySelectorAll('.chip'), function (c) { return c.textContent.trim(); });
  var rough = false;
  var removing = {};
  var file = {
    gone: {}, everything: false, rough: false, keywords: keywords.slice(),
    date: ui.date.value, time: ui.time.value, text: {}
  };
  textFields.forEach(function (f) { file.text[f.key] = f.el.value; });
  var sample = copy(file);
  var previous = null;
  var busy = false;
  var timers = [];
  var announceTimer = 0;
  var lastCount = null;

  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  function isGone(row) {
    return file.everything || row.kinds.some(function (k) { return file.gone[k]; }) ||
      (row === altitudeRow && file.rough);
  }
  function isStaged(row) {
    return row.kinds.some(function (k) { return removing[k]; }) || (row === altitudeRow && rough);
  }

  /** What the file reveals of one kind; empty when nothing. */
  function reveals(kind, f) {
    if (f.everything || f.gone[kind]) return '';
    if (kind === 'location') return f.rough ? ROUGH : EXACT;
    if (kind === 'device') return DEVICE;
    if (kind === 'dates') return f.date ? fmtDate(f.date, f.time) : '';
    return textFields.slice(0, 4).map(function (t) { return f.text[t.key]; })
      .concat(f.keywords.join(', '), f.text.comment).filter(Boolean).join(' · ');
  }

  function fmtDate(date, time) {
    var p = date.split('-');
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var t = (time || '00:00').split(':');
    var h = +t[0];
    return months[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0] + ' ' + (h % 12 || 12) + ':' + t[1] + (h < 12 ? '\u00a0AM' : '\u00a0PM');
  }

  /** The staged changes; a null value means the detail goes. */
  function changes() {
    var list = KINDS.filter(function (k) { return removing[k]; }).map(function (k) {
      return { label: NAMES[k], value: null, kind: k };
    });
    if (file.everything) return [];
    if (!removing.location && !file.gone.location && rough !== file.rough) {
      list.push({ label: 'Location', value: ROUGH, row: coordsRow });
      list.push({ label: 'Altitude', value: null, row: altitudeRow });
    }
    if (!removing.dates && !file.gone.dates && (ui.date.value !== file.date || ui.time.value !== file.time)) {
      list.push({ label: 'Date taken', value: ui.date.value ? fmtDate(ui.date.value, ui.time.value) : null, row: rowOf('date') });
    }
    if (!removing.text && !file.gone.text) {
      textFields.forEach(function (f) {
        if (f.el.value.trim() !== file.text[f.key]) list.push({ label: f.label, value: f.el.value.trim() || null, row: rowOf(f.key) });
      });
      if (keywords.join(';') !== file.keywords.join(';')) {
        list.push({ label: 'Keywords', value: keywords.join(', ') || null, row: rowOf('keywords') });
      }
    }
    return list;
  }

  function rowOf(field) { return rows.filter(function (r) { return r.field === field; })[0]; }

  function tagCount() {
    return rows.reduce(function (n, row) {
      if (isGone(row)) return n;
      if (!row.field) return n + row.tags;
      if (row.field === 'keywords') return n + (file.keywords.length ? 1 : 0);
      if (row.field === 'date') return n + (file.date ? 1 : 0);
      return n + (file.text[row.field] ? 1 : 0);
    }, 0);
  }

  /** Puts the inputs back to what the file holds. */
  function loadInputs() {
    textFields.forEach(function (f) { f.el.value = file.text[f.key]; });
    ui.date.value = file.date;
    ui.time.value = file.time;
    ui.kwInput.value = '';
    keywords = file.keywords.slice();
    rough = file.rough;
    removing = {};
    renderChips();
  }

  /* ---------- rendering ---------- */

  function render() {
    var list = changes();
    var changed = list.map(function (c) { return c.row; });
    var found = 0;

    KINDS.forEach(function (k) {
      var t = tiles[k];
      var value = reveals(k, file);
      var staged = !!removing[k];
      if (value) found++;
      t.el.classList.toggle('is-staged', staged);
      t.el.classList.toggle('is-none', !value);
      t.val.textContent = staged ? 'Will be removed' : value || 'Nothing found';
      t.btn.hidden = !value;
      t.btn.disabled = busy;
      t.btn.textContent = staged ? 'Undo' : 'Remove';
      t.btn.setAttribute('aria-label', (staged ? 'Keep: ' : 'Remove: ') + NAMES[k]);
    });
    ui.reveals.textContent = found ? 'What this photo reveals' : 'This photo reveals nothing personal';

    rows.forEach(function (row) {
      var gone = isGone(row);
      var staged = !gone && isStaged(row);
      row.el.classList.toggle('is-gone', gone);
      row.el.classList.toggle('is-staged', staged);
      row.el.classList.toggle('is-changed', !gone && !staged && changed.indexOf(row) >= 0);
      if (!row.field) {
        row.val.innerHTML = gone ? '–' : row === coordsRow && rough ? ROUGH : row.html;
      }
      row.el.querySelectorAll('input, button').forEach(function (el) { el.disabled = busy || gone || staged; });
    });

    var placed = !file.everything && !file.gone.location;
    ui.approx.parentNode.hidden = !placed || file.rough;
    ui.approx.textContent = rough ? 'Undo' : 'Make approximate';
    ui.approx.disabled = busy || !!removing.location;
    ui.map.classList.toggle('is-wiped', !placed);
    ui.map.classList.toggle('is-rough', placed && rough);
    ui.mapCoord.textContent = placed ? (rough ? ROUGH : EXACT) : 'No location in this file';
    ui.mapNote.textContent = !placed ? 'Nobody can tell from the file where it was taken.'
      : (rough ? 'Names the town, not the house.' : 'Where the GPS tags say it was taken.') + ' Illustrative map.';

    var n = tagCount();
    ui.save.hidden = !list.length;
    ui.save.disabled = busy;
    ui.save.textContent = 'Save ' + list.length + (list.length === 1 ? ' change' : ' changes');
    ui.clean.classList.toggle('xb-primary', !list.length);
    ui.clean.classList.toggle('xb-ghost', !!list.length);
    ui.clean.disabled = busy || n === 0;
    ui.reset.disabled = busy;
    ui.count.textContent = String(n);
    ui.countWord.textContent = n === 1 ? 'tag' : 'tags';
    if (lastCount !== null && n !== lastCount && !reduceMotion.matches) {
      ui.count.classList.add('tick');
      clearTimeout(render.t);
      render.t = setTimeout(function () { ui.count.classList.remove('tick'); }, 320);
    }
    lastCount = n;
    return list;
  }

  function say(msg) { ui.status.textContent = msg; }

  function staged() {
    var list = render();
    ui.receipt.hidden = true;
    closeDialog(false);
    clearTimeout(announceTimer);
    announceTimer = setTimeout(function () {
      say(list.length ? list.length + (list.length === 1 ? ' change' : ' changes') + ' ready to save. The file is still as it was.' : 'Nothing to save.');
    }, 500);
  }

  textFields.forEach(function (f) { f.el.addEventListener('input', staged); });
  ui.date.addEventListener('input', staged);
  ui.time.addEventListener('input', staged);
  ui.approx.addEventListener('click', function () { rough = !rough; staged(); });
  KINDS.forEach(function (k) {
    tiles[k].btn.addEventListener('click', function () {
      if (removing[k]) delete removing[k]; else removing[k] = true;
      staged();
    });
  });

  /* ---------- keywords ---------- */

  function renderChips() {
    ui.chips.textContent = '';
    keywords.forEach(function (kw, i) {
      var chip = make('span', 'chip', kw);
      var x = make('button', 'chip-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove ' + kw);
      x.addEventListener('click', function () {
        keywords.splice(i, 1);
        renderChips();
        var left = ui.chips.querySelectorAll('.chip-x');
        (left[i] || left[i - 1] || ui.kwInput).focus();
        staged();
      });
      chip.appendChild(x);
      ui.chips.appendChild(chip);
    });
  }

  function addKeyword() {
    var v = ui.kwInput.value.replace(/[;,]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!v) return;
    ui.kwInput.value = '';
    if (keywords.some(function (k) { return k.toLowerCase() === v.toLowerCase(); })) {
      say('“' + v + '” is already a keyword.');
      return;
    }
    keywords.push(v);
    renderChips();
    staged();
  }

  ui.kwInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKeyword(); }
  });
  ui.kwAdd.addEventListener('click', addKeyword);

  /* ---------- sheets ---------- */

  var pending = null;

  function make(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function kindIcon(kind) { return tiles[kind].el.querySelector('.kind').cloneNode(true); }

  function openSave() {
    var list = render();
    if (!list.length) return;
    openDialog('save', 'Save changes', 'Save');
    var ul = make('ul', 'ix-changes');
    list.forEach(function (c) {
      var li = make('li', c.value === null ? 'is-removal' : '');
      li.appendChild(make('b', '', c.label));
      li.appendChild(make('span', '', c.value === null ? 'Will be removed' : c.value));
      ul.appendChild(li);
    });
    ui.dialogBody.appendChild(ul);
    ui.dialogBody.appendChild(make('small', '', 'In the app you also choose here where the result goes: over the original (Android), into your gallery as a copy, or just to the share sheet.'));
    ui.confirm.focus();
  }

  function openClean() {
    openDialog('clean', 'Clean this photo', 'Remove everything');
    var set = make('fieldset', 'ix-kinds');
    set.appendChild(make('legend', 'app-visually-hidden', 'What to remove'));
    KINDS.forEach(function (k) {
      var label = make('label');
      var box = make('input');
      box.type = 'checkbox';
      box.checked = true;
      box.value = k;
      box.addEventListener('change', function () {
        var on = chosen().length;
        ui.confirm.disabled = !on;
        ui.confirm.textContent = on === KINDS.length ? 'Remove everything' : 'Remove selected';
      });
      var words = make('span');
      words.appendChild(make('b', '', NAMES[k]));
      words.appendChild(make('span', '', reveals(k, file) || 'Nothing found'));
      label.appendChild(kindIcon(k));
      label.appendChild(words);
      label.appendChild(box);
      set.appendChild(label);
    });
    ui.dialogBody.appendChild(set);
    ui.dialogBody.appendChild(make('small', '', 'The picture itself isn’t touched, so it loses no quality.'));
    ui.confirm.focus();
  }

  function chosen() {
    return Array.prototype.filter.call(ui.dialogBody.querySelectorAll('input'), function (b) { return b.checked; })
      .map(function (b) { return b.value; });
  }

  function openDialog(kind, title, action) {
    pending = kind;
    ui.receipt.hidden = true;
    ui.dialogTitle.textContent = title;
    ui.dialogBody.textContent = '';
    ui.confirm.textContent = action;
    ui.confirm.disabled = false;
    ui.dialog.hidden = false;
  }

  function closeDialog(returnFocus) {
    if (ui.dialog.hidden) return;
    ui.dialog.hidden = true;
    if (returnFocus) (pending === 'clean' ? ui.clean : ui.save).focus();
    pending = null;
  }

  ui.save.addEventListener('click', openSave);
  ui.clean.addEventListener('click', openClean);
  ui.cancel.addEventListener('click', function () { closeDialog(true); });
  ui.dialog.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); closeDialog(true); }
  });
  ui.confirm.addEventListener('click', function () {
    var kind = pending;
    var kinds = chosen();
    closeDialog(false);
    if (kind === 'save') write(changes(), false, false);
    else write(kinds.map(function (k) { return { label: NAMES[k], value: null, kind: k }; }), true, kinds.length === KINDS.length);
  });

  /* ---------- saving ---------- */

  function write(list, cleaning, everything) {
    if (busy || !list.length) return;
    var before = copy(file);
    var next = copy(file);
    list.forEach(function (c) { if (c.kind) next.gone[c.kind] = true; });
    if (everything) {
      next.everything = true;
    } else if (!cleaning) {
      if (!next.gone.location) next.rough = rough;
      if (!next.gone.dates) { next.date = ui.date.value; next.time = ui.time.value; }
      if (!next.gone.text) {
        textFields.forEach(function (f) { next.text[f.key] = f.el.value.trim(); });
        next.keywords = keywords.slice();
      }
    }

    // The rows that lose their value, struck one after the other.
    var here = rows.filter(function (r) { return !isGone(r); });
    file = next;
    var leaving = here.filter(isGone);
    file = before;
    busy = true;
    ui.receipt.hidden = true;
    render();
    say('Saving…');
    var still = reduceMotion.matches;
    leaving.forEach(function (row, i) {
      if (!still) later(function () { row.el.classList.add('is-striking'); }, 60 + i * 55);
    });

    later(function () {
      busy = false;
      previous = before;
      file = next;
      rows.forEach(function (r) { r.el.classList.remove('is-striking'); });
      if (!still) list.forEach(function (c) { if (c.row && c.value !== null) flash(c.row.el, 'is-written', 1150); });
      if (file.gone.text || everything) { file.keywords = []; textFields.forEach(function (f) { file.text[f.key] = ''; }); }
      if (file.gone.dates || everything) { file.date = ''; file.time = ''; }
      loadInputs();
      render();
      receipt(list, before, cleaning);
    }, still ? 0 : leaving.length ? 60 + leaving.length * 55 + 320 : 120);
  }

  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

  function flash(el, cls, ms) {
    if (reduceMotion.matches) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    later(function () { el.classList.remove(cls); }, ms);
  }

  function receipt(list, before, cleaning) {
    var title = cleaning ? 'Photo cleaned' : 'Photo updated';
    ui.receipt.textContent = '';
    ui.receipt.appendChild(make('p', 'r-title', title));
    var ul = make('ul', 'ix-changes');
    list.forEach(function (c) {
      var old = c.kind ? reveals(c.kind, before) : '';
      if (c.kind && !old) return; // never claims to have removed what wasn't there
      var li = make('li', c.value === null ? 'is-removal' : '');
      li.appendChild(make('b', '', c.label));
      var words = make('span');
      if (old) words.appendChild(make('s', '', old));
      words.appendChild(c.value === null ? make('em', '', 'Removed') : document.createTextNode(c.value));
      li.appendChild(words);
      ul.appendChild(li);
    });
    ui.receipt.appendChild(ul);
    var left = KINDS.filter(function (k) { return reveals(k, file); }).map(function (k) { return NAMES[k]; });
    if (left.length && list.some(function (c) { return c.value === null; })) {
      ui.receipt.appendChild(make('p', 'r-left', 'Still in the file: ' + left.join(', ')));
    }
    var undo = make('button', 'xb xb-ghost', 'Undo');
    undo.type = 'button';
    undo.addEventListener('click', function () {
      file = previous;
      loadInputs();
      render();
      ui.receipt.hidden = true;
      say('Changes undone. ' + tagCount() + ' tags in the file.');
      ui.clean.focus();
    });
    ui.receipt.appendChild(undo);
    ui.receipt.appendChild(make('p', 'r-note', 'Undo is for originals updated on Android. On iPhone and iPad the original stays as it is and you get a copy.'));
    ui.receipt.hidden = false;
    var n = tagCount();
    say(title + '. ' + n + (n === 1 ? ' tag' : ' tags') + ' in the file.');
    undo.focus({ preventScroll: true });
    ui.receipt.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }

  /* ---------- reset ---------- */

  ui.reset.addEventListener('click', function () {
    timers.forEach(clearTimeout);
    timers = [];
    closeDialog(false);
    ui.receipt.hidden = true;
    file = copy(sample);
    loadInputs();
    render();
    say('Sample restored: ' + tagCount() + ' tags in the file.');
  });

  /* ---------- start ---------- */

  loadInputs();
  render();
  say('Remove a kind, edit a field, or clean everything. Nothing is written until you save.');

  // One pulse of the map pin when the inspector first comes into view.
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          root.classList.add('is-seen');
          io.disconnect();
        }
      });
    }, { threshold: 0.35 });
    io.observe(ui.map);
  }
})();
