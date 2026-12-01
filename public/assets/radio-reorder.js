const holdMs = 420;
const keys = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

export function setupReorder(root, selector, onMove, scrollBoundary) {
  let gesture;
  let suppressClick = false;
  let frame;

  function setTarget(item) {
    if (gesture.target === item) return;
    gesture.target?.classList.remove('reorder-target');
    gesture.target = item;
    item?.classList.add('reorder-target');
  }

  function hitTest() {
    const hit = document.elementFromPoint(gesture.x, gesture.y)?.closest(selector);
    setTarget(hit !== gesture.item && hit?.parentElement === gesture.item.parentElement ? hit : null);
  }

  function scroll() {
    if (!gesture?.active) return;
    const bottom = scrollBoundary.getBoundingClientRect().top || window.innerHeight;
    const edge = 55;
    const speed = gesture.y < edge ? Math.max(-12, (gesture.y - edge) / 3)
      : gesture.y > bottom - edge ? Math.min(12, (gesture.y - bottom + edge) / 3) : 0;
    if (speed) {
      window.scrollBy({ top: speed, behavior: 'instant' });
      hitTest();
    }
    frame = requestAnimationFrame(scroll);
  }

  function finish(commit = false) {
    if (!gesture) return;
    const { item, target, active, pointerId, timer } = gesture;
    gesture = null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    item.classList.remove('reorder-active');
    target?.classList.remove('reorder-target');
    if (item.hasPointerCapture(pointerId)) item.releasePointerCapture(pointerId);
    if (commit && active && target) {
      const after = Boolean(item.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
      onMove(item, target, after);
    }
  }

  window.addEventListener('pointerdown', (event) => {
    if (event.isPrimary) suppressClick = false;
  }, { capture: true });

  root.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest('.station-favorite')) return;
    const item = event.target.closest(selector);
    if (!item) return;
    const { pointerId, clientX: x, clientY: y } = event;
    gesture = {
      pointerId, item, x, y, active: false,
      timer: setTimeout(() => {
        if (!item.isConnected) return finish();
        gesture.active = true;
        suppressClick = true;
        item.classList.add('reorder-active');
        item.setPointerCapture(pointerId);
        if (scrollBoundary) frame = requestAnimationFrame(scroll);
      }, holdMs),
    };
  });

  window.addEventListener('pointermove', (event) => {
    if (gesture?.pointerId !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!gesture.active) {
      if (Math.hypot(x - gesture.x, y - gesture.y) > 9) finish();
      return;
    }
    Object.assign(gesture, { x, y });
    hitTest();
  });

  window.addEventListener('pointerup', (event) => {
    if (gesture?.pointerId === event.pointerId) finish(true);
  });
  window.addEventListener('pointercancel', (event) => {
    if (gesture?.pointerId === event.pointerId) finish();
  });
  window.addEventListener('blur', () => finish());
  root.addEventListener('touchmove', (event) => {
    if (gesture?.active && event.cancelable) event.preventDefault();
  }, { passive: false });
  root.addEventListener('contextmenu', (event) => {
    if (gesture?.active || (event.pointerType === 'touch' && event.target.closest(selector))) {
      event.preventDefault();
    }
  });
  window.addEventListener('click', (event) => {
    if (!suppressClick || !event.detail || !root.contains(event.target)) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && gesture?.active) {
      finish();
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !Object.hasOwn(keys, event.key)) return;
    const item = event.target.closest(selector);
    if (!item) return;
    const siblings = [...item.parentElement.children].filter((element) => element.matches(selector) && !element.hidden);
    const direction = keys[event.key];
    const target = siblings[siblings.indexOf(item) + direction];
    if (!target) return;
    event.preventDefault();
    onMove(item, target, direction > 0);
    event.target.focus({ preventScroll: true });
  });
}
