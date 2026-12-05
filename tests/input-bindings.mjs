import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionForKey, assignBinding, axisActions, axisLabel, axisValue, BINDINGS_KEY, bindingsStatus,
  buttonLabel, controllerActions, defaultBindings, inputBindings, keyboardActions, keyLabel, physicalButton,
  resetBindings, saveBindings, setNumberedController,
} from '../src/ui/input-bindings.js';
import { armGamepadBinding, captureGamepadBinding } from '../src/ui/input-binding-capture.js';

test('each default action maps to its own keyboard key, controller button or standard axis', () => {
  for (const key of Object.keys(keyboardActions)) {
    assert.equal(actionForKey(key), key);
    assert.ok(keyLabel(key));
  }
  for (const slot of controllerActions.keys()) {
    assert.equal(physicalButton(slot), slot);
    assert.ok(buttonLabel(slot));
  }
  for (const slot of axisActions.keys()) {
    assert.equal(axisValue([1, 2, 3, 4], slot), slot + 1);
    assert.ok(axisLabel(slot));
  }
});

test('a draft swaps conflicts and saves without retaining stale physical keys', t => {
  const records = new Map();
  globalThis.localStorage = { getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) };
  t.after(() => { resetBindings(); delete globalThis.localStorage; });
  const draft = defaultBindings();
  assert.equal(assignBinding(draft, 'keyboard', 'KeyG', 'KeyJ'), 'KeyJ');
  assert.equal(assignBinding(draft, 'keyboard', 'KeyJ', 'KeyU'), null);
  assert.equal(assignBinding(draft, 'buttons', 4, 5), '5');
  assert.equal(assignBinding(draft, 'axes', 0, -3), '2');
  assert.equal(assignBinding(draft, 'keyboard', 'KeyP', 'MetaRight'), null);
  assert.equal(actionForKey('KeyJ'), 'KeyJ');
  assert.equal(saveBindings(draft), true);
  assert.equal(actionForKey('KeyJ'), 'KeyG');
  assert.equal(actionForKey('KeyU'), 'KeyJ');
  assert.equal(actionForKey('KeyG'), undefined);
  assert.equal(physicalButton(4), 5);
  assert.equal(physicalButton(5), 4);
  assert.equal(axisValue([.8, .6, .4, .2], 0), -.4);
  assert.equal(axisValue([.8, .6, .4, .2], 2), .8);
  assert.equal(JSON.parse(records.get(BINDINGS_KEY)).schemaVersion, 1);
  assert.deepEqual(inputBindings(), draft);
});

test('a capture ignores the button already held when the editor opens', () => {
  const pad = { axes: [0, 0, 0, 0], buttons: [{ pressed: true, value: 1 }, { pressed: false, value: 0 }] };
  const assignments = [];
  armGamepadBinding('buttons', result => assignments.push(result));
  captureGamepadBinding(pad);
  captureGamepadBinding(pad);
  assert.deepEqual(assignments, []);
  pad.buttons[0] = { pressed: false, value: 0 };
  captureGamepadBinding(pad);
  pad.buttons[1] = { pressed: true, value: 1 };
  captureGamepadBinding(pad);
  assert.deepEqual(assignments, [1]);
  assert.equal(captureGamepadBinding(pad), false);
});

test('the previous scoreboard binding migrates without taking Tab from another action', async t => {
  const keyboard = { ...defaultBindings().keyboard };
  delete keyboard.Tab;
  t.after(() => { delete globalThis.localStorage; });
  for (const [i, old, menu, expected] of [[0,'KeyB','Space','Tab'],[1,'KeyU','Space','KeyU'],[2,'KeyB','Tab','KeyB']]) {
    const saved = JSON.stringify({schemaVersion:1,keyboard:{...keyboard,KeyB:old,Space:menu}});
    globalThis.localStorage = {getItem:()=>saved};
    const bindings = await import('../src/ui/input-bindings.js?migrate='+i);
    assert.equal(bindings.inputBindings().keyboard.Tab,expected);
    assert.equal(bindings.actionForKey(expected),'Tab');
    assert.equal(bindings.actionForKey(menu),'Space');
  }
});

test('non-standard controllers capture extra physical controls and preserve a resting axis offset', t => {
  const pad = {
    index: 2, mapping: '', axes: [0, 0, 0, 0, -1],
    buttons: Array.from({ length: 34 }, () => ({ pressed: false, value: 0 })),
  };
  const draft = defaultBindings();
  armGamepadBinding('buttons', value => assignBinding(draft, 'buttons', 4, value));
  captureGamepadBinding(pad);
  pad.buttons[33] = { pressed: true, value: 1 };
  assert.equal(captureGamepadBinding(pad), true);
  armGamepadBinding('axes', (value, center) => {
    assignBinding(draft, 'axes', 0, value);
    draft.axisCenters[Math.abs(value)] = center;
  });
  captureGamepadBinding(pad);
  pad.axes[4] = .8;
  assert.equal(captureGamepadBinding(pad), true);
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  t.after(() => { resetBindings(); setNumberedController(false); delete globalThis.localStorage; });
  assert.equal(saveBindings(draft), true);
  setNumberedController(true);
  assert.equal(physicalButton(4), 33);
  assert.equal(buttonLabel(4), '按钮 34');
  assert.equal(buttonLabel(0), '按钮 1');
  assert.equal(axisLabel(0), '轴 5');
  assert.equal(axisValue([0, 0, 0, 0, -1], 0), 0);
  assert.equal(axisValue([0, 0, 0, 0, 1], 0), 1);
  assert.equal(axisValue([0, 0, 0, 0], 0), 0);
});

test('future key maps remain intact when an older open tab saves or resets', t => {
  const future = JSON.stringify({ schemaVersion: 2, versioned: 'keep' });
  let writes = 0;
  globalThis.localStorage = { getItem: () => future, setItem: () => { writes++; } };
  t.after(() => { delete globalThis.localStorage; });
  const draft = defaultBindings();
  assignBinding(draft, 'keyboard', 'KeyG', 'KeyU');
  assert.equal(saveBindings(draft), false);
  assert.equal(bindingsStatus(), 'future');
  assert.equal(actionForKey('KeyU'), 'KeyG');
  assert.equal(resetBindings(), false);
  assert.equal(writes, 0);
});
