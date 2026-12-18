// Example component - delete/replace once this module has its own real UI.
// This is now the "Overview" tab inside Dashboard.js - the module's actual
// content, as opposed to Dashboard.js itself (the tab shell). It is the
// template's example of a sortable table with help tips. Only ever touches core through
// the coreApi prop passed down from frontend/index.js's register() call -
// never a direct import of anything under mff-core's own src/core/ tree. See
// docs/MFF-Core_module-core-api.md for the contract.
import React, { useEffect, useMemo, useState } from 'react';
import manifest from '../../module.manifest.json';

// Unique per table (<moduleId>.<page>.<table>); core saves this table's sort
// per user under `<this>.sort` - see "Sortable tables" in
// docs/MFF-Core_module-core-api.md.
const TABLE_KEY = `${manifest.id}.overview.things`;

// Raw values for sorting, never the formatted cell text. A date column gives
// the raw date (Date, ISO text or milliseconds) with type 'date': never the
// dd/MM/yyyy text, and never a sort of your own.
const COLUMNS = {
  name: t => t.name,
  added: { value: t => t.created_at, type: 'date' }
};
// Newest first, by the real date (the server's ORDER BY is on the same column).
const DEFAULT_SORT = { column: 'added', direction: 'desc' };

function OverviewTab({ coreApi }) {
  const { api, dates, useSearchedRows, useSortedRows } = coreApi;
  // Tips come from docs/help/<module id>/tips.md, under "## overview"
  // (else "## common").
  const { SearchBox, SortHeader, HelpTip } = coreApi.ui;
  const [things, setThings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/ccp4cloud/things')
      .then(res => setThings(res.data))
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [api]);

  // Every list that can be longer than a screen has core's search box, and
  // every table sorts through core's shared helper: search first, then sort the
  // rows that are left. The text is kept per user under `<TABLE_KEY>.search`.
  // The date is searched as it is shown (dd/MM/yyyy). The hooks have to run
  // before the early returns below.
  const searchFields = useMemo(() => ['name', t => dates.formatDate(t.created_at)], [dates]);
  const search = useSearchedRows(things, { rememberAs: TABLE_KEY, fields: searchFields });
  const table = useSortedRows(search.rows, COLUMNS, { rememberAs: TABLE_KEY, defaultSort: DEFAULT_SORT });

  if (loading) return <div className="mff-loading">Loading...</div>;
  if (error) return <div className="mff-error">{error}</div>;
  if (things.length === 0) return <p className="mff-empty">No things yet.</p>;

  // The table uses core's shared classes (ui-guide, "Shared styles"); the
  // module has no stylesheet of its own.
  return (
    <div>
      <SearchBox search={search} placeholder="Search things..." />
      <div className="mff-table-wrap">
        <table className="mff-table">
          <thead>
            <tr>
              {/* A tip on a column header; SortHeader then needs a `label`. */}
              <SortHeader table={table} column="name" label="Name">
                <HelpTip module={manifest.id} tab="overview" tipKey="name">Name</HelpTip>
              </SortHeader>
              <SortHeader table={table} column="added" label="Added">
                <HelpTip module={manifest.id} tab="overview" tipKey="added">Added</HelpTip>
              </SortHeader>
            </tr>
          </thead>
          <tbody>
            {table.rows.map(t => (
              <tr key={t.id}>
                <td>{t.name}</td>
                {/* Every date on screen goes through core's formatter (day month
                    year) - never the raw API value. */}
                <td>{dates.formatDate(t.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default OverviewTab;
