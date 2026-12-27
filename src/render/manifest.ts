import type { Vec } from '../sim/types';

export interface ArtEntry {
  id: string; file: string; status: 'placeholder' | 'final'; type: string;
  frameWidth: number; frameHeight: number; frames: number; directions?: string[];
  prompt: string;
  /** Art bigger than its tile: where its top left corner goes, measured from the tile's. */
  offset?: [number, number];
  /** Keeps playing its walk while standing still, like a hovering bee. */
  hovers?: boolean;
  /** Worn armour: where the weapon hand is, per direction. */
  hands?: [number, number][];
  /** Held weapons: the pixel that sits in the hand, and how it moves. */
  grip?: [number, number]; hold?: 'shaft' | 'swing' | 'palm' | 'hang';
  /** Only used to draw the stand-in. */
  placeholder: { label: string; color: string; shape: string };
}
export interface ArtManifest { styleNote: Record<string, string>; assets: ArtEntry[] }

export interface Sprite { entry: ArtEntry; image: HTMLImageElement; url: string }

export const directionName = (v: Vec) => (v.x > 0 ? 'east' : v.x < 0 ? 'west' : v.y < 0 ? 'north' : 'south');

/** Every sprite in the game, by ID. Nothing else knows file names or frame layouts. */
export class Art {
  private constructor(private readonly sprites: Map<string, Sprite>) {}

  static async load(base: string, version: string): Promise<Art> {
    const response = await fetch(`${base}manifest.json?v=${version}`);
    if (!response.ok) throw new Error(`Could not load the art manifest (${response.status})`);
    const { assets } = (await response.json()) as ArtManifest;
    const loaded = await Promise.all(assets.filter((e) => e.type !== 'app-icon').map(async (entry) => {
      const url = `${base}${entry.file}?v=${version}`;
      const image = new Image();
      image.src = url;
      try { await image.decode(); } catch { throw new Error(`Could not load art "${entry.id}" from ${entry.file}`); }
      return [entry.id, { entry, image, url }] as const;
    }));
    return new Art(new Map(loaded));
  }

  get(id: string): Sprite {
    const sprite = this.sprites.get(id);
    if (!sprite) throw new Error(`No art with ID "${id}" in assets/manifest.json`);
    return sprite;
  }

  /** Draws one frame with its top left corner at (x, y), in points. */
  draw(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, frame = 0, facing?: Vec) {
    const { entry, image } = this.get(id);
    const { frameWidth: w, frameHeight: h } = entry;
    const row = facing && entry.directions ? Math.max(0, entry.directions.indexOf(directionName(facing))) : 0;
    const [dx, dy] = entry.offset ?? [0, 0];
    // Tall art sinks a little at the top of the arena, so its head stays in view.
    const top = dy < -24 ? Math.max(y + dy, -24) : y + dy;
    ctx.drawImage(image, (frame % entry.frames) * w, row * h, w, h, x + dx, top, w, h);
  }
}
