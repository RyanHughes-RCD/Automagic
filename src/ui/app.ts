import { Game, newSave, type Save } from '../game/state';
import { loadSave, parseSave, storeSave } from '../game/storage';
import type { Art } from '../render/manifest';
import { DebugApp } from './debug';
import { h, icon } from './dom';
import { mapScreen } from './map-screen';
import { loadoutScreen, stashScreen, unpackScreen, type Context } from './menus';
import { yardScreen } from './yard-screen';
import { RunScreen } from './run-screen';
import { closeSheets, confirm, openSheet } from './sheet';

interface Tab { id: string; name: string; unlocked: (game: Game) => boolean; draw: (ctx: Context) => Node[] }
const TABS: Tab[] = [
  { id: 'loadout', name: 'Loadout', unlocked: () => true, draw: loadoutScreen },
  { id: 'stash', name: 'Stash', unlocked: ({ save }) => save.gear.length + save.potions.length > 0, draw: stashScreen },
];

/** The whole game: an unfinished run first, then unpacking, then the tabs. */
export class App {
  private game!: Game;
  private screen = 'loadout';
  private saveFailed = false;

  constructor(private readonly root: HTMLElement, private readonly art: Art) {
    const { save, notice } = loadSave();
    this.start(save);
    if (notice) openSheet('Heads up', [h('p', null, notice)]);
  }

  private start(save: Save) {
    this.game = new Game(save, (s) => {
      if (storeSave(s) || this.saveFailed) return;
      this.saveFailed = true;
      openSheet('Couldn’t save', [h('p', null, 'This browser refused to store your progress. Export the save from Settings before you leave.')]);
    });
    // First launch goes straight into the woods.
    if (!save.counts.runs) this.game.startRun({ map: 'forest', difficulty: 'easy', contract: 0 });
    this.draw();
    if (this.game.notice) openSheet('Run called off', [h('p', null, this.game.notice)]);
  }

  private draw() {
    const { game, art, root } = this;
    if (game.run) {
      const screen = new RunScreen(art, game.run, () => { game.finishRun(); this.screen = 'loadout'; closeSheets(); this.draw(); }, () => game.saveRun());
      root.replaceChildren(screen.root);
      screen.show();
      return;
    }
    const scroll = root.querySelector('.menu')?.scrollTop ?? 0;
    const ctx: Context = { game, art, redraw: () => this.draw(), go: (to) => { this.screen = to; this.draw(); root.querySelector('.menu')!.scrollTop = 0; } };
    if (game.save.unpack) { root.replaceChildren(h('main', { class: 'menu' }, ...unpackScreen(ctx))); return; }
    const tabs = TABS.filter((t) => t.unlocked(game));
    const tab = tabs.find((t) => t.id === this.screen);
    const content = this.screen === 'map' ? mapScreen(ctx) : this.screen === 'yard' ? yardScreen(ctx) : (tab ?? tabs[0]).draw(ctx);
    root.replaceChildren(
      h('button', { class: 'gear-button', label: 'Settings', onclick: () => this.settings() }, '⚙\uFE0E'),
      h('main', { class: 'menu with-tabs' }, ...content),
      h('nav', { class: 'tabs' }, ...tabs.map((t) => h('button', { pressed: t.id === (['map', 'yard'].includes(this.screen) ? 'loadout' : this.screen), onclick: () => ctx.go(t.id) }, icon(art, `tab.${t.id}`), t.name))));
    root.querySelector('.menu')!.scrollTop = scroll;
  }

  // --- Settings ---------------------------------------------------------------

  private settings() {
    openSheet('Settings', [
      h('p', { class: 'quiet' }, 'Safari can clear a website’s data after a while. Export a save now and then to be safe.'),
      h('div', { class: 'list' },
        h('button', { onclick: () => this.exportSave() }, 'Export save'),
        h('button', { onclick: () => this.importSave() }, 'Import save'),
        h('button', { onclick: () => { closeSheets(); new DebugApp(this.root, this.art, () => this.draw()); } }, 'Playtest tools'),
        h('button', { class: 'danger', onclick: () => confirm('Start over?', [h('p', null, 'This erases everything on this device.')], 'Erase it all', () => { closeSheets(); this.replace(newSave(Math.floor(Math.random() * 2 ** 32))); }) }, 'Start over')),
    ]);
  }

  private replace(save: Save) {
    storeSave(save);
    this.screen = 'loadout';
    this.start(save);
  }

  private exportSave() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(this.game.save)], { type: 'application/json' }));
    link.download = 'automagic-save.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  private importSave() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const save = parseSave(await file.text());
        confirm('Replace your save?', [h('p', null, `The file has ${save.gear.length} items and ${save.counts.runs} runs. Your current progress will be overwritten.`)], 'Replace it', () => { closeSheets(); this.replace(save); });
      } catch (error) {
        const text = error instanceof SyntaxError ? 'This isn’t an Automagic save' : (error as Error).message;
        openSheet('Couldn’t import', [h('p', null, `${text}. Your progress is unchanged.`)]);
      }
    };
    input.click();
  }
}
