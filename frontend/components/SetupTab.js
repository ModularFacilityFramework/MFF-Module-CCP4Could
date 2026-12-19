// Setup (administrators and developers): the ccp4cloud-setup scripts the module
// keeps, every setup value saved in MFF, the folder list, Apply, and the update
// of CCP4 Cloud itself. Add and Edit open a popup; nothing asks "are you sure".
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import manifest from '../../module.manifest.json';
import helpComponents from './help';
import { errorText } from './errors';
import VersionsBox from './VersionsBox';

const BASE = `/${manifest.id}/setup`;
const STATE_CHIP = { running: 'warn', ok: 'ok', failed: 'danger', interrupted: 'danger' };
const STATE_TEXT = { running: 'Running', ok: 'Done', failed: 'Failed', interrupted: 'Stopped before it ended' };

const SETTING_COLUMNS = {
  group: (s) => s.groupLabel,
  label: (s) => s.label,
  value: (s) => s.shown
};
const MOUNT_COLUMNS = { name: (m) => m.name, path: (m) => m.path };

function shownValue(s) {
  if (s.type === 'bool') return s.value === '1' ? 'On' : s.value === '0' ? 'Off' : '';
  // Not saved here: the value CCP4 Cloud itself is running with.
  if (!s.value && s.found) return `${s.found} (found in CCP4 Cloud)`;
  return s.value;
}

// --- one setting, in a popup ---------------------------------------------------
function SettingDialog({ coreApi, setting, draft, setDraft, onClose, onSaved }) {
  const { Dialog } = coreApi.ui;
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await coreApi.api.put(`${BASE}/settings/${encodeURIComponent(setting.key)}`, { value: draft.value });
      setDraft(null);
      onSaved();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  let input;
  if (setting.type === 'bool') {
    input = (
      <select className="mff-input" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} aria-label={setting.label}>
        <option value="">Not set</option>
        <option value="1">On</option>
        <option value="0">Off</option>
      </select>
    );
  } else if (setting.type === 'choice') {
    input = (
      <select className="mff-input" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} aria-label={setting.label}>
        <option value="">Not set</option>
        {setting.choices.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    );
  } else {
    input = (
      <input className="mff-input mff-input-block" value={draft.value} aria-label={setting.label}
        onChange={(e) => setDraft({ ...draft, value: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') save(); }} autoFocus />
    );
  }
  return (
    <Dialog title={setting.label} onClose={() => setDraft(null)} width={560}
      actions={(
        <>
          <button type="button" className="mff-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="mff-btn mff-btn-primary" disabled={busy} onClick={save}>Save</button>
        </>
      )}>
      {problem && <p className="mff-danger-text" role="alert">{problem}</p>}
      <div className="mff-field">
        <label className="mff-label">{setting.key}</label>
        {input}
        {setting.note && <p className="mff-hint">{setting.note}</p>}
      </div>
    </Dialog>
  );
}

// --- one place (a folder or file of the module itself), in a popup -------------
function PlaceDialog({ coreApi, place, draft, setDraft, onSaved }) {
  const { Dialog } = coreApi.ui;
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (value) => {
    setBusy(true);
    setProblem('');
    try {
      await coreApi.api.put(`${BASE}/places/${encodeURIComponent(place.key)}`, { value });
      setDraft(null);
      onSaved();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={place.label} onClose={() => setDraft(null)} width={640}
      actions={(
        <>
          <button type="button" className="mff-btn" disabled={busy} onClick={() => save('')}>Use the usual place</button>
          <span className="mff-spacer" />
          <button type="button" className="mff-btn" onClick={() => setDraft(null)}>Cancel</button>
          <button type="button" className="mff-btn mff-btn-primary" disabled={busy} onClick={() => save(draft.value)}>Save</button>
        </>
      )}>
      {problem && <p className="mff-danger-text" role="alert">{problem}</p>}
      <div className="mff-field">
        <input className="mff-input mff-input-block mff-mono" value={draft.value} aria-label={place.label} autoFocus
          onChange={(e) => setDraft({ ...draft, value: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') save(draft.value); }} />
        <p className="mff-hint">{place.note}</p>
        <p className="mff-hint">Usual place: <span className="mff-mono">{place.default}</span></p>
      </div>
    </Dialog>
  );
}

// --- one folder, in a popup ----------------------------------------------------
function MountDialog({ coreApi, draft, setDraft, onSaved }) {
  const { Dialog } = coreApi.ui;
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const isNew = draft.id == null;
  const run = async (fn) => {
    setBusy(true);
    setProblem('');
    try {
      await fn();
      setDraft(null);
      onSaved();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(() => (isNew
    ? coreApi.api.post(`${BASE}/mounts`, { name: draft.name, path: draft.path })
    : coreApi.api.put(`${BASE}/mounts/${draft.id}`, { name: draft.name, path: draft.path })));
  return (
    <Dialog title={isNew ? 'Add a folder' : 'Edit the folder'} onClose={() => setDraft(null)} width={640}
      actions={(
        <>
          {!isNew && (
            <button type="button" className="mff-btn mff-btn-danger" disabled={busy}
              onClick={() => run(() => coreApi.api.delete(`${BASE}/mounts/${draft.id}`))}>Remove</button>
          )}
          <span className="mff-spacer" />
          <button type="button" className="mff-btn" onClick={() => setDraft(null)}>Cancel</button>
          <button type="button" className="mff-btn mff-btn-primary" disabled={busy} onClick={save}>Save</button>
        </>
      )}>
      {problem && <p className="mff-danger-text" role="alert">{problem}</p>}
      <div className="mff-field">
        <label className="mff-label" htmlFor="cc-mount-name">Name people see</label>
        <input id="cc-mount-name" className="mff-input mff-input-block" value={draft.name} autoFocus
          onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </div>
      <div className="mff-field">
        <label className="mff-label" htmlFor="cc-mount-path">Folder on the server</label>
        <input id="cc-mount-path" className="mff-input mff-input-block mff-mono" value={draft.path}
          onChange={(e) => setDraft({ ...draft, path: e.target.value })} />
        <p className="mff-hint">$LOGIN becomes the person&apos;s own login, so /home/linuxhomes/$LOGIN gives each person their own home folder.</p>
      </div>
    </Dialog>
  );
}

// --- the page ------------------------------------------------------------------
export default function SetupTab({ coreApi, canWrite }) {
  const { api, usePageState, dates, useSortedRows, useSearchedRows } = coreApi;
  const { SearchBox, SortHeader, LogViewer } = coreApi.ui;
  const { HelpTip, module } = helpComponents(coreApi);
  const tip = (tipKey, text) => <HelpTip module={module} tab="setup" tipKey={tipKey} anchor="setup-tab">{text}</HelpTip>;

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [log, setLog] = useState({ text: '', cut: false });
  const offset = useRef(0);
  const logBox = useRef(null);
  const [settingDraft, setSettingDraft] = usePageState(`${manifest.id}.setup.settingDialog`, null);
  const [mountDraft, setMountDraft] = usePageState(`${manifest.id}.setup.mountDialog`, null);
  const [placeDraft, setPlaceDraft] = usePageState(`${manifest.id}.setup.placeDialog`, null);

  const load = useCallback(() => api.get(BASE)
    .then((r) => { setData(r.data); setError(''); })
    .catch((e) => setError(errorText(e))), [api]);

  useEffect(() => { load(); }, [load]);

  // The log of the last run, followed while a run is going.
  const running = !!(data && data.job && data.job.state === 'running');
  const jobId = data && data.job ? data.job.id : null;
  useEffect(() => {
    offset.current = 0;
    setLog({ text: '', cut: false });
  }, [jobId]);
  // A run that starts here is shown at once, at the top of the page.
  const lastSeen = useRef(null);
  useEffect(() => {
    if (running && jobId && lastSeen.current !== jobId && logBox.current && logBox.current.scrollIntoView) {
      logBox.current.scrollIntoView({ block: 'start' });
    }
    if (jobId) lastSeen.current = jobId;
  }, [running, jobId]);
  useEffect(() => {
    if (!jobId) return undefined;
    let stop = false;
    const pull = () => api.get(`${BASE}/job`, { params: { offset: offset.current } }).then((r) => {
      if (stop) return;
      const d = r.data;
      offset.current = d.offset;
      if (d.text || d.cut) setLog((l) => ({ text: (d.cut ? '' : l.text) + d.text, cut: l.cut || d.cut }));
      if (d.job && d.job.state !== 'running') load();
    }).catch(() => {});
    pull();
    if (!running) return () => { stop = true; };
    const t = setInterval(pull, 1500);
    return () => { stop = true; clearInterval(t); };
  }, [api, jobId, running, load]);

  const act = async (key, fn) => {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy('');
      load();
    }
  };

  const settings = useMemo(() => {
    if (!data) return [];
    const groups = Object.fromEntries(data.groups.map((g) => [g.key, g.label]));
    return data.settings.map((s) => ({ ...s, groupLabel: groups[s.group] || '', shown: shownValue(s) }));
  }, [data]);
  const mounts = useMemo(() => (data ? data.mounts : []), [data]);

  const settingSearch = useSearchedRows(settings, { rememberAs: `${manifest.id}.setup.settings`, fields: ['groupLabel', 'label', 'key', 'shown'] });
  const settingTable = useSortedRows(settingSearch.rows, SETTING_COLUMNS, { rememberAs: `${manifest.id}.setup.settings` });
  const mountSearch = useSearchedRows(mounts, { rememberAs: `${manifest.id}.setup.mounts`, fields: ['name', 'path'] });
  const mountTable = useSortedRows(mountSearch.rows, MOUNT_COLUMNS, { rememberAs: `${manifest.id}.setup.mounts` });

  // A saved popup for a setting that no longer exists just closes.
  const draftKey = settingDraft ? settingDraft.key : null;
  const settingGone = !!data && !!draftKey && !data.settings.some((x) => x.key === draftKey);
  useEffect(() => {
    if (settingGone) setSettingDraft(null);
  }, [settingGone, setSettingDraft]);

  if (!data && !error) return <div className="mff-loading">Loading...</div>;
  if (!data) return <div className="mff-error">{error}</div>;

  const scripts = data.scripts;
  const job = data.job;
  const openSetting = settings.find((s) => settingDraft && s.key === settingDraft.key);
  const openPlace = data.places.find((p) => placeDraft && p.key === placeDraft.key);

  const post = (path) => act(path, async () => { await api.post(`${BASE}${path}`); });
  const checkScripts = () => act('check', async () => {
    const r = await api.post(`${BASE}/scripts/check`);
    const s = r.data;
    if (s.checkError) setNotice(s.checkError);
    else setNotice(s.behind > 0 ? `GitLab has ${s.behind} newer ${s.behind === 1 ? 'change' : 'changes'}.` : 'The scripts are up to date.');
  });

  return (
    <div style={{ padding: 8 }}>
      {error && <div className="mff-error" role="alert">{error}</div>}
      {notice && <div className="mff-note">{notice}</div>}

      {data.empty && (
        <div className="mff-note">No settings are saved yet. Press Import in &quot;Places&quot; to copy today&apos;s settings from the old files.</div>
      )}

      <div className="mff-box" ref={logBox}>
        <div className="mff-box-head"><h4 className="mff-box-title">{tip('lastrun', 'Last run')}</h4></div>
        <div className="mff-toolbar">
          {job && (
            <span className={`mff-chip mff-chip-${STATE_CHIP[job.state] || 'muted'}`}>
              {STATE_TEXT[job.state] || job.state}
            </span>
          )}
          {job && <span className="mff-meta">{job.name} · {dates.formatDateTime(job.startedAt)}</span>}
        </div>
        <LogViewer text={log.text} cut={log.cut} empty="Nothing has been run yet." label="Output of the last run" />
      </div>

      <div className="mff-box">
        <div className="mff-box-head"><h4 className="mff-box-title">{tip('places', 'Places')}</h4></div>
        <div className="mff-table-wrap">
          <table className="mff-table mff-table-compact">
            <tbody>
              {data.places.map((p) => (
                <tr key={p.key}>
                  <td>{p.label}</td>
                  <td className="mff-mono">{p.value}</td>
                  <td>
                    <button type="button" className="mff-btn mff-btn-small" disabled={!canWrite}
                      onClick={() => setPlaceDraft({ key: p.key, value: p.value })}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mff-toolbar">
          <button type="button" className="mff-btn" disabled={!canWrite || !!busy}
            onClick={() => act('import', async () => {
              const r = await api.post(`${BASE}/import`);
              setNotice(`Imported ${r.data.settings} settings and ${r.data.folders} folders.`);
            })}>Import</button>
        </div>
      </div>

      <div className="mff-box">
        <div className="mff-box-head"><h4 className="mff-box-title">{tip('scripts', 'Setup scripts')}</h4></div>
        <dl className="mff-facts">
          <dt>From</dt><dd className="mff-mono">{scripts.url}</dd>
          <dt>Version</dt>
          <dd>
            {scripts.cloned
              ? <>{scripts.short} · {dates.formatDateTime(scripts.date)} · {scripts.subject}</>
              : 'Not copied yet'}
          </dd>
          {scripts.cloned && (
            <>
              <dt>{tip('patch', 'Local restart change')}</dt>
              <dd>
                <span className={`mff-chip mff-chip-${scripts.patch === 'applied' ? 'ok' : 'danger'}`}>
                  {scripts.patch === 'applied' ? 'In place' : scripts.patch === 'conflict' ? 'Does not fit the new scripts' : 'Not applied'}
                </span>
              </dd>
            </>
          )}
        </dl>
        <div className="mff-toolbar">
          <button type="button" className="mff-btn" disabled={!canWrite || !!busy || !scripts.cloned} onClick={checkScripts}>Check GitLab</button>
          <button type="button" className="mff-btn mff-btn-primary" disabled={!canWrite || !!busy || running} onClick={() => post('/scripts/update')}>
            {scripts.cloned ? 'Update scripts' : 'Copy scripts'}
          </button>
        </div>
      </div>

      <VersionsBox coreApi={coreApi} canWrite={canWrite} disabled={!!busy || running} refreshKey={`${jobId}:${job ? job.state : ''}`}
        frontEnd={data.frontEnd} onChanged={load} tip={tip} />

      <div className="mff-box">
        <div className="mff-box-head"><h4 className="mff-box-title">{tip('settings', 'Settings')}</h4></div>
        <div className="mff-toolbar">
          <SearchBox search={settingSearch} placeholder="Search settings..." />
        </div>
        <div className="mff-table-wrap">
          <table className="mff-table mff-table-compact">
            <thead>
              <tr>
                <SortHeader table={settingTable} column="group" label="Group">Group</SortHeader>
                <SortHeader table={settingTable} column="label" label="Setting">Setting</SortHeader>
                <SortHeader table={settingTable} column="value" label="Value">Value</SortHeader>
                <th />
              </tr>
            </thead>
            <tbody>
              {settingTable.rows.map((s) => (
                <tr key={s.key}>
                  <td>{s.groupLabel}</td>
                  <td title={s.key}>{s.label}</td>
                  <td className="mff-mono">{s.shown}</td>
                  <td>
                    <button type="button" className="mff-btn mff-btn-small" disabled={!canWrite}
                      onClick={() => setSettingDraft({ key: s.key, value: s.value })}>Edit</button>
                  </td>
                </tr>
              ))}
              {settingTable.rows.length === 0 && <tr><td colSpan={4} className="mff-empty">No settings.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mff-box">
        <div className="mff-box-head"><h4 className="mff-box-title">{tip('folders', 'Folders people can open')}</h4></div>
        <div className="mff-toolbar">
          <SearchBox search={mountSearch} placeholder="Search folders..." />
          <button type="button" className="mff-btn" disabled={!canWrite} onClick={() => setMountDraft({ id: null, name: '', path: '' })}>Add folder</button>
        </div>
        <div className="mff-table-wrap">
          <table className="mff-table mff-table-compact">
            <thead>
              <tr>
                <SortHeader table={mountTable} column="name" label="Name">Name</SortHeader>
                <SortHeader table={mountTable} column="path" label="Folder">Folder</SortHeader>
                <th />
              </tr>
            </thead>
            <tbody>
              {mountTable.rows.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td className="mff-mono">{m.path}</td>
                  <td>
                    <button type="button" className="mff-btn mff-btn-small" disabled={!canWrite}
                      onClick={() => setMountDraft({ id: m.id, name: m.name, path: m.path })}>Edit</button>
                  </td>
                </tr>
              ))}
              {mountTable.rows.length === 0 && <tr><td colSpan={3} className="mff-empty">No folders.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mff-box">
        <div className="mff-box-head"><h4 className="mff-box-title">{tip('apply', 'Apply')}</h4></div>
        <div className="mff-toolbar">
          <button type="button" className="mff-btn mff-btn-primary" disabled={!canWrite || !!busy || running} onClick={() => post('/apply')}>Apply</button>
        </div>
      </div>

      {settingDraft && openSetting && (
        <SettingDialog coreApi={coreApi} setting={openSetting} draft={settingDraft} setDraft={setSettingDraft}
          onClose={() => setSettingDraft(null)} onSaved={load} />
      )}
      {placeDraft && openPlace && (
        <PlaceDialog coreApi={coreApi} place={openPlace} draft={placeDraft} setDraft={setPlaceDraft} onSaved={load} />
      )}
      {mountDraft && <MountDialog coreApi={coreApi} draft={mountDraft} setDraft={setMountDraft} onSaved={load} />}
    </div>
  );
}
