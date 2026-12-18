// Core's user help (docs/help/ccp4cloud/ in MFF-Module-Help-Documentation): a
// "?" that opens a help page, and hover tips from tips.md.
import manifest from '../../module.manifest.json';

export default function helpComponents(coreApi) {
  const { HelpIcon, HelpTip } = coreApi.ui;
  return { HelpIcon, HelpTip, module: manifest.id };
}
