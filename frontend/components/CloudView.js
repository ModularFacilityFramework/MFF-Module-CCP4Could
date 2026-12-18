// CCP4 Cloud itself, in a full-page frame on core's apps address. Core's
// shared embedded-app part asks for the ticket and shows the frame; the module
// makes the person's CCP4 Cloud account and signs the frame in (backend), so
// nobody types a CCP4 Cloud password.
import React from 'react';
import manifest from '../../module.manifest.json';

export default function CloudView({ coreApi, canOpen }) {
  const { EmbeddedApp } = coreApi.ui;
  if (!canOpen) {
    return <div className="mff-empty">You have read-only access to CCP4 Cloud, so you cannot open it. Ask facility staff if you need to use it.</div>;
  }
  if (!EmbeddedApp) {
    return <div className="mff-error">CCP4 Cloud cannot be shown yet: this MFF-core is older than 0.1.416 (it has no embedded-app part).</div>;
  }
  return <EmbeddedApp ticketPath={`/${manifest.id}/app-ticket`} title="CCP4 Cloud" />;
}
