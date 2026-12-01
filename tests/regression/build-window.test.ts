import { expect, it } from 'vitest';
import { closeBuildMenu, openBuildMenu, toggleBuildMenu } from '../../apps/web/src/native/build-window';
import { Tool } from '../../packages/engine/src/game-tools';

const app = () => ({
  globalCard: -1,
  selected: 4,
  inventoryOpen: true,
  tool: Tool.Road as Tool,
  selectTool(tool: Tool) {
    this.tool = tool;
  },
});

it('the build menu opens as the one window, putting down the tool and closing the others', () => {
  const a = app();
  openBuildMenu(a);
  expect([a.globalCard, a.selected, a.inventoryOpen, a.tool]).toEqual([0, -1, false, Tool.Select]);
});

it('the build menu opens on its categories every time, and on the page of a chosen set when one is given', () => {
  const a = app();
  openBuildMenu(a);
  a.globalCard = 3;
  toggleBuildMenu(a);
  expect(a.globalCard).toBe(-1);
  toggleBuildMenu(a);
  expect(a.globalCard).toBe(0);
  closeBuildMenu(a);
  // A set chosen at a level-up opens it on that set's page.
  openBuildMenu(a, 2);
  expect(a.globalCard).toBe(2);
});
