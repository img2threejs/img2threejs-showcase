import '../styles.css';
import '../opendesign.css';
import { renderDemo } from '../pages/demo';
import { selectedLightId } from './contracts';

// Light workspace entry: exactly one exhibit, rendered by the unchanged demo viewer.
const id = selectedLightId(document);
const mount = document.querySelector<HTMLElement>('#app');
if (!mount) throw new Error('Light workspace page is missing #app.');
void renderDemo(mount, id).then(() => {
  mount.dataset.lightReady = id;
});
