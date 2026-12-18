// Module entry point. mff-core's auto-loader calls register(coreApi) once at
// app startup (docs/MFF-Core_module-core-api.md). This file is the ONLY place
// this module's frontend talks to core.
//
// One Dashboard tab (with a left-menu shortcut), shown like Moorhen and
// CCP4i2: a viewer page (no padding) that can go into Focus mode, with
// CCP4 Cloud below the module's own sub-tab row. The module has no parent.
import Dashboard from './components/Dashboard';
import manifest from '../module.manifest.json';

export function register(coreApi) {
  coreApi.registerDashboardTab(manifest.id, {
    key: manifest.id,
    label: manifest.label,
    component: () => <Dashboard coreApi={coreApi} />,
    sidebarEntry: true,
    icon: 'CC',
    viewer: true,
    focus: true
  });
}
