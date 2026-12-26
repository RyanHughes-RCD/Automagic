import './ui/style.css';
import { Art } from './render/manifest';
import { App } from './ui/app';

const root = document.querySelector<HTMLElement>('#app')!;
Art.load(import.meta.env.BASE_URL, __BUILD_ID__)
  .then((art) => new App(root, art))
  .catch((error: Error) => { root.textContent = `${error.message}. Reload to try again.`; });
