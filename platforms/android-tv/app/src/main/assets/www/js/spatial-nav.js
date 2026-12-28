(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AtelierNav = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  var onBackCallback = null;
  var enabled = false;
  var currentFocus = null;

  function isVisible(el) {
    if (!el || el.disabled) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    var rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    return true;
  }

  function getActiveScope() {
    var modal = document.querySelector('.modal-backdrop.is-open');
    if (modal) return modal;
    var drawer = document.querySelector('.drawer-backdrop.is-open');
    if (drawer) return drawer;
    return document.body;
  }

  function getFocusables() {
    var scope = getActiveScope();
    var nodes = scope.querySelectorAll('[data-nav], button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])');
    var list = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute('data-nav-skip') === 'true') continue;
      if (isVisible(el)) list.push(el);
    }
    return list;
  }

  function setFocus(el) {
    if (!el) return;
    if (currentFocus && currentFocus.classList) {
      currentFocus.classList.remove('is-focused');
    }
    currentFocus = el;
    try {
      el.focus({ preventScroll: false });
    } catch (e) {
      try { el.focus(); } catch (err) {}
    }
    if (el.classList) el.classList.add('is-focused');
  }

  function findInitialFocus() {
    var list = getFocusables();
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute('data-nav-default') === 'true') return list[i];
    }
    return list[0];
  }

  function getCenter(el) {
    var r = el.getBoundingClientRect();
    return {
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom
    };
  }

  function move(dir) {
    var list = getFocusables();
    if (!list.length) return;

    var active = document.activeElement;
    if (!active || list.indexOf(active) === -1) {
      setFocus(findInitialFocus());
      return;
    }

    var src = getCenter(active);
    var best = null;
    var bestScore = Infinity;

    for (var i = 0; i < list.length; i++) {
      var cand = list[i];
      if (cand === active) continue;
      var dst = getCenter(cand);
      var dx = dst.cx - src.cx;
      var dy = dst.cy - src.cy;

      var primary = 0;
      var secondary = 0;

      if (dir === 'right') {
        if (dx <= 6) continue;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (dir === 'left') {
        if (dx >= -6) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (dir === 'down') {
        if (dy <= 6) continue;
        primary = dy;
        secondary = Math.abs(dx);
      } else if (dir === 'up') {
        if (dy >= -6) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      }

      // Strongly prefer aligned elements along the axis
      var score = primary + secondary * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (best) {
      setFocus(best);
    }
  }

  function handleKeyDown(e) {
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    var inTextInput = tag === 'input' || tag === 'textarea' || tag === 'select';
    var code = e.keyCode || e.which;

    // Back keys: Escape, Backspace (outside text input), Samsung Tizen 10009, LG webOS 461
    var isBack = (
      e.key === 'Escape' ||
      e.key === 'BrowserBack' ||
      e.key === 'GoBack' ||
      code === 27 ||
      code === 10009 ||
      code === 461 ||
      (!inTextInput && (e.key === 'Backspace' || code === 8))
    );

    if (isBack) {
      if (typeof onBackCallback === 'function') {
        e.preventDefault();
        onBackCallback();
      }
      return;
    }

    if (inTextInput) return;

    if (e.key === 'ArrowRight' || code === 39) {
      e.preventDefault();
      move('right');
    } else if (e.key === 'ArrowLeft' || code === 37) {
      e.preventDefault();
      move('left');
    } else if (e.key === 'ArrowDown' || code === 40) {
      e.preventDefault();
      move('down');
    } else if (e.key === 'ArrowUp' || code === 38) {
      e.preventDefault();
      move('up');
    } else if (e.key === 'Enter' || code === 13 || e.key === ' ') {
      var active = document.activeElement;
      if (active && typeof active.click === 'function' && active !== document.body) {
        if (e.key === ' ') e.preventDefault();
        if (active.tagName.toLowerCase() !== 'button' && active.tagName.toLowerCase() !== 'a') {
          e.preventDefault();
          active.click();
        }
      }
    }
  }

  function handlePointerFocus(e) {
    var target = e.target;
    if (target && currentFocus && currentFocus !== target) {
      currentFocus.classList.remove('is-focused');
      currentFocus = null;
    }
  }

  function focusFirst() {
    var el = findInitialFocus();
    if (el) setFocus(el);
  }

  function init(opts) {
    if (opts && typeof opts.onBack === 'function') {
      onBackCallback = opts.onBack;
    }
    if (!enabled && typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown, false);
      window.addEventListener('mousedown', handlePointerFocus, false);
      enabled = true;
    }
  }

  function destroy() {
    if (enabled && typeof window !== 'undefined') {
      window.removeEventListener('keydown', handleKeyDown, false);
      window.removeEventListener('mousedown', handlePointerFocus, false);
      enabled = false;
    }
  }

  return {
    init: init,
    destroy: destroy,
    move: move,
    focusFirst: focusFirst,
    setFocus: setFocus
  };
});
