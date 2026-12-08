import { jmlToHtml } from "../smlUtils.js";

const registry = {
  orderableRows: () => import("./plugins/orderableRows.js")
};

/** Owns optional plugin instances per table; stale imports cannot attach after removal/disconnect. */
export class SmlTablePlugins {
  constructor(host) {
    const stp = this;
    stp.host = host;
    stp.instances = new Map();
    stp.failures = new Map();
    stp.serial = 0;
  }

  async connect() {
    const stp = this;
    const serial = ++stp.serial;
    const names = [...new Set(String(stp.host.dataset.plugins || "").split(",").map(name => name.trim()).filter(Boolean))];
    if (names.length === 0 && stp.instances.size === 0 && stp.failures.size === 0) return;
    stp.failures.clear();
    for (const error of stp.host.querySelectorAll(".sml-table-plugin-error")) error.remove();
    for (const [name, plugin] of stp.instances) {
      if (!names.includes(name)) {
        plugin.disconnect();
        stp.instances.delete(name);
      }
    }
    for (const name of names) {
      if (stp.instances.has(name)) continue;
      try {
        if (!Object.hasOwn(registry, name)) throw new Error(`Unknown table plugin: ${name}`);
        const module = await registry[name]();
        if (serial !== stp.serial || !stp.host.isConnected) return;
        const plugin = module.createPlugin(stp.host);
        stp.instances.set(name, plugin);
        plugin.connect();
      } catch (error) {
        if (serial !== stp.serial || !stp.host.isConnected) return;
        console.error(`smlTable plugin ${name}:`, error);
        stp.failures.set(name, error);
        stp.host.dispatchEvent(new CustomEvent("sml:table-plugin-error", { bubbles: true, detail: { name, error } }));
      }
    }
    if (serial === stp.serial && stp.host.isConnected) stp.host.own();
  }

  prepare(table) {
    const stp = this;
    for (const plugin of stp.instances.values()) plugin.afterRender(table);
    for (const [name, error] of stp.failures) {
      if ([...stp.host.querySelectorAll(".sml-table-plugin-error")].some(node => node.dataset.pluginName === name)) continue;
      stp.host.insertAdjacentHTML("beforeend", jmlToHtml({
        n: "div", c: "sml-table-plugin-error alert alert-danger", role: "alert",
        "data-plugin-name": name,
        t: `Unable to load table plugin "${name}": ${error.message}`
      }));
    }
  }

  disconnect() {
    const stp = this;
    ++stp.serial;
    for (const plugin of stp.instances.values()) plugin.disconnect();
    stp.instances.clear();
  }
}
