export function bindPageDrag(
  item,
  page,
  { pages, current, selectedPages, onMove },
) {
  const list = item.parentElement,
    button = item.firstElementChild;
  const grip = document.createElement("span");
  grip.className = "page-grip";
  grip.innerHTML = '<i data-lucide="grip-vertical"></i>';
  button.append(grip);
  button.querySelector("img").draggable = false;
  button.onpointerdown = (start) => {
    if (
      start.button !== 0 ||
      !start.isPrimary ||
      (start.pointerType !== "mouse" && !grip.contains(start.target))
    )
      return;
    const active = current();
    const moving = selectedPages.has(page)
      ? pages.filter((entry) => selectedPages.has(entry))
      : [page];
    const group = new Set(moving);
    const items = [...list.children];
    const horizontal = getComputedStyle(list).flexDirection === "row";
    const badge = document.createElement("div");
    badge.className = "drag-count";
    badge.textContent =
      moving.length === 1 ? "Move page" : "Move " + moving.length + " pages";
    let x = start.clientX,
      y = start.clientY,
      slot,
      frame,
      dragging = false;
    button.setPointerCapture(start.pointerId);
    function position(final = false) {
      const rect = list.getBoundingClientRect();
      const pos = horizontal ? x : y,
        low = horizontal ? rect.left : rect.top,
        high = horizontal ? rect.right : rect.bottom;
      const speed = pos < low + 30 ? -9 : pos > high - 30 ? 9 : 0;
      if (!final) {
        if (horizontal) list.scrollLeft += speed;
        else list.scrollTop += speed;
        badge.style.left =
          Math.max(4, Math.min(innerWidth - badge.offsetWidth - 4, x + 12)) +
          "px";
        badge.style.top = Math.max(4, y - 42) + "px";
      }
      slot = items.findIndex((el) => {
        const r = el.getBoundingClientRect();
        return pos < (horizontal ? r.left + r.width / 2 : r.top + r.height / 2);
      });
      if (slot < 0) slot = items.length;
      if (final) return;
      items.forEach((el, i) => {
        el.classList.toggle("insert-before", i === slot);
        el.classList.toggle(
          "insert-after",
          i === items.length - 1 && slot === items.length,
        );
      });
    }
    function tick() {
      if (!button.isConnected) return finish();
      position();
      frame = requestAnimationFrame(tick);
    }
    button.onpointermove = (e) => {
      x = e.clientX;
      y = e.clientY;
      if (dragging || Math.hypot(x - start.clientX, y - start.clientY) < 6)
        return;
      dragging = true;
      items.forEach((el, i) =>
        el.classList.toggle("moving", group.has(pages[i])),
      );
      document.body.append(badge);
      tick();
    };
    function finish(e) {
      button.onpointermove =
        button.onpointerup =
        button.onlostpointercapture =
          null;
      if (!dragging) return;
      cancelAnimationFrame(frame);
      badge.remove();
      items.forEach((el) =>
        el.classList.remove("moving", "insert-before", "insert-after"),
      );
      if (e?.type !== "pointerup") return;
      const blockClick = (ev) => ev.stopImmediatePropagation();
      button.addEventListener("click", blockClick, true);
      setTimeout(
        () => button.removeEventListener("click", blockClick, true),
        0,
      );
      const r = list.getBoundingClientRect();
      x = e.clientX;
      y = e.clientY;
      if (
        x < r.left - 24 ||
        x > r.right + 24 ||
        y < r.top - 24 ||
        y > r.bottom + 24
      )
        return;
      position(true);
      const keep = (p) => !group.has(p);
      const order = [
        ...pages.slice(0, slot).filter(keep),
        ...moving,
        ...pages.slice(slot).filter(keep),
      ];
      if (order.every((p, i) => p === pages[i])) return;
      onMove(order, moving.includes(active) ? active : page);
    }
    button.onpointerup = button.onlostpointercapture = finish;
  };
}
