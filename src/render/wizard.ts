import type { Vec } from '../sim/types';
import { directionName, type Art } from './manifest';

/** What the wizard has on. Item IDs double as art IDs. */
export interface Outfit { armour: string; weapon: string }
export interface Pose {
  facing: Vec;
  /** Milliseconds into a step, or null when standing. */
  walk: number | null;
  /** 0 to 1 through an attack or cast, or null. */
  attack: number | null;
}

/** Room around the 48 px body for tall staffs and wide swings. */
export const MARGIN = 24;
const SIZE = 48 + MARGIN * 2;
let layer: HTMLCanvasElement | null = null;

/**
 * Builds the wizard from two sprites: the worn armour, and the weapon placed in that armour's hand.
 * It is put together at 1:1 first, so a tilted weapon keeps the same pixel size as everything else.
 */
export function drawWizard(target: CanvasRenderingContext2D, art: Art, outfit: Outfit, x: number, y: number, pose: Pose) {
  if (!layer) { layer = document.createElement('canvas'); layer.width = layer.height = SIZE; }
  const ctx = layer.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingEnabled = false;

  const body = art.get(`wizard.${outfit.armour}`), held = art.get(`held.${outfit.weapon}`);
  const row = body.entry.directions!.indexOf(directionName(pose.facing));
  const [handX, handY] = body.entry.hands![row];
  const [gripX, gripY] = held.entry.grip!;
  const hold = held.entry.hold!;
  const step = pose.walk === null ? 0 : Math.floor(pose.walk / 110) % 2;
  const swing = pose.attack === null ? 0 : Math.sin(Math.min(1, pose.attack) * Math.PI);
  const side = pose.facing.x || (handX < 24 ? -1 : 1);

  const drawBody = () => ctx.drawImage(body.image, 0, row * 48, 48, 48, MARGIN, MARGIN - step, 48, 48);
  const drawHeld = () => {
    ctx.save();
    // Seen from the side, a weapon held upright would hide the face, so it leans or sits ahead of the body.
    ctx.translate(MARGIN + handX + (hold === 'palm' || hold === 'hang' ? pose.facing.x * 5 : pose.facing.x * 2), MARGIN + handY - step - (hold === 'swing' ? 0 : Math.round(swing * 5)));
    if (hold === 'swing') ctx.rotate(side * ((pose.facing.x ? 0.6 : 0.25) + swing * 1.2));
    else if (hold === 'shaft') ctx.rotate(side * ((pose.facing.x ? 0.4 : 0) + swing * 0.4));
    else if (hold === 'hang') ctx.rotate(-side * (swing * 0.7 + step * 0.12));
    ctx.drawImage(held.image, -gripX, -gripY);
    ctx.restore();
  };
  // Facing away, the hands are beyond the body.
  if (pose.facing.y < 0) { drawHeld(); drawBody(); }
  else {
    drawBody();
    drawHeld();
    // The fist closes over the grip.
    if ((hold === 'shaft' || hold === 'swing') && !swing) ctx.drawImage(body.image, handX - 2, row * 48 + handY - 1, 4, 3, MARGIN + handX - 2, MARGIN + handY - 1 - step, 4, 3);
  }
  target.drawImage(layer, x - MARGIN, y - MARGIN);
}

/** The wizard as a picture for menus, facing the player. */
export function wizardPicture(art: Art, outfit: Outfit, scale = 2): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ratio = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const width = 68, height = 62;
  // Leaves more room on the side that holds the weapon.
  const room = art.get(`wizard.${outfit.armour}`).entry.hands![0][0] < 24 ? 18 : 2;
  canvas.width = width * scale * ratio;
  canvas.height = height * scale * ratio;
  canvas.style.width = `${width * scale}px`;
  canvas.style.height = `${height * scale}px`;
  canvas.className = 'wizard-picture';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Your wizard in the gear you have on');
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(scale * ratio, 0, 0, scale * ratio, 0, 0);
  ctx.imageSmoothingEnabled = false;
  drawWizard(ctx, art, outfit, room, 13, { facing: { x: 0, y: 1 }, walk: null, attack: null });
  return canvas;
}
