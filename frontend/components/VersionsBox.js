// The version of CCP4 Cloud the server runs: what is installed and what runs,
// the versions CCP4 has published, and a button on each to update or roll back.
// A click acts at once; the run's output is in the log of the Setup page.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import manifest from '../../module.manifest.json';
import { errorText } from './errors';

const BASE = `/${manifest.id}/setup`;
const GROUPS = { release: 'CCP4 release', branch: 'CCP4 latest', earlier: 'Earlier on this server' };
const STATUS = { installed: 'Installed', newer: 'Newer', older: 'Older' };
const COLUMNS = {
  version: (c) => c.version,
  name: (c) => c.name,
  date: (c) => c.date,
  status: (c) => STATUS[c.direction] || ''
};

export default function VersionsBox({ coreApi, canWrite, disabled, refreshKey, frontEnd, onChanged, tip }) {
  const { api, dates, useSortedRows, useSearchedRows } = coreApi;
  const { SearchBox, SortHeader } = coreApi.ui;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.get(`${BASE}/versions`)
    .then((r) => { setData(r.data); setError(''); })
    .catch((e) => setError(errorText(e))), [api]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const rows = useMemo(() => (data && data.found
    ? data.candidates.map((c) => ({ ...c, groupLabel: GROUPS[c.group] || '', statusText: STATUS[c.direction] || '' }))
    : []), [data]);
  const search = useSearchedRows(rows, { rememberAs: `${manifest.id}.setup.versions`, fields: ['version', 'name', 'groupLabel', 'short', 'statusText'] });
  const table = useSortedRows(search.rows, COLUMNS, { rememberAs: `${manifest.id}.setup.versions` });

  const start = async (path, body) => {
    setBusy(true);
    setError('');
    try {
      await api.post(`${BASE}/versions/${path}`, body);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const inst = data && data.found ? data.installed : null;
  return (
    <div className="mff-box">
      <div className="mff-box-head"><h4 className="mff-box-title">{tip('ccp4cloud', 'CCP4 Cloud')}</h4></div>
      {error && <div className="mff-error" role="alert">{error}</div>}
      <dl className="mff-facts">
        <dt>Front end</dt>
        <dd>{frontEnd.found
          ? <>Running; its settings are read from <span className="mff-mono">{frontEnd.config}</span></>
          : frontEnd.why}</dd>
        {data && !data.found && (<><dt>Code</dt><dd>{data.why}</dd></>)}
        {inst && (
          <>
            <dt>Installed</dt>
            <dd>
              {inst.version || 'Unknown version'} · <span className="mff-mono">{inst.short}</span> · {dates.formatDate(inst.date)}
              {inst.tag ? ` · ${inst.tag}` : ''}
            </dd>
            <dt>Running</dt>
            <dd>
              {data.running
                ? `Version ${data.running.version}, CCP4 ${data.running.ccp4}, ${data.running.state}`
                : 'The front end does not answer.'}
              {data.restartNeeded && ' The programs have not been restarted since the files changed.'}
            </dd>
          </>
        )}
      </dl>
      {data && data.found && data.changed.length > 0 && (
        <div className="mff-note">
          CCP4 Cloud&apos;s code has changes made by hand ({data.changed.slice(0, 5).join(', ')}). Put those files back before changing the version.
        </div>
      )}
      {data && data.found && (
        <>
          <div className="mff-toolbar">
            <SearchBox search={search} placeholder="Search versions..." />
            <button type="button" className="mff-btn" disabled={!canWrite || busy || disabled}
              onClick={() => start('look')}>Look for new versions</button>
          </div>
          <div className="mff-table-wrap">
            <table className="mff-table mff-table-compact">
              <thead>
                <tr>
                  <SortHeader table={table} column="version" label="Version">Version</SortHeader>
                  <SortHeader table={table} column="name" label="Name">Name</SortHeader>
                  <SortHeader table={table} column="date" label="Date">Date</SortHeader>
                  <SortHeader table={table} column="status" label="Status">Status</SortHeader>
                  <th />
                </tr>
              </thead>
              <tbody>
                {table.rows.map((c) => (
                  <tr key={c.id}>
                    <td className="mff-mono">{c.version || c.short}</td>
                    <td>
                      {c.name}
                      {c.moveNote && <div className="mff-meta">{c.moveNote}</div>}
                      {c.needsNote && <div className="mff-danger-text">{c.needsNote}</div>}
                    </td>
                    <td>{dates.formatDate(c.date)}</td>
                    <td>{c.direction === 'installed' ? <span className="mff-chip mff-chip-ok">Installed</span> : STATUS[c.direction]}</td>
                    <td>
                      {c.direction !== 'installed' && (
                        <button type="button" className="mff-btn mff-btn-small" disabled={!canWrite || busy || disabled || data.changed.length > 0}
                          onClick={() => start('switch', { id: c.id })}>
                          {c.direction === 'older' ? 'Roll back' : 'Update'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {table.rows.length === 0 && <tr><td colSpan={5} className="mff-empty">No versions.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
