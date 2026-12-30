// How to add the app to the Home Screen. A Safari tab keeps its storage apart from the Home Screen app
// and may lose it after a week unused, so it matters that this happens first.
import type { InstallInfo } from '../contracts/platform';
import { button, openDialog } from '../ui/components';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';

export function homeScreenSteps(device: InstallInfo['device']): HTMLElement {
  const name = device === 'iphone' ? 'iPhone' : 'iPad';
  const step = (art: string, ...text: (string | HTMLElement)[]) =>
    el('li', {}, el('span', { class: 'step-icon', html: art }), el('span', {}, ...text));
  const strong = (text: string) => el('strong', { text });
  return el(
    'div',
    { class: 'home-guide' },
    el('p', { text: `The Games Drawer works best from its own button on your ${name}: it fills the screen, works without the internet and keeps your games safe.` }),
    el(
      'ol',
      { class: 'steps' },
      step(icon('share'), 'Tap ', strong('Share'), ` at the ${device === 'iphone' ? 'bottom' : 'top'} of the screen. If you can’t see it, tap the three dots first.`),
      step(icon('add'), 'Choose ', strong('Add to Home Screen'), '. You may need to scroll down the list.'),
      step(icon('finish'), 'Tap ', strong('Add'), ', then open The Games Drawer from your Home Screen.'),
    ),
    el('p', { class: 'note', text: 'It is best to do this before you start playing. Games played here in Safari don’t carry over to the Home Screen app.' }),
  );
}

export function showHomeScreenGuide(device: InstallInfo['device']): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      dialog.close();
      resolve();
    };
    const dialog = openDialog({
      title: 'Put it on your Home Screen',
      className: 'dialog-guide',
      body: homeScreenSteps(device),
      onDismiss: done,
      footer: el('div', { class: 'dialog-buttons' }, button({ label: 'Not now', id: 'not-now', onPress: done })),
    });
  });
}
