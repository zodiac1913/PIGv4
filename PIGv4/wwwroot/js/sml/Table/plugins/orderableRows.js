import { guid, jmlToHtml } from "../../smlUtils.js";
import { smlModalConfigOpen } from "../../smlModal.js";
import { toDataAttributeName } from "../smlTableRow.js";

const CELL = ".sml-orderable-column";
const HANDLE = ".sml-orderable-handle";

function readField(row, field) {
  const key = Object.keys(row).find(key => key.toLowerCase() === field.toLowerCase());
  return key === undefined ? undefined : row[key];
}

/** Validates server-owned absolute positions; never substitutes row indexes or hashes for stable IDs. */
export function readOrdering(host, rows, config) {
  const keyField = host.dataset.orderableKeyField || config?.modelKey || host.dataset.modelKey;
  const positionField = host.dataset.orderablePositionField || "position";
  const ordering = config?.ordering;
  if (typeof keyField !== "string" || !keyField.trim()) throw new Error("Row ordering requires a stable modelKey or data-orderable-key-field.");
  if (!Number.isSafeInteger(ordering?.total) || ordering.total < 0 || typeof ordering.filtered !== "boolean") {
    throw new Error("Row ordering requires ordering.total and ordering.filtered from the full-list API.");
  }
  const keys = new Set();
  const positions = new Set();
  const records = rows.map(row => {
    if (!row || typeof row !== "object") throw new Error("Row ordering requires record objects.");
    const key = readField(row, keyField);
    const position = readField(row, positionField);
    if (!((typeof key === "string" && key.trim()) || (typeof key === "number" && Number.isSafeInteger(key)))) {
      throw new Error("Each record must have a stable nonempty string or safe integer key.");
    }
    if (keys.has(String(key))) throw new Error("Row ordering requires unique record keys.");
    if (!Number.isSafeInteger(position) || position < 1 || position > ordering.total || positions.has(position)) {
      throw new Error("Saved row positions must be unique integers from 1 through ordering.total.");
    }
    keys.add(String(key));
    positions.add(position);
    return { key, position, row };
  });
  return { ...ordering, records, keyField, positionField };
}

/** Adds numbered drag/position controls. Persistence is delegated to one synchronous respondWith registration. */
class OrderableRows {
  constructor(host) {
    const or = this;
    or.host = host;
    or.table = null;
    or.records = new WeakMap();
    or.pending = null;
    or.dragged = null;
    or.modal = null;
    or.statusId = `smlOrderStatus${guid(true)}`;
    or.lastError = "";
    or.numbersOnRight = false;
    or.onInteraction = event => or.handleInteraction(event);
    or.onView = () => {
      or.updateControls();
    };
    or.onResize = () => {
      if (or.layoutFrame) return;
      or.layoutFrame = requestAnimationFrame(() => {
        or.layoutFrame = null;
        or.layoutToolbar();
      });
    };
  }

  connect() {
    const or = this;
    or.active = true;
    or.events = ["click", "dblclick", "contextmenu", "dragstart", "dragover", "drop", "dragend"];
    for (const name of or.events) or.host.addEventListener(name, or.onInteraction);
    or.host.addEventListener("sml:table-view-changed", or.onView);
    or.resizeObserver = new ResizeObserver(or.onResize);
    or.resizeObserver.observe(or.host);
  }

  status(message, error = false) {
    const or = this;
    if (!or.active) return;
    let status = or.host.querySelector(`#${or.statusId}`);
    if (!status) {
      or.host.insertAdjacentHTML("beforeend", jmlToHtml({
        n: "div", i: or.statusId, c: "sml-orderable-status small", role: "status", "aria-live": "polite"
      }));
      status = or.host.querySelector(`#${or.statusId}`);
    }
    status.textContent = message;
    status.classList.toggle("text-danger", error);
    if (or.modal && error) {
      let modalStatus = or.modal.querySelector(".sml-orderable-error");
      if (!modalStatus) {
        or.modal.querySelector("input").insertAdjacentHTML("afterend", jmlToHtml({
          n: "div", c: "sml-orderable-error text-danger", role: "alert"
        }));
        modalStatus = or.modal.querySelector(".sml-orderable-error");
      }
      modalStatus.textContent = message;
    }
    if (error && message !== or.lastError) console.error("smlTable orderableRows:", message);
    or.lastError = error ? message : "";
  }

  afterRender(table) {
    const or = this;
    if (!table) return;
    if (or.pending && or.table !== table) or.pending.abort(new Error("Table changed during save. Reload to confirm saved order."));
    if (or.table !== table) or.modal?.close("table-changed");
    if (or.table !== table) or.savedMessage = "";
    or.table = table;
    try {
      const state = readOrdering(or.host, or.host._rowsData || [], or.host._tableConfig);
      const bodyRows = [...table.querySelectorAll("tbody > tr")];
      const byKey = new Map(state.records.map(record => [String(record.key), record]));
      const domKey = row => row.getAttribute(`data-${toDataAttributeName(state.keyField)}`) ?? row.dataset.rowId;
      if (bodyRows.length !== state.records.length || bodyRows.some(row => !byKey.has(domKey(row)))
        || new Set(bodyRows.map(domKey)).size !== bodyRows.length) {
        throw new Error("Rendered rows must match the stable record keys supplied by the API.");
      }
      or.state = state;
      or.invalid = "";
      for (const row of bodyRows) {
        const record = byKey.get(domKey(row));
        or.records.set(row, record);
        // Clearing column sort must return to the persisted, absolute order.
        row.dataset.smlOriginalOrder = String(record.position);
      }
      if (!table.querySelector(`thead ${CELL}`)) {
        table.querySelector("thead tr")?.insertAdjacentHTML("afterbegin", jmlToHtml({
          n: "th", c: "sml-orderable-column text-center", scope: "col", t: "Order"
        }));
      }
      for (const row of bodyRows) {
        const record = or.records.get(row);
        if (!row.querySelector(CELL)) {
          row.insertAdjacentHTML("afterbegin", jmlToHtml({
            n: "td", c: "sml-orderable-column text-center",
            b: [{
              n: "button", type: "button", c: "sml-orderable-handle btn btn-sm btn-outline-secondary",
              "aria-describedby": or.statusId, draggable: "true"
            }]
          }));
        }
        const handle = row.querySelector(HANDLE);
        handle.textContent = String(record.position);
        handle.setAttribute("aria-label", `Position ${record.position} of ${state.total}. Move row to another position`);
        handle.title = "Drag to reorder; click, double-click, or right-click to enter a position.";
      }
      or.positionColumn();
    } catch (error) {
      or.invalid = error.message;
      or.status(or.invalid, true);
    }
    or.updateControls();
  }

  /** Moves only the plugin column; persisted row order is unaffected by this presentation toggle. */
  positionColumn() {
    const or = this;
    for (const cell of or.table.querySelectorAll(CELL)) {
      const row = cell.parentElement;
      if (or.numbersOnRight && row.lastElementChild !== cell) row.append(cell);
      else if (!or.numbersOnRight && row.firstElementChild !== cell) row.prepend(cell);
    }
    or.table.querySelectorAll("thead th").forEach((header, index) => {
      const head = header.querySelector(".sml-column-head");
      if (head) head.dataset.columnIndex = String(index);
    });
  }

  renderPositionToggle() {
    const or = this;
    const toolbar = or.host.querySelector(`#${or.host.id}HeadUberRow`);
    if (!toolbar) return;
    let toggle = or.host.querySelector(".sml-orderable-side-toggle");
    if (!toggle) {
      toolbar.insertAdjacentHTML("beforeend", jmlToHtml({
        n: "div", c: "sml-orderable-toolbar", role: "group", "aria-label": "Row ordering plugin controls",
        b: [{
          n: "div", c: "sml-orderable-controls d-flex flex-wrap align-items-center gap-2 p-2",
          b: [{
            n: "label", c: "form-check form-switch mb-0",
            b: [
              {
                n: "input", type: "checkbox", role: "switch",
                c: "sml-orderable-side-toggle form-check-input",
                title: "Use to place numbers on left or right",
                "aria-label": "Use to place numbers on left or right"
              },
              { n: "span", t: "#s" },
            ]
          }, {
            n: "button", type: "button", c: "sml-orderable-reset btn btn-sm btn-outline-dark",
            title: "Restore original order", "aria-label": "Restore original order",
            b: [{
              n: "svg", xmlns: "http://www.w3.org/2000/svg", width: "18", height: "18", viewBox: "0 0 24 24",
              fill: "none", stroke: "currentColor", "stroke-width": "2", "aria-hidden": "true", focusable: "false",
              b: [{ n: "path", d: "M3 11a9 9 0 1 1 2.6 7M3 4v7h7" }]
            }]
          }]
        }]
      }));
      toggle = or.host.querySelector(".sml-orderable-side-toggle");
      if (or.observedControls) or.resizeObserver.unobserve(or.observedControls);
      or.observedControls = toggle.closest(".sml-orderable-controls");
      or.resizeObserver.observe(or.observedControls);
    }
    toggle.checked = or.numbersOnRight;
    toggle.disabled = !!or.pending;
    or.host.querySelector(".sml-orderable-reset").disabled = !!or.blockedReason();
    or.onResize();
  }

  /** Measure the whole control group, not the table's overflow width; relocate only across the one-third threshold. */
  layoutToolbar() {
    const or = this;
    if (!or.active) return;
    const toolbar = or.host.querySelector(`#${or.host.id}HeadUberRow`);
    const group = or.host.querySelector(".sml-orderable-toolbar");
    if (!toolbar || !group) return;
    const controls = group.querySelector(".sml-orderable-controls");
    const below = controls.getBoundingClientRect().width > or.host.clientWidth / 3;
    group.classList.toggle("sml-table-plugins-below", below);
    if (below && group.previousElementSibling !== toolbar) toolbar.after(group);
    else if (!below && group.parentNode !== toolbar) toolbar.append(group);
  }

  blockedReason() {
    const or = this;
    if (or.invalid) return or.invalid;
    if (or.pending) return "Saving row order...";
    if (or.host._apiLoading || ["true", "1", "yes"].includes(String(or.host.dataset.chunkLoading).toLowerCase())) {
      return "Wait for table loading to finish before changing order.";
    }
    if (or.state?.filtered || or.host._smlWindowState?.searchQuery) return "Clear filters before changing the full-list order.";
    if (or.table?.querySelector('.sml-column-head[data-sort="ASC"], .sml-column-head[data-sort="DESC"]')) {
      return "Clear column sorting before changing the saved order.";
    }
    return "";
  }

  updateControls() {
    const or = this;
    if (!or.active) return;
    or.renderPositionToggle();
    const reason = or.blockedReason();
    for (const handle of or.host.querySelectorAll(HANDLE)) {
      handle.disabled = !!reason;
      handle.draggable = !reason;
      handle.title = reason || "Drag to reorder; click, double-click, or right-click to enter a position.";
    }
    if (reason) or.status(reason, !!or.invalid);
    else if (!or.lastError) or.status(or.savedMessage || "Drag a row number or select it to enter a new position.");
  }

  handleInteraction(event) {
    const or = this;
    const target = event.target instanceof Element ? event.target : null;
    if (event.type === "click" && target?.closest(".sml-orderable-reset")?.closest("sml-table") === or.host) {
      event.preventDefault();
      void or.saveOrder("sml:table-reorder-reset", {});
      return;
    }
    if (event.type === "click" && target?.closest(".sml-orderable-side-toggle")?.closest("sml-table") === or.host) {
      if (or.pending) return;
      or.numbersOnRight = !or.numbersOnRight;
      or.positionColumn();
      or.host.own();
      return;
    }
    const handle = target?.closest(HANDLE);
    if (event.type === "dragend") { or.dragged = null; return; }
    if (event.type === "dragover" || event.type === "drop") {
      const row = target?.closest("tbody > tr");
      if (!or.dragged || !row || row.closest("table") !== or.table || or.blockedReason()) return;
      event.preventDefault();
      if (event.type === "drop") {
        const destination = or.records.get(row);
        if (destination) void or.move(or.dragged, destination.position);
        or.dragged = null;
      }
      return;
    }
    if (!handle || handle.closest("sml-table") !== or.host) return;
    if (or.blockedReason()) { event.preventDefault(); or.updateControls(); return; }
    const record = or.records.get(handle.closest("tr"));
    if (!record) return;
    if (event.type === "dragstart") {
      or.dragged = record;
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(record.key));
      }
    } else {
      event.preventDefault();
      void or.openPosition(record, handle);
    }
  }

  async openPosition(record, origin) {
    const or = this;
    if (or.modal || or.opening) return;
    or.opening = true;
    const id = `smlOrderPosition${guid(true)}`;
    const table = or.table;
    try {
      or.modal = await smlModalConfigOpen({
        titleText: "Move row", origin, dialogSize: "small", closeOnBackgroundClick: false,
        bodyJML: { n: "div", b: [
          { n: "label", for: id, t: `New position (1-${or.state.total})`, c: "form-label" },
          { n: "input", i: id, type: "number", min: "1", max: String(or.state.total), step: "1",
            required: true, v: String(record.position), c: "form-control" }
        ] },
        buttons: [
          { t: "Move", e: async (_event, overlay) => {
            const input = overlay.querySelector("input");
            if (!input.reportValidity()) return false;
            const moved = await or.move(record, input.valueAsNumber);
            if (moved) await overlay.close("saved");
            return moved;
          } },
          { t: "Cancel", close: true, c: "btn btn-secondary" }
        ],
        onClose: () => { or.modal = null; }
      });
      if (!or.active || table !== or.table) await or.modal.close("table-changed");
    } catch (error) {
      or.status(`Unable to open row position editor: ${error.message}`, true);
    } finally {
      or.opening = false;
    }
  }

  /** Emits a global target position, waits for acknowledged server data, and never optimistically mutates rows. */
  async move(record, toPosition) {
    const or = this;
    const blocked = or.blockedReason();
    if (blocked) { or.status(blocked, true); return false; }
    if (!Number.isSafeInteger(toPosition) || toPosition < 1 || toPosition > or.state.total) {
      or.status(`Enter a whole-number position from 1 to ${or.state.total}.`, true);
      return false;
    }
    if (toPosition === record.position) return true;
    return or.saveOrder("sml:table-reorder", {
      rowKey: record.key, fromPosition: record.position, toPosition
    });
  }

  /** Moves and restores share acknowledgement, timeout and abort rules; only the application knows the original global order. */
  async saveOrder(eventName, operation) {
    const or = this;
    const blocked = or.blockedReason();
    if (blocked) { or.status(blocked, true); return false; }
    const controller = new AbortController();
    or.pending = controller;
    or.updateControls();
    let response;
    let registered = false;
    let accepting = true;
    const detail = {
      ...operation,
      total: or.state.total, revision: or.state.revision,
      signal: controller.signal,
      respondWith(promise) {
        if (!accepting || registered) throw new Error("Register exactly one reorder save promise during event dispatch.");
        registered = true;
        response = Promise.resolve(promise);
        // Attach immediately so even a synchronous rejection has an observer.
        response.catch(() => {});
      }
    };
    const timer = setTimeout(() => controller.abort(new Error("Saving row order timed out. Reload to confirm saved order.")), 30000);
    try {
      or.host.dispatchEvent(new CustomEvent(eventName, { bubbles: true, detail }));
      accepting = false;
      if (!registered) throw new Error(`No ${eventName === "sml:table-reorder-reset" ? "restore original order" : "reorder"} save handler registered. Row order was not changed.`);
      const aborted = new Promise((_, reject) => {
        if (controller.signal.aborted) reject(controller.signal.reason);
        else controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
      });
      const payload = await Promise.race([response, aborted]);
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!payload || !Array.isArray(payload.list)) throw new Error("Save must return an authoritative table payload with list and ordering.");
      const saved = readOrdering(or.host, payload.list, payload);
      const moved = eventName === "sml:table-reorder"
        ? saved.records.find(item => String(item.key) === String(operation.rowKey))
        : null;
      if (saved.filtered || (moved && moved.position !== operation.toPosition)) {
        throw new Error("The save response did not confirm the requested full-list order.");
      }
      or.pending = null;
      or.host.setPayload(payload);
      or.savedMessage = eventName === "sml:table-reorder-reset" ? "Original row order restored." : "Row order saved.";
      or.status(or.savedMessage);
      return true;
    } catch (error) {
      accepting = false;
      or.status(error instanceof Error ? error.message : String(error), true);
      or.host.dispatchEvent(new CustomEvent("sml:table-reorder-error", { bubbles: true, detail: { error } }));
      return false;
    } finally {
      clearTimeout(timer);
      if (or.pending === controller) or.pending = null;
      or.updateControls();
    }
  }

  disconnect() {
    const or = this;
    or.active = false;
    or.pending?.abort(new Error("Row ordering disconnected. Reload to confirm any pending save."));
    for (const name of or.events || []) or.host.removeEventListener(name, or.onInteraction);
    or.host.removeEventListener("sml:table-view-changed", or.onView);
    or.resizeObserver?.disconnect();
    cancelAnimationFrame(or.layoutFrame);
    or.modal?.close("disconnect");
    for (const cell of or.host.querySelectorAll(CELL)) cell.remove();
    or.host.querySelector(".sml-orderable-toolbar")?.remove();
    or.host.querySelector(`#${or.statusId}`)?.remove();
    or.dragged = null;
  }
}

/**
 * Enable with data-plugins="orderableRows" (comma-separated with future registered plugins).
 * The server must supply a modelKey, unique stable keys, and numeric 1-based positions:
 * { modelKey: "Id", ordering: { total: 100, filtered: false, revision: "v1" },
 *   list: [{ Id: "a", position: 11, Name: "Alpha" }, ...], columns: [...] }.
 * data-orderable-key-field and data-orderable-position-field override modelKey/"position".
 *
 * Listen on the host for "sml:table-reorder". During dispatch, call detail.respondWith(promise)
 * exactly once. detail contains rowKey, fromPosition, toPosition, total, revision and signal.
 * The promise must resolve only after persistence, returning a fresh table payload with list,
 * modelKey and ordering, or reject with an Error. Pass signal through your normal API helper.
 * Example: event.detail.respondWith(saveMoveAndReload(event.detail)).
 * No handler, rejection, invalid response, abort, or 30-second timeout changes the local order.
 *
 * The application owns the endpoint: authorize membership/scope, validate the global bounds,
 * apply the move transactionally (including unloaded rows), reject stale revisions, and return
 * the current window with updated positions/revision. Every subsequent list API must return
 * saved positions/order. This plugin does not implement a server endpoint or localStorage;
 * local-only ordering cannot reliably restore a partially loaded, changing global collection.
 *
 * Drag a numbered handle onto another loaded row to take its absolute position, or select,
 * double-click, or right-click the number to enter any integer from 1 through total.
 * Filtering, column sorting and active loading disable moves. Reordering does not renumber
 * hidden/unloaded records locally. Events are per-host; disconnect aborts pending UI saves.
 * The top toolbar's "Numbers on right" toggle defaults off (left). Its presentation state
 * survives table rerenders for this plugin instance, not page reloads, and never saves a move.
 * The plugin's icon button dispatches "sml:table-reorder-reset". Register respondWith(promise)
 * synchronously, as for moves; detail contains total, revision and signal (no row target).
 * Persist the original server-defined order for the full collection, including unloaded rows,
 * reject stale revisions, and return an authoritative unfiltered payload. Original does not
 * mean the current page-load order; the plugin cannot infer this baseline from loaded rows.
 * Missing handlers and failed restores leave rows unchanged and report an error.
 * The SkyBlue group moves below the header above one-third host width.
 */
export function createPlugin(host) {
  return new OrderableRows(host);
}
