// The Combat Simulator's controls and its results sheet, cut from the game's own boards, tiles and wells.
import { Align, ButtonStyle, Icon, Rect, board, button, well, type Context } from '../../../../packages/native-ui/src';
import { itemSpec } from '../../../../packages/engine/src/equipment';
import { siegeHordes } from '../../../../packages/engine/src/dungeon-siege';
import {
  combatPresets, combatSettings, foeCount, foeKindName, foeKinds, foeRankName, foeRanks, gearClasses, gearClassName,
  gearItems, makeNames, matchingPreset, presetSetup, settingName, simulatorLimits, type CombatSetup,
} from './combat-simulator';
import { Outcome } from './combat-record';
import { simulatorSpeeds } from './game-render';
import { stepped } from './invasion-settings';
import { touchTarget } from './mobile-layout';
import type { CombatStatus } from './application-contracts';

/** What the controls work on: the setup the field was built from, the fight's status, and the session. */
export interface SimulatorDeck {
  setup: CombatSetup;
  status: CombatStatus | undefined;
  touch: boolean;
  /** A changed setup: the field is built again from it, ready and paused. */
  change(setup: CombatSetup): void;
  command(id: string, argument?: string): boolean;
  back(): void;
}
/** The values a count walks through. */
export const countSteps = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 250];
const childSteps = countSteps.filter((n) => n >= 1 && n <= simulatorLimits.children);
const foeSteps = countSteps.filter((n) => n <= simulatorLimits.foes);
const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const nextSeed = (seed: number): number => (Math.imul(seed ^ 0x5bd1e995, 2654435761) >>> 0) % 99991 + 1;

type Page = 'field' | 'children';
type Row = (row: Rect) => void;
export class SimulatorControls {
  /** The sides panel, and its page. */
  open = false;
  page: Page = 'field';
  make = 0;
  scroll = 0;
  /** The results sheet: shown once a fight is decided, or asked for. */
  results = false;
  private shownFor: object | null = null;
  private framed = '';

  /** The screen the controls leave for the field, for framing it. */
  free(width: number, height: number, touch: boolean): Rect {
    const top = this.barHeight(width, touch) + 16,
      wide = !touch && width >= 960,
      left = this.open && wide ? this.panelRect(width, height, touch).w + 16 : 0,
      right = this.results && wide ? width - this.sheetWidth(width, touch) - 16 : width;
    return new Rect(left, top, right - left, height - top);
  }
  /** Beside the field on a wide screen; over it on a narrow one. */
  private sheetWidth(width: number, touch: boolean): number {
    return !touch && width >= 960 ? Math.min(520, width * 0.42) : Math.min(600, width - 16);
  }
  draw(c: Context, width: number, height: number, deck: SimulatorDeck): void {
    const free = this.free(width, height, deck.touch),
      framing = `${free.x},${free.y},${free.w},${free.h}`;
    if (framing !== this.framed && deck.command('simulator.frame', framing)) this.framed = framing;
    const record = deck.status?.record;
    if (record && record !== this.shownFor && record.outcome !== Outcome.Fighting) {
      this.shownFor = record;
      this.results = true;
    }
    this.bar(c, width, deck);
    if (this.open) this.panel(c, width, height, deck);
    if (this.results && deck.status) this.sheet(c, width, height, deck);
  }
  /** A new field: its frame and its results start over. */
  reset(): void {
    this.framed = '';
    this.results = false;
  }

  private barHeight(width: number, touch: boolean): number {
    const bh = touch ? touchTarget : 30;
    return 34 + (this.barRows(width, touch) * (bh + 6)) + 4;
  }
  private barRows(width: number, touch: boolean): number {
    const w = Math.min(width - 16, 760);
    return w >= (touch ? 700 : 600) ? 1 : 2;
  }
  private bar(c: Context, width: number, deck: SimulatorDeck): void {
    const t = c.theme(),
      touch = deck.touch,
      bh = touch ? touchTarget : 30,
      w = Math.min(width - 16, 760),
      r = new Rect((width - w) / 2, 8, w, this.barHeight(width, touch)),
      x = r.x + 10,
      inner = r.w - 20,
      status = deck.status,
      setup = deck.setup;
    board(c, r, { header: 30 });
    // A narrow bar gives its title's room to the readout.
    const titled = inner >= 560,
      readout = titled ? inner * 0.66 : inner;
    if (titled) c.text(new Rect(x, r.y + 4, inner - readout, 24), 'Combat Simulator', t.accent, 14, true);
    if (status) {
      const sides = status.record.sides(),
        line = `Tree children ${sides.children}/${sides.childrenFielded} · Monsters ${sides.foes}/${sides.foesFielded} · ${clock(status.seconds)} · Seed ${setup.seed}`;
      c.text(new Rect(x + inner - readout, r.y + 4, readout, 24), c.elideText(line, readout, 12), t.text, 12, false, titled ? Align.End : Align.Center);
    }
    const preset = matchingPreset(setup),
      presetIndex = combatPresets.findIndex((p) => p.id === preset),
      started = !!status && status.seconds > 0,
      fighting = status?.record.outcome === Outcome.Fighting,
      speed = status?.speed ?? 1;
    const items: { id: string; label: string; act: () => void; weight: number; active?: boolean; style?: ButtonStyle; icon?: Icon; enabled?: boolean }[] = [
      {
        id: 'simulator/scenario', label: preset ? (combatPresets.find((p) => p.id === preset)!.label) : 'Own setup', weight: 2.2, icon: Icon.Chevron,
        act: () => deck.change(presetSetup(combatPresets[(presetIndex + 1) % combatPresets.length].id)),
      },
      { id: 'simulator/sides', label: 'Sides', weight: 1, active: this.open, act: () => { this.open = !this.open; this.scroll = 0; } },
      {
        id: 'simulator/pause', label: status?.paused ? (started ? 'Resume' : 'Start') : 'Pause', weight: 1.1,
        style: status?.paused && fighting ? ButtonStyle.Primary : ButtonStyle.Default, enabled: fighting || !status?.paused,
        act: () => {
          // Starting puts the sides away so the whole field shows.
          if (status?.paused) this.open = false;
          deck.command('pause');
        },
      },
      {
        id: 'simulator/speed', label: `Speed ×${speed}`, weight: 1.1,
        act: () => deck.command('simulator.speed', String(simulatorSpeeds[(simulatorSpeeds.indexOf(speed as 1) + 1) % simulatorSpeeds.length])),
      },
      { id: 'simulator/restart', label: 'Reset', weight: 1, act: () => deck.change({ ...setup }) },
      { id: 'simulator/seed', label: 'New seed', weight: 1.2, act: () => deck.change({ ...setup, seed: nextSeed(setup.seed) }) },
      { id: 'simulator/results', label: 'Results', weight: 1.1, active: this.results, enabled: !!status, act: () => { this.results = !this.results; } },
      { id: 'simulator/back', label: 'Back', weight: 0.9, act: () => deck.back() },
    ];
    const rows = this.barRows(width, touch),
      perRow = Math.ceil(items.length / rows);
    for (let row = 0; row < rows; ++row) {
      const line = items.slice(row * perRow, (row + 1) * perRow),
        total = line.reduce((n, i) => n + i.weight, 0),
        y = r.y + 34 + row * (bh + 6);
      let at = x;
      for (const item of line) {
        const iw = ((inner - 6 * (line.length - 1)) * item.weight) / total;
        button(c, item.id, new Rect(at, y, iw, bh), c.elideText(item.label, iw - (item.icon ? 22 : 10), 12), item.act,
          item.style ?? ButtonStyle.Default, item.enabled ?? true, iw >= 110 ? (item.icon ?? Icon.None) : Icon.None, item.active ?? false, { fontSize: 12 });
        at += iw + 6;
      }
    }
  }

  /** A short screen gives the panel all of it, over the bar, with its own Done. */
  private covers(height: number): boolean {
    return height < 520;
  }
  private panelRect(width: number, height: number, touch: boolean): Rect {
    if (this.covers(height)) return new Rect(8, 8, width - 16, height - 16);
    const top = this.barHeight(width, touch) + 16;
    if (touch || width < 960) {
      const w = Math.min(width - 16, 460);
      return new Rect((width - w) / 2, top, w, height - top - 8);
    }
    return new Rect(8, top, 352, Math.min(height - top - 8, 640));
  }
  private panel(c: Context, width: number, height: number, deck: SimulatorDeck): void {
    const t = c.theme(),
      touch = deck.touch,
      r = this.panelRect(width, height, touch),
      bh = touch ? touchTarget : 28,
      left = r.x + 14,
      inner = r.w - 28,
      // A wide panel lays its rows out in two columns.
      columns = inner >= 640 ? 2 : 1,
      column = (inner - 24 * (columns - 1)) / columns,
      covering = this.covers(height),
      head = covering ? 8 : 32,
      tabW = covering ? (inner - 110) / 2 : inner / 2;
    c.control('simulator/panel', r, undefined, true, false);
    board(c, r, { header: head + bh + 10 });
    if (!covering) c.text(new Rect(left, r.y + 6, inner, 22), 'Sides', t.accent, 15, true);
    else
      button(c, 'simulator/panel/done', new Rect(left + inner - 96, r.y + head, 96, bh), 'Done', () => { this.open = false; },
        ButtonStyle.Primary, true, Icon.None, false, { fontSize: 12 });
    const tabs: [Page, string][] = [['field', 'Field and foes'], ['children', 'Tree children']];
    tabs.forEach(([page, label], i) =>
      button(c, `simulator/page/${page}`, new Rect(left + i * (tabW + 3), r.y + head, tabW - 3, bh), label,
        () => { this.page = page; this.scroll = 0; }, ButtonStyle.Default, true, Icon.None, this.page === page, { fontSize: 12 }));
    const rows = this.page === 'field' ? this.fieldRows(c, deck, bh) : this.childRows(c, deck, bh),
      y0 = r.y + head + bh + 16,
      pitch = bh + 6,
      footer = r.y + r.h - 10 - bh,
      paged = rows.length > columns * Math.max(1, Math.floor((r.y + r.h - 10 - y0) / pitch)),
      tall = Math.max(1, Math.floor(((paged ? footer - 6 : r.y + r.h - 10) - y0) / pitch)),
      per = tall * columns,
      pages = Math.max(1, Math.ceil(rows.length / per));
    this.scroll = Math.max(0, Math.min(this.scroll, pages - 1));
    rows.slice(this.scroll * per, (this.scroll + 1) * per).forEach((draw, i) =>
      draw(new Rect(left + Math.floor(i / tall) * (column + 24), y0 + (i % tall) * pitch, column, bh)));
    if (paged) {
      button(c, 'simulator/panel/back', new Rect(left, footer, 90, bh), 'Back', () => --this.scroll, ButtonStyle.Default, this.scroll > 0, Icon.None, false, { fontSize: 11 });
      c.text(new Rect(left + 90, footer, inner - 180, bh), `${this.scroll + 1}/${pages}`, t.muted, 11, false, Align.Center);
      button(c, 'simulator/panel/more', new Rect(left + inner - 90, footer, 90, bh), 'More', () => ++this.scroll, ButtonStyle.Default, this.scroll < pages - 1, Icon.None, false, { fontSize: 11 });
    }
  }
  private label(c: Context, row: Rect, text: string, heading = false): number {
    const t = c.theme(),
      w = Math.round(row.w * 0.42);
    c.text(new Rect(row.x, row.y, w - 6, row.h), c.elideText(text, w - 6, heading ? 13 : 12, heading), heading ? t.accent : t.text, heading ? 13 : 12, heading);
    return w;
  }
  private heading(c: Context, text: string): Row {
    return (row) => c.text(new Rect(row.x, row.y + row.h - 22, row.w, 22), text, c.theme().accent, 13, true);
  }
  /** One row of named choices side by side, the chosen one lit. */
  private choice(c: Context, id: string, text: string, names: readonly string[], chosen: number, choose: (i: number) => void, enabled = true): Row {
    return (row) => {
      const w = this.label(c, row, text),
        each = (row.w - w - 6 * (names.length - 1)) / names.length;
      names.forEach((name, i) =>
        button(c, `simulator/${id}/${i}`, new Rect(row.x + w + i * (each + 6), row.y, each, row.h), c.elideText(name, each - 8, 12), () => choose(i),
          ButtonStyle.Default, enabled, Icon.None, chosen === i, { fontSize: 12 }));
    };
  }
  /** One value with a step down and a step up. */
  private stepper(c: Context, id: string, text: string, value: string, less: (() => void) | null, more: (() => void) | null, bh: number): Row {
    return (row) => {
      const t = c.theme(),
        w = this.label(c, row, text),
        knob = Math.max(bh, 30),
        face = new Rect(row.x + w + knob + 4, row.y, row.w - w - 2 * knob - 8, row.h);
      button(c, `simulator/${id}/less`, new Rect(row.x + w, row.y, knob, row.h), '−', less ?? undefined, ButtonStyle.Default, !!less);
      well(c, face, undefined, { cut: 3 });
      c.text(face, c.elideText(value, face.w - 8, 12), t.text, 12, false, Align.Center);
      button(c, `simulator/${id}/more`, new Rect(face.x + face.w + 4, row.y, knob, row.h), '+', more ?? undefined, ButtonStyle.Default, !!more);
    };
  }
  private count(c: Context, id: string, text: string, value: number, steps: readonly number[], set: (n: number) => void, bh: number, enabled = true): Row {
    const at = steps.indexOf(value);
    return this.stepper(c, id, text, String(value),
      enabled && (at < 0 ? value > steps[0] : at > 0) ? () => set(stepped(steps, value, -1)) : null,
      enabled && (at < 0 ? value < steps.at(-1)! : at < steps.length - 1) ? () => set(stepped(steps, value, 1)) : null, bh);
  }
  private fieldRows(c: Context, deck: SimulatorDeck, bh: number): Row[] {
    const s = deck.setup,
      set = (change: Partial<CombatSetup>) => deck.change({ ...s, ...change }),
      setting = combatSettings.indexOf(s.setting),
      kind = foeKinds.indexOf(s.kind),
      place = s.setting === 'place';
    const rows: Row[] = [
      this.stepper(c, 'setting', 'Setting', settingName[s.setting],
        setting > 0 ? () => set({ setting: combatSettings[setting - 1] }) : null,
        setting < combatSettings.length - 1 ? () => set({ setting: combatSettings[setting + 1] }) : null, bh),
      this.choice(c, 'ground', 'Ground', ['Grass', 'Snow'], s.ground === 'snow' ? 1 : 0, (i) => set({ ground: i ? 'snow' : 'grass' })),
      this.heading(c, "Ymir's thought"),
      this.stepper(c, 'kind', 'Kind', foeKindName(s.kind),
        kind > 0 ? () => set({ kind: foeKinds[kind - 1] }) : null, kind < foeKinds.length - 1 ? () => set({ kind: foeKinds[kind + 1] }) : null, bh),
    ];
    if (place) {
      rows.push(this.choice(c, 'begin', 'Begins at', ['Its structure', 'Its guardian'], s.guardian ? 1 : 0, (i) => set({ guardian: i === 1 })));
      rows.push((row) => {
        const t = c.theme();
        c.text(row, c.elideText(`The nearest place: it asks for ${siegeHordes.children} tree children.`, row.w, 11), t.muted, 11);
      });
      return rows;
    }
    for (const rank of foeRanks)
      rows.push(this.count(c, `foe/${rank}`, foeRankName[rank], s.foes[rank], foeSteps, (n) => {
        const foes = { ...s.foes, [rank]: n };
        // Never more than the game's largest fight, and never none.
        if (foeCount({ ...s, foes }) > simulatorLimits.foes || foeCount({ ...s, foes }) < 1) return;
        set({ foes });
      }, bh));
    rows.push((row) => {
      c.text(row, `Monsters in all ${foeCount(s)} (at most ${simulatorLimits.foes})`, c.theme().muted, 11);
    });
    return rows;
  }
  private childRows(c: Context, deck: SimulatorDeck, bh: number): Row[] {
    const s = deck.setup,
      set = (change: Partial<CombatSetup>) => deck.change({ ...s, ...change }),
      place = s.setting === 'place';
    const rows: Row[] = [
      this.count(c, 'children', 'Tree children', s.children, childSteps, (children) => set({ children }), bh),
      this.choice(c, 'odin', 'Odin', ['Fights', 'Stays apart'], s.odin ? 0 : 1, (i) => set({ odin: i === 0 })),
      // Without Odin there is nobody to follow: the band holds its line. At a hostile place it goes for the structure.
      this.choice(c, 'band', 'The band', ['Follows Odin', 'Posted'], s.posted || !s.odin ? 1 : 0, (i) => set({ posted: i === 1 }), s.odin && !place),
      this.heading(c, 'Gear dealt out'),
      this.choice(c, 'make', 'Make', makeNames, this.make, (i) => { this.make = i; }),
    ];
    for (const kind of gearClasses) {
      const id = gearItems[kind][this.make],
        item = itemSpec(id);
      rows.push(this.count(c, `gear/${kind}`, item?.name ?? gearClassName[kind], s.gear[id] ?? 0, countSteps.filter((n) => n <= simulatorLimits.children),
        (n) => set({ gear: { ...s.gear, [id]: n } }), bh));
    }
    const others = Object.entries(s.gear).filter(([id, n]) => n > 0 && !gearClasses.some((k) => gearItems[k].includes(id)));
    if (others.length)
      rows.push((row) => {
        const text = 'Also: ' + others.map(([id, n]) => `${n} ${itemSpec(id)?.name ?? id}`).join(', ');
        c.text(row, c.elideText(text, row.w, 11), c.theme().muted, 11);
      });
    rows.push((row) => {
      button(c, 'simulator/gear/clear', new Rect(row.x, row.y, row.w, row.h), 'Deal no gear', () => set({ gear: {} }), ButtonStyle.Quiet, Object.keys(s.gear).length > 0, Icon.None, false, { fontSize: 12 });
    });
    return rows;
  }

  private sheet(c: Context, width: number, height: number, deck: SimulatorDeck): void {
    const t = c.theme(),
      touch = deck.touch,
      status = deck.status!,
      record = status.record,
      bh = touch ? touchTarget : 30,
      w = this.sheetWidth(width, touch),
      top = this.barHeight(width, touch) + 16,
      gear = record.gearRows().filter((row) => deck.setup.odin || row.key !== 'odin'),
      foes = record.foeRowsList(),
      line = touch ? 22 : 19,
      want = 30 + 44 + 26 + line * (gear.length + 1) + 14 + line * (foes.length + 1) + 18 + bh + 14,
      h = Math.min(height - top - 8, want),
      r = new Rect(!touch && width >= 960 ? width - w - 8 : (width - w) / 2, !touch && width >= 960 ? top : Math.max(top, (height - h) / 2), w, h),
      left = r.x + 14,
      inner = r.w - 28;
    c.control('simulator/results-sheet', r, undefined, true, false);
    board(c, r, { header: 30 });
    const title = record.outcome === Outcome.Won ? 'The tree children win' : record.outcome === Outcome.Lost ? "Ymir's thought wins"
      : record.outcome === Outcome.Still ? 'The fight has stalled' : 'The fight goes on';
    c.text(new Rect(left, r.y + 4, inner * 0.6, 24), title, record.outcome === Outcome.Lost ? t.danger : t.accent, 15, true);
    c.text(new Rect(left + inner * 0.5, r.y + 4, inner * 0.5, 24), `${clock(status.seconds)} · Seed ${deck.setup.seed}`, t.text, 12, false, Align.End);
    const sides = record.sides();
    c.text(new Rect(left, r.y + 34, inner, 18), c.elideText(record.reason || 'Still fighting.', inner, 12), t.text, 12);
    c.text(new Rect(left, r.y + 52, inner, 18),
      c.elideText(`Tree children lost ${sides.childrenFielded - sides.children} of ${sides.childrenFielded} · Monsters lost ${sides.foesFielded - sides.foes} of ${sides.foesFielded}`, inner, 12), t.muted, 12);
    let y = r.y + 76;
    const bottom = r.y + r.h - 14 - bh;
    const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]) => {
      const first = inner * (touch && width < 500 ? 0.34 : 0.36),
        rest = (inner - first) / (head.length - 1),
        size = touch && width < 500 ? 10 : 11;
      well(c, new Rect(left - 4, y - 2, inner + 8, line), undefined, { cut: 2 });
      head.forEach((h, i) =>
        c.text(new Rect(i ? left + first + (i - 1) * rest : left + 2, y, i ? rest - 4 : first, line - 2), c.elideText(h, i ? rest - 4 : first, size, true),
          t.muted, size, true, i ? Align.End : Align.Start));
      y += line;
      for (const cells of rows) {
        if (y + line > bottom) {
          c.text(new Rect(left, y, inner, line), 'More rows than room', t.muted, size);
          y += line;
          break;
        }
        cells.forEach((cell, i) =>
          c.text(new Rect(i ? left + first + (i - 1) * rest : left + 2, y, i ? rest - 4 : first, line - 2),
            i ? String(cell) : c.elideText(String(cell), first - 4, size), t.text, size, false, i ? Align.End : Align.Start));
        y += line;
      }
      y += 10;
    };
    table(['Gear', 'Units', 'Lost', 'Blows', 'Damage', 'Kills'],
      gear.map((g) => [g.name, g.units + g.lost || '–', g.lost, g.blows, Math.round(g.damage), g.kills]));
    table(['Monsters', 'Fielded', 'Lost', 'Blows', 'Turned'], foes.map((f) => [f.name, f.count, f.lost, f.blows, f.turned]));
    const third = (inner - 12) / 3;
    button(c, 'simulator/again', new Rect(left, bottom, third, bh), 'Again', () => deck.change({ ...deck.setup }), ButtonStyle.Primary, true, Icon.None, false, { fontSize: 12 });
    button(c, 'simulator/again-seed', new Rect(left + third + 6, bottom, third, bh), 'New seed',
      () => deck.change({ ...deck.setup, seed: nextSeed(deck.setup.seed) }), ButtonStyle.Default, true, Icon.None, false, { fontSize: 12 });
    button(c, 'simulator/results/close', new Rect(left + 2 * (third + 6), bottom, third, bh), 'Close', () => { this.results = false; }, ButtonStyle.Default, true, Icon.None, false, { fontSize: 12 });
  }
}
