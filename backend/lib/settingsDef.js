// The values of ccp4cloud-setup.cfg that the Setup page shows, with a plain
// label and a short note (the user help has the long text). Any other key the
// setup knows is kept and shown by its own name, so nothing is lost.
//
// type: text | number | bool (stored as 0/1, as the setup wants) | choice | path
const GROUPS = [
  { key: 'main', label: 'Folders' },
  { key: 'fe', label: 'Front end' },
  { key: 'nc', label: 'Number cruncher' },
  { key: 'mail', label: 'E-mail' },
  { key: 'git', label: 'CCP4 Cloud program' },
  { key: 'other', label: 'Other' }
];

const KEYS = {
  'install-dir': { group: 'main', label: 'Install folder', type: 'path', note: 'Where CCP4 Cloud is installed.' },
  'ccp4-dir': { group: 'main', label: 'CCP4 folder', type: 'path', note: 'A configured CCP4 installation.' },
  storage: { group: 'main', label: 'Storage folder', type: 'path', note: 'Where CCP4 Cloud keeps users and projects.' },
  'fe-name': { group: 'fe', label: 'Name of this CCP4 Cloud', type: 'text', note: 'Shown to users.' },
  'fe-host': { group: 'fe', label: 'Front end host', type: 'text', note: 'The address the front end listens on.' },
  'fe-port': { group: 'fe', label: 'Front end port', type: 'number', note: 'MFF reaches CCP4 Cloud on this port.' },
  'fe-url': { group: 'fe', label: 'Public address', type: 'text', note: 'The address the number cruncher and the e-mails use.' },
  'url-report': { group: 'fe', label: 'Address in e-mails', type: 'text', note: 'The link CCP4 Cloud puts in its e-mails.' },
  'fe-disk': { group: 'fe', label: 'Project disk name', type: 'text' },
  'fe-use-webserver': { group: 'fe', label: 'Behind a web server', type: 'bool' },
  'fe-use-https': { group: 'fe', label: 'Public address uses https', type: 'bool' },
  'fe-install-webserver': { group: 'fe', label: 'Install a web server', type: 'bool' },
  'fe-ssl-self-signed': { group: 'fe', label: 'Self-signed certificate', type: 'bool' },
  'fe-ssl-key': { group: 'fe', label: 'Certificate key file', type: 'path' },
  'fe-ssl-cert': { group: 'fe', label: 'Certificate file', type: 'path' },
  nc1: { group: 'nc', label: 'Number cruncher machine', type: 'text', note: 'localhost when it runs on the same machine.' },
  'nc1-host': { group: 'nc', label: 'Number cruncher host', type: 'text' },
  'nc1-port': { group: 'nc', label: 'Number cruncher port', type: 'number' },
  'nc1-url': { group: 'nc', label: 'Number cruncher address', type: 'text' },
  'nc1-capacity': { group: 'nc', label: 'Jobs at the same time', type: 'number' },
  'nc1-use-slurm': { group: 'nc', label: 'Run jobs with SLURM', type: 'bool' },
  emailer: { group: 'mail', label: 'How e-mail is sent', type: 'choice', choices: ['nodemailer', 'telnet', 'desktop', 'none'] },
  email: { group: 'mail', label: 'E-mails come from', type: 'text' },
  'smtp-host': { group: 'mail', label: 'Mail server', type: 'text' },
  'smtp-port': { group: 'mail', label: 'Mail server port', type: 'number' },
  'use-git': { group: 'git', label: 'Run CCP4 Cloud from git', type: 'bool' },
  'git-branch': { group: 'git', label: 'Git branch', type: 'text' }
};

// Written by the module itself at Apply, never saved as a setting: the file of
// folders (the Setup page's folder list) and the setup's own bookkeeping.
const GENERATED = ['fe-merge-config'];

// Shown even when not saved yet, so they can be set: the link CCP4 Cloud puts in
// its e-mails has to become the MFF page people use.
const ALWAYS_SHOWN = ['url-report'];

// Order of the keys on the page: as above, then any other key by name.
const ORDER = Object.keys(KEYS);

function describe(key) {
  if (KEYS[key]) return { key, ...KEYS[key] };
  // nc2, nc2-port ... follow nc1's description.
  const m = /^nc(\d+)(-.*)?$/.exec(key);
  if (m && KEYS[`nc1${m[2] || ''}`]) {
    const base = KEYS[`nc1${m[2] || ''}`];
    return { key, ...base, label: `${base.label} (nc${m[1]})` };
  }
  return { key, group: 'other', label: key, type: 'text' };
}

function sortKeys(keys) {
  const rank = (k) => {
    const i = ORDER.indexOf(k);
    return i < 0 ? ORDER.length : i;
  };
  return [...keys].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// A value as the setup file wants it, or an error text.
function checkValue(key, value) {
  const d = describe(key);
  const v = String(value == null ? '' : value).trim();
  if (/[\r\n]/.test(v)) return { error: 'A value is one line.' };
  if (d.type === 'bool' && v !== '' && v !== '0' && v !== '1') return { error: 'Must be on or off.' };
  if (d.type === 'number' && v !== '' && !/^\d+$/.test(v)) return { error: 'Must be a whole number.' };
  if (key.endsWith('-port') && v !== '' && (Number(v) < 1 || Number(v) > 65535)) return { error: 'A port is 1 to 65535.' };
  if (d.type === 'choice' && v !== '' && !d.choices.includes(v)) return { error: 'Not one of the choices.' };
  if (d.type === 'path' && v !== '' && !v.startsWith('/')) return { error: 'Must be a full folder or file path.' };
  return { value: v };
}

module.exports = { GROUPS, KEYS, GENERATED, ALWAYS_SHOWN, describe, sortKeys, checkValue };
