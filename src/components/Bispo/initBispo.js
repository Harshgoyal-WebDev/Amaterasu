// Ported from studio-site/public/app.js. Same behaviour, with three changes for living inside a React route:
//  - everything is queried and appended inside `root` (the .bispo wrapper) instead of the whole document,
//  - project data comes in as an argument instead of fetch("/api/projects"),
//  - every listener, observer, animation loop, WebGL context and Lenis instance is torn down by the returned
//    cleanup, so client-side navigation (and React StrictMode's double mount in dev) leaves nothing running.
import Lenis from "lenis";

export function initBispo(root, data) {
  let alive = true;
  const cleanups = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); };
  const watch = (observer) => { cleanups.push(() => observer.disconnect()); return observer; };
  const raf = (fn) => requestAnimationFrame((t) => { if (alive) fn(t); }); // loops stop by themselves after cleanup

  const $ = (s) => root.querySelector(s);
  const $$ = (s) => root.querySelectorAll(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(); // "cafe" finds "Café"
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // Lenis smooth scrolling (off for reduced motion). One loop drives Lenis first, then everything else that reads
  // the scroll position in the same frame (the WebGL cards), so images and captions never drift apart.
  // syncTouch: touch scrolling (with momentum) also runs in this loop, so on phones the WebGL cards stay locked to the
  // page and read a smooth scroll speed, the same as on desktop
  const lenis = !reduced ? new Lenis({ lerp: 0.1, syncTouch: true }) : null;
  if (lenis) {
    raf(function tick(t) { lenis.raf(t); raf(tick); });
    cleanups.push(() => lenis.destroy());
  }
  const scrollToEl = (el) => (lenis ? lenis.scrollTo(el, { offset: -90 }) : el.scrollIntoView({ behavior: reduced ? "auto" : "smooth" }));

  const matches = (p, f) => (!f.tag || p.tags.includes(f.tag)) && (!f.client || p.client === f.client)
    && (!f.q || fold(`${p.client} ${p.title} ${p.tags.join(" ")}`).includes(fold(f.q)));
  console.assert(matches({ client: "Morro Café", title: "", tags: ["Design"] }, { tag: "Design", q: "cafe" })
    && !matches({ client: "Lume", title: "", tags: ["Digital"] }, { tag: "Design" }), "filter self-check");

  // Filters live in the URL, scroll position in sessionStorage: Back from a project restores both.
  const params = new URLSearchParams(location.search);
  const state = { tag: params.get("tag") || "", client: params.get("client") || "", q: params.get("q") || "", view: params.get("view") === "clients" ? "clients" : "" };
  const prevRestoration = history.scrollRestoration;
  history.scrollRestoration = "manual";
  cleanups.push(() => { history.scrollRestoration = prevRestoration; });
  on(window, "pagehide", () => store.set("bispo-y", scrollY));

  let projects = [];
  // Project pages (/bispo/projects/<slug>) are built in the original but switched off: cards, the hero caption and
  // search results don't link to them. Set to true to link them again (the route would need porting too).
  const PAGES = false;
  const pageHref = (slug) => `/bispo/projects/${esc(slug)}`;
  const chip = (label, kind, value, cls = "") =>
    `<button class="chip ${cls}" data-${kind}="${esc(value)}" aria-pressed="false">${esc(label)}</button>`;
  // Rows of three equal cards; a leftover pair shares the last row, a single leftover stays one-third wide (never full width).
  const slot = (k, n) => (n % 3 === 2 && k >= n - 2 ? "half" : "third");
  console.assert(slot(0, 3) === "third" && slot(3, 5) === "half" && slot(2, 5) === "third" && slot(3, 4) === "third" && slot(0, 2) === "half" && slot(0, 1) === "third" && slot(12, 14) === "half", "layout self-check");
  // Each letter in its own span so the hover can roll them one after another (screen readers use the h3's aria-label)
  const roll = (s) => [...s].map((ch, i) => `<span aria-hidden="true" style="--i:${i}">${ch === " " ? "&nbsp;" : esc(ch)}</span>`).join("");


  // Hero: the time bar's CSS animation drives the timing; when a segment fills, the next project comes up.
  const hero = $("#hero");
  // While the hero is scrolled out of view, pause its video and the slide timer (no decoding or animating unseen);
  // both pick up where they left off on the way back
  watch(new IntersectionObserver(([e]) => {
    hero.classList.toggle("offscreen", !e.isIntersecting);
    const v = $("#slides").children[slide];
    if (v?.tagName === "VIDEO" && !reduced) e.isIntersecting ? v.play().catch(() => {}) : v.pause();
  })).observe(hero);
  let featured = [], slide = 0;
  function show(i) {
    slide = (i + featured.length) % featured.length;
    [...$(".blurs").children].forEach((el, j) => el.classList.toggle("on", j === slide));
    [...$("#slides").children].forEach((el, j) => {
      el.classList.toggle("on", j === slide);
      if (el.tagName !== "VIDEO") return;
      // Only the visible video plays, from the start; reduced motion keeps its poster
      if (j === slide && !reduced && !hero.classList.contains("offscreen")) { el.currentTime = 0; el.play().catch(() => {}); } else el.pause();
    });
    [...$("#segs").children].forEach((seg, j) => {
      seg.classList.remove("active");
      seg.classList.toggle("done", j < slide);
      seg.setAttribute("aria-current", j === slide);
    });
    const active = $("#segs").children[slide];
    void active.offsetWidth; // restart the fill animation
    active.classList.add("active");
    // Caption: project name, one-line description and slide number, faded in fresh each slide
    const p = featured[slide], pad = (n) => String(n).padStart(2, "0");
    if (PAGES) $("#now").href = pageHref(p.slug); else $("#now").removeAttribute("href");
    $("#now-client").textContent = p.client;
    $("#now-title").textContent = p.title;
    $("#now-cur").textContent = pad(slide + 1); // only the current number changes; the total stays put
    $("#now-total").textContent = pad(featured.length);
    if (!reduced) {
      const ease = { duration: 600, easing: "cubic-bezier(.16, 1, .3, 1)" };
      $("#now").animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], ease);
      $("#now-cur").animate([{ opacity: 0, transform: "translateY(60%)" }, { opacity: 1, transform: "none" }], ease);
    }
  }
  on($("#segs"), "animationend", () => show(slide + 1));
  on($("#segs"), "click", (e) => { const s = e.target.closest(".seg"); if (s) show([...$("#segs").children].indexOf(s)); });
  on($("#prev"), "click", () => show(slide - 1));
  on($("#next"), "click", () => show(slide + 1));
  // Click the left/right edge of the hero to go back/forward; swipe on touch
  const onHeroControl = (t) => t.closest("a, button, .timebar");
  let swipeX = null, swiped = false;
  on(hero, "pointerdown", (e) => { if (e.pointerType !== "mouse") swipeX = e.clientX; });
  on(hero, "pointerup", (e) => {
    swiped = swipeX !== null && Math.abs(e.clientX - swipeX) > 50;
    if (swiped) show(slide + (e.clientX < swipeX ? 1 : -1));
    swipeX = null;
  });
  on(hero, "pointercancel", () => { swipeX = null; });
  // Mouse over the outer 40% of the hero on each side: the cursor becomes a "Prev" / "Next" label that sits on the pointer
  // with a short ease (smooth, not rigid, never drifting off). Links, buttons, the time bar and the middle 20% keep the normal cursor.
  const EDGE = 0.4; // Prev/Next zones: the outer 40% on each side
  const heroSide = (e) => {
    if (onHeroControl(e.target)) return 0;
    const r = hero.getBoundingClientRect(), u = (e.clientX - r.left) / r.width;
    return u < EDGE ? -1 : u > 1 - EDGE ? 1 : 0;
  };
  if (matchMedia("(pointer: fine)").matches) {
    const label = document.createElement("span");
    label.className = "hero-cursor";
    label.setAttribute("aria-hidden", "true");
    root.append(label);
    cleanups.push(() => label.remove());
    let x = 0, y = 0, tx = 0, ty = 0, shown = false, rafId = 0, last = 0;
    const tick = (t) => {
      const k = 1 - Math.exp(-Math.min(Math.max(t - last, 0), 50) / 40); // time-based easing: same glide at 60 and 120 Hz (a frame can be stamped before the event that started it)
      last = t;
      x += (tx - x) * k; y += (ty - y) * k;
      label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      rafId = Math.abs(tx - x) + Math.abs(ty - y) > 0.1 ? raf(tick) : 0; // idle when settled
    };
    const setLabel = (v) => { shown = v; hero.classList.toggle("text-cursor", v); label.classList.toggle("on", v); };
    on(hero, "pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const side = heroSide(e);
      if (!side) return setLabel(false);
      if (!shown) { x = e.clientX; y = e.clientY; label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; } // appear at the pointer, don't slide in from the last spot
      setLabel(true);
      label.textContent = side < 0 ? "Prev" : "Next";
      tx = e.clientX; ty = e.clientY;
      if (!rafId) { last = performance.now(); rafId = raf(tick); }
    });
    on(hero, "pointerleave", () => setLabel(false));
    on(window, "scroll", () => setLabel(false), { passive: true }); // the label would otherwise hang where the mouse was
  }
  on(hero, "click", (e) => {
    if (swiped) { swiped = false; return; }
    const side = heroSide(e);
    if (side) show(slide + side); // only the Prev/Next zones change the slide
  });

  // Grid + filters
  function render() {
    if (state.client) state.view = ""; // picking a client (card, chip or dropdown) always shows their projects
    const clientsView = state.view === "clients";
    $("#grid").classList.remove("enter");
    const list = clientsView ? [] : projects.map((p, i) => [p, i]).filter(([p]) => matches(p, state));
    $("#grid").hidden = clientsView;
    $("#clients").hidden = !clientsView;
    $$("[data-view]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === state.view));
    moveThumb();
    $("#grid").innerHTML = clientsView ? "" : list.map(([p], k) => `
      <article class="card ${slot(k, list.length)}">
        <a ${PAGES ? `href="${pageHref(p.slug)}"` : ""} data-project>
          <div class="media">
            <img src="${esc(p.cover)}" alt="" loading="lazy" decoding="async" crossorigin="anonymous" onload="this.classList.add('loaded')">${p.coverVideo
              ? `<video src="${esc(p.coverVideo)}" muted loop playsinline preload="none" aria-hidden="true"></video>` : ""}
            ${PAGES ? `<span class="open" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg></span>` : ""}
          </div>
          <div class="cap"><h3 aria-label="${esc(p.client)}">${roll(p.client)}</h3><p>${esc(p.title)}</p></div>
        </a>
        <div class="tags">${chip(p.client, "client", p.client, "client")}${p.tags.map((t) => chip(t, "tag", t)).join("")}</div>
      </article>`).join("") || (clientsView ? "" : `<p class="empty">No projects match these filters.</p>`);

    $$("[data-tag]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tag === state.tag));
    $$("[data-client]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.client === state.client));
    ddBtn.textContent = state.client || "All clients";
    ddBtn.classList.toggle("set", !!state.client);
    [...ddList.children].forEach((o) => o.setAttribute("aria-selected", o.dataset.value === state.client));
    $("#count").textContent = list.length;
    if (clientsView) renderIndex(projects.filter((p) => matches(p, { ...state, client: "" }))); // sets the count to clients

    const active = [state.tag && chip(state.tag, "tag", state.tag), state.client && chip(state.client, "client", state.client, "client"),
      state.q && `<button class="chip" data-clear-q aria-pressed="true">“${esc(state.q)}”</button>`].filter(Boolean);
    $("#active").innerHTML = active.join("");
    $("#active").querySelectorAll(".chip").forEach((b) => b.setAttribute("aria-pressed", "true"));
    $("#filter-btn").textContent = active.length ? `Filter · ${active.length}` : "Filter";
    $("#filter-btn").classList.toggle("on", active.length > 0);

    const q = new URLSearchParams(Object.entries(state).filter(([, v]) => v));
    history.replaceState(history.state, "", q.size ? `?${q}` : location.pathname); // keep Next's router state
    syncCardsGL();
  }
  const toWork = () => scrollToEl($(".work-head"));
  // Tab animation: the pill's magenta thumb sits under the pressed tab; it slides only after the first placement
  function moveThumb() {
    const pill = $(".view-toggle"), pressed = pill.querySelector('[aria-pressed="true"]');
    pill.style.setProperty("--x", `${pressed.offsetLeft}px`);
    pill.style.setProperty("--w", `${pressed.offsetWidth}px`);
    if (!pill.classList.contains("ready")) raf(() => raf(() => pill.classList.add("ready")));
  }
  document.fonts?.ready.then(() => { if (alive) moveThumb(); }); // tab widths change once the web font arrives
  on(window, "resize", moveThumb);
  // Switching views changes the page height a lot, so jump straight to the heading instead of animating through it
  const setView = (view) => {
    state.view = view;
    if (view) state.client = "";
    render();
    if (!view && !reduced && matchMedia("(max-width: 767px)").matches) { $("#grid").classList.add("enter"); enterCardsGL(); } // phones: cards rise in, as on Collins
    const y = $(".work-head").getBoundingClientRect().top + scrollY - 90;
    if (lenis) { lenis.resize(); lenis.scrollTo(y, { immediate: true, force: true }); } else scrollTo(0, y); // resize: Lenis caches the old page height
  };


  // Clients view, "the Index": client names on a drum that turns as you scroll, like flipping a rolodex.
  // Self-contained: renderIndex/turnDrum here and the .index block in the CSS.
  const drum = $("#drum"), indexSec = $("#clients");
  function renderIndex(list) {
    const by = new Map();
    list.forEach((p) => {
      const c = by.get(p.client) || { n: 0, tags: new Set(), cover: p.cover };
      c.n++; p.tags.forEach((t) => c.tags.add(t)); by.set(p.client, c);
    });
    const names = [...by.keys()].sort((a, b) => a.localeCompare(b));
    drum.innerHTML = names.map((name) => {
      const c = by.get(name);
      return `<li><button type="button" data-pick-client="${esc(name)}">
        <span class="ix-name">${esc(name)}</span>
        <span class="ix-meta">${esc([...c.tags].slice(0, 3).join(" · "))}</span>
        <span class="ix-count">${c.n} ${c.n === 1 ? "project" : "projects"}</span>
        <img src="${esc(c.cover)}" alt="" loading="lazy" decoding="async">
      </button></li>`;
    }).join("") || `<li class="empty">No clients match these filters.</li>`;
    indexSec.style.setProperty("--n", names.length);
    $("#count").textContent = names.length;
    turnDrum();
  }
  function turnDrum() {
    if (reduced) return; // reduced motion: a plain list, styled in CSS
    const items = drum.children, n = items.length;
    const r = indexSec.getBoundingClientRect(), range = r.height - innerHeight;
    const p = n > 1 && range > 0 ? Math.min(Math.max(-r.top / range, 0), 1) * (n - 1) : 0; // which name faces you (0 … n-1)
    for (let i = 0; i < n; i++) {
      const d = i - p, a = Math.abs(d);
      items[i].style.setProperty("--d", d.toFixed(3));
      items[i].style.setProperty("--o", Math.max(0, 1 - a / 4.5).toFixed(3)); // fades toward the back of the drum
      items[i].classList.toggle("front", a < 0.5);
      items[i].style.visibility = a >= 4.5 ? "hidden" : ""; // faded out (same cutoff as --o): not drawn, not clickable
    }
  }
  let drumRaf = 0;
  on(window, "scroll", () => {
    if (!indexSec.hidden && !reduced && !drumRaf) drumRaf = raf(() => { drumRaf = 0; turnDrum(); });
  }, { passive: true });
  on(window, "resize", () => { if (!indexSec.hidden) turnDrum(); });
  // Tabbing to a name turns the drum to it
  on(drum, "focusin", (e) => {
    const li = e.target.closest("li"), n = drum.children.length;
    if (!li || n < 2 || reduced) return;
    const i = [...drum.children].indexOf(li), top = indexSec.getBoundingClientRect().top + scrollY;
    const y = top + (i / (n - 1)) * (indexSec.offsetHeight - innerHeight);
    lenis ? lenis.scrollTo(y) : scrollTo({ top: y, behavior: "smooth" });
  });

  // The Projects / Clients pill shows while the work list is on screen
  {
    const pill = $(".view-toggle"), seen = new Set();
    let footerIn = false;
    const update = () => { const v = seen.size > 0 && !footerIn; pill.classList.toggle("on", v); pill.inert = !v; };
    const io = watch(new IntersectionObserver((es) => {
      es.forEach((e) => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target)));
      update();
    }, { rootMargin: "0px 0px -25% 0px" }));
    [".work-head", "#grid", "#clients"].forEach((sel) => io.observe($(sel)));
    // hides as soon as the footer peeks in, so it never covers the footer links and icons
    watch(new IntersectionObserver(([e]) => { footerIn = e.isIntersecting; update(); })).observe($("footer"));
  }

  // Client dropdown: a listbox driven from the button, with arrow keys, Enter, Escape, Home/End
  const ddBtn = $("#client-btn"), ddList = $("#client-list");
  let ddActive = 0;
  function ddFocus(i) {
    const opts = ddList.children;
    ddActive = (i + opts.length) % opts.length;
    [...opts].forEach((o, j) => o.classList.toggle("active", j === ddActive));
    ddList.setAttribute("aria-activedescendant", opts[ddActive].id);
    opts[ddActive].scrollIntoView({ block: "nearest" });
  }
  function ddOpen(open) {
    ddList.hidden = !open;
    ddBtn.setAttribute("aria-expanded", open);
    if (open) { ddFocus([...ddList.children].findIndex((o) => o.dataset.value === state.client)); ddList.focus(); }
  }
  function ddPick(i) { state.client = ddList.children[i].dataset.value; ddOpen(false); ddBtn.focus(); render(); }
  on(ddBtn, "click", () => ddOpen(ddList.hidden));
  on(ddBtn, "keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); ddOpen(true); } });
  on(ddList, "keydown", (e) => {
    const move = { ArrowDown: ddActive + 1, ArrowUp: ddActive - 1, Home: 0, End: ddList.children.length - 1 }[e.key];
    if (move !== undefined) { e.preventDefault(); ddFocus(move); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ddPick(ddActive); }
    else if (e.key === "Escape") { e.stopPropagation(); ddOpen(false); ddBtn.focus(); }
    else if (e.key === "Tab") ddOpen(false);
  });
  on(ddList, "click", (e) => { const o = e.target.closest("li"); if (o) ddPick([...ddList.children].indexOf(o)); });

  // Dropdowns grow out of the nav bar, so they track its size and position (the Filter label changes its width)
  const bar = $(".bar");
  watch(new ResizeObserver(() => {
    const r = bar.getBoundingClientRect();
    [["top", r.top], ["left", r.left], ["w", r.width], ["h", r.height]].forEach(([k, v]) => root.style.setProperty(`--bar-${k}`, `${v}px`));
  })).observe(bar);
  const isOpen = (drop) => drop.classList.contains("is-open");
  function setDrop(drop, btn, open) {
    drop.classList.toggle("is-open", open);
    drop.inert = !open;
    btn.setAttribute("aria-expanded", open);
    bar.classList.toggle("dropped", !!root.querySelector(".drop.is-open"));
  }

  const filterPanel = $("#filter"), filterBtn = $("#filter-btn"), menuDrop = $("#menu"), menuBtn = $("#menu-btn");
  const searchDrop = $("#search-drop"), searchBtn = $("#search-btn"), q = $("#q");
  function openFilter(open) {
    if (open) { setDrop(menuDrop, menuBtn, false); openSearch(false); }
    setDrop(filterPanel, filterBtn, open);
  }
  function openMenu(open) {
    if (open) { setDrop(filterPanel, filterBtn, false); openSearch(false); }
    setDrop(menuDrop, menuBtn, open);
  }
  // Search: the nav bar turns into a search field; the panel below suggests categories, then lists matching projects
  function openSearch(open) {
    if (open === isOpen(searchDrop)) return;
    if (open) { setDrop(filterPanel, filterBtn, false); setDrop(menuDrop, menuBtn, false); q.value = state.q; renderSearch(); }
    bar.classList.toggle("searching", open);
    setDrop(searchDrop, searchBtn, open);
    if (open) q.focus({ preventScroll: true }); else searchBtn.focus({ preventScroll: true });
  }
  function renderSearch() {
    const term = q.value.trim(), hits = term ? projects.filter((p) => matches(p, { q: term })) : [];
    $("#search-label").textContent = !term ? "Browse by category" : hits.length ? `${hits.length} project${hits.length === 1 ? "" : "s"}` : "No projects found";
    $("#search-results").innerHTML = !term
      ? ["Branding", "Visual Identity", "Signage", "Digital"].map((t) => `<li><button data-tag="${esc(t)}">${esc(t)}</button></li>`).join("")
      : hits.slice(0, 6).map((p) => PAGES
        ? `<li><a href="${pageHref(p.slug)}" data-project>${esc(p.client)}<span class="r-title">${esc(p.title)}</span></a></li>`
        : `<li><button data-pick-client="${esc(p.client)}">${esc(p.client)}<span class="r-title">${esc(p.title)}</span></button></li>`).join("") // no pages yet: show that client's work in the grid
        + (hits.length ? `<li><button data-search-all>See all in Selected work</button></li>` : "");
  }
  const searchAll = () => { state.q = q.value.trim(); openSearch(false); render(); toWork(); };
  on(q, "input", renderSearch);
  on(q, "keydown", (e) => { if (e.key === "Enter") searchAll(); });
  on(searchBtn, "click", () => openSearch(true));
  on($("#search-close"), "click", () => openSearch(false));
  on(filterBtn, "click", () => openFilter(!isOpen(filterPanel)));
  on(menuBtn, "click", () => openMenu(!isOpen(menuDrop)));
  on(window, "keydown", (e) => {
    if (e.key !== "Escape") return;
    if (isOpen(filterPanel)) { openFilter(false); filterBtn.focus(); }
    if (isOpen(menuDrop)) { openMenu(false); menuBtn.focus(); }
    if (isOpen(searchDrop)) openSearch(false);
  });

  on(document, "click", (e) => {
    if (!(e.target instanceof Element)) return;
    if (isOpen(filterPanel) && !e.target.closest("#filter, #filter-btn")) openFilter(false);
    if (isOpen(menuDrop) && !e.target.closest("#menu, #menu-btn")) openMenu(false);
    if (isOpen(searchDrop) && (!e.target.closest("#search-drop, .bar, [data-pill-search]") || e.target.closest("#search-drop a, #search-drop button"))) openSearch(false);
    if (!ddList.hidden && !e.target.closest(".dd")) ddOpen(false);
    if (!root.contains(e.target)) return; // the rest only reacts to this page's own controls
    if (e.target.closest("[data-search-all]")) return searchAll();
    if (e.target.closest("[data-pill-search]")) return openSearch(true);
    const view = e.target.closest("[data-view]");
    if (view) return setView(view.dataset.view);
    const pick = e.target.closest("[data-pick-client]");
    if (pick) { state.client = pick.dataset.pickClient; return setView(""); } // always selects, never toggles off
    const f = e.target.closest("[data-tag], [data-client]");
    if (f) {
      if (f.closest("#search-drop")) state.tag = f.dataset.tag; // a category shortcut always selects
      else if ("tag" in f.dataset) state.tag = state.tag === f.dataset.tag ? "" : f.dataset.tag;
      else state.client = state.client === f.dataset.client ? "" : f.dataset.client;
      render();
      if (!f.closest("#filter")) toWork();
      return;
    }
    if (e.target.closest("[data-clear-q]")) { state.q = ""; return render(); }
    const link = e.target.closest("[data-project][href]");
    if (link && !reduced && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { // modified clicks open a new tab as usual
      e.preventDefault();
      const wipe = $(".wipe");
      wipe.className = "wipe in";
      wipe.addEventListener("animationend", () => { location.href = link.href; }, { once: true }); // the project page lifts it off
    }
  });
  on($("#clear"), "click", () => { Object.assign(state, { tag: "", client: "", q: "" }); render(); });

  // Project images on a WebGL canvas that bend with scroll speed (after lusion.co's Featured Work): planes bulge
  // outward toward the top and bottom of the screen while scrolling and settle flat at rest. The DOM cards stay for
  // layout, links and hover; only their images are hidden. Reduced motion or no WebGL: plain cards.
  let syncCardsGL = () => {}, enterCardsGL = () => {};
  (function cardsGL() {
    const canvas = document.createElement("canvas");
    const gl = !reduced && canvas.getContext("webgl", { premultipliedAlpha: true, antialias: true });
    if (!gl) return;
    canvas.className = "gl-cards";
    canvas.setAttribute("aria-hidden", "true");
    root.append(canvas);
    root.classList.add("gl");
    cleanups.push(() => {
      cards.forEach((c) => { if (c.tex) gl.deleteTexture(c.tex); c.bitmap?.close?.(); });
      gl.getExtension("WEBGL_lose_context")?.loseContext(); // free the GPU context now, not whenever GC gets to it
      canvas.remove();
      root.classList.remove("gl");
    });

    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, `
      attribute vec2 a_uv;
      uniform vec4 u_rect;   // card image box in CSS px, relative to the viewport
      uniform vec2 u_view;
      uniform float u_bend;
      uniform float u_tilt;  // radians about the card's bottom edge (entrance: leans back, then settles flat)
      varying vec2 v_uv;
      void main() {
        float d = (1.0 - a_uv.y) * u_rect.w;               // height above the bottom edge
        float s = 1200.0 / (1200.0 + d * sin(u_tilt));     // 1200px perspective: the far edge shrinks
        vec2 px = vec2(u_rect.x + u_rect.z * (0.5 + (a_uv.x - 0.5) * s), u_rect.y + u_rect.w - d * cos(u_tilt) * s);
        vec2 ndc = vec2(px.x / u_view.x * 2.0 - 1.0, 1.0 - px.y / u_view.y * 2.0);
        ndc.x *= 1.0 + u_bend * ndc.y * ndc.y;   // wider toward the top and bottom of the screen
        v_uv = a_uv;
        gl_Position = vec4(ndc, 0.0, 1.0);
      }`));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, `
      precision mediump float;
      uniform sampler2D u_tex;
      uniform vec2 u_size, u_img;
      uniform float u_zoom, u_alpha, u_radius, u_reveal;
      varying vec2 v_uv;
      void main() {
        float ra = u_size.x / u_size.y, ia = u_img.x / u_img.y;              // object-fit: cover
        vec2 s = ra > ia ? vec2(1.0, ia / ra) : vec2(ra / ia, 1.0);
        vec4 c = texture2D(u_tex, (v_uv - 0.5) * s / u_zoom + 0.5);
        // rounded box; while revealing, only its lower part shows, with a rounded top edge (clip-path xywh … round)
        float top = (1.0 - u_reveal) * u_size.y;
        vec2 hs = vec2(u_size.x, u_size.y - top) * 0.5, p = v_uv * u_size - vec2(hs.x, top + hs.y);
        float r = min(u_radius, hs.y);
        vec2 q = abs(p) - (hs - r);
        float a = (1.0 - smoothstep(-0.5, 0.5, length(max(q, 0.0)) - r)) * u_alpha;
        gl_FragColor = vec4(c.rgb * a, a);
      }`));
    gl.linkProgram(prog);
    let cards = new Map(); // card <img> -> { tex, alpha, zoom }
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); root.classList.remove("gl"); return; }
    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // A strip of thin rows, so the bend stays smooth down the image
    const ROWS = 48, uv = [];
    for (let r = 0; r < ROWS; r++) {
      const y0 = r / ROWS, y1 = (r + 1) / ROWS;
      uv.push(0, y0, 1, y0, 0, y1, 0, y1, 1, y0, 1, y1);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
    const aUv = gl.getAttribLocation(prog, "a_uv");
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    ["u_rect", "u_view", "u_bend", "u_tex", "u_size", "u_img", "u_zoom", "u_alpha", "u_radius", "u_tilt", "u_reveal"].forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });

    syncCardsGL = () => {
      const next = new Map();
      $$(".card .media img").forEach((img) => next.set(img, cards.get(img) || { tex: null, alpha: 0, zoom: 1, video: img.parentElement.querySelector("video") }));
      cards.forEach((c, img) => { if (!next.has(img) && c.tex) gl.deleteTexture(c.tex); });
      cards = next;
      lastKey = ""; // repaint, or clear when the grid was emptied
      if (!visible) raf(frame); // one frame; a running loop picks up the reset itself
    };

    let lastY = scrollY, lastT = performance.now(), vel = 0, visible = false, lastKey = "";
    const coarse = matchMedia("(pointer: coarse)").matches, phone = matchMedia("(max-width: 767px)");
    let enterAt = 0;
    // Phones, switching to Projects: every card rises from its bottom edge together (clip + lean back 50° → flat, 0.8s ease-out-expo)
    enterCardsGL = () => { enterAt = performance.now(); lastKey = ""; };
    watch(new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) raf(frame); })).observe($("#grid"));

    function frame(now = performance.now()) {
      // Size from the canvas itself (100lvh in CSS), so a phone's address bar showing/hiding never resizes it mid-scroll;
      // 1.5x on touch screens is visually the same at phone size and almost halves the GPU work
      const dpr = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2), w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); lastKey = "";
      }
      // Smoothed scroll speed in px per 60fps frame, time-based so 60Hz, 120Hz and slow devices bend the same
      const dt = Math.min(Math.max(now - lastT, 1), 100);
      vel += ((scrollY - lastY) * (16.67 / dt) - vel) * (1 - Math.exp(-dt / 130));
      lastY = scrollY; lastT = now;
      if (Math.abs(vel) < 0.05) vel = 0;
      const bend = Math.min(Math.abs(vel) * 0.0008, 0.06); // subtle: about 1-3% wider at the screen edges

      const draws = [];
      let uploaded = false;
      cards.forEach((c, img) => {
        if (!c.tex) {
          // Uploading a full-size image froze the page (~50ms desktop, 200ms+ on phones). Instead the browser decodes and
          // shrinks it to its on-screen size in the background, and at most one ready image is uploaded per frame.
          if (!c.preparing && img.complete && img.naturalWidth) {
            c.preparing = true;
            const box = img.parentElement.getBoundingClientRect(), fit = box.width ? Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight) : 600 / img.naturalWidth;
            const tw = Math.min(img.naturalWidth, Math.ceil(img.naturalWidth * fit * dpr), 2048); // the width the crop actually shows
            (window.createImageBitmap
              ? createImageBitmap(img, { resizeWidth: tw, resizeHeight: Math.round(img.naturalHeight * tw / img.naturalWidth), resizeQuality: "medium" })
              : Promise.resolve(img)
            ).then((b) => { c.bitmap = b; }, () => { img.style.setProperty("opacity", "1", "important"); });
          }
          if (!c.bitmap || uploaded) return;
          uploaded = true;
          c.tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, c.tex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.bitmap); }
          catch { gl.deleteTexture(c.tex); c.tex = null; img.style.setProperty("opacity", "1", "important"); return; } // image not CORS-readable: show the DOM image
          c.bitmap.close?.();
          c.bitmap = null;
        }
        if (!c.tex) return;
        c.alpha += (1 - c.alpha) * (1 - Math.exp(-dt / 200)); // fade in over ~0.6s
        c.zoom += ((img.closest("a").matches(":hover") ? 1.03 : 1) - c.zoom) * (1 - Math.exp(-dt / 160)); // hover zoom
        const since = enterAt ? now - enterAt : 1e9, e = Math.min(Math.max(since / 800, 0), 1);
        c.reveal = e >= 1 ? 1 : 1 - Math.pow(2, -10 * e); // ease-out-expo
        c.fade = Math.min(Math.max(since / 250, 0), 1);
        const r = img.parentElement.getBoundingClientRect();
        const v = c.video;
        if (v) { // animated cover: plays only while its card is on screen; each new frame replaces the still in the texture
          const vis = !reduced && r.bottom > 0 && r.top < h;
          if (vis && v.paused) v.play().catch(() => {}); else if (!vis && !v.paused) v.pause();
          if (!c.watch && v.requestVideoFrameCallback) { c.watch = true; const f = () => { c.fresh = true; v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f); }
          const fresh = v.requestVideoFrameCallback ? c.fresh : v.currentTime !== c.vt;
          if (vis && fresh && v.readyState >= 2 && !uploaded) { // like images: at most one upload per frame
            uploaded = true;
            c.fresh = false; c.vt = v.currentTime; c.frames = (c.frames || 0) + 1;
            gl.bindTexture(gl.TEXTURE_2D, c.tex);
            try {
              if (c.vw === v.videoWidth && c.vh === v.videoHeight) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, v); // reuse the texture
              else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); c.vw = v.videoWidth; c.vh = v.videoHeight; }
            } catch { c.video = null; v.pause(); } // can't read the video: keep the still
          }
        }
        if (r.bottom < -h * 0.2 || r.top > h * 1.2) return;
        draws.push([c, img, r]);
      });

      const key = `${w}|${h}|${bend.toFixed(4)}|` + draws.map(([c, , r]) => `${r.left|0},${r.top|0},${r.width|0},${r.height|0},${c.alpha.toFixed(3)},${c.zoom.toFixed(4)},${c.reveal.toFixed(4)},${c.fade.toFixed(3)},${c.frames || 0}`).join(";");
      if (enterAt && now - enterAt > 850) enterAt = 0; // entrance finished
      if (key !== lastKey) { // only redraw when something moved
        lastKey = key;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(U.u_view, w, h);
        gl.uniform1f(U.u_bend, bend);
        gl.uniform1f(U.u_radius, phone.matches ? 16 : 14); // phones: 16px corners like the reference
        for (const [c, img, r] of draws) {
          gl.bindTexture(gl.TEXTURE_2D, c.tex);
          gl.uniform4f(U.u_rect, r.left, r.top, r.width, r.height);
          gl.uniform2f(U.u_size, r.width, r.height);
          gl.uniform2f(U.u_img, c.vw || img.naturalWidth, c.vh || img.naturalHeight);
          gl.uniform1f(U.u_zoom, c.zoom);
          gl.uniform1f(U.u_alpha, c.alpha * c.fade);
          gl.uniform1f(U.u_reveal, c.reveal);
          gl.uniform1f(U.u_tilt, 50 * (1 - c.reveal) * Math.PI / 180);
          gl.drawArrays(gl.TRIANGLES, 0, ROWS * 6);
        }
      }
      if (visible) raf(frame);
    }
  })();

  // WhatsApp button shows once the hero is (almost) scrolled away, and hides again when the footer
  // (which has its own WhatsApp link) comes into view
  const wa = $(".wa");
  let heroGone = false, footerIn = false;
  const showWa = (v) => { wa.classList.toggle("on", v); wa.inert = !v; };
  const updateWa = () => showWa(heroGone && !footerIn);
  showWa(false);
  watch(new IntersectionObserver(([e]) => { heroGone = e.intersectionRatio < 0.15; updateWa(); }, { threshold: 0.15 })).observe(hero);
  watch(new IntersectionObserver(([e]) => { footerIn = e.isIntersecting; updateWa(); })).observe($("footer"));


  /* Cursor fluid (Lusion-style "screen paint"): each frame the mouse paints a capsule of velocity + weight into a quarter-res texture.
     The texture is pushed along a blurred copy of its own velocity, curled by noise, and faded. Colour comes from velocity direction. Mouse only. */
  if (!reduced && matchMedia("(pointer: fine)").matches) (() => {
    const cv = document.createElement("canvas");
    cv.className = "trail";
    cv.setAttribute("aria-hidden", "true");
    root.append(cv);
    const gl = cv.getContext("webgl", { alpha: true, premultipliedAlpha: true, depth: false, stencil: false, antialias: false });
    cleanups.push(() => { gl?.getExtension("WEBGL_lose_context")?.loseContext(); cv.remove(); });
    const hf = gl && gl.getExtension("OES_texture_half_float");
    if (!gl || !hf || !gl.getExtension("OES_texture_half_float_linear")) return cv.remove(); // shortcut: no trail without half-float linear textures (all desktop browsers have them)

    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const vs = sh(gl.VERTEX_SHADER, "attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}");
    const prog = (src) => {
      const p = gl.createProgram(), u = {};
      gl.attachShader(p, vs); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "precision highp float;varying vec2 uv;" + src));
      gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    let P;
    try {
      P = {
        // paint texture: xy = velocity around 0.5, z/w = two weights that fade at different speeds
        paint: prog(`uniform sampler2D prev,low;uniform vec2 texel,scroll,vel;uniform vec4 from,to;uniform float push,curlScale,curl;uniform vec3 diss;
          vec2 seg(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-6),0.,1.);return vec2(length(pa-ba*h),h);}
          vec2 hash(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy)*2.-1.;}
          vec3 noised(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
            vec2 ga=hash(i),gb=hash(i+vec2(1,0)),gc=hash(i+vec2(0,1)),gd=hash(i+vec2(1,1));
            float va=dot(ga,f),vb=dot(gb,f-vec2(1,0)),vc=dot(gc,f-vec2(0,1)),vd=dot(gd,f-vec2(1,1));
            return vec3(va+u.x*(vb-va)+u.y*(vc-va)+u.x*u.y*(va-vb-vc+vd),ga+u.x*(gb-ga)+u.y*(gc-ga)+u.x*u.y*(ga-gb-gc+gd)+du*(u.yx*(va-vb-vc+vd)+vec2(vb,vc)-va));}
          void main(){
            vec2 s=seg(gl_FragCoord.xy,from.xy,to.xy);vec2 rw=mix(from.zw,to.zw,s.y);
            float d=1.-smoothstep(-.01,rw.x,s.x);
            vec4 lo=texture2D(low,uv-scroll);
            vec2 back=(.5-lo.xy)*push;
            vec3 n3=noised(gl_FragCoord.xy*curlScale*(1.-lo.xy));
            back+=noised(gl_FragCoord.xy*curlScale*(2.-lo.xy*(.5+n3.x)+n3.yz*.1)).yz*(lo.z+lo.w)*curl;
            vec4 c=texture2D(prev,uv-scroll+back*texel);c.xy-=.5;
            vec4 dl=(diss.xxyz-1.)*c+vec4(vel*d,rw.yy*d);
            dl.zw=sign(dl.zw)*max(vec2(.004),abs(dl.zw));
            c+=dl;c.xy+=.5;gl_FragColor=clamp(c,0.,1.);}`),
        blur: prog("uniform sampler2D t;uniform vec2 dir;void main(){vec2 a=dir*1.3846,b=dir*3.2308;gl_FragColor=texture2D(t,uv)*.227+(texture2D(t,uv+a)+texture2D(t,uv-a))*.3162+(texture2D(t,uv+b)+texture2D(t,uv-b))*.0703;}"),
        // body: a translucent haze that feathers out with the weight; edges: Lusion's thin contour lines where the weight is fading but still moving
        show: prog(`uniform sampler2D t;uniform vec3 a,b;uniform float gain,band,haze;
          void main(){vec4 d=texture2D(t,uv);float w=(d.z+d.w)*.5;vec2 v=(.5-d.xy-.001)*2.*w;float s=(v.x+v.y)*band;
            float line=min(smoothstep(.4,-.9,w)*max(abs(v.x),abs(v.y))*gain*(.5+.5*sin(s)),1.);
            float body=smoothstep(0.,1.,w)*haze;
            vec3 c=mix(a,b,.5+.5*sin(s+2.))*line+a*body;
            gl_FragColor=vec4(c,max(line,body));}`),
      };
    } catch { return cv.remove(); }

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);

    const fbo = (w, h) => {
      const t = gl.createTexture(), f = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, hf.HALF_FLOAT_OES, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0.5, 0.5, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); // 0.5 = zero velocity
      return { t, f, w, h };
    };
    let cur, prev, low, lowB;
    const size = () => {
      [cur, prev, low, lowB].forEach((b) => { if (b) { gl.deleteTexture(b.t); gl.deleteFramebuffer(b.f); } }); // the original leaked these on every resize
      cv.width = innerWidth >> 1; cv.height = innerHeight >> 1;
      const w = Math.max(innerWidth >> 2, 1), h = Math.max(innerHeight >> 2, 1);
      cur = fbo(w, h); prev = fbo(w, h); low = fbo(Math.max(w >> 1, 1), Math.max(h >> 1, 1)); lowB = fbo(low.w, low.h);
    };
    size();
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return cv.remove(); // can't render to half floats
    on(window, "resize", size);

    const run = (prg, target, set) => {
      gl.useProgram(prg.p);
      let unit = 0;
      for (const k in set) {
        const loc = prg.u[k], v = set[k];
        if (!loc) continue;
        if (v.t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.t); gl.uniform1i(loc, unit++); }
        else if (typeof v === "number") gl.uniform1f(loc, v);
        else gl[`uniform${v.length}fv`](loc, v);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null);
      gl.viewport(0, 0, target ? target.w : cv.width, target ? target.h : cv.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    // Lusion's measured values, except range/size (wider at normal mouse speeds), haze/gain (no scene to smear here) and our colours.
    const F = { size: 1.2, range: 40, push: 25, velFade: 0.975, fade1: 0.95, fade2: 0.8, curlScale: 0.02, curl: 3, gain: 12.5, band: 40, haze: 0.4, a: "#ff199a", b: "#d1007a" }; // brand magenta, and a deeper shade for the edge lines
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    let mx = 0, my = 0, pmx = null, pmy = 0, from = [0, 0, 0, 1], to = [0, 0, 0, 1], vel = [0, 0], sy = scrollY;
    let lastMove = 0, running = false, last = 0;
    on(window, "pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX; my = e.clientY;
      lastMove = performance.now();
      if (!running) { running = true; last = lastMove; sy = scrollY; raf(frame); }
    }, { passive: true });
    on(document, "mouseleave", () => { pmx = null; }); // re-entering elsewhere must not draw a streak across the page

    function frame(t) {
      const dt = Math.min(Math.max((t - last) / 1000, 0.001), 1 / 20), f60 = dt * 60; last = t;
      const pw = cur.w, ph = cur.h;
      const fresh = pmx === null, dist = fresh ? 0 : Math.hypot(mx - pmx, my - pmy);
      const r = (Math.min(dist / F.range, 1) * Math.max(40, innerWidth / 20) * F.size / innerHeight) * ph; // faster moves paint a wider stroke
      pmx = mx; pmy = my;
      from = to;
      to = [(mx / innerWidth) * pw, (1 - my / innerHeight) * ph, r, 1];
      if (fresh || (!from[2] && !r)) from = to; // nothing to connect: don't sweep a stroke from the old position
      const k = 0.8 ** f60;
      vel = [vel[0] * k + (to[0] - from[0]) * dt * 0.8, vel[1] * k + (to[1] - from[1]) * dt * 0.8];
      const scroll = [0, (scrollY - sy) / innerHeight]; sy = scrollY; // the trail rides with the page as it scrolls
      [cur, prev] = [prev, cur];
      run(P.paint, cur, {
        prev, low, texel: [1 / pw, 1 / ph], scroll, vel, from, to, push: F.push, curlScale: F.curlScale, curl: F.curl,
        diss: [F.velFade ** f60, F.fade1 ** f60, F.fade2 ** f60], // per-frame fades made frame-rate independent
      });
      run(P.blur, low, { t: cur, dir: [0, 0] }); // downsample
      run(P.blur, lowB, { t: low, dir: [1 / low.w, 0] });
      run(P.blur, low, { t: lowB, dir: [0, 1 / low.h] });
      run(P.show, null, { t: cur, a: rgb(F.a), b: rgb(F.b), gain: F.gain, band: F.band, haze: F.haze });
      if (t - lastMove > 3000) { running = false; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return; } // faded out: stop until the mouse moves
      raf(frame);
    }
  })();

  // Back from a project: a page restored from the back/forward cache comes back exactly as left, magenta wipe included
  on(window, "pageshow", (e) => { if (e.persisted) $(".wipe").className = "wipe"; });


  // Project data (was fetch("/api/projects"); now passed in from the route)
  try {
    projects = data.projects;
    featured = projects.filter((p) => p.featured && p.hero);
    $("#slides").innerHTML = featured.map((p, i) => p.heroVideo
      ? `<video src="${esc(p.heroVideo)}" poster="${esc(p.hero)}" muted playsinline loop preload="${i ? "metadata" : "auto"}"></video>`
      : `<img src="${esc(p.hero)}" alt="" ${i ? 'fetchpriority="low"' : 'fetchpriority="high"'} decoding="async">`).join("")
      + `<div class="blurs">${featured.map((p) => (p.heroVideo ? "<i></i>" : `<img src="${esc(p.hero)}" alt="" decoding="async">`)).join("")}</div>`;
    $("#segs").innerHTML = featured.map((p) => `<button class="seg" aria-label="Show ${esc(p.client)}"><span></span></button>`).join("");
    if (featured.length) show(0); else { hero.hidden = true; heroGone = true; updateWa(); }

    $("#tags").innerHTML = data.tags.map((t) => chip(t, "tag", t)).join("");
    ddList.innerHTML = ["", ...new Set(projects.map((p) => p.client).sort((a, b) => a.localeCompare(b)))]
      .map((c, i) => `<li role="option" id="client-opt-${i}" data-value="${esc(c)}">${esc(c || "All clients")}</li>`).join("");
    render();
    // A reload (or back/forward) returns to where you were; a fresh visit starts at the top
    const nav = performance.getEntriesByType("navigation")[0];
    if (nav && nav.type !== "navigate") { const y = store.get("bispo-y") || 0; if (lenis) { lenis.resize(); lenis.scrollTo(y, { immediate: true, force: true }); } else scrollTo(0, y); } // resize: Lenis measured the page before the grid existed
  } catch (err) {
    console.error(err);
    $("#grid").innerHTML = `<p class="empty">The projects could not load. Please refresh the page.</p>`;
  }

  return () => {
    alive = false;
    $$("video").forEach((v) => v.pause());
    cleanups.reverse().forEach((fn) => { try { fn(); } catch {} });
  };
}
