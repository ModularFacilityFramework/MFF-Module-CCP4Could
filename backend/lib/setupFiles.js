// Reading and writing the two files the setup scripts work with:
//   - ccp4cloud-setup.cfg   one "key: value" line per setting, sorted;
//   - fe-custom.json        the front end's partial config (the folder list).
// MFF keeps the values in its database and writes these files at Apply.
const fs = require('fs');
const path = require('path');
const { GENERATED } = require('./settingsDef');

// Same reading as the setup's load_config: key = text before the first ":",
// value = what follows ": ".
function parseCfg(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    out[key] = line.slice(i + 1).replace(/^ /, '').trim();
  }
  return out;
}

function formatCfg(values) {
  return `${Object.keys(values).sort().map((k) => `${k}: ${values[k]}`).join('\n')}\n`;
}

// fe-custom.json -> { mounts: [{ name, path }], extra: <everything else> }
function parseFeCustom(text) {
  const json = JSON.parse(text);
  const fe = (json && json.FrontEnd) || {};
  const { cloud_mounts: cloud, ...feRest } = fe;
  const { FrontEnd, ...topRest } = json || {};
  const mounts = Object.entries(cloud || {}).map(([name, p]) => ({ name, path: String(p) }));
  const extra = { ...topRest };
  if (Object.keys(feRest).length) extra.FrontEnd = feRest;
  return { mounts, extra: Object.keys(extra).length ? extra : null };
}

function formatFeCustom(mounts, extra) {
  const json = { ...(extra || {}) };
  json.FrontEnd = { ...(json.FrontEnd || {}) };
  const cloud = {};
  for (const m of mounts) cloud[m.name] = m.path;
  json.FrontEnd.cloud_mounts = cloud;
  return `${JSON.stringify(json, null, 2)}\n`;
}

function writeAtomic(file, text, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, file);
}

// settings: { name: value } as saved. Returns the paths written.
function writeGenerated(generatedDir, settings, mounts, feExtra) {
  const values = {};
  for (const [k, v] of Object.entries(settings)) {
    if (k.startsWith('meta.') || GENERATED.includes(k)) continue;
    values[k] = v;
  }
  const feCustomPath = path.join(generatedDir, 'fe-custom.json');
  values['fe-merge-config'] = feCustomPath;
  const cfgPath = path.join(generatedDir, 'ccp4cloud-setup.cfg');
  writeAtomic(feCustomPath, formatFeCustom(mounts, feExtra));
  writeAtomic(cfgPath, formatCfg(values));
  return { cfgPath, feCustomPath };
}

module.exports = { parseCfg, formatCfg, parseFeCustom, formatFeCustom, writeGenerated, writeAtomic };
