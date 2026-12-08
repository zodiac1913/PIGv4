"use strict";

import { jmlToHtml } from "./smlReportingUtils.js";

/** Loads reporting's stylesheet once, including when reporting is used without the SML bootstrap. */
export function ensureReportingStyles() {
  if (document.getElementById("sml-reporting-css")) return;
  const stylesheet = {
    n: "link",
    i: "sml-reporting-css",
    rel: "stylesheet",
    href: new URL("./smlReporting.css", import.meta.url).href
  };
  document.head.insertAdjacentHTML("beforeend", jmlToHtml(stylesheet));
}
