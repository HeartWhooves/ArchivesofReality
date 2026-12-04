"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => PagewisePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian10 = require("obsidian");

// src/toolbar/extensionApi.ts
var READY_EVENT = "pagewise:ready";
var REQUEST_EVENT = "pagewise:request";
var UNLOAD_EVENT = "pagewise:unload";
var MAX_ID = 200;
var MAX_LABEL = 120;
function validateToolbarItem(input) {
  if (typeof input !== "object" || input === null) return { error: "the item must be an object" };
  const raw = input;
  const text = (key, max) => {
    const value = raw[key];
    return typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null;
  };
  const id = text("id", MAX_ID);
  if (!id) return { error: `"id" must be a non-empty string of at most ${MAX_ID} characters` };
  const label = text("label", MAX_LABEL);
  if (!label) return { error: `"label" must be a non-empty string of at most ${MAX_LABEL} characters` };
  const icon = text("icon", MAX_ID);
  if (!icon) return { error: `"icon" must be a Lucide icon name` };
  const fn = (key) => typeof raw[key] === "function" ? raw[key] : void 0;
  for (const key of ["onClick", "menu", "isActive", "isVisible", "badge"]) {
    if (raw[key] !== void 0 && !fn(key)) return { error: `"${key}" must be a function` };
  }
  const onClick = fn("onClick");
  const menu = fn("menu");
  if (!onClick === !menu) return { error: 'exactly one of "onClick" and "menu" is required' };
  const isActive = fn("isActive");
  if (isActive && menu) return { error: '"isActive" works with "onClick" only' };
  if (raw.readingView !== void 0 && typeof raw.readingView !== "boolean") {
    return { error: '"readingView" must be true or false' };
  }
  return {
    item: {
      id,
      label,
      icon,
      onClick,
      menu,
      isActive,
      isVisible: fn("isVisible"),
      readingView: raw.readingView === true,
      badge: fn("badge")
    }
  };
}
function normalizeBadge(input) {
  if (typeof input !== "object" || input === null) return null;
  const raw = input;
  if (raw.kind !== "progress" && raw.kind !== "dot") return null;
  const badge = { kind: raw.kind };
  if (raw.kind === "progress" && typeof raw.value === "number" && Number.isFinite(raw.value)) {
    badge.value = Math.min(1, Math.max(0, raw.value));
  }
  if (typeof raw.label === "string" && raw.label.trim() !== "") badge.label = raw.label.trim().slice(0, MAX_LABEL);
  return badge;
}

// src/toolbar/apiEvents.ts
var ApiAnnouncer = class {
  constructor(bus, api) {
    this.bus = bus;
    this.api = api;
    this.live = false;
  }
  /** Answers requests while the API is live. The caller registers the reference with registerEvent. */
  listen() {
    return this.bus.on(REQUEST_EVENT, () => {
      if (this.live) this.announce();
    });
  }
  /** The API is usable: tell every listener. */
  ready() {
    this.live = true;
    this.announce();
  }
  /** Pagewise is unloading: tell every listener before the API turns inert. */
  unload() {
    this.live = false;
    this.bus.trigger(UNLOAD_EVENT);
  }
  announce() {
    this.bus.trigger(READY_EVENT, this.api);
  }
};

// src/toolbar/extensionRegistry.ts
var ToolbarRegistry = class {
  constructor(warn = (message, detail) => console.warn(message, detail ?? "")) {
    this.warn = warn;
    this.entries = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
    this.warned = /* @__PURE__ */ new Set();
    this.closed = false;
  }
  /**
   * Adds or replaces an item; returns its remover, which only ever removes this
   * registration. Never throws: an item whose properties throw when read (a getter,
   * a revoked Proxy) is refused like any other malformed item.
   */
  register(input) {
    try {
      return this.add(input);
    } catch (error) {
      this.warn("Pagewise: a toolbar item was not added because reading it failed.", error);
      return noop;
    }
  }
  add(input) {
    if (this.closed) return noop;
    const result = validateToolbarItem(input);
    if ("error" in result) {
      this.warn(`Pagewise: a toolbar item was not added because ${result.error}.`);
      return noop;
    }
    const token = {};
    this.entries.set(result.item.id, { item: result.item, token });
    this.changed();
    return () => {
      const entry = this.entries.get(result.item.id);
      if (!entry || entry.token !== token) return;
      this.entries.delete(result.item.id);
      this.changed();
    };
  }
  get isOpen() {
    return !this.closed;
  }
  items() {
    return [...this.entries.values()].map((entry) => entry.item);
  }
  /**
   * Calls one of an item's callbacks; an exception or a rejected promise becomes
   * `fallback`. Only `onClick` may return a promise (`async`). A promise from any
   * other hook counts as a failure, since Pagewise needs its answer at once.
   */
  call(id, hook, fn, fallback, async = false) {
    try {
      const result = fn();
      if (isThenable(result)) {
        result.then(void 0, (error) => this.failed(id, hook, error));
        if (!async) {
          this.failed(id, hook, new Error(`${hook} returned a promise; it must answer at once`));
          return fallback;
        }
      }
      return result;
    } catch (error) {
      this.failed(id, hook, error);
      return fallback;
    }
  }
  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  /** On unload: drops every item and refuses new ones, so stale callers do nothing. */
  close() {
    this.closed = true;
    this.entries.clear();
    this.listeners.clear();
  }
  failed(id, hook, error) {
    const key = `${id}\0${hook}`;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.warn(`Pagewise: toolbar item "${id}" failed in ${hook}; Pagewise carried on without it.`, error);
  }
  changed() {
    this.listeners.forEach((listener) => listener());
  }
};
function createApi(registry, refresh) {
  return Object.freeze({
    version: 1,
    registerToolbarItem: (item) => registry.register(item),
    refreshToolbar: () => {
      if (registry.isOpen) refresh();
    }
  });
}
function noop() {
}
function isThenable(value) {
  return typeof value === "object" && value !== null && typeof value.then === "function";
}

// src/pagination/controller.ts
var import_obsidian2 = require("obsidian");

// src/pagination/noteScope.ts
function noteAction(scope, globalEnabled, paginated, noteChanged) {
  if (scope === "global") {
    if (!globalEnabled) return paginated ? "deactivate" : "keep";
    if (!paginated) return "activate";
    return noteChanged ? "relayout" : "keep";
  }
  return paginated && noteChanged ? "deactivate" : "keep";
}

// src/pagination/layoutEngine.ts
function planLayout({ blocks, contentHeight, breakHeight }) {
  const breaksBefore = new Array(blocks.length).fill(0);
  let shift = 0;
  let pageStart = 0;
  let lastBottom = 0;
  blocks.forEach((block, index) => {
    const top = block.top + shift;
    if (top - pageStart >= contentHeight && contentHeight > 0) {
      pageStart += Math.floor((top - pageStart) / contentHeight) * contentHeight;
    }
    const offsetOnPage = top - pageStart;
    const overflows = offsetOnPage + block.height > contentHeight;
    const canBreak = offsetOnPage > 0;
    if (overflows && canBreak) {
      const fill = contentHeight - offsetOnPage;
      const spacer = fill + breakHeight;
      breaksBefore[index] = spacer;
      shift += spacer;
      pageStart = top + spacer;
      lastBottom = pageStart + block.height;
      return;
    }
    lastBottom = top + block.height;
  });
  const usedOnLastPage = lastBottom - pageStart;
  const tailPadding = usedOnLastPage > 0 ? Math.max(0, contentHeight - (usedOnLastPage % contentHeight || contentHeight)) : contentHeight;
  return { breaksBefore, tailPadding };
}
function layoutBlocks(children, contentTop) {
  let origin = contentTop;
  const indexes = [];
  const blocks = [];
  children.forEach((child, index) => {
    if (child.placeholder) {
      if (indexes.length === 0) origin = Math.max(origin, child.top + child.height);
      return;
    }
    if (child.height <= 0) return;
    indexes.push(index);
    blocks.push({ top: child.top - origin, height: child.height });
  });
  return { indexes, blocks };
}

// src/obsidianDom.ts
var DOM = {
  /** Reading view's sheet: the direct parent of the rendered sections (pagination). */
  previewSizer: ".markdown-preview-sizer",
  /** Reading view's placeholder for sections it has not rendered yet (pagination). */
  previewPusher: ".markdown-preview-pusher",
  /** Live Preview and Source mode's root inside a Markdown view (Properties collapse). */
  sourceView: ".markdown-source-view",
  /** The attribute on a Markdown view's container that names its mode (toolbar). */
  viewModeAttribute: "data-mode",
  /** The in-note Properties panel, its collapsed class and its fold indicator. */
  metadataContainer: ".metadata-container",
  collapsedClass: "is-collapsed",
  metadataIndicator: ".metadata-properties-heading .collapse-indicator",
  /** The core Properties view's type (Properties sidebar). */
  propertiesViewType: "file-properties",
  /** A row in a Properties list, its value with the attribute naming the value's type, and one pill of a list value (inspector list rows). */
  metadataProperty: ".metadata-property",
  metadataValue: ":scope > .metadata-property-value",
  propertyTypeAttribute: "data-property-type",
  multiSelectPill: ".multi-select-pill",
  /** The in-document backlinks container under a note, which Obsidian shows while "Backlinks in document" is on (references footer). */
  embeddedBacklinks: ".embedded-backlinks",
  /** Elements that own focus when an action opened them: modals, prompts, menus (toolbar focus). */
  focusOwners: ".modal-container, .prompt, .menu",
  /** PDF export's container, rendered in a hidden window (post-processor). */
  printContainer: ".print"
};

// src/pagination/paginator.ts
var BREAK_CLASS = "pagewise-break";
var TAIL_CLASS = "pagewise-tail";
var Paginator = class {
  constructor(sizer) {
    this.sizer = sizer;
    this.lastKey = null;
    /** A stable id per child element, so a re-rendered section counts as a change. */
    this.ids = /* @__PURE__ */ new WeakMap();
    this.nextId = 0;
  }
  /** Measures the natural layout, computes breaks, and writes spacers into the DOM. */
  apply(metrics) {
    const children = this.blocks();
    const key = this.layoutKey(children, metrics);
    if (key === this.lastKey && this.hasSpacers()) return;
    this.clear();
    if (children.length === 0) return;
    const contentTop = this.sizer.getBoundingClientRect().top + this.contentInset();
    const { indexes, blocks } = layoutBlocks(
      children.map((el) => {
        const rect = el.getBoundingClientRect();
        return { top: rect.top, height: rect.height, placeholder: el.matches(DOM.previewPusher) };
      }),
      contentTop
    );
    const plan = planLayout({
      blocks,
      contentHeight: metrics.contentHeightPx,
      breakHeight: 2 * metrics.marginPx + metrics.gapPx
    });
    let page = 0;
    plan.breaksBefore.forEach((height, index) => {
      if (height <= 0) return;
      page += 1;
      children[indexes[index]].before(this.spacer(BREAK_CLASS, height, page));
    });
    this.spacer(TAIL_CLASS, plan.tailPadding + metrics.marginPx, page + 1);
    this.lastKey = key;
  }
  /** Removes every spacer this paginator inserted. */
  clear() {
    this.lastKey = null;
    this.sizer.querySelectorAll(`:scope > .${BREAK_CLASS}, :scope > .${TAIL_CLASS}`).forEach((el) => el.remove());
  }
  /** The sizer's children other than Pagewise's own spacers: the blocks a layout measures. */
  blocks() {
    return Array.from(this.sizer.children).filter(
      (el) => el.instanceOf(HTMLElement) && !el.classList.contains(BREAK_CLASS) && !el.classList.contains(TAIL_CLASS)
    );
  }
  hasSpacers() {
    return this.sizer.querySelector(`:scope > .${TAIL_CLASS}`) !== null;
  }
  /** What a layout depends on: each child and its height, the page metrics, and the sizer's width. */
  layoutKey(children, metrics) {
    const ids = children.map((el) => `${this.childId(el)}:${Math.round(el.getBoundingClientRect().height)}`);
    return JSON.stringify([this.sizer.clientWidth, metrics, ids]);
  }
  childId(el) {
    let id = this.ids.get(el);
    if (id === void 0) {
      id = this.nextId++;
      this.ids.set(el, id);
    }
    return id;
  }
  /** Top padding of the sizer, which is the page's top margin once Pagewise styling is active. */
  contentInset() {
    return parseFloat(this.sizer.win.getComputedStyle(this.sizer).paddingTop) || 0;
  }
  /** A spacer appended to the sizer; a break is then moved before its block. */
  spacer(className, height, pageNumber) {
    const spacer = this.sizer.createDiv({ cls: className, attr: { "data-page": String(pageNumber) } });
    spacer.style.height = `${height}px`;
    return spacer;
  }
};

// src/pagination/blockWatcher.ts
var TOLERANCE_PX = 0.5;
var BlockWatcher = class {
  /**
   * @param sheet the element whose width decides line wrapping
   * @param onChange called once per batch of notifications that moved anything
   */
  constructor(sheet, createObserver, onChange) {
    this.sheet = sheet;
    this.onChange = onChange;
    /** The last size seen of each watched element: width for the sheet, height for a block. */
    this.sizes = /* @__PURE__ */ new Map();
    this.blocks = /* @__PURE__ */ new Set();
    this.observer = createObserver((entries) => this.notified(entries));
    this.observer.observe(sheet);
  }
  /**
   * Watches exactly these blocks: the ones the latest layout measured. Blocks that
   * left the sheet (Reading view unloads sections out of view) are let go.
   */
  track(blocks) {
    const next = new Set(blocks);
    this.blocks.forEach((block) => {
      if (next.has(block)) return;
      this.observer.unobserve(block);
      this.sizes.delete(block);
    });
    next.forEach((block) => {
      if (!this.blocks.has(block)) this.observer.observe(block);
    });
    this.blocks = next;
  }
  /** Stops watching everything; the watcher is unusable afterwards. */
  dispose() {
    this.observer.disconnect();
    this.sizes.clear();
    this.blocks.clear();
  }
  notified(entries) {
    let moved = false;
    for (const { target, width, height } of entries) {
      const size = target === this.sheet ? width : height;
      const previous = this.sizes.get(target);
      this.sizes.set(target, size);
      if (previous !== void 0 && Math.abs(size - previous) > TOLERANCE_PX) moved = true;
    }
    if (moved) this.onChange();
  }
};
function resizeObserverFor(el) {
  const Observer = el.ownerDocument.defaultView?.ResizeObserver ?? ResizeObserver;
  return (callback) => new Observer(
    (entries) => callback(
      entries.map((entry) => {
        const box = entry.borderBoxSize?.[0];
        return {
          target: entry.target,
          width: box?.inlineSize ?? entry.contentRect.width,
          height: box?.blockSize ?? entry.contentRect.height
        };
      })
    )
  );
}

// src/pagination/pageSizes.ts
var PX_PER_INCH = 96;
var PX_PER_MM = PX_PER_INCH / 25.4;
var PAGE_SIZES = [
  { id: "a4", label: "A4 (210 \xD7 297 mm)", widthMm: 210, heightMm: 297 },
  { id: "a5", label: "A5 (148 \xD7 210 mm)", widthMm: 148, heightMm: 210 },
  { id: "letter", label: "US Letter (8.5 \xD7 11 in)", widthMm: 215.9, heightMm: 279.4 },
  { id: "legal", label: "US Legal (8.5 \xD7 14 in)", widthMm: 215.9, heightMm: 355.6 }
];
function pageSizeById(id) {
  return PAGE_SIZES.find((size) => size.id === id) ?? PAGE_SIZES[0];
}
function resolveMetrics(size, marginMm, gapPx) {
  const marginPx = marginMm * PX_PER_MM;
  const pageHeightPx = size.heightMm * PX_PER_MM;
  return {
    pageWidthPx: size.widthMm * PX_PER_MM,
    pageHeightPx,
    marginPx,
    gapPx,
    contentHeightPx: pageHeightPx - 2 * marginPx
  };
}

// src/workspace.ts
var import_obsidian = require("obsidian");
function markdownViews(app) {
  return app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view).filter((view) => view instanceof import_obsidian.MarkdownView);
}

// src/obsidianInternals.ts
function setReadingBottomPadding(view, on) {
  const renderer = view.previewMode.renderer;
  if (!renderer || typeof renderer.addBottomPadding !== "boolean") return false;
  renderer.addBottomPadding = on;
  renderer.onResize?.();
  return true;
}
function executeCommand(app, id) {
  app.commands?.executeCommandById?.(id);
}
function hotkeyFor(app, id) {
  return app.hotkeyManager?.printHotkeyForCommand?.(id) ?? "";
}
function menuDom(menu) {
  return menu.dom;
}
function menuItemDom(item) {
  return item.dom;
}
function setMetadataCollapsed(view, collapsed) {
  const editor = view.metadataEditor;
  if (typeof editor?.setCollapse !== "function") return false;
  editor.setCollapse(collapsed, false);
  return true;
}
function listCommands(app) {
  const commands = app.commands?.listCommands?.();
  return Array.isArray(commands) ? commands.filter(isCommand) : [];
}
function findCommand(app, id) {
  const command = app.commands?.findCommand?.(id);
  return isCommand(command) ? command : null;
}
function openSettingTab(app, pluginId) {
  const setting = app.setting;
  if (typeof setting?.open !== "function" || typeof setting.openTabById !== "function") return false;
  setting.open();
  setting.openTabById(pluginId);
  return true;
}
function navigationDepth(leaf) {
  const history = leaf.history;
  if (!Array.isArray(history?.backHistory) || !Array.isArray(history.forwardHistory)) return null;
  return { back: history.backHistory.length, forward: history.forwardHistory.length };
}
function menuIsEmpty(menu) {
  const items = menu.items;
  return Array.isArray(items) && items.length === 0;
}
function isCommand(value) {
  const command = value;
  return !!command && typeof command.id === "string" && typeof command.name === "string";
}

// src/pagination/controller.ts
var ACTIVE_CLASS = "pagewise-active";
var HIDE_PROPS_CLASS = "pagewise-props-hidden";
var CALLOUT_CARDS_CLASS = "pagewise-callout-cards";
var RELAYOUT_DELAY_MS = 120;
var GEOMETRY_VARS = ["--pagewise-page-width", "--pagewise-page-height", "--pagewise-margin", "--pagewise-gap"];
var PaginationController = class {
  constructor(app, settings, properties) {
    this.app = app;
    this.settings = settings;
    this.properties = properties;
    this.active = /* @__PURE__ */ new Set();
    /** The note each paginated pane showed when it was paginated or last laid out for a new note. */
    this.notes = /* @__PURE__ */ new Map();
    this.paginators = /* @__PURE__ */ new WeakMap();
    this.watchers = /* @__PURE__ */ new Map();
    /** A layout pass waiting for the next frame, with the window that frame belongs to. */
    this.pendingFrame = null;
    this.metrics = metricsFrom(settings);
    this.relayout = (0, import_obsidian2.debounce)(() => this.layoutActiveViews(), RELAYOUT_DELAY_MS, true);
  }
  /** Toggles the paginated view for the note in focus; a no-op outside Markdown panes. */
  toggleActiveView() {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian2.MarkdownView);
    if (!view) {
      new import_obsidian2.Notice("Pagewise: no active note to paginate.");
      return;
    }
    this.active.has(view) ? this.deactivate(view) : this.activate(view);
  }
  /** Re-reads geometry from new settings, syncs global scope, and re-applies active panes. */
  applySettings(settings) {
    this.settings = settings;
    this.metrics = metricsFrom(settings);
    this.active.forEach((view) => this.setGeometry(view));
    if (settings.scope === "global") this.syncGlobal();
    if (settings.propertiesMode !== "collapse") this.properties.restore([...this.active]);
    this.active.forEach((view) => this.applyPresentation(view));
    this.requestLayout();
  }
  /**
   * Brings every Markdown pane in line with the toggle scope after notes open, close
   * or change (file-open and layout-change). Each pane is judged by its own note,
   * never by which pane happens to be active, so a tab that another plugin or the
   * user opens beside a paginated note leaves that note paginated.
   */
  reconcile() {
    this.pruneClosedViews();
    markdownViews(this.app).forEach((view) => {
      const paginated = this.active.has(view);
      const noteChanged = paginated && this.notes.get(view) !== view.file;
      switch (noteAction(this.settings.scope, this.settings.globalEnabled, paginated, noteChanged)) {
        case "activate":
          this.activate(view);
          break;
        case "deactivate":
          this.deactivate(view);
          break;
        case "relayout":
          this.notes.set(view, view.file);
          this.properties.forget([view]);
          this.requestLayout();
          break;
        case "keep":
          break;
      }
    });
  }
  /** True while the given pane is showing the paginated view. */
  isPaginated(view) {
    return this.active.has(view);
  }
  /** Schedules a debounced re-layout of all active panes; safe from any render or resize event. */
  requestLayout() {
    if (this.active.size > 0) this.relayout();
  }
  /** Returns every pane to Obsidian's own view and removes all Pagewise state from the DOM. */
  dispose() {
    this.relayout.cancel();
    this.cancelPendingFrame();
    [...this.active].forEach((view) => this.deactivate(view));
  }
  /** Brings every open Markdown pane in line with the persisted global state. */
  syncGlobal() {
    markdownViews(this.app).forEach((view) => this.settings.globalEnabled ? this.activate(view) : this.deactivate(view));
  }
  activate(view) {
    if (this.active.has(view)) return;
    this.active.add(view);
    this.notes.set(view, view.file);
    view.containerEl.classList.add(ACTIVE_CLASS);
    setReadingBottomPadding(view, false);
    this.setGeometry(view);
    this.applyPresentation(view);
    this.layoutActiveViews();
  }
  deactivate(view) {
    if (!this.active.delete(view)) return;
    this.notes.delete(view);
    view.containerEl.classList.remove(ACTIVE_CLASS, HIDE_PROPS_CLASS, CALLOUT_CARDS_CLASS);
    GEOMETRY_VARS.forEach((name) => view.containerEl.style.removeProperty(name));
    setReadingBottomPadding(view, true);
    this.properties.restore([view]);
    const sizer = this.sizerOf(view);
    if (!sizer) return;
    this.paginators.get(sizer)?.clear();
    this.watchers.get(sizer)?.dispose();
    this.watchers.delete(sizer);
  }
  layoutActiveViews() {
    this.pruneClosedViews();
    const views = [...this.active];
    if (this.settings.propertiesMode === "collapse" && this.properties.collapse(views)) {
      this.cancelPendingFrame();
      const win = views[0]?.containerEl.win ?? window;
      const id = win.requestAnimationFrame(() => {
        this.pendingFrame = null;
        this.layoutActiveViews();
      });
      this.pendingFrame = { win, id };
      return;
    }
    views.forEach((view) => {
      const sizer = this.sizerOf(view);
      if (!sizer) return;
      const paginator = this.paginatorFor(sizer);
      paginator.apply(this.metrics);
      this.watcherFor(sizer).track(paginator.blocks());
    });
  }
  /**
   * Marks the pane for the stylesheet's settings-driven presentation: dropping the
   * in-note Properties panel in sidebar mode, and drawing callouts as cards.
   */
  applyPresentation(view) {
    view.containerEl.classList.toggle(HIDE_PROPS_CLASS, this.settings.propertiesMode === "sidebar");
    view.containerEl.classList.toggle(CALLOUT_CARDS_CLASS, this.settings.calloutStyle === "cards");
  }
  /** Puts the page geometry on the pane's container as CSS variables; deactivate() removes them. */
  setGeometry(view) {
    const { pageWidthPx, pageHeightPx, marginPx, gapPx } = this.metrics;
    const values = [pageWidthPx, pageHeightPx, marginPx, gapPx];
    GEOMETRY_VARS.forEach((name, i) => view.containerEl.style.setProperty(name, `${values[i]}px`));
  }
  paginatorFor(sizer) {
    let paginator = this.paginators.get(sizer);
    if (!paginator) {
      paginator = new Paginator(sizer);
      this.paginators.set(sizer, paginator);
    }
    return paginator;
  }
  /**
   * The watcher that re-lays out a sheet when its width changes or a block resizes
   * after it was measured: content that other plugins draw late (Dataview, Tasks,
   * Excalidraw), Mermaid diagrams and images.
   */
  watcherFor(sizer) {
    let watcher = this.watchers.get(sizer);
    if (!watcher) {
      watcher = new BlockWatcher(sizer, resizeObserverFor(sizer), () => this.requestLayout());
      this.watchers.set(sizer, watcher);
    }
    return watcher;
  }
  /** A closed pane leaves a detached container; drop its state so the sets cannot grow without bound. */
  pruneClosedViews() {
    this.active.forEach((view) => {
      if (view.containerEl.isConnected) return;
      this.active.delete(view);
      this.notes.delete(view);
    });
    this.watchers.forEach((watcher, sizer) => {
      if (sizer.isConnected) return;
      watcher.dispose();
      this.watchers.delete(sizer);
    });
  }
  cancelPendingFrame() {
    if (this.pendingFrame === null) return;
    this.pendingFrame.win.cancelAnimationFrame(this.pendingFrame.id);
    this.pendingFrame = null;
  }
  sizerOf(view) {
    return view.previewMode.containerEl.querySelector(DOM.previewSizer);
  }
};
function metricsFrom(settings) {
  return resolveMetrics(pageSizeById(settings.pageSize), settings.marginMm, settings.gapPx);
}

// src/properties/propertiesSidebar.ts
var import_obsidian3 = require("obsidian");

// src/properties/listRows.ts
var LIST_ROW_CLASS = "pagewise-list-property";
var LIST_TYPES = ["multitext", "aliases", "tags"];
function isListRow(row) {
  const value = row.querySelector(DOM.metadataValue);
  if (!value || !LIST_TYPES.includes(value.getAttribute(DOM.propertyTypeAttribute) ?? "")) return false;
  return value.querySelector(DOM.multiSelectPill) !== null;
}
function markListRows(root) {
  root.querySelectorAll(DOM.metadataProperty).forEach((row) => row.classList.toggle(LIST_ROW_CLASS, isListRow(row)));
}

// src/properties/propertiesSidebar.ts
var PROPERTIES_VIEW_TYPE = DOM.propertiesViewType;
var INSPECTOR_CLASS = "pagewise-inspector";
var HEADER_CLASS = "pagewise-inspector-header";
var PropertiesSidebar = class {
  constructor(app) {
    this.app = app;
    /** One observer per marked inspector, which marks its list rows again after Obsidian redraws them. */
    this.rowWatchers = /* @__PURE__ */ new Map();
  }
  /**
   * Shows the note's properties, or hides the sidebar holding them if they already
   * show. Pinned views are treated as Obsidian's "Show file properties" command treats
   * them: one pinned to this note is reused, others are left alone. Unlike that
   * command, focus stays in the note.
   */
  async toggle(file) {
    if (!file) return;
    const { workspace } = this.app;
    const shown = this.visibleLeafFor(file);
    if (shown) {
      const sidedock = this.sidedockOf(shown);
      sidedock?.collapse();
      return;
    }
    const leaves = workspace.getLeavesOfType(PROPERTIES_VIEW_TYPE);
    const leaf = leaves.find((candidate) => isPinned(candidate) && pathOf(candidate) === file.path) ?? leaves.find((candidate) => !isPinned(candidate)) ?? workspace.getRightLeaf(false);
    if (!leaf) return;
    if (pathOf(leaf) === null) await leaf.setViewState({ type: PROPERTIES_VIEW_TYPE, state: { file: file.path } });
    await workspace.revealLeaf(leaf);
  }
  /** True while a visible Properties view shows this note. */
  isShownFor(file) {
    return !!file && this.visibleLeafFor(file) !== null;
  }
  /**
   * Marks each Properties view as a Pagewise inspector exactly while the note it
   * shows is paginated, and gives it a heading naming that note. The name comes from
   * the view itself, so a pinned view names its pinned note.
   */
  syncInspectors(paginatedPaths) {
    this.rowWatchers.forEach((watcher, content) => {
      if (content.isConnected) return;
      watcher.disconnect();
      this.rowWatchers.delete(content);
    });
    this.app.workspace.getLeavesOfType(PROPERTIES_VIEW_TYPE).forEach((leaf) => {
      if (!(leaf.view instanceof import_obsidian3.FileView)) return;
      const file = leaf.view.file;
      const active = !!file && paginatedPaths.has(file.path);
      leaf.view.containerEl.classList.toggle(INSPECTOR_CLASS, active);
      const content = leaf.view.contentEl;
      if (active) this.watchRows(content);
      else this.unwatchRows(content);
      let header = content.querySelector(`:scope > .${HEADER_CLASS}`);
      if (!active || !file) {
        header?.remove();
        return;
      }
      if (!header) {
        header = createHeader(content);
        content.prepend(header);
      }
      const name = header.querySelector(".pagewise-inspector-file");
      if (name && name.textContent !== file.basename) name.textContent = file.basename;
    });
  }
  /** Removes every inspector mark and heading Pagewise added. */
  dispose() {
    [...this.rowWatchers.keys()].forEach((content) => this.unwatchRows(content));
    this.app.workspace.getLeavesOfType(PROPERTIES_VIEW_TYPE).forEach((leaf) => {
      leaf.view.containerEl.classList.remove(INSPECTOR_CLASS);
      leaf.view.containerEl.querySelectorAll(`.${HEADER_CLASS}`).forEach((el) => el.remove());
    });
  }
  /** Marks the inspector's list rows now and after every redraw. Changing a class is not a change the observer watches, so marking never wakes it. */
  watchRows(content) {
    markListRows(content);
    if (this.rowWatchers.has(content)) return;
    const Mutations = content.doc.defaultView?.MutationObserver ?? MutationObserver;
    const watcher = new Mutations(() => markListRows(content));
    watcher.observe(content, { childList: true, subtree: true });
    this.rowWatchers.set(content, watcher);
  }
  /** Stops watching and takes the marks off, for a view that no longer shows a paginated note. */
  unwatchRows(content) {
    this.rowWatchers.get(content)?.disconnect();
    this.rowWatchers.delete(content);
    content.querySelectorAll(`.${LIST_ROW_CLASS}`).forEach((el) => el.classList.remove(LIST_ROW_CLASS));
  }
  visibleLeafFor(file) {
    return this.app.workspace.getLeavesOfType(PROPERTIES_VIEW_TYPE).find((leaf) => pathOf(leaf) === file.path && !this.sidedockOf(leaf)?.collapsed && leaf.view.containerEl.isShown()) ?? null;
  }
  /** The left or right sidebar holding the leaf; null for a leaf among the notes or in a pop-out. */
  sidedockOf(leaf) {
    const { leftSplit, rightSplit } = this.app.workspace;
    const root = leaf.getRoot();
    return root === rightSplit ? rightSplit : root === leftSplit ? leftSplit : null;
  }
};
function pathOf(leaf) {
  if (leaf.view instanceof import_obsidian3.FileView) return leaf.view.file?.path ?? null;
  const file = leaf.getViewState().state?.file;
  return typeof file === "string" ? file : null;
}
function isPinned(leaf) {
  return leaf.getViewState().pinned === true;
}
function createHeader(content) {
  const header = content.createDiv({ cls: HEADER_CLASS });
  header.createDiv({ cls: "pagewise-inspector-title", text: "Properties" });
  header.createDiv({ cls: "pagewise-inspector-file" });
  return header;
}

// src/appearance/backgrounds.ts
var PLAIN = "plain";
var PATTERN_ATTRIBUTE = "data-pagewise-pattern";
var INK_SHARE = 0.6;
function pagewiseVeil(homeCardsVeil) {
  const veil = 1 - INK_SHARE * (1 - homeCardsVeil);
  return Math.round(veil * 1e3) / 1e3;
}
var MAX_ID2 = 200;
var MAX_LABEL2 = 120;
var MAX_BACKGROUNDS = 200;
var IMAGE_URL = /^(?:data:image\/(?:webp|png|jpeg|gif|avif|svg\+xml);base64,[A-Za-z0-9+/=]+|app:\/\/[^\s"'()\\]+)$/;
function readBackgrounds(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = /* @__PURE__ */ new Set([PLAIN]);
  const backgrounds = [];
  for (const entry of raw.slice(0, MAX_BACKGROUNDS)) {
    const background = readBackground(entry);
    if (!background || seen.has(background.id)) continue;
    seen.add(background.id);
    backgrounds.push(background);
  }
  return backgrounds;
}
function readBackground(entry) {
  if (typeof entry !== "object" || entry === null) return null;
  const raw = entry;
  const text = (value, max) => typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null;
  const url = (value) => typeof value === "string" && IMAGE_URL.test(value) ? value : null;
  const share = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  const id = text(raw.id, MAX_ID2);
  const label = text(raw.label, MAX_LABEL2);
  const light = url(raw.light);
  const dark = url(raw.dark);
  const veil = typeof raw.veil === "object" && raw.veil !== null ? raw.veil : {};
  const veilLight = share(veil.light);
  const veilDark = share(veil.dark);
  if (!id || !label || !light || !dark || veilLight === null || veilDark === null) return null;
  return {
    id,
    label,
    tiles: { light, dark },
    veil: { light: pagewiseVeil(veilLight), dark: pagewiseVeil(veilDark) }
  };
}

// src/settings.ts
var MAX_COMMAND_BUTTONS = 30;
var MAX_HIDDEN_CONTROLS = 200;
var MAX_ID_LENGTH = 200;
var WORD_MARGIN_MM = 25.4;
var DEFAULT_SETTINGS = {
  scope: "note",
  globalEnabled: false,
  pageSize: "a4",
  marginMm: WORD_MARGIN_MM,
  gapPx: 24,
  propertiesMode: "sidebar",
  calloutStyle: "cards",
  background: PLAIN,
  toolbarScope: "paginated",
  hiddenControls: [],
  commandButtons: []
};
function normalizeSettings(raw) {
  const data = typeof raw === "object" && raw !== null ? raw : {};
  const oneOf = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
  const number = (value, min, max, fallback) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  const d = DEFAULT_SETTINGS;
  return {
    scope: oneOf(data.scope, ["note", "global"], d.scope),
    globalEnabled: typeof data.globalEnabled === "boolean" ? data.globalEnabled : d.globalEnabled,
    pageSize: oneOf(data.pageSize, PAGE_SIZES.map((size) => size.id), d.pageSize),
    marginMm: number(data.marginMm, 0, 100, d.marginMm),
    gapPx: number(data.gapPx, 0, 200, d.gapPx),
    propertiesMode: oneOf(data.propertiesMode, ["sidebar", "collapse", "none"], d.propertiesMode),
    calloutStyle: oneOf(data.calloutStyle, ["cards", "theme"], d.calloutStyle),
    background: typeof data.background === "string" && data.background !== "" && data.background.length <= MAX_ID_LENGTH ? data.background : d.background,
    toolbarScope: oneOf(data.toolbarScope, ["paginated", "all"], d.toolbarScope),
    hiddenControls: idList(data.hiddenControls),
    commandButtons: commandButtons(data.commandButtons)
  };
}
function idList(value) {
  if (!Array.isArray(value)) return [];
  const ids = value.filter((id) => typeof id === "string" && id !== "" && id.length <= MAX_ID_LENGTH);
  return [...new Set(ids)].slice(0, MAX_HIDDEN_CONTROLS);
}
function commandButtons(value) {
  if (!Array.isArray(value)) return [];
  const seen = /* @__PURE__ */ new Set();
  const buttons = [];
  for (const entry of value) {
    const raw = typeof entry === "object" && entry !== null ? entry : {};
    const { commandId, icon } = raw;
    if (typeof commandId !== "string" || commandId === "" || commandId.length > MAX_ID_LENGTH || seen.has(commandId)) continue;
    if (typeof icon !== "string" || icon === "" || icon.length > MAX_ID_LENGTH) continue;
    seen.add(commandId);
    buttons.push({ commandId, icon });
    if (buttons.length === MAX_COMMAND_BUTTONS) break;
  }
  return buttons;
}

// src/settingsTab.ts
var import_obsidian4 = require("obsidian");

// src/toolbar/gallery.ts
var GALLERY = [
  { commandId: "templater-obsidian:insert-templater", plugin: "Templater", label: "Insert template", icon: "layout-template" },
  { commandId: "dataview:dataview-force-refresh-views", plugin: "Dataview", label: "Refresh views and blocks", icon: "refresh-cw" },
  { commandId: "obsidian-tasks-plugin:edit-task", plugin: "Tasks", label: "Create or edit task", icon: "list-checks" },
  {
    commandId: "obsidian-excalidraw-plugin:excalidraw-autocreate-and-embed-new-tab",
    plugin: "Excalidraw",
    label: "New drawing, embedded here",
    icon: "pencil"
  },
  { commandId: "longform:longform-compile-current", plugin: "Longform", label: "Compile the current project", icon: "book-up" },
  { commandId: "obsidian-linter:lint-file", plugin: "Linter", label: "Lint this note", icon: "wand" },
  { commandId: "obsidian-citation-plugin:insert-markdown-citation", plugin: "Citations", label: "Insert citation", icon: "quote" },
  { commandId: "obsidian-pandoc:pandoc-export-docx", plugin: "Pandoc", label: "Export as Word document", icon: "file-text" },
  { commandId: "better-export-pdf:export-current-file-to-pdf", plugin: "Better Export PDF", label: "Export to PDF", icon: "file-down" }
];
function availableSuggestions(gallery, hasCommand, onToolbar) {
  const taken = new Set(onToolbar);
  return gallery.filter((entry) => !taken.has(entry.commandId) && hasCommand(entry.commandId));
}

// src/settingsTab.ts
var DEFAULT_COMMAND_ICON = "terminal-square";
var SCALAR_KEYS = ["scope", "pageSize", "marginMm", "gapPx", "propertiesMode", "calloutStyle", "toolbarScope"];
var SHOWN_PREFIX = "shown:";
var PagewiseSettingTab = class extends import_obsidian4.PluginSettingTab {
  constructor(app, plugin, host) {
    super(app, plugin);
    this.host = host;
  }
  getControlValue(key) {
    const { settings } = this.host;
    if (key.startsWith(SHOWN_PREFIX)) return !settings.hiddenControls.includes(key.slice(SHOWN_PREFIX.length));
    return isScalarKey(key) ? settings[key] : void 0;
  }
  async setControlValue(key, value) {
    const { settings } = this.host;
    if (key.startsWith(SHOWN_PREFIX)) {
      const id = key.slice(SHOWN_PREFIX.length);
      const hidden = settings.hiddenControls.filter((other) => other !== id);
      await this.host.updateSettings({ hiddenControls: value === false ? [...hidden, id] : hidden });
      return;
    }
    if (!isScalarKey(key)) return;
    const patch = { [key]: value };
    if (normalizeSettings({ ...settings, ...patch })[key] !== value) return;
    await this.host.updateSettings(patch);
  }
  getSettingDefinitions() {
    return [...this.pageDefinitions(), this.toolbarGroup(), this.builtInGroup(), this.commandList(), this.suggestedGroup(), this.extensionList()];
  }
  pageDefinitions() {
    return [
      {
        name: "Toggle scope",
        desc: "This note only: pagination applies to the focused note and resets when it is closed or replaced. All notes: pagination applies everywhere at once and survives restarts.",
        control: {
          type: "dropdown",
          key: "scope",
          options: { note: "This note only (resets on close)", global: "All notes (persistent)" }
        }
      },
      {
        name: "Page size",
        desc: "Sheet dimensions used for the paginated view.",
        control: { type: "dropdown", key: "pageSize", options: Object.fromEntries(PAGE_SIZES.map((size) => [size.id, size.label])) }
      },
      {
        name: "Margins (mm)",
        desc: "Applied to all four sides of the on-screen sheet. 25.4 mm matches the Word default of one inch.",
        control: { type: "slider", key: "marginMm", min: 10, max: 40, step: 1 }
      },
      {
        name: "Properties in paginated view",
        desc: "Move to sidebar: the panel leaves the page; open it on demand with the toolbar's properties button or Obsidian's own properties view. Collapse in place: the panel stays on the page, folded. Leave unchanged: no intervention. The note's frontmatter is never modified.",
        control: {
          type: "dropdown",
          key: "propertiesMode",
          options: { sidebar: "Move to sidebar", collapse: "Collapse in place", none: "Leave unchanged" }
        }
      },
      {
        name: "Callouts in paginated view",
        desc: "Pagewise cards: callouts sit on a card like the linked mentions, with the callout's colour on its icon; your theme still sets fonts and colours. Theme: callouts look as your theme draws them.",
        control: { type: "dropdown", key: "calloutStyle", options: { cards: "Pagewise cards", theme: "As the theme draws them" } }
      },
      {
        name: "Gap between sheets (px)",
        control: { type: "slider", key: "gapPx", min: 0, max: 64, step: 4 }
      }
    ];
  }
  toolbarGroup() {
    return {
      type: "group",
      heading: "Toolbar",
      items: [
        {
          name: "Show the toolbar on",
          desc: "The formatting toolbar at the top of a note.",
          control: { type: "dropdown", key: "toolbarScope", options: { paginated: "Paginated notes only", all: "All notes" } }
        }
      ]
    };
  }
  /** A shown/hidden toggle for each built-in control. */
  builtInGroup() {
    return {
      type: "group",
      heading: "Built-in controls",
      items: this.host.builtInControls().map(({ id, label, note }) => ({
        name: label,
        desc: note ? `Turn off to remove this control from the toolbar. ${note}` : "Turn off to remove this control from the toolbar.",
        control: { type: "toggle", key: `${SHOWN_PREFIX}${id}` }
      }))
    };
  }
  /**
   * One row per command button, in toolbar order. Obsidian draws each row's delete
   * button and drag handle; each row adds its icon field with a preview.
   */
  commandList() {
    const buttons = this.host.settings.commandButtons;
    return {
      type: "list",
      heading: "Command buttons",
      emptyState: "Add any command from the command palette as a toolbar button.",
      addItem: buttons.length < MAX_COMMAND_BUTTONS ? {
        name: "Add command button",
        action: () => new CommandPicker(this.app, this.host, (command) => void this.addCommandButton(command)).open()
      } : void 0,
      onReorder: (from, to) => {
        const next = [...this.host.settings.commandButtons];
        const [moved] = next.splice(from, 1);
        if (moved) next.splice(to, 0, moved);
        void this.saveButtons(next, true);
      },
      onDelete: (index) => void this.saveButtons(this.host.settings.commandButtons.filter((_, i) => i !== index), true),
      items: buttons.map((button) => {
        const name = this.host.commandName(button.commandId);
        return {
          name: name ?? "Missing command",
          desc: name ? "Icon: a name from lucide.dev." : `${button.commandId}: the plugin that provides it is turned off or removed. The button returns with it.`,
          searchable: false,
          render: (setting) => this.iconField(setting, button)
        };
      })
    };
  }
  /**
   * Ready-made buttons for the popular plugins the user has enabled (toolbar/gallery.ts).
   * The group shows only while at least one suggestion is available.
   */
  suggestedGroup() {
    const { commandButtons: commandButtons2 } = this.host.settings;
    const suggestions = availableSuggestions(
      GALLERY,
      (id) => this.host.commandName(id) !== null,
      commandButtons2.map((button) => button.commandId)
    );
    const full = commandButtons2.length >= MAX_COMMAND_BUTTONS;
    return {
      type: "group",
      heading: "Suggested buttons",
      visible: suggestions.length > 0 && !full,
      items: suggestions.map((entry) => ({
        name: entry.label,
        desc: `From ${entry.plugin}.`,
        render: (setting) => {
          (0, import_obsidian4.setIcon)(setting.controlEl.createSpan({ cls: "pagewise-settings-icon" }), (0, import_obsidian4.getIcon)(entry.icon) ? entry.icon : "puzzle");
          setting.addButton((button) => button.setButtonText("Add").onClick(() => void this.addSuggestion(entry)));
        }
      }))
    };
  }
  /** The icon field of one command button, with a live preview. Typing never redraws the tab. */
  iconField(setting, button) {
    const preview = setting.controlEl.createSpan({ cls: "pagewise-settings-icon" });
    const showIcon = (icon) => {
      preview.empty();
      (0, import_obsidian4.setIcon)(preview, (0, import_obsidian4.getIcon)(icon) ? icon : "puzzle");
    };
    showIcon(button.icon);
    setting.addText(
      (text) => text.setPlaceholder(DEFAULT_COMMAND_ICON).setValue(button.icon).onChange((value) => {
        const icon = value.trim();
        showIcon(icon);
        if (!(0, import_obsidian4.getIcon)(icon)) return;
        const next = this.host.settings.commandButtons.map((other) => other.commandId === button.commandId ? { ...other, icon } : other);
        void this.saveButtons(next, false);
      })
    );
  }
  /** A shown/hidden toggle for each item another plugin added. */
  extensionList() {
    return {
      type: "list",
      heading: "Added by other plugins",
      emptyState: "No other plugin has added a toolbar button.",
      items: this.host.extensionItems().map(({ id, label }) => ({
        name: label,
        desc: id,
        control: { type: "toggle", key: `${SHOWN_PREFIX}${id}` }
      }))
    };
  }
  async addCommandButton(command) {
    const buttons = this.host.settings.commandButtons.filter((button) => button.commandId !== command.id);
    const icon = command.icon && (0, import_obsidian4.getIcon)(command.icon) ? command.icon : DEFAULT_COMMAND_ICON;
    await this.saveButtons([...buttons, { commandId: command.id, icon }], true);
  }
  async addSuggestion(entry) {
    const buttons = this.host.settings.commandButtons.filter((button) => button.commandId !== entry.commandId);
    if (buttons.length >= MAX_COMMAND_BUTTONS) return;
    const icon = (0, import_obsidian4.getIcon)(entry.icon) ? entry.icon : DEFAULT_COMMAND_ICON;
    await this.saveButtons([...buttons, { commandId: entry.commandId, icon }], true);
  }
  /** Saves the command buttons; `redraw` rebuilds the rows, which typing in an icon field must not do. */
  async saveButtons(commandButtons2, redraw) {
    await this.host.updateSettings({ commandButtons: commandButtons2 });
    if (redraw) this.update();
  }
};
function isScalarKey(key) {
  return SCALAR_KEYS.includes(key);
}
var CommandPicker = class extends import_obsidian4.FuzzySuggestModal {
  constructor(app, host, onChoose) {
    super(app);
    this.host = host;
    this.onChoose = onChoose;
    this.setPlaceholder("Choose a command for the toolbar");
  }
  getItems() {
    return this.host.listCommands();
  }
  getItemText(command) {
    return command.name;
  }
  onChooseItem(command) {
    this.onChoose(command);
  }
};

// src/mentions/mentionFooters.ts
var import_obsidian6 = require("obsidian");

// src/mentions/mentionFooter.ts
var import_obsidian5 = require("obsidian");

// src/mentions/fold.ts
function shownWhenFolded(total, limit) {
  return total > limit + 1 ? limit : total;
}
function addFoldToggle(parent, options) {
  let unfolded = options.unfolded;
  const toggle = parent.createSpan({ cls: "pagewise-fold-toggle", attr: { role: "button", tabindex: "0" } });
  const render = () => {
    toggle.setText(unfolded ? "Show fewer" : options.foldedText);
    toggle.setAttr("aria-expanded", String(unfolded));
  };
  const flip = () => {
    unfolded = !unfolded;
    render();
    options.onChange(unfolded);
  };
  toggle.addEventListener("click", flip);
  onKeys(toggle, ["Enter", " "], flip);
  render();
}
function onKeys(el, keys, action) {
  el.addEventListener("keydown", (event) => {
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    action(event);
  });
}

// src/mentions/section.ts
function addSection(parent, title, count) {
  const section = parent.createDiv({ cls: "pagewise-mentions-section" });
  const header = section.createDiv({ cls: "pagewise-mentions-header" });
  header.createSpan({ cls: "pagewise-mentions-title", text: title, attr: { role: "heading", "aria-level": "2" } });
  if (count !== void 0) header.createSpan({ cls: "pagewise-mentions-count", text: String(count) });
  return section;
}

// src/mentions/alsoLinked.ts
var SHOWN_PROPERTY_LINKS = 5;
function renderAlsoLinked(parent, notes, fold) {
  if (notes.length === 0) return;
  const line = addSection(parent, "Linked from properties", notes.length).createDiv({ cls: "pagewise-also-linked" });
  line.toggleClass("is-unfolded", fold.unfolded);
  const list = line.createEl("ul", { cls: "pagewise-also-linked-list" });
  const shown = shownWhenFolded(notes.length, SHOWN_PROPERTY_LINKS);
  notes.forEach((note, index) => {
    const item = list.createEl("li", { cls: "pagewise-also-linked-item" });
    item.toggleClass("is-folded", index >= shown);
    const pill = item.createSpan({ cls: "pagewise-also-linked-note", text: note.name, attr: { role: "link", tabindex: "0" } });
    pill.addEventListener("click", (event) => note.open(event));
    onKeys(pill, ["Enter"], (event) => note.open(event));
  });
  const hidden = notes.length - shown;
  if (hidden === 0) return;
  const more = list.createEl("li", { cls: "pagewise-also-linked-more", attr: { role: "none" } });
  addFoldToggle(more, {
    foldedText: `${hidden} more`,
    unfolded: fold.unfolded,
    onChange: (unfolded) => {
      line.toggleClass("is-unfolded", unfolded);
      fold.onChange(unfolded);
    }
  });
}

// src/mentions/columns.ts
function cardWeight(markdown) {
  const TITLE = 80;
  const PASSAGE = 40;
  return TITLE + markdown.reduce((sum, passage) => sum + PASSAGE + passage.length, 0);
}
var ColumnBalance = class {
  constructor(columns) {
    this.heights = Array.from({ length: columns }, () => 0);
  }
  /** The column for a card of this weight: the lowest one, the leftmost on a tie. */
  place(weight) {
    let target = 0;
    this.heights.forEach((height, index) => {
      if (height < this.heights[target]) target = index;
    });
    this.heights[target] += weight;
    return target;
  }
};

// src/mentions/mentionIndex.ts
var LONG_PASSAGE = 2e3;
var CONTEXT_LINES = 2;
function collectMentions(index, targetPath) {
  const citations = [];
  const propertyLinks = [];
  const sources = index.sourcesOf(targetPath).filter((source) => source !== targetPath);
  const names = displayNames(sources);
  for (const source of sources) {
    const cache = index.cacheOf(source);
    if (!cache) continue;
    const resolvesHere = ({ link }) => index.resolve(link, source) === targetPath;
    const textLinks = [...cache.links ?? [], ...cache.embeds ?? []].filter(resolvesHere);
    const name = names.get(source) ?? source;
    if (textLinks.length > 0) {
      citations.push({ path: source, name, passages: passagesFor(cache, textLinks.map((link) => link.position)) });
    } else if ((cache.frontmatterLinks ?? []).some(resolvesHere)) {
      propertyLinks.push({ path: source, name });
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name);
  return { citations: citations.sort(byName), propertyLinks: propertyLinks.sort(byName) };
}
function passagesFor(cache, links) {
  const contains = (outer, inner) => outer.start.offset <= inner.start.offset && inner.end.offset <= outer.end.offset;
  const seen = /* @__PURE__ */ new Map();
  for (const link of links) {
    const items = (cache.listItems ?? []).filter((item) => contains(item.position, link));
    const innermost = items.sort((a, b) => b.position.start.offset - a.position.start.offset)[0];
    const block = innermost?.position ?? cache.sections?.find((section) => contains(section.position, link))?.position ?? link;
    const known = seen.get(block.start.offset);
    if (!known) {
      seen.set(block.start.offset, { from: block.start.offset, to: block.end.offset, link: link.start.offset, line: link.start.line });
    } else if (link.start.offset < known.link) {
      known.link = link.start.offset;
      known.line = link.start.line;
    }
  }
  return [...seen.values()].sort((a, b) => a.from - b.from);
}
function passageMarkdown(text, passage) {
  let markdown = text.slice(passage.from, passage.to);
  if (markdown.length > LONG_PASSAGE) {
    const lines = markdown.split("\n");
    const at = text.slice(passage.from, passage.link).split("\n").length - 1;
    markdown = lines.slice(Math.max(0, at - CONTEXT_LINES), at + CONTEXT_LINES + 1).join("\n");
  }
  return withoutEmbeds(markdown);
}
function withoutEmbeds(markdown) {
  return markdown.replace(/!\[\[/g, "[[").replace(/!\[([^\]\n]*)\]\(/g, "[$1](");
}
function displayNames(paths) {
  const base = (path) => stripMd(path.slice(path.lastIndexOf("/") + 1));
  const counts = /* @__PURE__ */ new Map();
  paths.forEach((path) => counts.set(base(path), (counts.get(base(path)) ?? 0) + 1));
  return new Map(paths.map((path) => [path, (counts.get(base(path)) ?? 0) > 1 ? stripMd(path) : base(path)]));
}
function stripMd(name) {
  return name.endsWith(".md") ? name.slice(0, -3) : name;
}

// src/mentions/mentionFooter.ts
var HOVER_SOURCE = "pagewise";
var SHOWN_CITATIONS = 20;
var MentionFooter = class extends import_obsidian5.Component {
  constructor(app, index, host, notePath) {
    super();
    this.app = app;
    this.index = index;
    this.notePath = notePath;
    /** Page preview's popover for a link in the footer, while one shows. */
    this.hoverPopover = null;
    /** Everything the last draw rendered, unloaded before the next draw. */
    this.drawn = null;
    this.shown = "";
    this.generation = 0;
    this.disposed = false;
    this.cardsUnfolded = false;
    this.pillsUnfolded = false;
    this.el = host.createDiv({ cls: "pagewise-mentions", attr: { role: "region", "aria-label": "Linked mentions" } });
  }
  onload() {
    void this.refresh();
  }
  onunload() {
    this.disposed = true;
    this.generation++;
    this.el.remove();
  }
  /** Reads the mentions again and redraws if anything the footer shows changed. */
  async refresh() {
    const generation = ++this.generation;
    const { citations, propertyLinks } = collectMentions(this.index, this.notePath);
    const cards = await Promise.all(citations.map((citation) => this.card(citation)));
    if (this.disposed || generation !== this.generation) return;
    const present = cards.filter((card) => card !== null);
    const shown = JSON.stringify([present.map((card) => [card.citation.path, card.citation.name, card.markdown]), propertyLinks]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.draw(present, propertyLinks);
  }
  /** A citation with its passages' Markdown, or null when its note can no longer be read. */
  async card(citation) {
    const file = this.app.vault.getFileByPath(citation.path);
    if (!file) return null;
    try {
      const text = await this.app.vault.cachedRead(file);
      return { citation, markdown: citation.passages.map((passage) => passageMarkdown(text, passage)) };
    } catch {
      return null;
    }
  }
  draw(cards, propertyLinks) {
    if (this.drawn) this.removeChild(this.drawn);
    const drawn = this.addChild(new import_obsidian5.Component());
    this.drawn = drawn;
    this.el.empty();
    if (cards.length === 0 && propertyLinks.length === 0) {
      addSection(this.el, "Linked mentions").createDiv({ cls: "pagewise-mentions-empty", text: "No notes link here." });
      return;
    }
    if (cards.length > 0) {
      const section = addSection(this.el, "Linked mentions", cards.length);
      const grid = section.createDiv({ cls: "pagewise-mentions-cards" });
      const columns = [grid.createDiv({ cls: "pagewise-mentions-column" }), grid.createDiv({ cls: "pagewise-mentions-column" })];
      const balance = new ColumnBalance(columns.length);
      const place = (card, folded) => this.drawCard(columns[balance.place(cardWeight(card.markdown))], card, drawn, folded);
      const shown = shownWhenFolded(cards.length, SHOWN_CITATIONS);
      cards.slice(0, shown).forEach((card) => place(card, false));
      if (shown < cards.length) {
        let restDrawn = false;
        const drawRest = () => {
          restDrawn = true;
          cards.slice(shown).forEach((card) => place(card, true));
        };
        if (this.cardsUnfolded) drawRest();
        grid.toggleClass("is-unfolded", this.cardsUnfolded);
        addFoldToggle(section.createDiv({ cls: "pagewise-mentions-more" }), {
          foldedText: `${cards.length - shown} more notes`,
          unfolded: this.cardsUnfolded,
          onChange: (unfolded) => {
            if (unfolded && !restDrawn) drawRest();
            this.cardsUnfolded = unfolded;
            grid.toggleClass("is-unfolded", unfolded);
          }
        });
      }
    }
    renderAlsoLinked(
      this.el,
      propertyLinks.map(({ path, name }) => ({ name, open: (event) => this.openNote(path, event) })),
      { unfolded: this.pillsUnfolded, onChange: (unfolded) => this.pillsUnfolded = unfolded }
    );
  }
  drawCard(column, { citation, markdown }, drawn, folded) {
    const card = column.createDiv({ cls: "pagewise-mention" });
    card.toggleClass("is-folded", folded);
    const title = card.createDiv({ cls: "pagewise-mention-title", text: citation.name, attr: { role: "link", tabindex: "0" } });
    title.addEventListener("click", (event) => this.openNote(citation.path, event));
    onKeys(title, ["Enter"], (event) => this.openNote(citation.path, event));
    citation.passages.forEach((passage, index) => {
      const el = card.createDiv({ cls: "pagewise-mention-passage markdown-rendered" });
      el.addEventListener("click", (event) => this.onPassageClick(event, citation.path, passage.line));
      el.addEventListener("mouseover", (event) => this.onPassageHover(event, el, citation.path));
      import_obsidian5.MarkdownRenderer.render(this.app, markdown[index], el, citation.path, drawn).then(
        () => this.markSelfLinks(el, citation.path),
        () => el.setText(markdown[index])
      );
    });
  }
  /** Gives the links to this note a class, so the stylesheet can set them apart. */
  markSelfLinks(el, sourcePath) {
    el.querySelectorAll("a.internal-link").forEach((link) => {
      const target = this.app.metadataCache.getFirstLinkpathDest((0, import_obsidian5.getLinkpath)(link.dataset.href ?? ""), sourcePath);
      link.toggleClass("pagewise-mention-self", target?.path === this.notePath);
    });
  }
  /** A link opens its target; anywhere else in a passage opens the citing note at the passage's link. */
  onPassageClick(event, sourcePath, line) {
    const target = event.target instanceof Element ? event.target : null;
    const link = target?.closest("a");
    if (link?.hasClass("internal-link")) {
      event.preventDefault();
      void this.app.workspace.openLinkText(link.dataset.href ?? link.getText(), sourcePath, import_obsidian5.Keymap.isModEvent(event));
      return;
    }
    if (link) return;
    const file = this.app.vault.getFileByPath(sourcePath);
    if (file) void this.app.workspace.getLeaf(import_obsidian5.Keymap.isModEvent(event)).openFile(file, { eState: { line } });
  }
  /** Hands a hovered link to Page preview, as Obsidian's own panels do. */
  onPassageHover(event, el, sourcePath) {
    const link = event.target instanceof Element ? event.target.closest("a.internal-link") : null;
    if (!link || !el.contains(link)) return;
    this.app.workspace.trigger("hover-link", {
      event,
      source: HOVER_SOURCE,
      hoverParent: this,
      targetEl: link,
      linktext: link.dataset.href ?? link.getText(),
      sourcePath
    });
  }
  openNote(path, event) {
    void this.app.workspace.openLinkText(path, this.notePath, import_obsidian5.Keymap.isModEvent(event));
  }
};

// src/mentions/mentionFooters.ts
var MentionFooters = class {
  constructor(app, index) {
    this.app = app;
    this.index = index;
    this.footers = /* @__PURE__ */ new Map();
  }
  /** Adds footers to these panes, moves them when a pane changes note, and removes every other one. */
  sync(panes) {
    const wanted = /* @__PURE__ */ new Map();
    panes.forEach(({ root, path }) => {
      const host = root.querySelector(DOM.embeddedBacklinks);
      if (host && path !== null) wanted.set(root, { host, path });
    });
    this.footers.forEach((footer, root) => {
      const want = wanted.get(root);
      if (want && want.path === footer.notePath && footer.el.parentElement === want.host) return;
      footer.unload();
      this.footers.delete(root);
    });
    wanted.forEach(({ host, path }, root) => {
      if (this.footers.has(root)) return;
      const footer = new MentionFooter(this.app, this.index, host, path);
      footer.load();
      this.footers.set(root, footer);
    });
  }
  /** Re-reads every footer's mentions, after Obsidian's metadata changed. */
  refresh() {
    this.footers.forEach((footer) => void footer.refresh());
  }
  dispose() {
    this.footers.forEach((footer) => footer.unload());
    this.footers.clear();
  }
};
function obsidianLinkIndex(app) {
  const { metadataCache } = app;
  return {
    sourcesOf: (targetPath) => Object.entries(metadataCache.resolvedLinks).filter(([, targets]) => (targets[targetPath] ?? 0) > 0).map(([source]) => source),
    cacheOf: (path) => {
      const file = app.vault.getFileByPath(path);
      return file ? metadataCache.getFileCache(file) : null;
    },
    resolve: (link, sourcePath) => metadataCache.getFirstLinkpathDest((0, import_obsidian6.getLinkpath)(link), sourcePath)?.path ?? null
  };
}

// src/toolbar/noteToolbar.ts
var import_obsidian9 = require("obsidian");

// src/toolbar/controls.ts
var OVERFLOW_RANK = {
  background: 10,
  image: 20,
  table: 21,
  highlight: 22,
  /** Added controls take ranks from here up to (not including) ADDED_END, rightmost lowest. */
  added: 30,
  addedEnd: 31,
  link: 40,
  lists: 41,
  headings: 42,
  italic: 43,
  bold: 44,
  forward: 50,
  back: 51,
  properties: 60
};
function addedRank(index, count) {
  return OVERFLOW_RANK.added + (count - 1 - index) / Math.max(count, 1);
}
var NAVIGATION_CONTROLS = [
  { id: "back", label: "Back", icon: ["arrow-left"], command: "app:go-back", overflowRank: OVERFLOW_RANK.back },
  { id: "forward", label: "Forward", icon: ["arrow-right"], command: "app:go-forward", overflowRank: OVERFLOW_RANK.forward }
];
var EDITING_CONTROLS = [
  { id: "headings", label: "Headings", icon: ["heading"], group: 0, overflowRank: OVERFLOW_RANK.headings, menu: "headings" },
  { id: "lists", label: "Lists and blocks", icon: ["list"], group: 0, overflowRank: OVERFLOW_RANK.lists, menu: "blocks" },
  { id: "bold", label: "Bold", icon: ["bold"], group: 1, overflowRank: OVERFLOW_RANK.bold, command: "editor:toggle-bold" },
  { id: "italic", label: "Italic", icon: ["italic"], group: 1, overflowRank: OVERFLOW_RANK.italic, command: "editor:toggle-italics" },
  { id: "highlight", label: "Highlight", icon: ["highlighter", "paintbrush"], group: 1, overflowRank: OVERFLOW_RANK.highlight, menu: "highlight" },
  { id: "link", label: "Insert link", icon: ["link-2", "link"], group: 2, overflowRank: OVERFLOW_RANK.link, command: "editor:insert-link" },
  { id: "table", label: "Table", icon: ["table", "grid-3x3"], group: 2, overflowRank: OVERFLOW_RANK.table, menu: "table" },
  { id: "image", label: "Insert image", icon: ["image-plus", "image"], group: 2, overflowRank: OVERFLOW_RANK.image, command: "editor:attach-file" }
];
var TRAILING_CONTROLS = [
  {
    id: "background",
    label: "Background",
    icon: ["swatch-book", "palette"],
    overflowRank: OVERFLOW_RANK.background,
    note: "Shows on paginated notes while Home Cards is installed, which lends the patterns."
  },
  { id: "properties", label: "Properties", icon: ["info"], overflowRank: OVERFLOW_RANK.properties }
];
var BUILT_IN_CONTROLS = [
  ...NAVIGATION_CONTROLS,
  ...EDITING_CONTROLS,
  ...TRAILING_CONTROLS
].map(({ id, label, ...rest }) => ({ id, label, note: "note" in rest ? rest.note : void 0 }));
var HIGHLIGHT_CHOICES = [
  { id: "plain", title: "Highlight", commandId: "editor:toggle-highlight" },
  ...["red", "orange", "yellow", "green", "blue", "purple"].map((colour) => ({
    id: colour,
    title: `${colour[0].toUpperCase()}${colour.slice(1)} highlight`,
    commandId: `editor:toggle-highlight-${colour}`
  }))
];
function availableHighlights(hasCommand) {
  return HIGHLIGHT_CHOICES.filter((choice) => choice.id === "plain" || hasCommand(choice.commandId));
}
function resolveControl(control, hasCommand) {
  if (control.menu === "highlight" && availableHighlights(hasCommand).length < 2) return { command: HIGHLIGHT_CHOICES[0].commandId };
  return { command: control.command, menu: control.menu };
}
function editingGroups() {
  const groups = [];
  EDITING_CONTROLS.forEach((control) => (groups[control.group] ??= []).push(control));
  return groups;
}

// src/toolbar/icons.ts
var import_obsidian7 = require("obsidian");
var HEADING_ICON_PREFIX = "pagewise-heading-";
var SEPARATOR_ICON = "pagewise-separator";
function headingIcon(level) {
  return `${HEADING_ICON_PREFIX}${level}`;
}
function registerCustomIcons(levels) {
  levels.forEach((level) => {
    (0, import_obsidian7.addIcon)(
      headingIcon(level),
      `<rect x="14" y="14" width="72" height="72" rx="16" fill="none" stroke="currentColor" stroke-width="7"/><text x="50" y="68" text-anchor="middle" font-size="48" font-weight="600" fill="currentColor">${level}</text>`
    );
  });
  (0, import_obsidian7.addIcon)(
    SEPARATOR_ICON,
    '<circle cx="16" cy="50" r="9" fill="currentColor"/><line x1="34" y1="50" x2="88" y2="50" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>'
  );
  return () => [...levels.map(headingIcon), SEPARATOR_ICON].forEach((id) => (0, import_obsidian7.removeIcon)(id));
}
function resolveIcon(icons) {
  return icons.find((name) => (0, import_obsidian7.getIcon)(name)) ?? icons[icons.length - 1];
}

// src/toolbar/markdownActions.ts
var HEADING_LEVELS = [1, 2, 3, 4, 5, 6];
function setHeading(editor, level) {
  const lineNumber = editor.getCursor().line;
  const line = editor.getLine(lineNumber);
  const match = /^(#{1,6})\s+/.exec(line);
  const body = match ? line.slice(match[0].length) : line;
  const next = match?.[1].length === level ? body : `${"#".repeat(level)} ${body}`;
  editor.setLine(lineNumber, next);
  editor.setCursor({ line: lineNumber, ch: next.length });
}
function insertCallout(editor, type, inline) {
  const selection = editor.getSelection();
  const lead = onBlankLine(editor) ? "" : "\n\n";
  if (inline) {
    editor.replaceSelection(`${lead}> [!${type}] ${selection}`);
    return;
  }
  const body = selection ? selection.split("\n").map((line) => `> ${line}`).join("\n") : "> ";
  editor.replaceSelection(`${lead}> [!${type}]
${body}`);
}
function insertSeparator(editor) {
  editor.replaceSelection(onBlankLine(editor) ? "---\n" : "\n\n---\n");
}
function onBlankLine(editor) {
  return editor.getLine(editor.getCursor().line).trim().length === 0;
}

// src/toolbar/menus.ts
var import_obsidian8 = require("obsidian");
var MENU_CLASS = "pagewise-menu";
var hideListeners = /* @__PURE__ */ new WeakMap();
function createMenu() {
  const menu = new import_obsidian8.Menu();
  menu.setUseNativeMenu(false);
  menuDom(menu)?.classList.add(MENU_CLASS);
  const listeners = [];
  hideListeners.set(menu, listeners);
  menu.onHide(() => listeners.forEach((listener) => listener()));
  return menu;
}
function whenHidden(menu, listener) {
  const listeners = hideListeners.get(menu);
  if (listeners) listeners.push(listener);
  else menu.onHide(listener);
}
function addEntry(menu, entry) {
  let added;
  menu.addItem((item) => {
    added = item;
    item.setTitle(entry.title).setIcon(resolveIcon(entry.icon));
    if (entry.disabled) item.setDisabled(true);
    else item.onClick(entry.action);
  });
  return added;
}
function addSubmenu(menu, title, icon, entries, disabled = false) {
  menu.addItem((item) => {
    item.setTitle(title).setIcon(resolveIcon(icon));
    if (disabled) {
      item.setDisabled(true);
      return;
    }
    const itemDom = menuItemDom(item);
    if (!itemDom) {
      const fallback = entries.find((entry) => !entry.disabled);
      if (fallback) item.onClick(fallback.action);
      return;
    }
    const arrow = itemDom.createSpan({ cls: "pagewise-submenu-arrow" });
    (0, import_obsidian8.setIcon)(arrow, "chevron-right");
    let submenu = null;
    const close = () => {
      submenu?.hide();
      submenu = null;
    };
    const open = () => {
      if (submenu) return;
      submenu = createMenu();
      entries.forEach(
        (entry) => addEntry(submenu, {
          ...entry,
          action: () => {
            entry.action();
            menu.hide();
          }
        })
      );
      const rect = itemDom.getBoundingClientRect();
      submenu.showAtPosition({ x: rect.right + 4, y: rect.top }, itemDom.doc);
    };
    itemDom.addEventListener("mouseenter", open);
    item.onClick(open);
    menuDom(menu)?.addEventListener("mouseover", (event) => {
      if (event.target instanceof Node && !itemDom.contains(event.target)) close();
    });
    whenHidden(menu, close);
  });
}
function addHotkeyHint(commands, item, commandId) {
  const hint = commands.commandHotkey(commandId);
  const dom = menuItemDom(item);
  if (!hint || !dom) return;
  dom.createSpan({ cls: "pagewise-hotkey", text: hint });
}

// src/toolbar/formatMenus.ts
var BLOCK_COMMANDS = [
  { title: "List", icon: ["list"], commandId: "editor:toggle-bullet-list" },
  { title: "Ordered list", icon: ["list-ordered"], commandId: "editor:toggle-numbered-list" },
  { title: "Block quote", icon: ["message-square-quote", "quote"], commandId: "editor:toggle-blockquote" },
  { title: "Todo", icon: ["check-square", "square-check"], commandId: "editor:toggle-checklist-status" }
];
var CALLOUT_TYPES = [
  { id: "note", title: "Note", icon: ["pencil"] },
  { id: "tip", title: "Tip", icon: ["flame"] },
  { id: "important", title: "Important", icon: ["alert-circle", "circle-alert"] },
  { id: "warning", title: "Warning", icon: ["alert-triangle", "triangle-alert"] },
  { id: "caution", title: "Caution", icon: ["alert-octagon", "octagon-alert"] }
];
var CALLOUT_ICON = ["list-indent-increase", "indent"];
function fillHeadingMenu(menu, editor) {
  HEADING_LEVELS.forEach(
    (level) => addEntry(menu, { title: `Heading ${level}`, icon: [headingIcon(level)], action: () => setHeading(editor, level) })
  );
}
function fillBlocksMenu(menu, commands, editor) {
  BLOCK_COMMANDS.forEach(({ title, icon, commandId }) => {
    const item = addEntry(menu, { title, icon, action: () => commands.runCommand(commandId) });
    addHotkeyHint(commands, item, commandId);
  });
  const calloutEntries = (inline) => CALLOUT_TYPES.map(({ id, title, icon }) => ({ title, icon, action: () => insertCallout(editor, id, inline) }));
  addSubmenu(menu, "Callout", CALLOUT_ICON, calloutEntries(false));
  addSubmenu(menu, "Callout (inline)", CALLOUT_ICON, calloutEntries(true));
  menu.addSeparator();
  addEntry(menu, { title: "Separator", icon: [SEPARATOR_ICON], action: () => insertSeparator(editor) });
}
var HIGHLIGHT_ICON = ["highlighter", "paintbrush"];
function fillHighlightMenu(menu, commands) {
  availableHighlights((id) => commands.hasCommand(id)).forEach(({ id, title, commandId }, index) => {
    if (index === 1) menu.addSeparator();
    const item = addEntry(menu, { title, icon: HIGHLIGHT_ICON, action: () => commands.runCommand(commandId) });
    menuItemDom(item)?.classList.add(`pagewise-highlight-${id}`);
    addHotkeyHint(commands, item, commandId);
  });
}

// src/appearance/patternStyle.ts
var PATTERN_PROPERTIES = {
  tileLight: "--pagewise-pattern-light",
  tileDark: "--pagewise-pattern-dark",
  veilLight: "--pagewise-veil-light",
  veilDark: "--pagewise-veil-dark"
};
function showPattern(el, background) {
  if (!background) {
    el.removeAttribute(PATTERN_ATTRIBUTE);
    Object.values(PATTERN_PROPERTIES).forEach((name) => el.style.removeProperty(name));
    return;
  }
  const tileLight = `url("${background.tiles.light}")`;
  if (el.getAttribute(PATTERN_ATTRIBUTE) === background.id && el.style.getPropertyValue(PATTERN_PROPERTIES.tileLight) === tileLight) return;
  el.setAttribute(PATTERN_ATTRIBUTE, background.id);
  el.style.setProperty(PATTERN_PROPERTIES.tileLight, tileLight);
  el.style.setProperty(PATTERN_PROPERTIES.tileDark, `url("${background.tiles.dark}")`);
  el.style.setProperty(PATTERN_PROPERTIES.veilLight, percent(background.veil.light));
  el.style.setProperty(PATTERN_PROPERTIES.veilDark, percent(background.veil.dark));
}
function percent(share) {
  return `${(share * 100).toFixed(1)}%`;
}

// src/toolbar/backgroundPalette.ts
var BackgroundPalette = class {
  constructor(host, toggle, choice, refocus = () => this.toggle.focus()) {
    this.host = host;
    this.toggle = toggle;
    this.choice = choice;
    this.refocus = refocus;
    this.panel = null;
    this.items = [];
    this.onPointerDown = (event) => {
      const target = event.target;
      if (!this.panel || !target) return;
      if (this.panel.contains(target) || this.toggle.contains(target)) return;
      this.close(false);
    };
    this.onKeyDown = (event) => {
      if (event.key !== "Escape" || !this.panel) return;
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    };
  }
  get isOpen() {
    return this.panel !== null;
  }
  open() {
    if (this.panel) return;
    const doc = this.host.ownerDocument;
    const panel = this.host.createDiv({ cls: "pagewise-palette", attr: { role: "dialog", "aria-label": "Background" } });
    const { status, backgrounds } = this.choice.offered();
    if (status === "incompatible") {
      panel.createEl("p", {
        cls: "pagewise-palette-note",
        text: "This version of Pagewise does not support the installed Home Cards. Update Pagewise to use its backgrounds."
      });
    } else {
      const grid = panel.createDiv({ cls: "pagewise-swatches", attr: { role: "radiogroup", "aria-label": "Background" } });
      grid.addEventListener("keydown", (event) => this.onArrow(event));
      const choices = [
        { id: PLAIN, label: "Plain", background: null },
        ...backgrounds.map((background) => ({ id: background.id, label: background.label, background }))
      ];
      this.items = choices.map(({ id, label, background }) => {
        const button = grid.createEl("button", { cls: "pagewise-swatch-item", attr: { type: "button", role: "radio" } });
        const face = button.createDiv({ cls: "pagewise-swatch" });
        showPattern(face, background);
        button.createDiv({ cls: "pagewise-swatch-label", text: label });
        button.addEventListener("click", () => this.pick(id));
        return { id, button };
      });
    }
    this.panel = panel;
    this.paint();
    this.toggle.setAttribute("aria-expanded", "true");
    doc.addEventListener("pointerdown", this.onPointerDown, true);
    doc.addEventListener("keydown", this.onKeyDown, true);
    const selected = this.items.find((item) => item.button.tabIndex === 0)?.button;
    if (selected) selected.focus();
    else {
      panel.tabIndex = -1;
      panel.focus();
    }
  }
  /** Closes the panel; `refocus` returns focus through the refocus callback (the Background button by default). */
  close(refocus) {
    if (!this.panel) return;
    const doc = this.host.ownerDocument;
    doc.removeEventListener("pointerdown", this.onPointerDown, true);
    doc.removeEventListener("keydown", this.onKeyDown, true);
    this.panel.remove();
    this.panel = null;
    this.items = [];
    this.toggle.setAttribute("aria-expanded", "false");
    if (refocus) this.refocus();
  }
  /** Moves the selection mark to the stored background, or to Plain when Home Cards does not offer it now. */
  paint() {
    const stored = this.choice.current();
    const current = this.items.some((item) => item.id === stored) ? stored : PLAIN;
    this.items.forEach(({ id, button }) => {
      const on = id === current;
      button.setAttribute("aria-checked", String(on));
      button.tabIndex = on ? 0 : -1;
    });
  }
  pick(id) {
    if (id !== this.choice.current()) this.choice.choose(id);
    this.paint();
  }
  /** Arrow keys move through the grid in reading order and choose the swatch reached. */
  onArrow(event) {
    const index = this.items.findIndex((item) => item.button === event.target);
    if (index < 0) return;
    const columns = this.columns();
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : event.key === "ArrowDown" ? columns : event.key === "ArrowUp" ? -columns : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = this.items[Math.min(this.items.length - 1, Math.max(0, index + step))];
    this.pick(next.id);
    next.button.focus();
  }
  /** Swatches in the first row, read from the layout so the grid may reflow. */
  columns() {
    const top = this.items[0]?.button.offsetTop;
    const count = this.items.filter((item) => item.button.offsetTop === top).length;
    return Math.max(1, count);
  }
};

// src/toolbar/overflow.ts
var OVERFLOWED_CLASS = "is-overflowed";
var EMPTY_CLASS = "is-empty";
var UNAVAILABLE_CLASS = "is-unavailable";
var DISABLED_CLASS = "is-disabled";
var TOLERANCE = 0.5;
function fitToWidth(boxes, items) {
  const { groups, more } = boxes;
  const grouped = items.filter((item) => item.group !== null);
  const sections = new Set(grouped.map(({ group }) => group.parentElement).filter((el) => el !== null));
  sections.forEach((section) => section.classList.remove(EMPTY_CLASS));
  items.forEach(({ button }) => button.classList.remove(OVERFLOWED_CLASS));
  grouped.forEach(({ group }) => group.classList.remove(EMPTY_CLASS));
  grouped.forEach(({ group }) => group.classList.toggle(EMPTY_CLASS, groupIsEmpty(group)));
  const markSections = () => sections.forEach((section) => section.classList.toggle(EMPTY_CLASS, sectionIsEmpty(section)));
  markSections();
  more.classList.add(OVERFLOWED_CLASS);
  if (groups.offsetParent === null || !overflowing(boxes)) return;
  more.classList.remove(OVERFLOWED_CLASS);
  const leaving = [...items].sort((a, b) => a.overflowRank - b.overflowRank);
  for (const { button, group } of leaving) {
    if (!overflowing(boxes)) break;
    if (button.offsetParent === null) continue;
    button.classList.add(OVERFLOWED_CLASS);
    if (group && groupIsEmpty(group)) {
      group.classList.add(EMPTY_CLASS);
      markSections();
    }
  }
  if (!items.some(({ button }) => button.classList.contains(OVERFLOWED_CLASS))) more.classList.add(OVERFLOWED_CLASS);
}
function overflowing({ bar, groups, trailing }) {
  const shown = Array.from(groups.querySelectorAll("button")).filter((button) => button.offsetParent !== null);
  const last = shown[shown.length - 1];
  if (last && last.getBoundingClientRect().right > groups.getBoundingClientRect().right + TOLERANCE) return true;
  const barBox = bar.getBoundingClientRect();
  const contentRight = barBox.right - parseFloat(bar.ownerDocument.defaultView?.getComputedStyle(bar).paddingRight ?? "0");
  return trailing.getBoundingClientRect().right > contentRight + TOLERANCE;
}
function sectionIsEmpty(section) {
  return Array.from(section.children).every(
    (group) => group.classList.contains(EMPTY_CLASS) || group.offsetParent === null
  );
}
function groupIsEmpty(group) {
  return Array.from(group.children).every(
    (child) => child.classList.contains(OVERFLOWED_CLASS) || child.classList.contains(UNAVAILABLE_CLASS)
  );
}

// src/toolbar/rovingFocus.ts
var RovingTabStop = class {
  constructor(root, selector) {
    this.root = root;
    this.selector = selector;
  }
  /** Makes the target the bar's one tab stop, when it is one of the bar's buttons. */
  set(target) {
    if (!(target instanceof Node) || !target.instanceOf(HTMLElement) || !target.matches(this.selector)) return;
    this.buttons().forEach((button) => button.tabIndex = button === target ? 0 : -1);
  }
  /** Keeps the bar reachable by Tab when its current tab stop is hidden. */
  ensure() {
    const visible = this.visible();
    if (!visible.some((button) => button.tabIndex === 0) && visible.length > 0) this.set(visible[0]);
  }
  /** Moves focus for the arrow, Home and End keys; other keys pass through. */
  onKeydown(event) {
    const buttons = this.visible();
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const next = event.key === "ArrowRight" ? buttons[(index + 1) % buttons.length] : event.key === "ArrowLeft" ? buttons[(index - 1 + buttons.length) % buttons.length] : event.key === "Home" ? buttons[0] : event.key === "End" ? buttons[buttons.length - 1] : null;
    if (!next) return;
    event.preventDefault();
    this.set(next);
    next.focus();
  }
  buttons() {
    return Array.from(this.root.querySelectorAll(this.selector));
  }
  visible() {
    return this.buttons().filter((button) => button.offsetParent !== null);
  }
};
function focusDestination(buttons, from, { isShown, movedToMore, more }) {
  if (more !== null && from !== more && movedToMore(from) && isShown(more)) return more;
  const index = buttons.indexOf(from);
  if (index < 0) return buttons.find(isShown) ?? null;
  for (let i = index - 1; i >= 0; i--) if (isShown(buttons[i])) return buttons[i];
  for (let i = index + 1; i < buttons.length; i++) if (isShown(buttons[i])) return buttons[i];
  return null;
}

// src/tables/tableModel.ts
function isTableLine(line) {
  return line.includes("|");
}
function parseTable(lines) {
  if (lines.length < 2) return null;
  const header = splitCells(lines[0]);
  const alignments = parseDelimiter(lines[1]);
  if (header.length === 0 || alignments === null) return null;
  const width = header.length;
  const rows = lines.slice(2).map((line) => normalizeRow(splitCells(line), width));
  return {
    header,
    alignments: normalizeAlignments(alignments, width),
    rows,
    indent: /^\s*/.exec(lines[0])?.[0] ?? ""
  };
}
function serializeTable(model) {
  const rows = model.rows.map((row) => normalizeRow(row, model.header.length));
  const columnCount = Math.max(model.header.length, ...rows.map((row) => row.length));
  const widths = Array.from(
    { length: columnCount },
    (_, col) => Math.max(3, (model.header[col] ?? "").length, ...rows.map((row) => (row[col] ?? "").length))
  );
  const line = (cells) => `${model.indent}| ${cells.map((cell, col) => cell.padEnd(widths[col])).join(" | ")} |`;
  const delimiter = model.alignments.map((alignment, col) => delimiterCell(alignment, widths[col]));
  return [line(model.header), line(delimiter), ...rows.map(line)];
}
function setAlignment(model, startColumn, endColumn, alignment) {
  const start = Math.min(startColumn, endColumn);
  const end = Math.max(startColumn, endColumn);
  if (!validColumn(model, start) || !validColumn(model, end)) return null;
  const alignments = model.alignments.map(
    (existing, column) => column >= start && column <= end ? alignment : existing
  );
  return { ...model, alignments };
}
function insertRow(model, index) {
  const at = clamp(index, 0, model.rows.length);
  const rows = [...model.rows];
  rows.splice(at, 0, new Array(model.header.length).fill(""));
  return { ...model, rows };
}
function insertColumn(model, index) {
  const at = clamp(index, 0, model.header.length);
  const header = [...model.header];
  header.splice(at, 0, "");
  const alignments = [...model.alignments];
  alignments.splice(at, 0, "none");
  const rows = model.rows.map((row) => {
    const next = [...row];
    next.splice(at, 0, "");
    return next;
  });
  return { ...model, header, alignments, rows };
}
function deleteRow(model, index) {
  if (index < 0 || index >= model.rows.length) return null;
  return { ...model, rows: model.rows.filter((_, i) => i !== index) };
}
function deleteColumn(model, column) {
  if (!validColumn(model, column) || model.header.length <= 1) return null;
  return {
    ...model,
    header: model.header.filter((_, i) => i !== column),
    alignments: model.alignments.filter((_, i) => i !== column),
    rows: model.rows.map((row) => row.filter((_, i) => i !== column))
  };
}
function moveRow(model, index, delta) {
  const target = index + delta;
  if (index < 0 || index >= model.rows.length || target < 0 || target >= model.rows.length) return null;
  const rows = [...model.rows];
  const [moved] = rows.splice(index, 1);
  rows.splice(target, 0, moved);
  return { ...model, rows };
}
function moveColumn(model, column, delta) {
  const target = column + delta;
  if (!validColumn(model, column) || target < 0 || target >= model.header.length) return null;
  const move = (cells) => {
    const next = [...cells];
    const [moved] = next.splice(column, 1);
    next.splice(target, 0, moved);
    return next;
  };
  return {
    ...model,
    header: move(model.header),
    alignments: move(model.alignments),
    rows: model.rows.map(move)
  };
}
function duplicateRow(model, index) {
  if (index < 0 || index >= model.rows.length) return null;
  const rows = [...model.rows];
  rows.splice(index + 1, 0, [...model.rows[index]]);
  return { ...model, rows };
}
function sortRows(model, column, ascending) {
  if (!validColumn(model, column)) return null;
  const rows = [...model.rows].sort((a, b) => {
    const order = compareCells(a[column] ?? "", b[column] ?? "");
    return ascending ? order : -order;
  });
  return { ...model, rows };
}
function transpose(model) {
  const width = Math.max(model.header.length, ...model.rows.map((row) => row.length));
  const labels = normalizeRow(model.header, width);
  const header = [labels[0] ?? "", ...model.rows.map((row) => row[0] ?? "")];
  const rows = labels.slice(1).map((label, i) => [label, ...model.rows.map((row) => row[i + 1] ?? "")]);
  return {
    ...model,
    header,
    alignments: new Array(header.length).fill("none"),
    rows
  };
}
function splitCells(line) {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  const cells = [];
  let current = "";
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (char === "\\" && body[i + 1] === "|") {
      current += "\\|";
      i += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}
function parseDelimiter(line) {
  const cells = splitCells(line);
  const alignments = [];
  for (const cell of cells) {
    if (!/^:?-+:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    alignments.push(left && right ? "center" : left ? "left" : right ? "right" : "none");
  }
  return alignments;
}
function delimiterCell(alignment, width) {
  switch (alignment) {
    case "left":
      return `:${"-".repeat(width - 1)}`;
    case "right":
      return `${"-".repeat(width - 1)}:`;
    case "center":
      return `:${"-".repeat(width - 2)}:`;
    default:
      return "-".repeat(width);
  }
}
function normalizeRow(cells, width) {
  const row = [...cells];
  while (row.length > width && row[row.length - 1] === "") row.pop();
  while (row.length < width) row.push("");
  return row;
}
function normalizeAlignments(alignments, width) {
  const next = alignments.slice(0, width);
  while (next.length < width) next.push("none");
  return next;
}
function compareCells(a, b) {
  const numA = Number(a);
  const numB = Number(b);
  if (a !== "" && b !== "" && Number.isFinite(numA) && Number.isFinite(numB)) return numA - numB;
  return a.localeCompare(b);
}
function validColumn(model, column) {
  return column >= 0 && column < model.header.length;
}
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// src/tables/tableEditor.ts
function locateTable(editor) {
  const cursor = editor.getCursor();
  if (!isTableLine(editor.getLine(cursor.line))) return null;
  let startLine = cursor.line;
  while (startLine > 0 && isTableLine(editor.getLine(startLine - 1))) startLine -= 1;
  let endLine = cursor.line;
  while (endLine < editor.lineCount() - 1 && isTableLine(editor.getLine(endLine + 1))) endLine += 1;
  const lines = [];
  for (let line = startLine; line <= endLine; line += 1) lines.push(editor.getLine(line));
  const model = parseTable(lines);
  if (!model) return null;
  const relative = cursor.line - startLine;
  const from = clampToBlock(editor.getCursor("from"), startLine, endLine, editor);
  const to = clampToBlock(editor.getCursor("to"), startLine, endLine, editor);
  const columnFrom = columnAt(editor.getLine(from.line), from.ch, model.header.length);
  const columnTo = columnAt(editor.getLine(to.line), to.ch, model.header.length);
  return {
    startLine,
    endLine,
    model,
    context: {
      column: Math.min(columnFrom, columnTo),
      columnEnd: Math.max(columnFrom, columnTo),
      bodyRow: relative >= 2 && relative - 2 < model.rows.length ? relative - 2 : null
    }
  };
}
function clampToBlock(pos, startLine, endLine, editor) {
  if (pos.line < startLine) return { line: startLine, ch: 0 };
  if (pos.line > endLine) return { line: endLine, ch: editor.getLine(endLine).length };
  return pos;
}
function applyTableEdit(editor, transform) {
  const located = locateTable(editor);
  if (!located) return;
  const next = transform(located.model, located.context);
  if (!next) return;
  replaceTable(editor, located, serializeTable(next));
}
function deleteTable(editor) {
  const located = locateTable(editor);
  if (!located) return;
  const afterEnd = located.endLine < editor.lineCount() - 1;
  editor.replaceRange(
    "",
    { line: located.startLine, ch: 0 },
    afterEnd ? { line: located.endLine + 1, ch: 0 } : { line: located.endLine, ch: editor.getLine(located.endLine).length }
  );
  editor.setCursor({ line: Math.min(located.startLine, editor.lineCount() - 1), ch: 0 });
}
function replaceTable(editor, located, lines) {
  const cursor = editor.getCursor();
  editor.replaceRange(
    lines.join("\n"),
    { line: located.startLine, ch: 0 },
    { line: located.endLine, ch: editor.getLine(located.endLine).length }
  );
  const line = Math.min(cursor.line, located.startLine + lines.length - 1);
  editor.setCursor({ line, ch: Math.min(cursor.ch, editor.getLine(line).length) });
}
function columnAt(lineText, ch, columnCount) {
  const before = lineText.slice(0, ch);
  let pipes = 0;
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] === "\\") {
      i += 1;
      continue;
    }
    if (before[i] === "|") pipes += 1;
  }
  const leadingPipe = /^\s*\|/.test(lineText) ? 1 : 0;
  return Math.max(0, Math.min(columnCount - 1, pipes - leadingPipe));
}

// src/toolbar/tableMenu.ts
var NEW_TABLE_COMMAND = "editor:insert-table";
var TRASH = ["trash-2", "trash"];
function fillTableMenu(menu, commands, editor) {
  const located = locateTable(editor);
  const noTable = located === null;
  const noBodyRow = located?.context.bodyRow == null;
  const edit = (transform) => () => applyTableEdit(editor, transform);
  const rowEdit = (transform) => edit((model, ctx) => ctx.bodyRow === null ? null : transform(model, ctx.bodyRow));
  const align = (title, icon, alignment) => ({
    title,
    icon: [icon],
    action: edit((model, ctx) => setAlignment(model, ctx.column, ctx.columnEnd, alignment))
  });
  const newTable = addEntry(menu, {
    title: "New table",
    icon: ["table", "grid-3x3"],
    action: () => commands.runCommand(NEW_TABLE_COMMAND)
  });
  addHotkeyHint(commands, newTable, NEW_TABLE_COMMAND);
  menu.addSeparator();
  addSubmenu(
    menu,
    "Align column",
    ["align-center", "align-left"],
    [align("Left", "align-left", "left"), align("Center", "align-center", "center"), align("Right", "align-right", "right")],
    noTable
  );
  addSubmenu(
    menu,
    "Insert",
    ["plus"],
    [
      {
        title: "Row above",
        icon: ["arrow-up-to-line", "arrow-up"],
        action: edit((model, ctx) => insertRow(model, ctx.bodyRow ?? 0))
      },
      {
        title: "Row below",
        icon: ["arrow-down-to-line", "arrow-down"],
        action: edit((model, ctx) => insertRow(model, ctx.bodyRow === null ? 0 : ctx.bodyRow + 1))
      },
      {
        title: "Column left",
        icon: ["arrow-left-to-line", "arrow-left"],
        action: edit((model, ctx) => insertColumn(model, ctx.column))
      },
      {
        title: "Column right",
        icon: ["arrow-right-to-line", "arrow-right"],
        action: edit((model, ctx) => insertColumn(model, ctx.column + 1))
      }
    ],
    noTable
  );
  addSubmenu(
    menu,
    "Move",
    ["move", "move-3d"],
    [
      {
        title: "Row up",
        icon: ["move-up", "arrow-up"],
        action: rowEdit((model, row) => moveRow(model, row, -1)),
        disabled: noBodyRow
      },
      {
        title: "Row down",
        icon: ["move-down", "arrow-down"],
        action: rowEdit((model, row) => moveRow(model, row, 1)),
        disabled: noBodyRow
      },
      {
        title: "Column left",
        icon: ["move-left", "arrow-left"],
        action: edit((model, ctx) => moveColumn(model, ctx.column, -1))
      },
      {
        title: "Column right",
        icon: ["move-right", "arrow-right"],
        action: edit((model, ctx) => moveColumn(model, ctx.column, 1))
      }
    ],
    noTable
  );
  addSubmenu(
    menu,
    "Delete",
    TRASH,
    [
      { title: "Row", icon: TRASH, action: rowEdit(deleteRow), disabled: noBodyRow },
      { title: "Column", icon: TRASH, action: edit((model, ctx) => deleteColumn(model, ctx.column)) },
      { title: "Table", icon: TRASH, action: () => deleteTable(editor) }
    ],
    noTable
  );
  menu.addSeparator();
  addSubmenu(
    menu,
    "Sort rows",
    ["arrow-down-a-z", "sort-asc"],
    [
      {
        title: "A to Z",
        icon: ["arrow-down-a-z", "sort-asc"],
        action: edit((model, ctx) => sortRows(model, ctx.column, true))
      },
      {
        title: "Z to A",
        icon: ["arrow-down-z-a", "sort-desc"],
        action: edit((model, ctx) => sortRows(model, ctx.column, false))
      }
    ],
    noTable
  );
  addEntry(menu, {
    title: "Duplicate row",
    icon: ["copy-plus", "copy"],
    action: rowEdit(duplicateRow),
    disabled: noBodyRow
  });
  addEntry(menu, {
    title: "Tidy table",
    icon: ["wand-sparkles", "wand-2", "wand"],
    action: edit((model) => model),
    disabled: noTable
  });
  addEntry(menu, {
    title: "Transpose",
    icon: ["move-diagonal", "maximize-2"],
    action: edit(transpose),
    disabled: noTable
  });
}

// src/toolbar/badge.ts
var BADGE_CLASS = "pagewise-toolbar-badge";
function badgeLabel(label, badge) {
  return badge?.label ? `${label}: ${badge.label}` : label;
}
function badgeKey(badge) {
  if (!badge) return "";
  if (badge.kind === "dot") return "dot";
  return badge.value === void 0 ? "progress:spin" : `progress:${Math.round(badge.value * 100)}`;
}
function paintBadge(button, badge) {
  const key = badgeKey(badge);
  if ((button.dataset.pagewiseBadge ?? "") === key) return;
  const host = button.querySelector(":scope > .pagewise-toolbar-icon") ?? button;
  host.querySelector(`:scope > .${BADGE_CLASS}`)?.remove();
  if (badge?.kind === "dot") dot(host);
  else if (badge) ring(host, badge.value);
  if (key) button.dataset.pagewiseBadge = key;
  else delete button.dataset.pagewiseBadge;
  host.classList.toggle("has-pagewise-badge", key !== "");
}
function dot(button) {
  button.createSpan({ cls: [BADGE_CLASS, "is-dot"], attr: { "aria-hidden": "true" } });
}
function ring(button, value) {
  const el = button.createSpan({ cls: [BADGE_CLASS, "is-progress", ...value === void 0 ? ["is-indeterminate"] : []], attr: { "aria-hidden": "true" } });
  const svg = el.createSvg("svg", { attr: { viewBox: "0 0 24 24" } });
  const circle = (cls, dash) => svg.createSvg("circle", { cls, attr: { cx: "12", cy: "12", r: "10.5", pathLength: "100", ...dash ? { "stroke-dasharray": dash } : {} } });
  circle("pagewise-badge-track");
  circle("pagewise-badge-fill", value === void 0 ? "25 75" : `${Math.round(value * 100)} 100`);
}

// src/toolbar/noteToolbar.ts
var TOOLBAR_CLASS = "pagewise-toolbar";
var HOST_CLASS = "pagewise-has-toolbar";
var NAVIGATION_HOST_CLASS = "pagewise-has-navigation";
var BUTTON_CLASS = "pagewise-toolbar-button";
var MENUS = {
  headings: (menu, _commands, editor) => fillHeadingMenu(menu, editor),
  blocks: fillBlocksMenu,
  table: fillTableMenu,
  highlight: (menu, commands) => fillHighlightMenu(menu, commands)
};
var FALLBACK_ICON = "puzzle";
var SECTION_OF = {
  navigation: "navigation",
  editing: "formatting",
  added: "added"
};
var NoteToolbar = class {
  constructor(app, actions, registry) {
    this.app = app;
    this.actions = actions;
    this.registry = registry;
    this.panes = /* @__PURE__ */ new Map();
    this.config = { hidden: /* @__PURE__ */ new Set(), commandButtons: [] };
    this.shouldShow = () => false;
    this.removeIcons = registerCustomIcons(HEADING_LEVELS);
  }
  /** Applies the user's toolbar settings; rebuilds the bars only when they changed. */
  configure(config) {
    const key = (c) => JSON.stringify([[...c.hidden].sort(), c.commandButtons]);
    if (key(config) === key(this.config)) return;
    this.config = config;
    this.rebuild();
  }
  /** Builds every bar afresh, after the settings or the registered extension items changed. */
  rebuild() {
    const focused = /* @__PURE__ */ new Map();
    this.panes.forEach((pane, view) => {
      const id = pane.focusedControlId();
      if (id !== null) focused.set(view, id);
      pane.destroy();
    });
    this.panes.clear();
    this.sync(this.shouldShow);
    focused.forEach((id, view) => this.panes.get(view)?.focusControl(id));
  }
  /** Gives each open Markdown pane a toolbar exactly when the predicate says so. */
  sync(shouldShow) {
    this.shouldShow = shouldShow;
    const views = new Set(markdownViews(this.app));
    this.panes.forEach((pane, view) => {
      if (views.has(view) && view.containerEl.isConnected && shouldShow(view)) return;
      pane.destroy();
      this.panes.delete(view);
    });
    views.forEach((view) => {
      if (!shouldShow(view)) return;
      const pane = this.panes.get(view);
      if (pane) pane.attach();
      else this.panes.set(view, new PaneToolbar(this.app, view, this.actions, this.config, this.registry));
    });
    this.refreshState();
  }
  /** Re-reads state shown on the bars: pressed states and which controls are available. */
  refreshState() {
    this.panes.forEach((pane) => pane.refreshState());
  }
  /** Removes every bar and the icons Pagewise registered. */
  dispose() {
    this.panes.forEach((pane) => pane.destroy());
    this.panes.clear();
    this.removeIcons();
  }
};
var PaneToolbar = class {
  constructor(app, view, actions, config, registry) {
    this.app = app;
    this.view = view;
    this.actions = actions;
    this.config = config;
    this.registry = registry;
    this.placed = [];
    /** The menu this bar has open, if any, and the button it belongs to. */
    this.openMenu = null;
    /** Whether the More menu was opened from the keyboard; menus it opens inherit that. */
    this.moreKeyboard = false;
    /**
     * A bar button that lost focus because it stopped showing (the browser moves focus
     * to the body without a destination). The next fit hands focus on from it.
     */
    this.blurredByHiding = null;
    /** When blurredByHiding was set; it counts only for a fit that follows within a moment. */
    this.blurredAt = 0;
    const doc = view.containerEl.ownerDocument;
    this.el = view.containerEl.createDiv({ cls: TOOLBAR_CLASS, attr: { role: "toolbar", "aria-label": "Document toolbar" } });
    this.tabStop = new RovingTabStop(this.el, `.${BUTTON_CLASS}`);
    this.el.addEventListener("mousedown", (event) => event.preventDefault());
    this.el.addEventListener("keydown", (event) => this.tabStop.onKeydown(event));
    this.el.addEventListener("focusin", (event) => {
      this.blurredByHiding = null;
      this.tabStop.set(event.target);
    });
    this.el.addEventListener("focusout", (event) => {
      const target = event.target;
      const hidden = !target.isConnected || target.offsetParent === null;
      this.blurredByHiding = event.relatedTarget === null && hidden && target.matches(`.${BUTTON_CLASS}`) ? target : null;
      this.blurredAt = event.timeStamp;
    });
    this.el.addEventListener("pointerenter", () => this.refreshState());
    this.el.addEventListener("contextmenu", (event) => this.showCustomizeMenu(event));
    this.groupsEl = this.el.createDiv({ cls: "pagewise-toolbar-groups" });
    const sections = /* @__PURE__ */ new Map();
    this.controlGroups().forEach(({ kind, controls }) => {
      const visible = controls.filter((control) => !config.hidden.has(control.id));
      if (visible.length === 0) return;
      const name = SECTION_OF[kind];
      let section = sections.get(name);
      if (!section) {
        section = this.groupsEl.createDiv({ cls: `pagewise-toolbar-section is-${name}` });
        sections.set(name, section);
      }
      const group = section.createDiv({ cls: `pagewise-toolbar-group is-${kind}` });
      visible.forEach((control) => {
        const button = control.fill ? this.menuButton(control.label, control.icon, control.fill) : this.commandButton(control.label, control.icon, control.run);
        if (control.isActive) button.setAttribute("aria-pressed", "false");
        group.append(button);
        this.placed.push({ control, button, group });
      });
    });
    this.showsNavigation = sections.has("navigation");
    const trailing = this.el.createDiv({ cls: "pagewise-toolbar-trailing" });
    this.trailingEl = trailing;
    this.moreButton = this.menuButton("More tools", ["ellipsis", "more-horizontal"], (menu) => this.fillMore(menu), false);
    this.moreButton.classList.add("pagewise-toolbar-more", OVERFLOWED_CLASS);
    trailing.append(this.moreButton);
    const trailingButtons = new Map(
      TRAILING_CONTROLS.map(({ id, label, icon, overflowRank }) => {
        const press = id === "properties" ? (keyboard) => void this.toggleProperties(keyboard) : () => this.togglePalette();
        const button = this.button(label, press);
        button.classList.add(`pagewise-toolbar-${id}`);
        (0, import_obsidian9.setIcon)(button, resolveIcon(icon));
        const unavailable = id === "background" && actions.backgrounds().status === "absent";
        if (config.hidden.has(id) || unavailable) button.detach();
        else {
          trailing.append(button);
          const control = id === "properties" ? { id, label, icon, overflowRank, run: () => void this.toggleProperties(this.moreKeyboard), isActive: () => this.actions.propertiesShown(this.view) } : {
            id,
            label,
            icon,
            overflowRank,
            run: () => this.togglePalette(),
            // The pattern paints only the paginated canvas, so Background shows only there.
            isAvailable: () => this.view.containerEl.classList.contains("pagewise-active")
          };
          this.placed.push({ control, button, group: null });
        }
        return [id, button];
      })
    );
    this.propertiesButton = trailingButtons.get("properties");
    this.propertiesButton.setAttribute("aria-pressed", "false");
    const backgroundButton = trailingButtons.get("background");
    backgroundButton.setAttribute("aria-haspopup", "dialog");
    backgroundButton.setAttribute("aria-expanded", "false");
    this.palette = new BackgroundPalette(
      this.el,
      backgroundButton,
      {
        current: () => this.actions.background(),
        choose: (id) => this.actions.setBackground(id),
        offered: () => this.actions.backgrounds()
      },
      // Opened from More, the palette returns focus to More, since Background is not on the bar.
      () => this.focusShowing(backgroundButton)
    );
    this.attach();
    this.tabStop.set(this.placed[0]?.button ?? this.propertiesButton);
    const Observer = doc.defaultView?.ResizeObserver ?? ResizeObserver;
    this.observer = new Observer(() => this.fit());
    this.observer.observe(this.groupsEl);
    const Mutations = doc.defaultView?.MutationObserver ?? MutationObserver;
    this.modeObserver = new Mutations(() => this.fit());
    this.modeObserver.observe(view.containerEl, { attributes: true, attributeFilter: [DOM.viewModeAttribute] });
  }
  /** Places the bar between the view header and the content; idempotent. */
  attach() {
    const container = this.view.containerEl;
    container.classList.add(HOST_CLASS);
    container.classList.toggle(NAVIGATION_HOST_CLASS, this.showsNavigation);
    if (this.el.parentElement !== container || this.el.nextElementSibling !== this.view.contentEl) {
      this.view.contentEl.before(this.el);
    }
  }
  refreshState() {
    this.propertiesButton.setAttribute("aria-pressed", String(this.actions.propertiesShown(this.view)));
    this.palette.paint();
    this.fit();
  }
  /** Re-reads what can change after the bar is built: availability, pressed state, labels. */
  updateControls() {
    this.placed.forEach(({ control, button }) => {
      button.classList.toggle(UNAVAILABLE_CLASS, control.isAvailable ? !control.isAvailable() : false);
      if (control.isEnabled) {
        const enabled = control.isEnabled();
        button.classList.toggle(DISABLED_CLASS, !enabled);
        button.setAttribute("aria-disabled", String(!enabled));
      }
      if (control.isActive) button.setAttribute("aria-pressed", String(control.isActive()));
      let label = control.currentLabel?.();
      if (control.badge) {
        const badge = control.badge();
        paintBadge(button, badge);
        label = badgeLabel(label ?? control.label, badge);
      }
      if (label && button.getAttribute("aria-label") !== label) {
        button.setAttribute("aria-label", label);
        (0, import_obsidian9.setTooltip)(button, label, { placement: "bottom" });
      }
    });
  }
  togglePalette() {
    if (this.palette.isOpen) this.palette.close(false);
    else this.palette.open();
  }
  destroy() {
    this.observer.disconnect();
    this.modeObserver.disconnect();
    this.palette.close(false);
    this.openMenu?.menu.hide();
    this.el.remove();
    this.view.containerEl.classList.remove(HOST_CLASS, NAVIGATION_HOST_CLASS);
  }
  /**
   * The controls, grouped by purpose: Back and Forward, then block formats, inline
   * formats and insertions (built in), then what the user and other plugins added.
   * The order they leave for More in is OVERFLOW_RANK in controls.ts.
   */
  controlGroups() {
    const { actions, view } = this;
    const commands = this.config.commandButtons;
    const extensions = this.registry.items();
    const added = commands.length + extensions.length;
    const editing = editingGroups().map((group) => ({
      kind: "editing",
      controls: group.map((control) => {
        const { command, menu } = resolveControl(control, (id) => actions.hasCommand(id));
        return {
          id: control.id,
          label: control.label,
          icon: control.icon,
          overflowRank: control.overflowRank,
          run: command === void 0 ? void 0 : () => actions.runCommand(command),
          fill: menu === void 0 ? void 0 : (target) => MENUS[menu](target, actions, view.editor)
        };
      })
    }));
    const navigation = {
      kind: "navigation",
      controls: NAVIGATION_CONTROLS.map(({ id, label, icon, overflowRank, command }) => ({
        id,
        label,
        icon,
        overflowRank,
        run: () => actions.runCommand(command),
        isEnabled: () => {
          const depth = navigationDepth(view.leaf);
          return depth === null || (id === "back" ? depth.back : depth.forward) > 0;
        }
      }))
    };
    return [
      navigation,
      ...editing,
      {
        kind: "added",
        controls: [
          ...commands.map((button, index) => this.commandControl(button, addedRank(index, added))),
          ...extensions.map((item, index) => this.extensionControl(item, addedRank(commands.length + index, added)))
        ]
      }
    ];
  }
  /** A command button the user added. Its command may come and go with its plugin. */
  commandControl({ commandId, icon }, overflowRank) {
    const label = () => this.actions.commandName(commandId) ?? commandId;
    return {
      id: `command:${commandId}`,
      label: label(),
      icon: [icon, FALLBACK_ICON],
      overflowRank,
      run: () => this.actions.runCommand(commandId),
      isAvailable: () => this.actions.commandName(commandId) !== null,
      currentLabel: label
    };
  }
  /** An item another plugin registered. Every call into it goes through the registry's guard. */
  extensionControl(item, overflowRank) {
    const { registry, view } = this;
    const context = () => ({
      view,
      file: view.file,
      editor: view.editor,
      mode: view.getMode() === "preview" ? "preview" : "source"
    });
    const { onClick, menu, isActive, isVisible, badge } = item;
    return {
      id: item.id,
      label: item.label,
      icon: [item.icon, FALLBACK_ICON],
      overflowRank,
      run: onClick && (() => void registry.call(item.id, "onClick", () => onClick(context()), void 0, true)),
      fill: menu && ((target) => registry.call(item.id, "menu", () => menu(target, context()), void 0)),
      isAvailable: () => (item.readingView || context().mode === "source") && registry.call(item.id, "isVisible", () => isVisible ? isVisible(context()) !== false : true, false),
      isActive: isActive && (() => registry.call(item.id, "isActive", () => isActive(context()) === true, false)),
      badge: badge && (() => registry.call(item.id, "badge", () => normalizeBadge(badge(context())), null))
    };
  }
  /** Right-click on the bar offers its settings. */
  showCustomizeMenu(event) {
    event.preventDefault();
    const menu = new import_obsidian9.Menu();
    menu.addItem((item) => item.setTitle("Customize toolbar\u2026").setIcon("settings").onClick(() => this.actions.openSettings()));
    menu.showAtMouseEvent(event);
  }
  /**
   * Moves controls into More until the rest fit, then keeps the bar reachable by Tab.
   * The browser drops focus from a button the moment it stops showing, so the
   * focused control is read before the fit and focus handed on after it.
   */
  fit() {
    const focused = this.focusedButton();
    this.updateControls();
    fitToWidth(
      { bar: this.el, groups: this.groupsEl, trailing: this.trailingEl, more: this.moreButton },
      this.placed.map(({ control, button, group }) => ({ button, group, overflowRank: control.overflowRank }))
    );
    if (this.openMenu && !shows(this.openMenu.button)) this.openMenu.menu.hide();
    if (focused && !shows(focused)) this.handOnFocus(focused);
    else if (focused && this.focusIsNowhere()) focused.focus({ preventScroll: true });
    this.blurredByHiding = null;
    this.tabStop.ensure();
  }
  /** The bar button that has focus, or that just lost it by ceasing to show; null when focus is elsewhere. */
  focusedButton() {
    const active = this.el.ownerDocument.activeElement;
    if (active?.instanceOf(HTMLElement) && this.el.contains(active) && active.matches(`.${BUTTON_CLASS}`)) return active;
    const recent = this.el.win.performance.now() - this.blurredAt < 500;
    return this.focusIsNowhere() && recent ? this.blurredByHiding : null;
  }
  /** True when focus sits on the body, as after the browser drops it from a hidden button. */
  focusIsNowhere() {
    const active = this.el.ownerDocument.activeElement;
    return active === null || active === this.el.ownerDocument.body;
  }
  /** Moves focus from a bar button that no longer shows to where focusDestination says. */
  handOnFocus(from) {
    const active = this.el.ownerDocument.activeElement;
    if (active !== from && !this.focusIsNowhere()) return;
    const destination = this.destination(from);
    if (destination) {
      this.tabStop.set(destination);
      destination.focus();
    } else {
      this.focusNote();
    }
  }
  destination(from) {
    const buttons = Array.from(this.el.querySelectorAll(`.${BUTTON_CLASS}`));
    return focusDestination(buttons, from, {
      isShown: shows,
      movedToMore: (button) => button.classList.contains(OVERFLOWED_CLASS),
      more: this.moreButton
    });
  }
  /** Focuses the button when it shows, otherwise where its focus would be handed on. */
  focusShowing(button) {
    const target = shows(button) ? button : this.destination(button);
    if (target) {
      this.tabStop.set(target);
      target.focus();
    }
  }
  /** The id of the control that has focus, for a rebuild to restore; null when focus is elsewhere. */
  focusedControlId() {
    const focused = this.focusedButton();
    if (!focused) return null;
    if (focused === this.moreButton) return "more";
    return this.placed.find(({ button }) => button === focused)?.control.id ?? null;
  }
  /** Focuses a control by id after a rebuild: on the bar, in More, or the bar's tab stop if it is gone. */
  focusControl(id) {
    const button = id === "more" ? this.moreButton : this.placed.find(({ control }) => control.id === id)?.button;
    if (button) {
      this.focusShowing(button);
      return;
    }
    this.tabStop.ensure();
    const stop = this.el.querySelector(`.${BUTTON_CLASS}[tabindex="0"]`);
    if (stop) this.focusShowing(stop);
  }
  /** Hidden controls in their usual order, one menu section per group. */
  fillMore(menu) {
    let lastGroup = null;
    this.placed.forEach(({ control, button, group }) => {
      if (!button.classList.contains(OVERFLOWED_CLASS) || button.classList.contains(UNAVAILABLE_CLASS)) return;
      if (control.isAvailable && !control.isAvailable()) return;
      if (lastGroup && lastGroup !== group) menu.addSeparator();
      lastGroup = group;
      const action = control.fill ? (
        // Opens the control's own menu once More has closed, at the same place.
        () => this.el.win.setTimeout(() => this.showMenu(this.moreButton, control.fill, this.moreKeyboard, button), 0)
      ) : () => {
        this.activatePane();
        control.run();
      };
      const entry = addEntry(menu, { title: control.currentLabel?.() ?? control.label, icon: control.icon, action });
      if (control.isActive) entry.setChecked(control.isActive());
      if (button.classList.contains(DISABLED_CLASS)) entry.setDisabled(true);
    });
  }
  async toggleProperties(keyboard) {
    this.activatePane();
    await this.actions.toggleProperties(this.view);
    this.refreshState();
    if (keyboard) this.focusShowing(this.propertiesButton);
  }
  runCommand(run, keyboard) {
    this.activatePane();
    run();
    this.updateControls();
    this.el.win.setTimeout(() => {
      if (!this.el.isConnected || this.app.workspace.getActiveViewOfType(import_obsidian9.MarkdownView) !== this.view) return;
      if (this.el.ownerDocument.activeElement?.closest(DOM.focusOwners)) return;
      if (keyboard || !this.editorHasFocus()) this.focusNote();
    }, 0);
  }
  /**
   * Makes this pane the active one before anything acts on it. Obsidian's editor
   * commands act on the active editor, and the Properties view follows the active
   * note, so a click in another pane's toolbar must first bring that pane forward.
   * The editor keeps its selection while unfocused, so nothing is lost.
   */
  activatePane() {
    const { workspace } = this.app;
    if (workspace.getActiveViewOfType(import_obsidian9.MarkdownView) !== this.view) {
      workspace.setActiveLeaf(this.view.leaf, { focus: true });
    }
  }
  editorHasFocus() {
    const active = this.view.containerEl.ownerDocument.activeElement;
    return !!active && this.view.contentEl.contains(active);
  }
  /**
   * Opens a menu below its button. `origin` is the control whose menu it is, when
   * More opened it on that control's behalf; focus returns there if it is back on the bar.
   */
  showMenu(button, fill, keyboard, origin = button) {
    this.activatePane();
    const menu = createMenu();
    fill(menu);
    if (menuIsEmpty(menu)) return;
    menu.setParentElement(button);
    button.setAttribute("aria-expanded", "true");
    this.openMenu = { menu, button };
    whenHidden(menu, () => {
      button.setAttribute("aria-expanded", "false");
      if (this.openMenu?.menu === menu) this.openMenu = null;
      this.el.win.setTimeout(() => this.restoreFocus(button, origin, keyboard), 0);
    });
    const rect = button.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom + 2 }, button.ownerDocument);
  }
  restoreFocus(button, origin, keyboard) {
    if (this.openMenu || !this.el.isConnected) return;
    const active = this.el.ownerDocument.activeElement;
    if (active?.closest(DOM.focusOwners)) return;
    if (keyboard) this.focusShowing(shows(button) || !shows(origin) ? button : origin);
    else if (!this.editorHasFocus()) this.focusNote();
  }
  focusNote() {
    if (this.view.getMode() === "source") this.view.editor.focus();
  }
  /** A button showing an icon and a small dropdown chevron; opens its menu below it. */
  menuButton(label, icon, fill, chevron = true) {
    const button = this.button(label, (keyboard) => {
      if (this.openMenu?.button === button) {
        this.openMenu.menu.hide();
        return;
      }
      if (button === this.moreButton) this.moreKeyboard = keyboard;
      this.showMenu(button, fill, keyboard);
    });
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    if (chevron) {
      button.classList.add("has-menu");
      button.append(iconSpan(button, "pagewise-toolbar-icon", icon), iconSpan(button, "pagewise-toolbar-chevron", ["chevron-down"]));
    } else {
      (0, import_obsidian9.setIcon)(button, resolveIcon(icon));
    }
    return button;
  }
  commandButton(label, icon, run) {
    const button = this.button(label, (keyboard) => {
      if (!button.classList.contains(DISABLED_CLASS)) this.runCommand(run, keyboard);
    });
    (0, import_obsidian9.setIcon)(button, resolveIcon(icon));
    return button;
  }
  /** `keyboard` is true when Enter or Space pressed the button rather than a pointer. */
  button(label, onPress) {
    const button = this.el.createEl("button", { cls: `${BUTTON_CLASS} clickable-icon`, attr: { type: "button", "aria-label": label } });
    button.tabIndex = -1;
    (0, import_obsidian9.setTooltip)(button, label, { placement: "bottom" });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      onPress(event.detail === 0);
    });
    return button;
  }
};
function shows(el) {
  return el.isConnected && el.offsetParent !== null;
}
function iconSpan(owner, className, icon) {
  const span = owner.createSpan({ cls: className });
  (0, import_obsidian9.setIcon)(span, resolveIcon(icon));
  return span;
}

// src/properties/propertiesCollapser.ts
var CONTAINER_SELECTOR = DOM.metadataContainer;
var COLLAPSED_CLASS = DOM.collapsedClass;
var INDICATOR_SELECTOR = DOM.metadataIndicator;
var PropertiesCollapser = class {
  constructor() {
    /** Containers this collapser collapsed, so only those are expanded on restore. */
    this.collapsedByUs = /* @__PURE__ */ new WeakSet();
    /** Containers seen since activation, so a user's manual re-expand is not undone. */
    this.seen = /* @__PURE__ */ new WeakSet();
  }
  /**
   * Collapses every not-yet-seen properties panel in the given views. Idempotent.
   * @returns true when at least one panel changed state in this call.
   */
  collapse(views) {
    let changed = false;
    for (const view of views) {
      for (const container of findContainers(view)) {
        if (this.seen.has(container)) continue;
        this.seen.add(container);
        if (container.classList.contains(COLLAPSED_CLASS)) continue;
        setCollapsed(view, container, true);
        this.collapsedByUs.add(container);
        changed = true;
      }
    }
    return changed;
  }
  /**
   * Forgets that panels in the given views were seen, without touching their state.
   * Obsidian reuses the metadata element across file switches in the same pane, so the
   * controller calls this on file-open to let the next collapse() apply to the new note.
   */
  forget(views) {
    for (const view of views) {
      for (const container of findContainers(view)) {
        this.seen.delete(container);
        this.collapsedByUs.delete(container);
      }
    }
  }
  /** Re-expands only the panels this collapser collapsed and forgets all tracked state. */
  restore(views) {
    for (const view of views) {
      for (const container of findContainers(view)) {
        if (this.collapsedByUs.has(container)) setCollapsed(view, container, false);
        this.collapsedByUs.delete(container);
        this.seen.delete(container);
      }
    }
  }
};
function findContainers(view) {
  return Array.from(view.containerEl.querySelectorAll(CONTAINER_SELECTOR));
}
function setCollapsed(view, container, collapsed) {
  if (container.closest(DOM.sourceView) && setMetadataCollapsed(view, collapsed)) return;
  container.classList.toggle(COLLAPSED_CLASS, collapsed);
  container.querySelector(INDICATOR_SELECTOR)?.classList.toggle(COLLAPSED_CLASS, collapsed);
}

// src/partners/homeCards.ts
var HOME_CARDS_EVENTS = {
  ready: "home-cards:ready",
  request: "home-cards:request",
  unload: "home-cards:unload",
  changed: "home-cards:changed"
};
var HomeCardsBackgrounds = class {
  constructor(bus, onChange, warn = (message, detail) => console.warn(message, detail ?? "")) {
    this.bus = bus;
    this.onChange = onChange;
    this.warn = warn;
    this.api = null;
    this.current = [];
    this.state = "absent";
    this.warnedVersion = false;
    this.warnedCall = false;
  }
  /** Listens for Home Cards. The caller registers each reference with registerEvent, then calls request(). */
  listen() {
    return [
      this.bus.on(HOME_CARDS_EVENTS.ready, (v1) => this.connect(v1)),
      this.bus.on(HOME_CARDS_EVENTS.unload, () => this.disconnect()),
      this.bus.on(HOME_CARDS_EVENTS.changed, () => {
        if (this.api) this.reload();
      })
    ];
  }
  /** Asks Home Cards to announce itself, for the case where it loaded first. */
  request() {
    this.bus.trigger(HOME_CARDS_EVENTS.request);
  }
  get status() {
    return this.state;
  }
  /** The backgrounds on offer, in Home Cards' order; empty unless Home Cards is connected. */
  list() {
    return this.current;
  }
  /** The background with this id, or null when Home Cards does not offer it now. */
  find(id) {
    return this.current.find((background) => background.id === id) ?? null;
  }
  /** Forgets Home Cards without announcing a change: Pagewise is unloading. */
  dispose() {
    this.api = null;
    this.current = [];
    this.state = "absent";
  }
  connect(announced) {
    if (announced !== null && announced === this.api) return;
    if (!isHomeCardsApi(announced)) {
      this.api = null;
      this.current = [];
      this.state = "incompatible";
      if (!this.warnedVersion) {
        this.warnedVersion = true;
        this.warn("Pagewise: this version of Pagewise does not support the installed Home Cards, so backgrounds are off.");
      }
      this.onChange();
      return;
    }
    this.api = announced;
    this.state = "available";
    this.reload();
  }
  disconnect() {
    if (this.state === "absent") return;
    this.api = null;
    this.current = [];
    this.state = "absent";
    this.onChange();
  }
  reload() {
    const api = this.api;
    if (!api) return;
    let raw = [];
    try {
      raw = api.backgrounds();
    } catch (error) {
      if (!this.warnedCall) {
        this.warnedCall = true;
        this.warn("Pagewise: Home Cards could not list its backgrounds; Pagewise carried on without them.", error);
      }
    }
    this.current = readBackgrounds(raw);
    this.onChange();
  }
};
function isHomeCardsApi(value) {
  if (typeof value !== "object" || value === null) return false;
  const api = value;
  return api.version === 1 && typeof api.backgrounds === "function";
}

// src/main.ts
var PagewisePlugin = class extends import_obsidian10.Plugin {
  constructor() {
    super(...arguments);
    this.mentionFooters = new MentionFooters(this.app, obsidianLinkIndex(this.app));
    this.registry = new ToolbarRegistry();
    /**
     * The toolbar API. Other plugins receive it with the `pagewise:ready` workspace
     * event (see API.md in Vibes). Reading this field through the plugin instance
     * goes through a private Obsidian member and is unsupported.
     */
    this.api = createApi(this.registry, () => this.toolbar.refreshState());
    this.announcer = new ApiAnnouncer(this.app.workspace, this.api);
    /** The canvas patterns Home Cards lends while it is installed (D29). */
    this.homeCards = new HomeCardsBackgrounds(this.app.workspace, () => this.backgroundsChanged());
    /**
     * The Properties view and the in-document backlinks container update a moment
     * after the active note changes, so the inspector mark, the toolbar's pressed state
     * and the mention footers are applied after they settle.
     */
    this.syncSettled = (0, import_obsidian10.debounce)(() => this.syncSettledNow(), 50, true);
    /** Metadata changes arrive in bursts while the user types; the footers re-read once they settle. */
    this.refreshMentions = (0, import_obsidian10.debounce)(() => this.mentionFooters.refresh(), 500, true);
    /** Extension items arrive and leave at any time; one rebuild covers a burst of them. */
    this.rebuildForExtensions = (0, import_obsidian10.debounce)(() => this.toolbar.rebuild(), 0, true);
    /** Home Cards arriving, leaving or changing its patterns repaints the canvas and rebuilds the bars once. */
    this.backgroundsChanged = (0, import_obsidian10.debounce)(() => {
      this.syncBackground();
      this.toolbar.rebuild();
    }, 0, true);
  }
  async onload() {
    this.settings = normalizeSettings(await this.loadData());
    this.controller = new PaginationController(this.app, this.settings, new PropertiesCollapser());
    this.propertiesSidebar = new PropertiesSidebar(this.app);
    this.toolbar = new NoteToolbar(this.app, {
      toggleProperties: (view) => this.propertiesSidebar.toggle(view.file),
      propertiesShown: (view) => this.propertiesSidebar.isShownFor(view.file),
      background: () => this.settings.background,
      setBackground: (id) => void this.updateSettings({ background: id }),
      backgrounds: () => ({ status: this.homeCards.status, backgrounds: this.homeCards.list() }),
      commandName: (id) => this.commandName(id),
      runCommand: (id) => executeCommand(this.app, id),
      commandHotkey: (id) => hotkeyFor(this.app, id),
      hasCommand: (id) => findCommand(this.app, id) !== null,
      openSettings: () => {
        if (!openSettingTab(this.app, this.manifest.id)) new import_obsidian10.Notice("Open settings, then Pagewise, to customize the toolbar.");
      }
    }, this.registry);
    this.register(this.registry.onChange(() => this.rebuildForExtensions()));
    this.homeCards.listen().forEach((ref) => this.registerEvent(ref));
    this.homeCards.request();
    this.addCommand({
      id: "toggle-paginated-view",
      name: "Toggle paginated view for this note",
      callback: () => void this.toggle()
    });
    this.addRibbonIcon("book-open", "Toggle paginated view (Pagewise)", () => void this.toggle());
    this.addSettingTab(new PagewiseSettingTab(this.app, this, this));
    this.registerHoverLinkSource(HOVER_SOURCE, { display: "Pagewise", defaultMod: false });
    this.registerLayoutTriggers();
    this.app.workspace.onLayoutReady(() => {
      this.controller.applySettings(this.settings);
      this.syncToolbar();
      this.announcer.ready();
    });
  }
  onunload() {
    this.announcer.unload();
    this.registry.close();
    this.syncSettled.cancel();
    this.refreshMentions.cancel();
    this.rebuildForExtensions.cancel();
    this.backgroundsChanged.cancel();
    this.homeCards.dispose();
    this.controller.dispose();
    this.toolbar.dispose();
    this.propertiesSidebar.dispose();
    this.mentionFooters.dispose();
    markdownViews(this.app).forEach((view) => showPattern(view.containerEl, null));
  }
  /** Routes the toggle by scope: one ephemeral pane, or the persisted every-note state. */
  async toggle() {
    if (this.settings.scope === "note") {
      this.controller.toggleActiveView();
      this.syncToolbar();
      return;
    }
    await this.updateSettings({ globalEnabled: !this.settings.globalEnabled });
  }
  /** Merges a partial change into settings, persists it, and re-applies it everywhere. */
  async updateSettings(patch) {
    this.settings = normalizeSettings({ ...this.settings, ...patch });
    await this.saveData(this.settings);
    this.controller.applySettings(this.settings);
    this.syncToolbar();
  }
  /** Every event that can change a paginated note's layout or the set of panes. */
  registerLayoutTriggers() {
    const { workspace } = this.app;
    this.registerMarkdownPostProcessor((el) => {
      if (el.closest(DOM.printContainer)) return;
      this.controller.requestLayout();
    });
    this.registerEvent(
      workspace.on("file-open", () => {
        this.controller.reconcile();
        this.syncToolbar();
      })
    );
    this.registerEvent(
      workspace.on("layout-change", () => {
        this.controller.reconcile();
        this.controller.requestLayout();
        this.syncToolbar();
      })
    );
    this.registerEvent(
      workspace.on("active-leaf-change", () => {
        this.controller.requestLayout();
        this.syncSettled();
      })
    );
    this.registerEvent(workspace.on("css-change", () => this.controller.requestLayout()));
    this.registerEvent(this.announcer.listen());
    this.registerEvent(workspace.on("resize", () => this.syncSettled()));
    this.registerEvent(this.app.vault.on("rename", () => this.syncSettled()));
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.refreshMentions()));
    this.registerDomEvent(window, "resize", () => this.controller.requestLayout());
    this.registerEvent(workspace.on("window-open", (_, popout) => this.registerDomEvent(popout, "resize", () => this.controller.requestLayout())));
  }
  /** The commands a toolbar button can run, for the settings tab. */
  listCommands() {
    return listCommands(this.app);
  }
  /** The command palette name of a command, or null while no enabled plugin provides it. */
  commandName(commandId) {
    return findCommand(this.app, commandId)?.name ?? null;
  }
  /** The toolbar's built-in controls, for the settings tab. */
  builtInControls() {
    return BUILT_IN_CONTROLS;
  }
  /** Items other plugins added to the toolbar, for the settings tab. */
  extensionItems() {
    return this.registry.items().map(({ id, label }) => ({ id, label }));
  }
  /** Paginated panes carry the document toolbar; with "All notes", every Markdown pane does. */
  syncToolbar() {
    this.syncBackground();
    this.toolbar.configure({ hidden: new Set(this.settings.hiddenControls), commandButtons: this.settings.commandButtons });
    this.toolbar.sync((view) => this.settings.toolbarScope === "all" || this.controller.isPaginated(view));
    this.syncSettled();
  }
  /**
   * Marks each paginated pane with the chosen pattern; plain and unpaginated panes
   * carry none, and so does every pane while Home Cards does not offer the pattern.
   */
  syncBackground() {
    const pattern = this.homeCards.find(this.settings.background);
    markdownViews(this.app).forEach((view) => {
      showPattern(view.containerEl, this.controller.isPaginated(view) ? pattern : null);
    });
  }
  /** Marks the Properties views showing paginated notes, updates the toolbars' Properties state, and places the mention footers. */
  syncSettledNow() {
    const paginatedViews = markdownViews(this.app).filter((view) => this.controller.isPaginated(view));
    const paginated = /* @__PURE__ */ new Set();
    paginatedViews.forEach((view) => {
      if (view.file) paginated.add(view.file.path);
    });
    this.propertiesSidebar.syncInspectors(paginated);
    this.toolbar.refreshState();
    this.mentionFooters.sync(paginatedViews.map((view) => ({ root: view.containerEl, path: view.file?.path ?? null })));
  }
};

/* nosourcemap */