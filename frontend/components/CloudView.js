// CCP4 Cloud itself, in a frame on MFF's address. The module makes the
// person's CCP4 Cloud account if it is missing and the frame signs in by
// itself; nobody types a CCP4 Cloud password.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import manifest from '../../module.manifest.json';
import { errorText } from './errors';

export default function CloudView({ coreApi, canOpen }) {
  const { api } = coreApi;
  const [state, setState] = useState({ phase: 'starting' });
  const boxRef = useRef(null);
  const [height, setHeight] = useState(400);

  // Fill the rest of the window, whatever bars core shows above.
  useLayoutEffect(() => {
    const fit = () => {
      if (!boxRef.current) return;
      const top = boxRef.current.getBoundingClientRect().top;
      setHeight(Math.max(200, window.innerHeight - top));
    };
    fit();
    window.addEventListener('resize', fit);
    const t = setInterval(fit, 1000);
    return () => {
      window.removeEventListener('resize', fit);
      clearInterval(t);
    };
  });

  const open = useCallback(async (cancelled) => {
    setState({ phase: 'starting' });
    try {
      const res = await api.post(`/${manifest.id}/session`);
      if (!cancelled()) setState({ phase: 'ready', src: res.data.src });
    } catch (err) {
      if (!cancelled()) setState({ phase: 'error', error: errorText(err) });
    }
  }, [api]);

  useEffect(() => {
    if (!canOpen) return undefined;
    let stop = false;
    open(() => stop);
    return () => { stop = true; };
  }, [open, canOpen]);

  if (!canOpen) {
    return <div className="mff-empty">You have read-only access to CCP4 Cloud, so you cannot open it. Ask facility staff if you need to use it.</div>;
  }
  return (
    <div ref={boxRef} style={{ display: 'flex', flexDirection: 'column', height }}>
      {state.phase === 'starting' && <div className="mff-loading">Opening CCP4 Cloud...</div>}
      {state.phase === 'error' && (
        <div style={{ padding: 20 }}>
          <div className="mff-error">{state.error}</div>
          <button type="button" className="mff-btn" style={{ marginTop: 10 }} onClick={() => open(() => false)}>Try again</button>
        </div>
      )}
      {state.phase === 'ready' && (
        <iframe
          key={state.src}
          src={state.src}
          title="CCP4 Cloud"
          allow="clipboard-read; clipboard-write; fullscreen"
          style={{ flex: 1, width: '100%', border: 0, display: 'block', background: 'var(--surface)' }}
        />
      )}
    </div>
  );
}
