/* Static replica behaviour layer: preloader, scroll choreography, tabs,
   theme, marquees, character frames and the small interactive details. */
(function () {
  "use strict";

  const root = document.documentElement;
  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ------------------------------------------------------------------ */
  /* Theme                                                               */
  /* ------------------------------------------------------------------ */
  const hero = $("#intro");

  function syncThemeUI(theme) {
    const dark = theme === "dark";
    $$(".theme-toggle").forEach((btn) => {
      btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
      btn.setAttribute("title", dark ? "Switch to light mode" : "Switch to dark mode");
    });
    if (hero) hero.dataset.characterTheme = dark ? "dark" : "light";
    const picture = $(".character-stage picture");
    if (picture) picture.hidden = !dark;
    document.dispatchEvent(new CustomEvent("replica:theme", { detail: theme }));
  }

  function setTheme(theme) {
    root.dataset.theme = theme;
    try { localStorage.setItem("portfolio-theme", theme); } catch (e) {}
    syncThemeUI(theme);
  }

  $$(".theme-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      setTheme(root.dataset.theme === "dark" ? "light" : "dark");
    });
  });

  if (hero) hero.dataset.characterTheme = root.dataset.theme === "dark" ? "dark" : "light";
  syncThemeUI(root.dataset.theme || "light");

  /* ------------------------------------------------------------------ */
  /* Welcome gate                                                        */
  /* ------------------------------------------------------------------ */
  (function welcome() {
    const gate = $(".welcome-gate");
    if (!gate) return;
    if (root.dataset.welcome !== "pending") {
      gate.remove();
      return;
    }

    const now = new Date(Number(root.dataset.welcomeAt) || Date.now());
    const time = now.toLocaleTimeString("en-US", {
      hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true
    });
    const date = now.toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric"
    }).toUpperCase();

    $$(".welcome-arrival", gate).forEach((p) => {
      const spans = p.querySelectorAll("span");
      if (spans[0]) spans[0].textContent = time;
      if (spans[1]) spans[1].textContent = date;
    });

    const label = $(".sr-only", gate);
    if (label) label.textContent = "Welcome. You arrived at " + time + ", " + date + ".";

    window.setTimeout(() => {
      if (!gate.isConnected || $(".welcome-caption", gate)) return;
      const caption = document.createElement("p");
      caption.className = "welcome-caption";
      caption.textContent = "The exact time you visited Amit";
      gate.appendChild(caption);
    }, 700);

    let closed = false;
    function finish() {
      if (closed) return;
      closed = true;
      gate.dataset.phase = "opening";
      root.dataset.welcome = "opening";
      window.setTimeout(() => {
        gate.remove();
        delete root.dataset.welcome;
        delete root.dataset.welcomeAt;
        document.dispatchEvent(new Event("replica:welcome-done"));
      }, 1120);
    }

    const start = () => {
      if (closed) return;
      window.setTimeout(() => {
        gate.dataset.phase = "dividing";
        root.dataset.welcome = "dividing";
        window.setTimeout(finish, 380);
      }, 260);
    };

    if (document.readyState === "complete") window.setTimeout(start, 900);
    else window.addEventListener("load", () => window.setTimeout(start, 900), { once: true });
    window.setTimeout(finish, 5200);
  })();

  /* ------------------------------------------------------------------ */
  /* Character frame animation                                           */
  /* ------------------------------------------------------------------ */
  (function character() {
    const stage = $(".character-stage");
    if (!stage) return;
    const poster = $(".character-poster", stage);
    if (!poster) return;
    // A still portrait replaces the illustrated frame sequence.
    if (poster.hasAttribute("data-static-character")) return;

    const total = 102;
    const src = (i) => "/assets/character/motion/working/" + String(i).padStart(4, "0") + ".webp";
    const cache = new Map();
    function load(i) {
      const n = ((i % total) + total) % total;
      if (cache.has(n)) return;
      const img = new Image();
      img.decoding = "async";
      img.src = src(n);
      cache.set(n, img);
    }
    for (let i = 0; i < 10; i++) load(i);

    let frame = 0;
    let last = 0;
    const interval = reduced ? 1000 : 72;
    function tick(ts) {
      requestAnimationFrame(tick);
      if (reduced || root.dataset.theme === "dark" || document.hidden) return;
      if (!last) last = ts;
      if (ts - last < interval) return;
      last = ts;
      frame = (frame + 1) % total;
      for (let i = frame; i < frame + 10; i++) load(i);
      poster.src = src(frame);
    }
    requestAnimationFrame(tick);
  })();

  /* ------------------------------------------------------------------ */
  /* Canvas hero name with live measurement overlay                      */
  /* ------------------------------------------------------------------ */
  const techTexts = [];

  function initTechText() {
    const heading = $(".hero-name");
    if (!heading) return;
    const style = getComputedStyle(heading);
    const baseSize = parseFloat(style.fontSize) || 120;
    const weight = parseInt(style.fontWeight, 10) || 600;
    const accent = style.color || "#8b4459";

    $$(".tech-text").forEach((wrap, index) => {
      const canvas = $(".tech-text-canvas", wrap);
      if (!canvas) return;
      techTexts.push(
        createTechText({
          wrap,
          canvas,
          text: wrap.getAttribute("aria-label") || "",
          fontSize: baseSize,
          weight,
          accent,
          phase: 0
        })
      );
    });

    window.addEventListener("resize", debounce(refreshTechText, 120));
    document.addEventListener("replica:theme", () => {
      const color = getComputedStyle(heading).color;
      techTexts.forEach((item) => item.setAccent(color));
    });
  }

  function refreshTechText() {
    techTexts.forEach((item) => item.resize());
  }

  function createTechText({ wrap, canvas, text, fontSize, weight, accent, phase }) {
    const ctx = canvas.getContext("2d");
    let accentColor = accent;
    const state = {
      width: 0,
      height: 0,
      dpr: 1,
      letters: [],
      bounds: { left: 0, right: 0, top: 0, bottom: 0 },
      sweep: phase,
      selected: -1,
      selection: { x1: 0, y1: 0, x2: 0, y2: 0, alpha: 0, ready: false },
      pointer: { x: 0, y: 0, inside: false },
      dragging: -1,
      dragStart: { x: 0, y: 0 }
    };

    function measure() {
      if (!state.width || !state.height) return;
      const maxWidth = state.width * 0.94;
      const maxHeight = state.height * 0.76;
      let size = fontSize;
      ctx.font = weight + " " + size + "px headingFont, sans-serif";
      let metrics = ctx.measureText(text);
      const textWidth = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
      const textHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
      size *= Math.min(1, maxWidth / Math.max(textWidth, 1), maxHeight / Math.max(textHeight, 1));
      ctx.font = weight + " " + size + "px headingFont, sans-serif";
      metrics = ctx.measureText(text);

      const width = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
      const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
      const startX = (state.width - width) / 2 + metrics.actualBoundingBoxLeft;
      const baseline = (state.height - height) / 2 + metrics.actualBoundingBoxAscent;

      const letters = [];
      let prefix = "";
      Array.from(text).forEach((char) => {
        const charMetrics = ctx.measureText(char);
        const x = startX + ctx.measureText(prefix).width;
        prefix += char;
        if (!char.trim()) return;
        letters.push({
          char,
          x,
          baseline,
          box: {
            x1: x - charMetrics.actualBoundingBoxLeft,
            y1: baseline - charMetrics.actualBoundingBoxAscent,
            x2: x + charMetrics.actualBoundingBoxRight,
            y2: baseline + charMetrics.actualBoundingBoxDescent
          },
          offset: { x: 0, y: 0 },
          velocity: { x: 0, y: 0 },
          outline: 0
        });
      });
      state.letters = letters;
      state.size = size;
      state.baseline = baseline;
      const xs = letters.map((l) => l.box.x1);
      const xe = letters.map((l) => l.box.x2);
      const ys = letters.map((l) => l.box.y1);
      const ye = letters.map((l) => l.box.y2);
      state.bounds = {
        left: Math.min(...xs),
        right: Math.max(...xe),
        top: Math.min(...ys),
        bottom: Math.max(...ye)
      };
    }

    function resize() {
      const rect = wrap.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      state.width = rect.width;
      state.height = rect.height;
      state.dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(rect.width * state.dpr));
      canvas.height = Math.max(1, Math.round(rect.height * state.dpr));
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      measure();
    }

    function nearestLetter(x, y) {
      if (y < state.bounds.top - 24 || y > state.bounds.bottom + 24) return -1;
      let best = -1;
      let bestDistance = Infinity;
      state.letters.forEach((letter, i) => {
        const left = letter.box.x1 + letter.offset.x;
        const right = letter.box.x2 + letter.offset.x;
        const distance = x < left ? left - x : x > right ? x - right : 0;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = i;
        }
      });
      return bestDistance < 30 ? best : -1;
    }

    function targetFor(time) {
      if (state.pointer.inside) return { x: state.pointer.x, y: state.pointer.y };
      const b = state.bounds;
      const j = time;
      return {
        x: b.left + (b.right - b.left) * (0.5 - 0.5 * Math.cos(0.45 * j)),
        y: b.top + (b.bottom - b.top) * (0.45 + 0.1 * Math.sin(0.8 * j))
      };
    }

    function drawSpecks(box, alpha) {
      const w = box.x2 - box.x1;
      const h = box.y2 - box.y1;
      if (w < 4 || h < 4) return;
      const perimeter = 2 * (w + h);
      for (let i = 0; i < 14; i++) {
        const frac = ((i * 0.618 + 0.13) % 1);
        const along = frac * perimeter;
        let x;
        let y;
        let edge;
        if (along < w) {
          x = box.x1 + along;
          y = box.y1;
          edge = 0;
        } else if (along < w + h) {
          x = box.x2;
          y = box.y1 + along - w;
          edge = 1;
        } else if (along < 2 * w + h) {
          x = box.x2 - (along - w - h);
          y = box.y2;
          edge = 2;
        } else {
          x = box.x1;
          y = box.y2 - (along - 2 * w - h);
          edge = 3;
        }
        const size = i % 5 === 0 ? 7 : i % 3 === 0 ? 3 : 2;
        const inset = (i % 4) * 3 + 3;
        if (edge === 0) y += inset;
        else if (edge === 1) x -= inset;
        else if (edge === 2) y -= inset;
        else x += inset;
        ctx.fillStyle = hexToRgba(accentColor, alpha * (i % 2 ? 0.34 : 0.58));
        ctx.fillRect(Math.round(x) - size / 2, Math.round(y) - size / 2, size, size);
      }
    }

    function drawSelection(box, alpha, letter) {
      if (alpha < 0.02 || !letter) return;
      ctx.save();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = hexToRgba(accentColor, 0.5 * alpha);
      ctx.strokeRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);

      ctx.fillStyle = hexToRgba(accentColor, 0.95 * alpha);
      [[box.x1, box.y1], [box.x2, box.y1], [box.x2, box.y2], [box.x1, box.y2]].forEach(([x, y]) => {
        ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 5);
      });

      drawSpecks(box, alpha);

      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = hexToRgba(accentColor, 0.62 * alpha);
      const label = letter.char + "  " + Math.round(letter.box.x2 - letter.box.x1) + " \u00d7 " + Math.round(letter.box.y2 - letter.box.y1);
      const labelText = label;

      // Dimension guides, like a design-tool measurement overlay.
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = hexToRgba(accentColor, 0.34 * alpha);
      ctx.beginPath();
      ctx.moveTo(box.x1, box.y1 - 20);
      ctx.lineTo(box.x2, box.y1 - 20);
      ctx.moveTo(box.x1, box.y1 - 24);
      ctx.lineTo(box.x1, box.y1 - 16);
      ctx.moveTo(box.x2, box.y1 - 24);
      ctx.lineTo(box.x2, box.y1 - 16);
      ctx.moveTo(box.x2 + 10, box.y1);
      ctx.lineTo(box.x2 + 10, box.y2);
      ctx.moveTo(box.x2 + 6, box.y1);
      ctx.lineTo(box.x2 + 14, box.y1);
      ctx.moveTo(box.x2 + 6, box.y2);
      ctx.lineTo(box.x2 + 14, box.y2);
      ctx.stroke();
      ctx.restore();

      ctx.fillText(labelText, Math.round(box.x1), Math.round(box.y1) - 26);
      ctx.restore();
    }

    let visible = true;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    }, { threshold: 0 });
    observer.observe(wrap);

    let last = 0;
    function step(ts, force) {
      if (!state.width || (!force && (!visible || document.hidden))) return;
      if (!last) last = ts;
      const dt = Math.min((ts - last) / 1000, 0.05);
      last = ts;
      state.sweep += dt;

      const point = targetFor(state.sweep);
      const index = nearestLetter(point.x, point.y);
      state.selected = index;

      if (index >= 0) {
        const letter = state.letters[index];
        const targetBox = {
          x1: letter.box.x1 + letter.offset.x - 6,
          y1: letter.box.y1 + letter.offset.y - 6,
          x2: letter.box.x2 + letter.offset.x + 6,
          y2: letter.box.y2 + letter.offset.y + 6
        };
        if (!state.selection.ready) {
          Object.assign(state.selection, targetBox, { ready: true });
        }
        const ease = state.dragging >= 0 ? 0.02 : 0.08;
        state.selection.x1 = lerp(state.selection.x1, targetBox.x1, ease);
        state.selection.y1 = lerp(state.selection.y1, targetBox.y1, ease);
        state.selection.x2 = lerp(state.selection.x2, targetBox.x2, ease);
        state.selection.y2 = lerp(state.selection.y2, targetBox.y2, ease);
        state.selection.alpha = lerp(state.selection.alpha, 1, 0.1);
      } else {
        state.selection.alpha = lerp(state.selection.alpha, 0, 0.1);
      }

      state.letters.forEach((letter, i) => {
        const isSelected = i === index;
        letter.outline = lerp(letter.outline, isSelected ? 1 : 0, 0.09);
        if (i === state.dragging) return;
        letter.velocity.x += (-320 * letter.offset.x - 22 * letter.velocity.x) * dt;
        letter.velocity.y += (-320 * letter.offset.y - 22 * letter.velocity.y) * dt;
        letter.offset.x += letter.velocity.x * dt;
        letter.offset.y += letter.velocity.y * dt;
      });

      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      ctx.clearRect(0, 0, state.width, state.height);
      ctx.font = weight + " " + state.size + "px headingFont, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";

      state.letters.forEach((letter) => {
        const x = letter.x + letter.offset.x;
        const y = state.baseline + letter.offset.y;
        if (letter.outline < 0.999) {
          ctx.globalAlpha = 1 - letter.outline * 0.88;
          ctx.fillStyle = accentColor;
          ctx.fillText(letter.char, x, y);
        }
        if (letter.outline > 0.01) {
          ctx.save();
          ctx.globalAlpha = letter.outline;
          ctx.setLineDash([4, 2]);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = accentColor;
          ctx.strokeText(letter.char, x, y);
          ctx.restore();
        }
      });
      ctx.globalAlpha = 1;

      if (state.selection.alpha > 0.01) {
        const selectedLetter = state.letters[index];
        drawSelection({ x1: state.selection.x1, y1: state.selection.y1, x2: state.selection.x2, y2: state.selection.y2 }, state.selection.alpha, selectedLetter);
      }
    }

    function animate(ts) {
      requestAnimationFrame(animate);
      step(ts);
    }

    function toLocal(event) {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    wrap.addEventListener("pointermove", (event) => {
      if (event.pointerType !== "mouse") return;
      const point = toLocal(event);
      state.pointer.x = point.x;
      state.pointer.y = point.y;
      state.pointer.inside = true;
      if (state.dragging >= 0) {
        const letter = state.letters[state.dragging];
        letter.offset.x = point.x - state.dragStart.x;
        letter.offset.y = point.y - state.dragStart.y;
      }
    }, { passive: true });
    wrap.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      state.pointer.inside = true;
    }, { passive: true });
    wrap.addEventListener("pointerleave", () => {
      state.pointer.inside = false;
    }, { passive: true });
    wrap.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      const point = toLocal(event);
      const index = nearestLetter(point.x, point.y);
      if (index < 0) return;
      state.dragging = index;
      const letter = state.letters[index];
      state.dragStart.x = point.x - letter.offset.x;
      state.dragStart.y = point.y - letter.offset.y;
      wrap.setPointerCapture?.(event.pointerId);
    }, { passive: true });
    const stopDrag = () => { state.dragging = -1; };
    wrap.addEventListener("pointerup", stopDrag, { passive: true });
    wrap.addEventListener("pointercancel", stopDrag, { passive: true });

    resize();
    step(performance.now(), true);
    requestAnimationFrame(animate);

    return { resize, state, step, setAccent(next) { accentColor = next; } };
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function hexToRgba(hex, alpha) {
    let value = String(hex || "").replace("#", "");
    if (value.length === 3) value = value.split("").map((c) => c + c).join("");
    const number = parseInt(value.slice(0, 6), 16);
    if (Number.isNaN(number)) return "rgba(139, 68, 89, " + alpha + ")";
    return "rgba(" + (number >> 16 & 255) + ", " + (number >> 8 & 255) + ", " + (number & 255) + ", " + alpha + ")";
  }

  /* ------------------------------------------------------------------ */
  /* Rotating "Currently" statuses                                       */
  /* ------------------------------------------------------------------ */
  (function currentStatus() {
    const cards = $$(".hero-currently");
    if (!cards.length) return;
    const statuses = [
      "Open to software engineering roles",
      "Building developer tools",
      "Writing about production systems",
      "Published at IEEE ICIDCA 2025"
    ];
    let index = 0;
    let paused = false;

    function render(animateText) {
      cards.forEach((card) => {
        const paragraph = $(".current-status p", card);
        $$(".current-indicators span", card).forEach((dot, i) => {
          dot.classList.toggle("is-active", i === index);
        });
        if (!paragraph) return;
        if (!animateText || reduced) {
          paragraph.textContent = statuses[index];
          paragraph.style.opacity = "1";
          paragraph.style.transform = "none";
          return;
        }
        paragraph.style.transition = "opacity .28s ease, transform .45s cubic-bezier(.22, 1, .36, 1)";
        paragraph.style.opacity = "0";
        paragraph.style.transform = "translateY(-100%)";
        window.setTimeout(() => {
          paragraph.textContent = statuses[index];
          paragraph.style.transition = "none";
          paragraph.style.transform = "translateY(100%)";
          paragraph.style.opacity = "0";
          window.setTimeout(() => {
            paragraph.style.transition = "opacity .28s ease, transform .45s cubic-bezier(.22, 1, .36, 1)";
            paragraph.style.opacity = "1";
            paragraph.style.transform = "translateY(0)";
          }, 20);
        }, 300);
      });
    }

    window.setInterval(() => {
      if (paused || document.hidden) return;
      index = (index + 1) % statuses.length;
      render(true);
    }, 4200);

    cards.forEach((card) => {
      card.addEventListener("mouseenter", () => { paused = true; });
      card.addEventListener("mouseleave", () => { paused = false; });
      card.addEventListener("focusin", () => { paused = true; });
      card.addEventListener("focusout", () => { paused = false; });
    });
  })();

  /* ------------------------------------------------------------------ */
  /* Target cursor                                                       */
  /* ------------------------------------------------------------------ */
  (function targetCursor() {
    if (!finePointer || reduced) return;
    const layer = document.createElement("div");
    layer.setAttribute("data-target-cursor", "");
    layer.setAttribute("aria-hidden", "true");
    const corners = [0, 90, 180, 270].map(() => {
      const corner = document.createElement("span");
      corner.className = "tc-corner";
      layer.appendChild(corner);
      return corner;
    });
    const dot = document.createElement("span");
    dot.className = "tc-dot";
    layer.appendChild(dot);
    document.body.appendChild(layer);

    const selector = ["a[href]", "button", "[role='button']", "[role='tab']", ".tech-text", "[data-cursor-target]"]
      .map((part) => part + ":not(.site-footer, .site-footer *, .gh-repository, .gh-repository *, .stack-explorer, .stack-explorer *)")
      .join(", ");

    const state = {
      x: -100,
      y: -100,
      seen: false,
      pressed: false,
      target: null,
      angle: 0,
      positions: corners.map(() => ({ x: -100, y: -100 }))
    };
    const size = 32;
    const cornerSize = 12;
    const padding = 6;

    function findTarget(event) {
      const element = event.target.closest ? event.target.closest(selector) : null;
      if (!element) return null;
      if (element.closest("[inert], [hidden], [aria-hidden='true']")) return null;
      return element;
    }

    window.addEventListener("pointermove", (event) => {
      if (event.pointerType && event.pointerType !== "mouse") return;
      state.x = event.clientX;
      state.y = event.clientY;
      if (!state.seen) {
        state.seen = true;
        layer.classList.add("is-visible");
        document.documentElement.setAttribute("data-target-cursor-active", "");
      }
      state.target = findTarget(event);
    }, { passive: true });
    window.addEventListener("pointerdown", () => { state.pressed = true; }, { passive: true });
    window.addEventListener("pointerup", () => { state.pressed = false; }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => {
      state.seen = false;
      layer.classList.remove("is-visible");
      document.documentElement.removeAttribute("data-target-cursor-active");
    });
    window.addEventListener("blur", () => {
      state.seen = false;
      layer.classList.remove("is-visible");
    });

    let last = 0;
    function animate(ts) {
      requestAnimationFrame(animate);
      if (!state.seen || document.hidden) return;
      if (!last) last = ts;
      const dt = Math.min((ts - last) / 1000, 0.05);
      last = ts;

      state.angle += dt * Math.PI;
      let centerX = state.x;
      let centerY = state.y;
      let halfWidth = size / 2;
      let halfHeight = size / 2;
      let radius = cornerSize / 4;
      let rotation = state.angle;

      if (state.target && state.target.isConnected) {
        const rect = state.target.getBoundingClientRect();
        if (rect.width && rect.height) {
          centerX = rect.left + rect.width / 2;
          centerY = rect.top + rect.height / 2;
          halfWidth = rect.width / 2 + padding;
          halfHeight = rect.height / 2 + padding;
          const computed = getComputedStyle(state.target);
          radius = Math.min((parseFloat(computed.borderTopLeftRadius) || 0) + padding, cornerSize);
          rotation = 0;
        }
      }

      const scale = state.pressed ? 0.86 : 1;
      const w = halfWidth * scale;
      const h = halfHeight * scale;
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);
      const base = [[-w, -h], [w, -h], [w, h], [-w, h]];
      corners.forEach((corner, i) => {
        const bx = base[i][0];
        const by = base[i][1];
        const x = centerX + bx * cos - by * sin;
        const y = centerY + bx * sin + by * cos;
        const position = state.positions[i];
        position.x = lerp(position.x, x, 0.28);
        position.y = lerp(position.y, y, 0.28);
        corner.style.transform = "translate3d(" + position.x.toFixed(2) + "px, " + position.y.toFixed(2) + "px, 0) rotate(" + (rotation * 180 / Math.PI + [0, 90, 180, 270][i]) + "deg)";
        corner.style.borderTopLeftRadius = radius.toFixed(2) + "px";
      });

      dot.style.transform = "translate3d(" + state.x + "px, " + state.y + "px, 0) translate(-50%, -50%) scale(" + (state.pressed ? 0.9 : 1) + ")";
    }
    requestAnimationFrame(animate);
  })();

  /* ------------------------------------------------------------------ */
  /* Utility                                                             */
  /* ------------------------------------------------------------------ */
  function debounce(fn, wait) {
    let t;
    return function () {
      clearTimeout(t);
      t = setTimeout(fn, wait);
    };
  }

  function onScroll(fn) {
    let ticking = false;
    const run = () => {
      ticking = false;
      fn();
    };
    const request = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(run);
    };
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    run();
  }

  /* ------------------------------------------------------------------ */
  /* Navigation visibility / surface                                     */
  /* ------------------------------------------------------------------ */
  const navShell = $(".navigation-shell");
  const contactDock = $(".contact-dock");
  const sectionNav = $(".mobile-section-nav");
  let lastScroll = window.scrollY;
  let dockDismissed = false;

  $(".nav-button")?.addEventListener("click", () => {
    document.getElementById("contact")?.scrollIntoView({ behavior: "smooth" });
  });

  $(".contact-dock-dismiss")?.addEventListener("click", () => {
    dockDismissed = true;
    if (contactDock) {
      contactDock.dataset.visible = "false";
      contactDock.setAttribute("aria-hidden", "true");
      contactDock.setAttribute("inert", "");
    }
  });

  onScroll(() => {
    const y = window.scrollY;
    if (navShell) {
      navShell.dataset.visible = String(y < 90 || y < lastScroll - 4);
      const shipping = $("#shipping");
      const inShipping = shipping && y > shipping.offsetTop - 120 && y < shipping.offsetTop + shipping.offsetHeight - 80;
      navShell.dataset.surface = inShipping ? "showcase" : "hero";
    }
    if (contactDock && !dockDismissed) {
      const visible = y > window.innerHeight * 0.7;
      contactDock.dataset.visible = String(visible);
      contactDock.setAttribute("aria-hidden", String(!visible));
      if (visible) contactDock.removeAttribute("inert");
      else contactDock.setAttribute("inert", "");
    }
    if (sectionNav) {
      const visible = y > window.innerHeight * 0.7;
      sectionNav.dataset.visible = String(visible);
      sectionNav.setAttribute("aria-hidden", String(!visible));
      if (visible) sectionNav.removeAttribute("inert");
      else sectionNav.setAttribute("inert", "");
      const targets = ["shipping", "works", "about", "experience", "contact"];
      let current = targets[0];
      targets.forEach((id) => {
        const section = document.getElementById(id);
        if (section && section.getBoundingClientRect().top <= window.innerHeight * 0.45) current = id;
      });
      $$("a", sectionNav).forEach((link) => {
        const match = link.getAttribute("href") === "#" + current;
        link.classList.toggle("is-active", match);
        if (match) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }
    lastScroll = y;
  });

  /* ------------------------------------------------------------------ */
  /* Scroll reveals                                                      */
  /* ------------------------------------------------------------------ */
  $$("[data-enabled='false']").forEach((el) => el.setAttribute("data-enabled", "true"));

  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      if (el.classList.contains("reveal-word-mask")) el.dataset.visible = "true";
      if (el.classList.contains("fade-reveal")) el.dataset.visible = "true";
      if (el.classList.contains("stack-entrance")) el.dataset.entered = "true";
      revealObserver.unobserve(el);
    });
  }, { threshold: 0.08, rootMargin: "0px 0px -6% 0px" });

  $$(".reveal-word-mask, .fade-reveal, .stack-entrance").forEach((el) => revealObserver.observe(el));

  // A scroll-based pass keeps reveals reliable even where IntersectionObserver
  // delivery is delayed (background tabs, older embedded browsers).
  function revealInView() {
    const vh = window.innerHeight;
    $$(".reveal-word-mask:not([data-visible='true']), .fade-reveal:not([data-visible='true'])").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < vh * 0.94 && r.bottom > 0) el.dataset.visible = "true";
    });
    $$(".stack-entrance:not([data-entered='true'])").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < vh * 0.94 && r.bottom > 0) el.dataset.entered = "true";
    });
    $$(".experience-role h3").forEach((h) => {
      if (h.classList.contains("is-inview")) return;
      const r = h.getBoundingClientRect();
      if (r.top < vh * 0.9 && r.bottom > 0) h.classList.add("is-inview");
    });
  }
  onScroll(revealInView);
  window.setTimeout(revealInView, 400);
  window.setTimeout(revealInView, 1600);

  // About paragraph word-by-word scroll reveal
  const scrollParagraphs = $$(".scroll-text-reveal").map((el) => ({
    el,
    words: $$(".scroll-text-reveal-word", el)
  }));
  function updateScrollWords() {
    const vh = window.innerHeight;
    scrollParagraphs.forEach(({ el, words }) => {
      if (!words.length) return;
      const rect = el.getBoundingClientRect();
      const total = rect.height + vh * 0.55;
      const progress = clamp((vh * 0.9 - rect.top) / total, 0, 1);
      const n = words.length;
      words.forEach((word, i) => {
        const start = (i / n) * 0.55;
        const local = clamp((progress - start) / 0.32, 0, 1);
        word.style.opacity = String(0.18 + 0.82 * local);
      });
    });
  }
  onScroll(updateScrollWords);

  // Experience timeline
  const expSection = $(".experience-section");
  const expFill = $(".experience-track-fill");
  const expTip = $(".experience-track-tip");
  const expHeadings = $$(".experience-role h3");
  const headingObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-inview");
        headingObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.35 });
  expHeadings.forEach((h) => headingObserver.observe(h));

  function updateExperience() {
    if (!expSection || !expFill) return;
    const rect = expSection.getBoundingClientRect();
    const vh = window.innerHeight;
    const progress = clamp((vh * 0.72 - rect.top) / (rect.height * 0.8), 0, 1);
    expFill.style.transform = "scaleY(" + progress + ")";
    if (expTip) expTip.style.top = progress * 100 + "%";
  }
  onScroll(updateExperience);

  /* ------------------------------------------------------------------ */
  /* Ribbon marquees                                                     */
  /* ------------------------------------------------------------------ */
  const ribbons = $$("[data-ribbon-track]").map((track) => ({
    track,
    x: 0,
    dir: track.dataset.ribbonTrack === "dark" ? 1 : -1,
    speed: track.dataset.ribbonTrack === "dark" ? 42 : 34
  }));

  function updateRibbons(dt) {
    ribbons.forEach((r) => {
      const width = r.track.scrollWidth / 2;
      if (!width) return;
      r.x += r.dir * r.speed * dt;
      if (r.x <= -width) r.x += width;
      if (r.x >= 0) r.x -= width;
      r.track.style.transform = "translate3d(" + r.x + "px,0,0)";
    });
  }

  /* ------------------------------------------------------------------ */
  /* Shipping scroll sequence                                            */
  /* ------------------------------------------------------------------ */
  const shippingSeq = $(".shipping-showcase-sequence");
  const shippingStage = $(".shipping-showcase-stage");
  const shippingSurfaces = $(".shipping-showcase-surfaces");
  const shipLayers = $$(".shipping-showcase-layer");
  const shipArticles = $$("[data-shipping-ambient]");
  const enveloCards = $$(".envelo-card-position");
  const ghostInner = $(".ghost-showcase-inner");
  const shippingThresholds = [0.24, 0.46, 0.66];

  function stackedShipping() {
    return window.innerWidth <= 760 || reduced;
  }

  function activateShippingAssets(index) {
    if (index >= 1) {
      enveloCards.forEach((card, i) => {
        card.style.opacity = "1";
        card.style.transform = "translateY(0)" + (i === 0 ? " rotate(-10deg)" : i === 2 ? " rotate(10deg)" : "");
      });
    }
    if (index >= 3 && ghostInner) {
      ghostInner.style.opacity = "1";
      ghostInner.style.transform = "translateY(0)";
    }
  }

  const projectRail = $(".shipping-project-rail");
  function updateRail(index) {
    if (!projectRail) return;
    const counts = $$(".shipping-project-count", projectRail);
    if (counts[0]) counts[0].textContent = String(index + 1).padStart(2, "0");
    $$(".shipping-project-icon", projectRail).forEach((icon, i) => {
      icon.dataset.active = String(i === index);
    });
  }

  function updateShipping() {
    if (!shippingSeq || !shippingStage) return;
    const stacked = stackedShipping();
    if (stacked) {
      shipLayers.forEach((layer) => {
        layer.style.clipPath = "none";
        layer.removeAttribute("inert");
        layer.setAttribute("aria-hidden", "false");
      });
      if (shippingSurfaces) shippingSurfaces.style.clipPath = "none";
      activateShippingAssets(3);
      shipArticles.forEach((el) => (el.dataset.shippingAmbient = "playing"));
      updateRail(3);
      return;
    }

    const total = shippingSeq.offsetHeight - window.innerHeight;
    const progress = clamp(-shippingSeq.getBoundingClientRect().top / total, 0, 1);

    shipLayers.forEach((layer, i) => {
      // The first layer is the base surface and is never clipped away.
      if (i === 0) return;
      const at = shippingThresholds[i - 1];
      if (at === undefined) return;
      const radius = clamp((progress - at) / 0.1, 0, 1) * 165;
      layer.style.clipPath = "circle(" + radius + "vmax at 8.5% 22%)";
      const active = radius > 0;
      layer.setAttribute("aria-hidden", String(!active));
      if (active) layer.removeAttribute("inert");
      else layer.setAttribute("inert", "");
      if (active) activateShippingAssets(i);
    });

    let active = 0;
    shippingThresholds.forEach((at, i) => {
      if (progress >= at) active = i + 1;
    });
    shipArticles.forEach((el, i) => (el.dataset.shippingAmbient = i === active ? "playing" : "paused"));
    updateRail(active);

    if (shippingSurfaces) {
      const q = clamp(progress / 0.18, 0, 1);
      shippingSurfaces.style.clipPath =
        "inset(0% " + (4 * (1 - q)).toFixed(2) + "% round " + (42 * (1 - q)).toFixed(1) + "px)";
    }
  }
  onScroll(updateShipping);

  /* ------------------------------------------------------------------ */
  /* Reelical demo                                                       */
  /* ------------------------------------------------------------------ */
  (function reelical() {
    const screen = $(".reelical-screen");
    const demo = $(".reelical-demo", screen);
    if (!screen || !demo) return;
    function fit() {
      const scale = screen.clientWidth / 800;
      demo.style.transform = "scale(" + scale + ")";
    }
    fit();
    window.addEventListener("resize", debounce(fit, 120));

    const figure = $(".tighten-showcase-module__iluNdW__demo");
    const action = $(".tighten-showcase-module__iluNdW__action");
    const clips = $(".tighten-showcase-module__iluNdW__clips");
    const quiet = $$(".tighten-showcase-module__iluNdW__clip[data-quiet='true']");
    if (!figure || !action) return;

    let cycleTimer;
    function runCycle() {
      if (!figure.isConnected) return;
      if (reduced) {
        figure.dataset.playing = "false";
        return;
      }
      figure.dataset.playing = "true";
      action.dataset.pressed = "true";
      if (clips) clips.dataset.highlight = "true";
      window.setTimeout(() => { action.dataset.pressed = "false"; }, 420);
      window.setTimeout(() => {
        quiet.forEach((clip) => (clip.dataset.cut = "true"));
      }, 1500);
      window.setTimeout(() => {
        quiet.forEach((clip) => (clip.dataset.cut = "false"));
        if (clips) clips.dataset.highlight = "false";
      }, 3600);
    }
    const demoObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          runCycle();
          clearInterval(cycleTimer);
          cycleTimer = window.setInterval(runCycle, 6400);
        } else {
          clearInterval(cycleTimer);
          figure.dataset.playing = "false";
        }
      });
    }, { threshold: 0.35 });
    demoObserver.observe(figure);

    $$(".reelical-demo-controls button").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$(".reelical-demo-controls button").forEach((b) => b.setAttribute("aria-pressed", "false"));
        btn.setAttribute("aria-pressed", "true");
      });
    });
  })();

  /* ------------------------------------------------------------------ */
  /* Stack tabs                                                          */
  /* ------------------------------------------------------------------ */
  const STACK = {
    Languages: [["Python", 90], ["Java", 86], ["C", 80], ["SQL", 84]],
    Frontend: [["React", 92], ["Next.js", 90], ["TypeScript", 88], ["Tailwind CSS", 84]],
    "Backend & Data": [["Node.js", 86], ["FastAPI", 85], ["PostgreSQL", 84], ["MongoDB", 80]],
    "AI & Agents": [["OpenAI API", 86], ["RAG pipelines", 84], ["LiteLLM", 82], ["Langfuse", 78]],
    "DevOps & Cloud": [["Git", 90], ["GitHub", 90], ["Docker", 84], ["AWS", 80], ["Jira", 78], ["Datadog", 76], ["Splunk", 72]],
    "Data Analytics": [["Pandas", 88], ["NumPy", 85], ["Matplotlib", 82], ["Power BI", 78], ["Tableau", 75], ["Scikit-learn", 80]]
  };

  (function stack() {
    const section = $("#stack");
    if (!section) return;
    const categories = $$(".stack-category", section);
    const panel = $(".stack-proficiency", section);
    const title = $(".stack-proficiency-title h3", section);
    const count = $(".stack-proficiency-title > span", section);
    const ratings = $(".stack-ratings", section);
    const toolboxLabel = $(".stack-toolbox > .stack-eyebrow strong", section);
    const tools = $$(".stack-toolbox-items button", section);
    const radar = $(".stack-radar", section);
    const centerCount = $(".stack-sphere-core text", section);
    const sectors = $$(".stack-sector", section);
    const guides = $$(".stack-guide", section);
    const disciplineKeys = ["mobile", "frontend", "backend", "ai", "tools", "data"];
    const points = $$(".stack-point", section);
    // Node coordinates measured from the live site: every discipline rotates the
    // tool dots into its own arrangement around the sphere.
    const POINT_POSITIONS = {
      mobile: [
        [250.771, 308.791],
        [272.905, 239.801],
        [326.309, 322.25],
        [424.885, 313.699],
        [479.531, 291.345],
        [444.74, 383.419],
        [495.661, 379.223],
        [466.296, 448.867],
        [474.639, 467.612],
        [404.56, 495.421],
        [392.825, 518.729],
        [317.774, 527.498],
        [264.99, 525.007],
        [261.294, 503.473],
        [200.066, 488.294],
        [184.572, 440.926],
        [140.312, 384.213],
        [212.933, 396.447]
      ],
      frontend: [
        [145.23, 233.261],
        [180.084, 170.623],
        [196.712, 240.021],
        [291.818, 239.158],
        [364.008, 232.557],
        [309.024, 313.522],
        [379.775, 327.267],
        [355.885, 401.576],
        [398.335, 444.36],
        [299.852, 448.103],
        [324.232, 494.896],
        [248.893, 496.059],
        [235.626, 513.326],
        [181.871, 457.778],
        [156.498, 458.326],
        [118.7, 392.035],
        [100.74, 344.148],
        [118.127, 329.177]
      ],
      backend: [
        [206.941, 124.914],
        [253.828, 98.095],
        [266.963, 116.821],
        [364.748, 130.339],
        [432.351, 155.075],
        [363.234, 184.443],
        [422.983, 225.656],
        [376.632, 279.765],
        [394.153, 349.935],
        [305.163, 308.258],
        [302.523, 379.876],
        [226.17, 366.69],
        [192.023, 413.385],
        [173.002, 317.16],
        [132.602, 346.231],
        [121.295, 270.987],
        [105.297, 257.739],
        [149.393, 198.845]
      ],
      ai: [
        [264.713, 118.411],
        [265.397, 96.68],
        [341.341, 108.851],
        [431.6, 123.6],
        [475.007, 151.178],
        [469.481, 173.527],
        [514.149, 216.579],
        [505.178, 266.518],
        [514.928, 337.551],
        [459.577, 291.95],
        [451.592, 364.082],
        [383.764, 349.657],
        [329.989, 398.238],
        [325.316, 300.463],
        [260.512, 331.903],
        [235.149, 258.122],
        [175.771, 249.371],
        [252.242, 187.302]
      ],
      tools: [
        [357.892, 209.644],
        [354.46, 151.219],
        [430.239, 213.872],
        [499.028, 215.692],
        [519.364, 214.746],
        [522.97, 289.263],
        [541.096, 308.762],
        [525.019, 382.287],
        [505.426, 431.996],
        [484.004, 427.305],
        [449.687, 480.703],
        [399.947, 479.2],
        [331.908, 502.736],
        [367.19, 437.229],
        [294.852, 443.192],
        [296.656, 372.501],
        [238.605, 329.207],
        [333.962, 305.321]
      ],
      data: [
        [357.892, 209.644],
        [354.46, 151.219],
        [430.239, 213.872],
        [499.028, 215.692],
        [519.364, 214.746],
        [522.97, 289.263],
        [541.096, 308.762],
        [525.019, 382.287],
        [505.426, 431.996],
        [484.004, 427.305],
        [449.687, 480.703],
        [399.947, 479.2],
        [331.908, 502.736],
        [367.19, 437.229],
        [294.852, 443.192],
        [296.656, 372.501],
        [238.605, 329.207],
        [333.962, 305.321]
      ]
    };
    points.forEach((point) => {
      const parts = (point.getAttribute("aria-label") || "").split(", ").map((part) => part.trim());
      point.dataset.tool = parts[0] || "";
      point.dataset.discipline = parts[parts.length - 1] || "";
    });

    function render(name, accent, discipline) {
      const list = STACK[name] || [];
      if (title) title.textContent = name;
      if (count) count.textContent = list.length + " in focus";
      if (toolboxLabel) toolboxLabel.textContent = name;
      section.style.setProperty("--stack-accent", accent);
      if (radar) radar.style.setProperty("--radar-accent", accent);
      if (ratings) {
        ratings.innerHTML = list.map(([label, value]) =>
          '<button type="button" class="stack-rating" aria-label="' + label + ", " + value + ' percent">' +
            "<span>" + label + "<b>" + value + "<small>%</small></b></span>" +
            '<span class="stack-rating-track" aria-hidden="true"><i style="width:' + value + '%"></i></span>' +
          "</button>"
        ).join("");
        const fresh = $$(".stack-rating", ratings);
        fresh.forEach((btn) => {
          btn.addEventListener("click", () => {
            fresh.forEach((b) => b.classList.remove("is-selected"));
            btn.classList.add("is-selected");
          });
        });
      }

      let disciplineCount = 0;
      tools.forEach((tool) => {
        const color = getComputedStyle(tool).getPropertyValue("--tool-color").trim();
        const belongs = !!color && color.toLowerCase() === accent.toLowerCase();
        if (belongs) disciplineCount += 1;
        tool.classList.toggle("is-active", belongs);
        tool.classList.remove("is-selected");
        tool.setAttribute("aria-pressed", "false");
      });
      if (centerCount) centerCount.textContent = String(disciplineCount);

      // Keep the globe in sync with the selected discipline.
      sectors.forEach((sector) => {
        sector.classList.toggle("is-active", sector.getAttribute("data-sector") === discipline);
      });
      guides.forEach((guide) => {
        guide.classList.toggle("is-active", guide.getAttribute("data-group") === discipline);
      });

      const layout = POINT_POSITIONS[discipline] || [];
      points.forEach((point, index) => {
        const position = layout[index];
        if (position) point.setAttribute("transform", "translate(" + position[0] + " " + position[1] + ")");
        point.setAttribute("opacity", "1");
        point.setAttribute("pointer-events", "auto");
        point.setAttribute("tabindex", "0");
        point.classList.toggle("is-active", point.dataset.discipline === name);
      });
    }

    function activateCategory(btn) {
      if (!btn) return;
      const name = btn.querySelector("strong")?.textContent.trim();
      if (!name) return;
      categories.forEach((b) => {
        b.classList.remove("is-active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("is-active");
      btn.setAttribute("aria-pressed", "true");
      render(
        name,
        getComputedStyle(btn).getPropertyValue("--category-color").trim(),
        disciplineKeys[categories.indexOf(btn)]
      );
    }

    categories.forEach((btn) => {
      btn.addEventListener("click", () => activateCategory(btn));
    });

    // The globe labels are real controls in the original too: click or Enter/Space.
    guides.forEach((guide) => {
      const target = () => categories[disciplineKeys.indexOf(guide.getAttribute("data-group"))];
      guide.addEventListener("click", () => activateCategory(target()));
      guide.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activateCategory(target());
        }
      });
    });

    // Toolbox chips select a single tool, announce it as pressed,
    // and also switch the active category to match the chip's colour.
    const colorToCategoryIndex = {
      "#8b5cf6": 0, // Languages
      "#3498ee": 1, // Frontend
      "#28b893": 2, // Backend & Data
      "#f87935": 3, // AI & Agents
      "#e05d91": 4, // DevOps & Cloud
      "#f0a500": 5  // Data Analytics
    };

    tools.forEach((tool) => {
      tool.addEventListener("click", () => {
        tools.forEach((other) => {
          other.classList.remove("is-selected");
          other.setAttribute("aria-pressed", "false");
        });
        tool.classList.add("is-selected");
        tool.setAttribute("aria-pressed", "true");

        // Activate the matching category so the globe and ratings update.
        const color = tool.style.getPropertyValue("--tool-color").trim().toLowerCase();
        const idx = colorToCategoryIndex[color];
        if (idx !== undefined && categories[idx]) {
          activateCategory(categories[idx]);
        }
      });
    });

    // Start from the server-rendered Frontend state.
    render("Frontend", "#3498ee", "frontend");
  })();

  /* ------------------------------------------------------------------ */
  /* GitHub contribution tooltip                                         */
  /* ------------------------------------------------------------------ */
  (function github() {
    const grid = $(".gh-day-grid");
    if (!grid) return;
    const tooltip = $(".gh-day-tooltip");
    const card = $(".gh-calendar-card");
    if (!tooltip || !card) return;

    function show(day) {
      tooltip.textContent = day.getAttribute("aria-label") || "";
      tooltip.hidden = false;
      const cardRect = card.getBoundingClientRect();
      const rect = day.getBoundingClientRect();
      tooltip.style.left = rect.left - cardRect.left + rect.width / 2 + "px";
      tooltip.style.top = rect.top - cardRect.top - 8 + "px";
      $$(".gh-day.is-hovered").forEach((d) => d.classList.remove("is-hovered"));
      day.classList.add("is-hovered");
    }
    function hide() {
      tooltip.hidden = true;
      $$(".gh-day.is-hovered").forEach((d) => d.classList.remove("is-hovered"));
    }
    $$(".gh-day", grid).forEach((day) => {
      day.addEventListener("mouseenter", () => show(day));
      day.addEventListener("focus", () => show(day));
      day.addEventListener("mouseleave", hide);
      day.addEventListener("blur", hide);
    });
  })();

  /* ------------------------------------------------------------------ */
  /* Contact copy                                                        */
  /* ------------------------------------------------------------------ */
  (function contact() {
    const button = $(".contact-copy");
    const status = $(".contact-copy-status");
    if (!button || !status) return;
    const email = "amitprasad01042003@gmail.com";
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(email);
        status.textContent = "Copied to clipboard.";
      } catch (e) {
        status.textContent = email;
      }
      window.setTimeout(() => (status.textContent = ""), 2400);
    });
  })();

  /* ------------------------------------------------------------------ */
  /* Mobile menu                                                         */
  /* ------------------------------------------------------------------ */
  (function mobileMenu() {
    const toggle = $(".mobile-menu-toggle");
    const dialog = $("#mobile-navigation");
    const close = $(".mobile-menu-close");
    if (!toggle || !dialog || !close) return;
    const surface = $(".mobile-menu-surface", dialog);
    const options = $$(".mobile-menu-option", dialog);

    function open() {
      const rect = toggle.getBoundingClientRect();
      dialog.style.setProperty("--menu-origin-x", rect.left + rect.width / 2 + "px");
      dialog.style.setProperty("--menu-origin-y", rect.top + rect.height / 2 + "px");
      dialog.showModal();
      dialog.dataset.phase = "opening";
      toggle.setAttribute("aria-expanded", "true");
      const radius = Math.hypot(window.innerWidth, window.innerHeight);
      if (surface) surface.style.clipPath =
        "circle(" + radius + "px at var(--menu-origin-x) var(--menu-origin-y))";
      options.forEach((option, i) => {
        option.style.transition = "transform .6s cubic-bezier(.22,1,.36,1) " + (0.06 + i * 0.05) + "s";
        option.style.transform = "translateY(0)";
      });
      $(".mobile-menu-body", dialog)?.removeAttribute("inert");
      window.setTimeout(() => (dialog.dataset.phase = "open"), 520);
    }

    function closeMenu() {
      dialog.dataset.phase = "closing";
      options.forEach((option) => (option.style.transform = "translateY(115%)"));
      if (surface) surface.style.clipPath = "circle(0px at var(--menu-origin-x) var(--menu-origin-y))";
      toggle.setAttribute("aria-expanded", "false");
      window.setTimeout(() => {
        dialog.close();
        dialog.dataset.phase = "closed";
      }, 420);
    }

    toggle.addEventListener("click", open);
    close.addEventListener("click", closeMenu);
    $$("a[href^='#']", dialog).forEach((link) => link.addEventListener("click", closeMenu));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeMenu();
    });
  })();

  /* ------------------------------------------------------------------ */
  /* Gita overlay                                                        */
  /* ------------------------------------------------------------------ */
  (function gita() {
    const triggers = $$(".gita-trigger, .gita-menu-card");
    if (!triggers.length) return;
    const verses = [
      {
        shloka: "दुःखेष्वनुद्विग्नमनाः\nसुखेषु विगतस्पृहः ।\nवीतरागभयक्रोधः\nस्थितधीर्मुनिरुच्यते ॥",
        meaning: "A steady sage is undisturbed by sorrow, free of craving for pleasure, and released from attachment, fear, and anger.",
        reference: "CHAPTER 2 · VERSE 56"
      },
      {
        shloka: "कर्मण्येवाधिकारस्ते\nमा फलेषु कदाचन ।\nमा कर्मफलहेतुर्भूर्मा\nते सङ्गोऽस्त्वकर्मणि ॥",
        meaning: "Your right is to action, never to its fruits. Let the results neither be your motive nor draw you into inaction.",
        reference: "CHAPTER 2 · VERSE 47"
      },
      {
        shloka: "यतो यतो निश्चरति\nमनश्चञ्चलमस्थिरम् ।\nततस्ततो नियम्यैतद्-\nआत्मन्येव वशं नयेत् ॥",
        meaning: "Whenever the restless mind wanders, patiently bring it back, again and again, to rest in the Self.",
        reference: "CHAPTER 6 · VERSE 26"
      }
    ];

    let index = 0;
    const overlay = document.createElement("div");
    overlay.className = "agita-overlay";
    overlay.dataset.open = "false";
    overlay.innerHTML =
      '<div class="agita-card" role="dialog" aria-modal="true" aria-label="A verse from the Bhagavad Gita">' +
        '<button class="agita-close" type="button" aria-label="Close">' +
          '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 5 10 10m0-10L5 15" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' +
        "</button>" +
        '<p class="agita-kicker">Bhagavad Gita · श्रीमद्भगवद्गीता</p>' +
        '<p class="agita-sanskrit"></p>' +
        '<p class="agita-verse"></p>' +
        '<p class="agita-meaning"></p>' +
        '<p class="agita-kicker agita-reference"></p>' +
        '<button class="agita-next" type="button">Another verse <span aria-hidden="true">→</span></button>' +
      "</div>";
    document.body.appendChild(overlay);

    const card = $(".agita-card", overlay);
    const shloka = $(".agita-sanskrit", overlay);
    const meaning = $(".agita-meaning", overlay);
    const reference = $(".agita-reference", overlay);
    const next = $(".agita-next", overlay);
    const closeBtn = $(".agita-close", overlay);

    function render() {
      const verse = verses[index % verses.length];
      shloka.textContent = verse.shloka;
      meaning.textContent = verse.meaning;
      reference.textContent = verse.reference;
    }
    function open() {
      index = Math.floor(Math.random() * verses.length);
      render();
      overlay.style.display = "grid";
      window.setTimeout(() => (overlay.dataset.open = "true"), 16);
      closeBtn.focus();
      document.body.style.overflow = "hidden";
    }
    function close() {
      overlay.dataset.open = "false";
      document.body.style.overflow = "";
      window.setTimeout(() => { overlay.style.display = "none"; }, 260);
    }
    triggers.forEach((trigger) => trigger.addEventListener("click", open));
    closeBtn.addEventListener("click", close);
    overlay.addEventListener("click", (event) => { if (!card.contains(event.target)) close(); });
    next.addEventListener("click", () => { index++; render(); });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && overlay.dataset.open === "true") close();
    });
    overlay.style.display = "none";
  })();

  /* ------------------------------------------------------------------ */
  /* Main animation loop                                                 */
  /* ------------------------------------------------------------------ */
  let previous = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    if (!previous) previous = ts;
    const dt = Math.min((ts - previous) / 1000, 0.05);
    previous = ts;
    if (document.hidden) return;
    updateRibbons(dt);
  }
  requestAnimationFrame(loop);

  initTechText();
  window.__replica = { refreshTechText, updateShipping, updateRibbons, updateScrollWords, updateExperience, revealInView, techTexts };
  document.fonts?.ready.then(refreshTechText);
  window.setTimeout(refreshTechText, 300);

  document.addEventListener("replica:welcome-done", () => {
    refreshTechText();
  });
})();
