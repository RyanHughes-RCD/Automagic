import './ui/style.css';
import { Art } from './render/manifest';
import { DebugApp } from './ui/debug';

const root = document.querySelector<HTMLElement>('#app')!;
Art.load(import.meta.env.BASE_URL, __BUILD_ID__)
  .then((art) => new DebugApp(root, art))
  .catch((error: Error) => { root.textContent = `${error.message}. Reload to try again.`; });
