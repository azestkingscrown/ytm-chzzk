(() => {
  const defineGetter = (proto, prop, value) => {
    try {
      Object.defineProperty(proto, prop, {
        configurable: true,
        get() {
          return value;
        }
      });
    } catch {
      // ignore if locked
    }
  };

  defineGetter(Document.prototype, "hidden", false);
  defineGetter(Document.prototype, "visibilityState", "visible");
  if ("webkitHidden" in Document.prototype) {
    defineGetter(Document.prototype, "webkitHidden", false);
  }
  if ("webkitVisibilityState" in Document.prototype) {
    defineGetter(Document.prototype, "webkitVisibilityState", "visible");
  }

  const blockVisibility = (event) => {
    event.stopImmediatePropagation();
  };

  window.addEventListener("visibilitychange", blockVisibility, true);
  document.addEventListener("visibilitychange", blockVisibility, true);
  window.addEventListener("webkitvisibilitychange", blockVisibility, true);
  document.addEventListener("webkitvisibilitychange", blockVisibility, true);
})();
