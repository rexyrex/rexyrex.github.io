/* Longcell — /apps/battery_health/
   What one charge costs: the app's 24-hour trace with two points to drag,
   and the wear in cycles. The wear model is lib/domain/wear.dart, ported
   line for line; the drawing follows lib/ui/charts/trace.dart. */
(function () {
  'use strict';

  /* build:model — also run in Node for the static drawing in index.html */
  var POINTS = [[0, 0], [65, 0.25], [73, 0.34], [86, 0.5], [100, 1]];

  function from0(level) {
    var l = Math.min(100, Math.max(0, level));
    for (var i = 1; i < POINTS.length; i++) {
      var x1 = POINTS[i][0], y1 = POINTS[i][1];
      if (l <= x1) {
        var x0 = POINTS[i - 1][0], y0 = POINTS[i - 1][1];
        return y0 + (y1 - y0) * (l - x0) / (x1 - x0);
      }
    }
    return 1;
  }

  /* 0 to 1: the share of one full 0-to-100 charge that from → to costs. */
  function cost(from, to) { return to <= from ? 0 : from0(to) - from0(from); }

  var EASY_HIGH = 80, EASY_LOW = 20;
  var HOURS = 24, START = 6, PLUG = 14;   /* 6 AM to 6 AM, plugged in at 8 PM */

  /* Hours a made-up slow charger needs to get from 0 to a level: 30 points an
     hour up to 80, then slower and slower, as every charger does. */
  function chargeHours(level) {
    var easy = Math.min(level, EASY_HIGH) / 30;
    var top = Math.max(0, level - EASY_HIGH);
    return easy + top / 30 + top * top / 500;
  }

  /* The example day before the charge: how much of the day's use is still
     ahead, in points, by the hour. Levels are whole numbers, as phones report. */
  var AHEAD = [58, 57, 54, 49, 46, 43, 38, 33, 30, 26, 22, 16, 11, 5, 0];

  function dayBefore(from) {
    var scale = Math.min(1, (100 - from) / AHEAD[0]), out = [];
    for (var m = 0; m <= PLUG * 60; m += 10) {
      var h = m / 60, i = Math.min(AHEAD.length - 2, Math.floor(h));
      var ahead = AHEAD[i] + (AHEAD[i + 1] - AHEAD[i]) * (h - i);
      out.push([h, Math.round(from + ahead * scale)]);
    }
    out[out.length - 1][1] = from;
    return out;
  }

  function trace(w, h, from, to) {
    var small = w < 620, thin = small ? 2.5 : 3, thick = small ? 6 : 8, half = thick / 2;
    var top = 36, bottom = h - 30, gutter = small ? 20 : 32;
    var x = function (hour) { return w * hour / HOURS; };
    var y = function (level) { return bottom - (bottom - top) * level / 100; };
    var n = function (v) { return +v.toFixed(1); };
    var line = function (pts) {
      return pts.map(function (p, i) { return (i ? 'L' : 'M') + n(x(p[0])) + ' ' + n(y(p[1])); }).join('');
    };

    var before = dayBefore(from), charge = [], after = [];
    for (var l = from; l < to; l += 1) charge.push([PLUG + chargeHours(l) - chargeHours(from), l]);
    var end = PLUG + chargeHours(to) - chargeHours(from);
    charge.push([end, to]);
    for (var t = end; t < HOURS; t += 0.5) after.push([t, Math.max(0, to - (t - end) * 0.9)]);
    after.push([HOURS, Math.max(0, to - (HOURS - end) * 0.9)]);

    var area = line(before.concat(charge)) + 'L' + n(x(end)) + ' ' + n(bottom) + 'L0 ' + n(bottom) + 'Z';
    var y80 = y(EASY_HIGH), y20 = y(EASY_LOW);
    var clip = function (id, a, b) {
      return '<clipPath id="' + id + '"><rect x="0" y="' + n(a) + '" width="' + n(w) + '" height="' + n(b - a) + '"/></clipPath>';
    };
    var out = '<defs>' +
      clip('lcA1', y20, bottom) + clip('lcA2', y80, y20) + clip('lcA3', 0, y80) +
      clip('lcS1', y20 + half, bottom + thick) + clip('lcS2', y80 - half, y20 + half) + clip('lcS3', 0, y80 - half) +
      '</defs>';
    ['low', 'mid', 'top'].forEach(function (band, i) {
      out += '<path class="lc-area is-' + band + '" clip-path="url(#lcA' + (i + 1) + ')" d="' + area + '"/>';
    });
    out += '<path class="lc-hair" d="M0 ' + n(y80) + 'H' + n(w) + 'M0 ' + n(y20) + 'H' + n(w) + 'M0 ' + n(bottom) + 'H' + n(w) + '"/>';
    ['low', 'mid', 'top'].forEach(function (band, i) {
      out += '<g class="lc-line is-' + band + '" clip-path="url(#lcS' + (i + 1) + ')">' +
        '<path stroke-width="' + thin + '" d="' + line(before) + '"/>' +
        '<path stroke-width="' + thick + '" d="' + line(charge) + '"/>' +
        '<path stroke-width="' + thin + '" stroke-dasharray="7 9" d="' + line(after) + '"/></g>';
    });
    /* Under its line, or over it when the dashed line passes just below. */
    var last = after[after.length - 1][1];
    [EASY_HIGH, EASY_LOW].forEach(function (level) {
      var over = last > level - 12 && last <= level + 1;
      out += '<text class="lc-tick" text-anchor="end" x="' + n(w - gutter) + '" y="' + n(y(level) + (over ? -8 : 18)) + '">' + level + '%</text>';
    });
    for (var hour = 0; hour <= HOURS; hour += small ? 6 : 3) {
      var clock = (START + hour) % 24, at = x(hour);
      var anchor = hour === 0 ? 'start' : hour === HOURS ? 'end' : 'middle';
      var tx = hour === 0 ? gutter : hour === HOURS ? w - gutter : at;
      out += '<path class="lc-hair" d="M' + n(at) + ' ' + n(bottom) + 'v5"/>' +
        '<text class="lc-tick" text-anchor="' + anchor + '" x="' + n(tx) + '" y="' + n(bottom + 21) + '">' +
        (clock % 12 || 12) + (clock < 12 ? ' AM' : ' PM') + '</text>';
    }
    out += '<path class="lc-now" d="M' + n(x(end)) + ' ' + top + 'V' + n(bottom) + '"/>' +
      (from < 10
        ? '<text class="lc-tag" x="' + n(x(PLUG) + 20) + '" y="' + n(to < 20 ? y(to) - 12 : Math.min(y(from) + 6, bottom - 8)) + '">Plug in at '
        : '<text class="lc-tag" text-anchor="end" x="' + n(x(PLUG) - 14) + '" y="' + n(y(from) + 25) + '">Plug in at ') + from + '%</text>' +
      '<text class="lc-tag" text-anchor="end" x="' + n(x(end) - 14) + '" y="' + n(y(to) - 12) + '">Unplug at ' + to + '%</text>';
    return { svg: out, from: [n(x(PLUG)), n(y(from))], to: [n(x(end)), n(y(to))], perPoint: (bottom - top) / 100 };
  }

  function words(from, to) {
    var c = cost(from, to), full = cost(from, 100), text;
    if (to > EASY_HIGH && from < EASY_HIGH) {
      text = 'Stopping at 80% would cost ' + cost(from, EASY_HIGH).toFixed(2) + '.';
    } else if (to < 100) {
      text = 'Going on to 100% would cost ' + full.toFixed(2) + '.';
    } else {
      text = 'All of this charge is above 80%, the costly part.';
    }
    return { cost: c.toFixed(2), text: text };
  }
  /* /build:model */

  var demo = document.querySelector('.lc-demo');
  if (!demo) return;
  var svg = demo.querySelector('.lc-trace');
  var layer = svg.querySelector('[data-layer]');
  var knobs = { from: svg.querySelector('[data-knob="from"]'), to: svg.querySelector('[data-knob="to"]') };
  var inputs = { from: demo.querySelector('#lc-from'), to: demo.querySelector('#lc-to') };
  var outs = { from: demo.querySelector('[data-out="from"]'), to: demo.querySelector('[data-out="to"]') };
  var readout = demo.querySelector('[data-cost]'), sentence = demo.querySelector('[data-words]');
  var bars = demo.querySelectorAll('.lc-bar');
  var GAP = 5;
  var state = { from: +inputs.from.value, to: +inputs.to.value };
  var drawn = null;

  function bar(el, label, from, to, whole) {
    var c = cost(from, to), easy = cost(from, Math.min(to, EASY_HIGH));
    el.querySelector('[data-label]').textContent = label;
    el.querySelector('b').textContent = c.toFixed(2) + ' cycles';
    var line = el.querySelector('.lc-parts');
    line.style.width = (whole <= 0 ? 100 : Math.max(2, 100 * c / whole)) + '%';
    line.children[0].style.flexGrow = 100 * easy;
    line.children[0].hidden = easy <= 0;
    line.children[1].style.flexGrow = 100 * (c - easy);
    line.children[1].hidden = c - easy <= 1e-9;
  }

  function draw() {
    var from = state.from, to = state.to, w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !h) return;
    drawn = trace(w, h, from, to);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    layer.innerHTML = drawn.svg;
    ['from', 'to'].forEach(function (k) {
      knobs[k].setAttribute('transform', 'translate(' + drawn[k][0] + ' ' + drawn[k][1] + ')');
      inputs[k].value = state[k];
      inputs[k].style.setProperty('--at', state[k] + '%');
      outs[k].textContent = state[k] + '%';
    });
    var said = words(from, to);
    readout.textContent = said.cost;
    sentence.textContent = said.text;
    inputs.from.setAttribute('aria-valuetext', from + '%, this charge costs ' + said.cost + ' cycles');
    inputs.to.setAttribute('aria-valuetext', to + '%, this charge costs ' + said.cost + ' cycles');
    var whole = cost(from, 100);
    bar(bars[0], 'Unplug at ' + to + '%', from, to, whole);
    var other = to > EASY_HIGH && from < EASY_HIGH ? EASY_HIGH : 100;
    bars[1].style.visibility = to === other ? 'hidden' : '';
    bar(bars[1], (other === 100 ? 'Go on to ' : 'Stop at ') + other + '%', from, other, whole);
  }

  function set(which, level) {
    level = Math.round(level);
    if (which === 'from') state.from = Math.min(state.to - GAP, Math.max(0, level));
    else state.to = Math.max(state.from + GAP, Math.min(100, level));
    draw();
  }

  ['from', 'to'].forEach(function (k) {
    inputs[k].addEventListener('input', function () { set(k, +inputs[k].value); });
  });

  /* A point keeps its distance to the finger, and a drag that leaves the
     drawing goes on. */
  var held = null;
  function near(e) {
    var box = svg.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
    var d = function (k) { return Math.hypot(px - drawn[k][0], py - drawn[k][1]); };
    var k = d('to') <= d('from') ? 'to' : 'from';
    return d(k) <= 28 ? k : null;
  }
  /* touch-action does not reach shapes inside an SVG everywhere, so a touch on
     a point is kept from scrolling here. Anywhere else the page still scrolls. */
  svg.addEventListener('touchstart', function (e) {
    if (drawn && (held || near(e.changedTouches[0]))) e.preventDefault();
  }, { passive: false });
  svg.addEventListener('pointerdown', function (e) {
    if (e.button || held || !drawn) return;
    var k = near(e);
    if (!k) return;
    e.preventDefault();
    held = { id: e.pointerId, knob: k, grab: e.clientY - svg.getBoundingClientRect().top, level: state[k] };
    svg.setPointerCapture(e.pointerId);
    svg.classList.add('is-held');
  });
  svg.addEventListener('pointermove', function (e) {
    if (!held || e.pointerId !== held.id) return;
    var py = e.clientY - svg.getBoundingClientRect().top;
    set(held.knob, held.level + (held.grab - py) / drawn.perPoint);
  });
  function drop(e) {
    if (!held || e.pointerId !== held.id) return;
    held = null;
    svg.classList.remove('is-held');
  }
  svg.addEventListener('pointerup', drop);
  svg.addEventListener('pointercancel', drop);
  svg.addEventListener('lostpointercapture', drop);

  if ('ResizeObserver' in window) new ResizeObserver(draw).observe(svg);
  else window.addEventListener('resize', draw);
  draw();
})();
