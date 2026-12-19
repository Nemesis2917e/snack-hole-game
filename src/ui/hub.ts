import { MAPS } from '../config/balance';
import { mapDef, mapMaxLevel, roundTimeFor, startLevel } from '../core/economy';
import { formatCash, formatDuration, formatNumber, formatPercent } from '../core/format';
import type { SaveData } from '../core/save';
import { tourStarTotal, tourStars, tourStartLevel, tourUpCost } from '../core/tour';
import { TOUR, TOUR_UPGRADES } from '../config/balance';
import type { Card } from './cards';
import { h, setText, toggleClass } from './dom';
import { icon } from './icons';
import { TABS, renderTab, starText, tourUpgradesPanel, type HubApi, type HubMode, type TabId } from './tabs';

const MODES: { id: HubMode; label: string }[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'tour', label: 'Tour' },
  { id: 'rivals', label: 'Rivals' },
];

/**
 * Between-rounds screen, built for a phone held in one hand: the world shows behind a slim top bar,
 * and everything you tap sits in a dock at the bottom, with PLAY last, closest to the thumb.
 * The dock holds the map switcher, the mode switch (Classic / Tour / Rivals) and PLAY. The upgrade
 * menu is its own sheet, opened from the top bar, so it never pushes PLAY around. Stepping to a map
 * that is still closed previews it behind a lock notice and disables PLAY.
 */
export class Hub {
  readonly root: HTMLDivElement;
  private cashWrap: HTMLDivElement;
  private cash: HTMLDivElement;
  private dm: HTMLDivElement;
  private stars: HTMLDivElement;
  private tabBar: HTMLDivElement;
  private content: HTMLDivElement;
  private sheet: HTMLDivElement;
  private sheetTitle: HTMLDivElement;
  private sheetBalance: HTMLDivElement;
  private upBtn: HTMLButtonElement;
  private upBadge: HTMLSpanElement;
  private modeButtons = new Map<HubMode, HTMLButtonElement>();
  private prevMap: HTMLButtonElement;
  private nextMap: HTMLButtonElement;
  private playMapName: HTMLSpanElement;
  private playMapStars: HTMLSpanElement;
  private playInfo: HTMLDivElement;
  private playBtn: HTMLButtonElement;
  private lockBox: HTMLDivElement;
  private lockText: HTMLDivElement;
  private cards: Card[] = [];
  private tab: TabId = 'upgrades';
  private tabButtons = new Map<TabId, HTMLButtonElement>();
  private dirty = true;
  private acc = 0;
  private lastCash = -1;
  private sheetOpen = false;
  /** What the player last clicked in the panel: a rebuild keeps its card at the same place on screen. */
  private pressed: Element | null = null;
  onPlay: (() => void) | null = null;
  onSettings: (() => void) | null = null;

  constructor(
    parent: HTMLElement,
    private api: HubApi,
  ) {
    this.cash = h('div', { class: 'top-cash' });
    this.cashWrap = h('div', { class: 'top-cash-wrap' }, this.cash);
    this.dm = h('div', { class: 'top-dm' });
    this.stars = h('div', { class: 'top-stars hidden' });
    const settings = h('button', { class: 'icon-btn', title: 'Settings', 'aria-label': 'Settings', onclick: () => this.onSettings?.() }, icon('gear', 22));
    this.upBadge = h('span', { class: 'up-badge hidden' }, '!');
    this.upBtn = h('button', { class: 'up-btn', onclick: () => this.setSheet(true), 'aria-label': 'Upgrades' }, icon('up', 20), h('span', null, 'Upgrades'), this.upBadge);

    this.tabBar = h('div', { class: 'tab-bar', role: 'tablist', 'aria-label': 'Shop' });
    // Focusable as a fallback target, so focus never drops to <body> when the panel rebuilds.
    this.content = h('div', { class: 'tab-content', role: 'tabpanel', tabindex: '-1' });
    this.content.addEventListener('click', (e) => (this.pressed = e.target instanceof Element ? e.target : null), true);
    this.sheetTitle = h('div', { class: 'sheet-title' }, 'Upgrades');
    this.sheetBalance = h('div', { class: 'sheet-balance' });
    const closeBtn = h('button', { class: 'icon-btn sheet-close', title: 'Close', 'aria-label': 'Close upgrades', onclick: () => this.setSheet(false) }, icon('close', 20));
    const panel = h('div', { class: 'panel', role: 'dialog', 'aria-label': 'Upgrades' }, h('div', { class: 'sheet-head' }, this.sheetTitle, this.sheetBalance, closeBtn), this.tabBar, this.content);
    this.sheet = h('div', { class: 'sheet hidden' }, panel);
    // A tap on the dim area outside the panel closes it.
    this.sheet.addEventListener('click', (e) => {
      if (e.target === this.sheet) this.setSheet(false);
    });

    const modeSwitch = h('div', { class: 'mode-switch', role: 'group', 'aria-label': 'Game mode' });
    for (const m of MODES) {
      const b = h('button', { class: 'mode-btn', onclick: () => api.setMode(m.id) }, m.id === 'rivals' ? icon('users', 16) : null, m.label);
      this.modeButtons.set(m.id, b);
      modeSwitch.appendChild(b);
    }
    this.prevMap = h('button', { class: 'icon-btn map-step', 'aria-label': 'Previous map', onclick: () => this.stepMap(-1) }, icon('left', 20));
    this.nextMap = h('button', { class: 'icon-btn map-step', 'aria-label': 'Next map', onclick: () => this.stepMap(1) }, icon('right', 20));
    this.playMapName = h('span', { class: 'play-map-name' });
    this.playMapStars = h('span', { class: 'play-stars' });
    const playMap = h('div', { class: 'play-map' }, this.playMapName, this.playMapStars);
    this.playInfo = h('div', { class: 'play-info' });
    this.playBtn = h('button', { class: 'play-btn', onclick: () => this.onPlay?.() }, h('span', { class: 'play-icon' }, icon('play', 26)), h('span', null, 'PLAY'));
    this.lockText = h('div', { class: 'lock-text' });
    this.lockBox = h('div', { class: 'lock-box hidden', role: 'status' }, h('div', { class: 'lock-ico' }, icon('lock', 34)), h('div', { class: 'lock-title' }, 'Locked'), this.lockText);

    this.root = h(
      'div',
      { class: 'hub hidden' },
      h('div', { class: 'topbar' }, h('div', { class: 'brand' }, h('span', { class: 'brand-hole' }), h('span', { class: 'brand-text' }, 'Snack Hole')), h('div', { class: 'top-stats' }, this.cashWrap, this.dm, this.stars), this.upBtn, settings),
      this.lockBox,
      h('div', { class: 'dock' }, h('div', { class: 'play-map-row' }, this.prevMap, playMap, this.nextMap), this.playInfo, modeSwitch, this.playBtn),
      this.sheet,
    );
    parent.appendChild(this.root);
  }

  show(on: boolean): void {
    toggleClass(this.root, 'hidden', !on);
    if (on) this.dirty = true;
    else this.setSheet(false);
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** The upgrade sheet is open (Esc closes it before it opens Settings). */
  get sheetIsOpen(): boolean {
    return this.sheetOpen;
  }

  setSheet(on: boolean): void {
    this.sheetOpen = on;
    toggleClass(this.sheet, 'hidden', !on);
    if (on) {
      this.dirty = true;
      this.pressed = null;
    }
  }

  markDirty(): void {
    this.dirty = true;
  }

  selectTab(id: TabId): void {
    this.tab = id;
    this.pressed = null;
    this.api.save.flags[`tab_${id}`] = true;
    this.dirty = true;
  }

  /** Steps the view `dir` maps along, through closed maps too: those only preview. */
  private stepMap(dir: number): void {
    const i = MAPS.findIndex((m) => m.id === this.api.viewedMap);
    const to = MAPS[i + dir];
    if (to) this.api.viewMap(to.id);
  }

  /**
   * Rebuilding replaces every button. Focus moves to the same tab or the same position in the
   * panel afterwards; otherwise it would drop to <body>, where Enter / Space start a round.
   * The card the player pressed (or focused) stays where it was on screen, even when a purchase
   * changed the height of text above it, so the panel does not jump under the pointer.
   */
  private rebuild(): void {
    const s = this.api.save;
    const focused = document.activeElement;
    const focusTab = focused instanceof HTMLElement && this.tabBar.contains(focused) ? focused.dataset.tab : undefined;
    const panelButtons = () => [...this.content.querySelectorAll<HTMLElement>('button, select, input')];
    const focusIndex = focused instanceof HTMLElement && this.content.contains(focused) ? panelButtons().indexOf(focused) : -2;
    this.tabBar.innerHTML = '';
    this.tabButtons.clear();
    const classic = this.api.mode === 'classic';
    toggleClass(this.tabBar, 'hidden', !classic);
    setText(this.sheetTitle, classic ? 'Upgrades' : 'Hole upgrades');
    const visible = classic ? TABS.filter((t) => t.visible(s)) : [];
    if (classic && !visible.some((t) => t.id === this.tab)) this.tab = 'upgrades';
    if (classic) {
      s.flags.tab_upgrades = true;
      s.flags[`tab_${this.tab}`] = true;
    }
    for (const t of visible) {
      const isNew = !s.flags[`tab_${t.id}`];
      const b = h(
        'button',
        {
          class: `tab-btn ${t.id === this.tab ? 'on' : ''}`,
          title: t.name,
          role: 'tab',
          'aria-label': isNew ? `${t.name} (new)` : t.name,
          'aria-selected': String(t.id === this.tab),
          'data-tab': t.id,
          onclick: () => this.selectTab(t.id),
        },
        h('span', { class: 'tab-icon' }, t.icon),
        h('span', { class: 'tab-name' }, t.name),
        isNew ? h('span', { class: 'tab-new' }, 'NEW') : null,
      );
      this.tabButtons.set(t.id, b);
      this.tabBar.appendChild(b);
    }
    const top = (el: Element) => el.getBoundingClientRect().top - this.content.getBoundingClientRect().top;
    const body = this.content.firstElementChild;
    let anchor = this.pressed ?? (focusIndex >= 0 ? focused : null);
    while (anchor && anchor.parentElement !== body) anchor = anchor.parentElement;
    const anchorIndex = anchor && body ? [...body.children].indexOf(anchor) : -1;
    const anchorTop = anchor ? top(anchor) : 0;
    const scroll = this.content.scrollTop;
    this.content.innerHTML = '';
    this.cards = [];
    this.content.appendChild(classic ? renderTab(this.tab, this.api, this.cards) : tourUpgradesPanel(this.api, this.cards));
    // Fill the live text first: restoring the scroll into a panel that is still short (the
    // Singularity hero is empty until its first update) clamps it.
    for (const c of this.cards) c.update();
    this.content.scrollTop = scroll;
    const again = anchorIndex >= 0 ? this.content.firstElementChild?.children[anchorIndex] : undefined;
    if (again) this.content.scrollTop += top(again) - anchorTop;
    this.pressed = null;
    this.dirty = false;
    if (focusTab) (this.tabButtons.get(focusTab as TabId) ?? this.tabButtons.get(this.tab))?.focus({ preventScroll: true });
    else if (focusIndex >= -1) {
      const items = panelButtons();
      (items[Math.min(Math.max(0, focusIndex), items.length - 1)] ?? this.content).focus({ preventScroll: true });
    }
  }

  /** Keeps tab visibility in sync as cash crosses unlock thresholds, and the panel with the mode. */
  private visibleSignature(): string {
    const s = this.api.save;
    const tabs = TABS.filter((t) => t.visible(s))
      .map((t) => t.id)
      .join(',');
    return `${this.api.mode}:${tabs}`;
  }

  private lastSig = '';

  update(dt: number): void {
    if (!this.visible) return;
    const s = this.api.save;
    const sig = this.visibleSignature();
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.dirty = true;
    }
    if (this.dirty && this.sheetOpen) {
      this.rebuild();
      this.lastCash = -1;
    }
    this.acc += dt;
    const money = this.api.mode === 'classic' ? s.cash : s.tour.coins;
    if (this.acc < 0.1 && money === this.lastCash) return;
    this.acc = 0;
    this.lastCash = money;
    const mode = this.api.mode;
    const classic = mode === 'classic';
    for (const [id, b] of this.modeButtons) {
      toggleClass(b, 'on', id === mode);
      b.setAttribute('aria-pressed', String(id === mode));
    }
    toggleClass(this.cashWrap, 'hidden', false);
    toggleClass(this.dm, 'hidden', !classic || !(s.dmTotal > 0 || s.dm > 0));
    toggleClass(this.stars, 'hidden', mode !== 'tour');
    const m = mapDef(this.api.viewedMap);
    const i = MAPS.findIndex((o) => o.id === m.id);
    this.prevMap.disabled = i <= 0;
    this.nextMap.disabled = i >= MAPS.length - 1;
    setText(this.playMapName, m.name);
    const lock = this.api.mapLock(m.id);
    toggleClass(this.lockBox, 'hidden', !lock);
    if (lock) setText(this.lockText, `${lock} to play here.`);
    this.playBtn.disabled = !!lock;
    toggleClass(this.playBtn, 'locked', !!lock);
    toggleClass(this.root, 'map-locked', !!lock);
    if (classic) setText(this.cash, formatCash(s.cash));
    else setText(this.cash, `${formatNumber(s.tour.coins)} coins`);
    setText(this.dm, s.dmTotal > 0 || s.dm > 0 ? `${formatNumber(s.dm)} DM` : '');
    setText(this.sheetBalance, classic ? formatCash(s.cash) : `${formatNumber(s.tour.coins)} coins`);
    // A dot on the Upgrades button when something is affordable.
    const can = !classic && TOUR_UPGRADES.some((u) => tourUpCost(s, u.id) <= s.tour.coins);
    toggleClass(this.upBadge, 'hidden', !can);
    if (mode === 'tour') {
      setText(this.stars, `★ ${tourStarTotal(s)} of ${MAPS.length * 3}`);
      setText(this.playMapStars, lock ? '' : starText(tourStars(s, m.id)));
      setText(this.playInfo, lock ? 'Closed' : `No timer · start size ${tourStartLevel(m.id, s) + 1} · goal size ${m.goal + 1} · par ${formatDuration(TOUR.par[m.id])}`);
    } else if (mode === 'rivals') {
      setText(this.playMapStars, '');
      setText(this.playInfo, lock ? 'Closed' : `Endless city · ${tourStartLevel(m.id, s) + 1} start size · no timer`);
    } else {
      setText(this.playMapStars, '');
      const first = s.stats.rounds === 0;
      const start = startLevel(s, m.id);
      const maxed = start >= mapMaxLevel(m.id) ? ' (max)' : '';
      setText(this.playInfo, lock ? 'Closed' : first ? `${roundTimeFor(s)}s · steer with mouse, touch or WASD` : `${roundTimeFor(s)}s · start size ${start + 1}${maxed} · ${goalText(s, m.id)}`);
    }
    for (const c of this.cards) c.update();
  }
}

/** Size goal for the map, or the best % once the next map is unlocked. */
function goalText(s: SaveData, id: string): string {
  const i = MAPS.findIndex((m) => m.id === id);
  const m = MAPS[i];
  const next = MAPS[i + 1];
  if (next && !s.maps[next.id]) return `goal size ${m.goal + 1} (best ${s.mapLevel[m.id] + 1})`;
  return `best ${formatPercent(s.mapBest[m.id])}${s.map100[m.id] ? ' ✅' : ''}`;
}
