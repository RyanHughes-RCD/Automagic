import { Game, newSave, type Save } from '../game/state';
import { loadSave, parseSave, storeSave } from '../game/storage';
import type { Art } from '../render/manifest';
import type { StationId } from '../sim/content';
import { play, setSound, unlockAudio } from './audio';
import { baseScreen, stationScreen } from './base-screen';
import { DebugApp } from './debug';
import { h, icon } from './dom';
import { mapScreen } from './map-screen';
import { loadoutScreen, stashScreen, unpackScreen, type Context } from './menus';
import { skillsScreen, xpBar } from './skills-screen';
import { yardScreen } from './yard-screen';
import { RunScreen } from './run-screen';
import { closeSheets, confirm, openSheet } from './sheet';

interface Tab { id: string; name: string; unlocked: (game: Game) => boolean; draw: (ctx: Context) => Node[] }
const TABS: Tab[] = [
  { id: 'base', name: 'Base', unlocked: ({ save }) => save.counts.extractions > 0, draw: baseScreen },
  { id: 'loadout', name: 'Loadout', unlocked: () => true, draw: loadoutScreen },
  { id: 'stash', name: 'Stash', unlocked: ({ save }) => save.gear.length + save.potions.length > 0, draw: stashScreen },
  { id: 'skills', name: 'Skills', unlocked: ({ save }) => save.xp.points > 0, draw: skillsScreen },
];

/** The whole game: an unfinished run first, then unpacking, then the tabs. */
export class App {
  private game!: Game;
  private screen = 'loadout';
  private saveFailed = false;

  constructor(private readonly root: HTMLElement, private readonly art: Art) {
    const { save, notice } = loadSave();
    this.start(save);
    setInterval(() => this.tick(), 20_000);
    unlockAudio();
    root.addEventListener('click', (event) => { if ((event.target as Element).closest('button')) play('tap'); });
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
    this.applySettings();
    this.draw();
    if (this.game.notice) openSheet('Run called off', [h('p', null, this.game.notice)]);
  }

  /** Craft timers move on while a base screen is open. */
  private tick() {
    if (!this.game.run && /^(base|station)/.test(this.screen) && !document.querySelector('.shade')) this.draw();
  }

  private draw() {
    const { game, art, root } = this;
    if (game.run) {
      const screen = new RunScreen(art, game, () => { game.finishRun(); this.screen = 'loadout'; closeSheets(); this.draw(); }, () => game.saveRun());
      root.replaceChildren(screen.root);
      screen.show();
      return;
    }
    const scroll = root.querySelector('.menu')?.scrollTop ?? 0;
    const ctx: Context = { game, art, riskLines: () => [h('p', { class: 'quiet' }, 'Dying also costs part of your XP bar:'), xpBar(game.save.xp.bar, game.barSize())], redraw: () => this.draw(), go: (to) => { this.screen = to; this.draw(); root.querySelector('.menu')!.scrollTop = 0; } };
    if (game.save.unpack) { root.replaceChildren(h('main', { class: 'menu' }, ...unpackScreen(ctx))); return; }
    const tabs = TABS.filter((t) => t.unlocked(game));
    const tab = tabs.find((t) => t.id === this.screen);
    const [screen, detail] = this.screen.split(':');
    const content = screen === 'map' ? mapScreen(ctx) : screen === 'yard' ? yardScreen(ctx) : screen === 'station' ? stationScreen(ctx, detail as StationId)
      : (tab ?? tabs.find((t) => t.id === 'loadout')!).draw(ctx);
    const lit = ({ map: 'loadout', yard: 'loadout', station: 'base' } as Record<string, string>)[screen] ?? screen;
    const badge = (id: string) => (id === 'skills' && game.pointsLeft > 0) || (id === 'base' && Object.keys(game.save.crafts).some((s) => game.isReady(s as StationId, Date.now())));
    root.replaceChildren(
      h('main', { class: 'menu with-tabs' }, h('button', { class: 'gear-button', label: 'Settings', onclick: () => this.settings() }, '⚙\uFE0E'), ...content),
      h('nav', { class: 'tabs' }, ...tabs.map((t) => h('button', { class: badge(t.id) ? 'has-news' : '', pressed: t.id === lit, onclick: () => ctx.go(t.id) }, icon(art, `tab.${t.id}`), t.name))));
    root.querySelector('.menu')!.scrollTop = scroll;
  }

  private applySettings() {
    const { sound, reducedMotion } = this.game.save.settings;
    setSound(sound);
    document.documentElement.classList.toggle('still', reducedMotion);
  }

  // --- Settings ---------------------------------------------------------------

  private settings() {
    const { settings } = this.game.save;
    const change = (edit: Partial<typeof settings>) => () => { Object.assign(settings, edit); this.game.commit(); this.applySettings(); closeSheets(); this.settings(); };
    const toggle = (name: string, key: 'sound' | 'slowMotion' | 'reducedMotion') => h('button', { class: 'item', pressed: settings[key], onclick: change({ [key]: !settings[key] }) }, h('span', { class: 'words' }, name), settings[key] ? 'On' : 'Off');
    const paths = { off: 'I choose', safe: 'Safe', rich: 'Rich' } as const;
    openSheet('Settings', [
      h('div', { class: 'list' }, toggle('Sound', 'sound'), toggle('Slow motion at big moments', 'slowMotion'), toggle('Reduced motion', 'reducedMotion')),
      h('div', null, h('p', null, 'Doors'), h('div', { class: 'row' }, ...(['off', 'safe', 'rich'] as const).map((id) => h('button', { pressed: settings.autoPath === id, onclick: change({ autoPath: id }) }, paths[id]))),
        h('p', { class: 'quiet hint' }, 'Safe and Rich pick doors for you. Gates always wait.')),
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
