/**
 * Lightweight DOM mock for testing ui.js rendering, XSS resistance,
 * accessibility attributes, and keyboard interactions in Node.js.
 */

class MockClassList {
  constructor(el) {
    this.el = el;
    this._set = new Set();
  }
  _syncFromString(str) {
    this._set = new Set(String(str || "").split(/\s+/).filter(Boolean));
  }
  add(...tokens) {
    tokens.forEach((t) => this._set.add(t));
  }
  remove(...tokens) {
    tokens.forEach((t) => this._set.delete(t));
  }
  toggle(token, force) {
    if (force === undefined) {
      if (this._set.has(token)) {
        this._set.delete(token);
        return false;
      }
      this._set.add(token);
      return true;
    }
    if (force) {
      this._set.add(token);
      return true;
    }
    this._set.delete(token);
    return false;
  }
  contains(token) {
    return this._set.has(token);
  }
  toString() {
    return [...this._set].join(" ");
  }
}

export class MockNode {
  constructor(nodeName) {
    this.nodeName = nodeName;
    this.parentNode = null;
    this.childNodes = [];
  }
}

export class MockElement extends MockNode {
  constructor(tagName, ownerDocument, namespaceURI = null) {
    super(tagName.toUpperCase());
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument;
    this.namespaceURI = namespaceURI;
    this.attributes = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.classList = new MockClassList(this);
    this._textContent = "";
    this.value = "";
    this.disabled = false;
    this.required = false;
    this.readOnly = false;
    this.selected = false;
    this.type = "";
    this.href = "";
    this.name = "";
    this.rows = 0;
  }

  get id() {
    return this.attributes.get("id") || "";
  }
  set id(val) {
    this.attributes.set("id", String(val));
  }

  get htmlFor() {
    return this.attributes.get("for") || "";
  }
  set htmlFor(val) {
    this.attributes.set("for", String(val));
  }

  get className() {
    return this.classList.toString();
  }
  set className(val) {
    this.classList._syncFromString(val);
    this.attributes.set("class", this.classList.toString());
  }

  get textContent() {
    if (this.childNodes.length === 0) return this._textContent;
    return this._textContent + this.childNodes.map((c) => c.textContent || "").join("");
  }
  set textContent(val) {
    this.childNodes = [];
    this._textContent = val === null || val === undefined ? "" : String(val);
  }

  setAttribute(k, v) {
    if (k === "class") {
      this.className = v;
      return;
    }
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    if (k === "class") return this.className;
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
  }

  appendChild(node) {
    if (node.parentNode) {
      node.parentNode.childNodes = node.parentNode.childNodes.filter((c) => c !== node);
    }
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === "string") {
        const span = this.ownerDocument.createElement("span");
        span.textContent = n;
        this.appendChild(span);
      } else {
        this.appendChild(n);
      }
    }
  }

  prepend(node) {
    if (node.parentNode) {
      node.parentNode.childNodes = node.parentNode.childNodes.filter((c) => c !== node);
    }
    node.parentNode = this;
    this.childNodes.unshift(node);
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
      this.parentNode = null;
    }
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    if (!this.listeners.has(type)) return;
    this.listeners.set(
      type,
      this.listeners.get(type).filter((f) => f !== fn)
    );
  }

  dispatchEvent(event) {
    event.target = event.target || this;
    event.preventDefault = event.preventDefault || (() => {});
    const list = this.listeners.get(event.type) || [];
    for (const fn of list) {
      fn(event);
    }
  }

  click() {
    this.dispatchEvent({ type: "click", target: this });
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (matchesSimpleSelector(cur, selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const out = [];
    const visit = (node) => {
      for (const child of node.childNodes || []) {
        if (matchesSimpleSelector(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}

function matchesSimpleSelector(el, selector) {
  if (!el || !el.tagName) return false;
  if (selector.startsWith(".")) {
    return el.classList.contains(selector.slice(1));
  }
  if (selector.startsWith("#")) {
    return el.id === selector.slice(1);
  }
  const attrMatch = /^\[name="([^"]+)"\]$/.exec(selector);
  if (attrMatch) {
    return el.name === attrMatch[1] || el.getAttribute("name") === attrMatch[1];
  }
  return el.tagName === selector.toLowerCase();
}

export function installDomMock(pathname = "/index.html", search = "") {
  const docListeners = new Map();
  const doc = {
    activeElement: null,
    createElement(tag) {
      return new MockElement(tag, doc);
    },
    createElementNS(ns, tag) {
      return new MockElement(tag, doc, ns);
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.body.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!docListeners.has(type)) return;
      docListeners.set(
        type,
        docListeners.get(type).filter((f) => f !== fn)
      );
    },
    dispatchEvent(event) {
      event.preventDefault = event.preventDefault || (() => {});
      const list = docListeners.get(event.type) || [];
      for (const fn of [...list]) {
        fn(event);
      }
    },
  };
  doc.body = new MockElement("body", doc);

  const win = {
    location: {
      origin: "http://127.0.0.1:5500",
      pathname,
      search,
      href: `http://127.0.0.1:5500${pathname}${search}`,
    },
  };

  globalThis.Node = MockNode;
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.CSS = { escape: (s) => String(s).replace(/["\\]/g, "\\$&") };

  return { document: doc, window: win };
}
