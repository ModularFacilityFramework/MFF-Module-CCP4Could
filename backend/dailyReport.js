// This module's part of core's daily report (core v0.1.379) - see "A module's
// part of the daily report" in docs/MFF-Core_module-core-api.md for the shape of
// an answer, the limits and the areas.
//
// Core calls the function once for one day: `day` is 'YYYY-MM-DD', `from` and
// `to` are Dates (`to` not included). Answer null while there is nothing to say.
// `moduleApi` is here so that a real module can read its own tables
// (moduleApi.pool). Dates in the report's text are written day month year.
module.exports = function buildDailyReport(moduleApi) {
  return async function dailyReport({ day, from, to }) {
    return null;
  };
};
