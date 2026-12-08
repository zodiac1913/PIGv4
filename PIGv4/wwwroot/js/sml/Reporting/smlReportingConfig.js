"use strict";

import { asBool } from "./smlReportingUtils.js";

/**
 * Builds the report contract from a seed and the engine's generic table/form definitions.
 * The engine still owns transport, server review and distribution; this function does no I/O.
 */
export function buildReportingConfig(seed, { entity, entityPlural, modelKey, reportingApi, displayColumns, queryActions, forms }) {
  const reporting = {
    mode: "local",
    requestType: seed.requestType || "RptReportingSearch",
    reportName: seed.reportName || `${entityPlural} Managment`,
    alias: seed.alias || `Rpt${entity}`,
    recordType: entity,
    recordTypePlural: entityPlural,
    accessModifier: seed.accessModifier || "Public",
    reportingApi,
    modelKey,
    textIdentifier: seed.textIdentifier || "RecordDescription",
    hasReportsTab: asBool(seed.hasReportsTab),
    hasCreateAdvancedReportTab: asBool(seed.hasCreateAdvancedReportTab),
    totalLoad: asBool(seed.totalLoad),
    query: {
      tableKey: modelKey,
      callAction: "ReportList",
      action: "ReportList",
      tableHasQuickSearch: seed.tableHasQuickSearch !== false,
      tableHasCounts: seed.tableHasCounts !== false,
      tableHasPagination: seed.tableHasPagination !== false,
      tablePageLengthMenu: seed.tablePageLengthMenu || "10,50,100",
      additionalFields: Array.isArray(seed.additionalFields) ? seed.additionalFields : [modelKey, seed.textIdentifier || "RecordDescription"],
      queryActions,
      displayColumns,
      forms
    }
  };

  if (seed.reporting && typeof seed.reporting === "object") {
    Object.entries(seed.reporting).forEach(([key, value]) => {
      if (value && typeof value === "object" && !Array.isArray(value) && reporting[key] && typeof reporting[key] === "object") {
        reporting[key] = { ...reporting[key], ...value };
      } else {
        reporting[key] = value;
      }
    });
  }
  return reporting;
}
