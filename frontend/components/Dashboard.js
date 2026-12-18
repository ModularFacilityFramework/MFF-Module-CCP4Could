// The module's page: a thin row with the sub-tabs (CCP4 Cloud, and Setup for
// administrators), then the tab. Which sub-tab is open is page state.
import React from 'react';
import manifest from '../../module.manifest.json';
import CloudView from './CloudView';
import SetupTab from './SetupTab';
import helpComponents from './help';

const TABS = ['cloud', 'setup'];

export default function Dashboard({ coreApi }) {
  const { usePageState } = coreApi;
  const { HelpIcon, module } = helpComponents(coreApi);
  const access = coreApi.useModuleAccess(manifest.id);
  const [tab, setTab] = usePageState(`${manifest.id}.main.tab`, 'cloud', TABS);

  if (access.loading) return <div className="mff-loading">Loading...</div>;
  const pages = access.pages;
  const canRun = pages === null || pages.includes('run');
  const canSetup = pages === null || pages.includes('setup');
  const write = (key) => !!access.canWrite(key);
  // A saved tab this person no longer has falls back to the first they have.
  const current = tab === 'setup' && canSetup ? 'setup' : canRun ? 'cloud' : canSetup ? 'setup' : null;
  if (!current) return <div className="mff-empty">No page of this module is open to you.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div className="mff-tabs mff-subtabs" role="tablist">
        {canRun && (
          <button type="button" role="tab" className="mff-tab" aria-selected={current === 'cloud'} onClick={() => setTab('cloud')}>
            CCP4 Cloud
          </button>
        )}
        {canSetup && (
          <button type="button" role="tab" className="mff-tab" aria-selected={current === 'setup'} onClick={() => setTab('setup')}>
            Setup
          </button>
        )}
        <span style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 6 }}>
          <HelpIcon module={module} page={current} anchor={current === 'cloud' ? 'ccp4-cloud-tab' : 'setup-tab'}
            label={current === 'cloud' ? 'CCP4 Cloud' : 'Setup'} />
        </span>
      </div>
      {current === 'cloud'
        ? <CloudView coreApi={coreApi} canOpen={write('run')} />
        : <SetupTab coreApi={coreApi} canWrite={write('setup')} />}
    </div>
  );
}
