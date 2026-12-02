import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, canAct, endTurn, getIntent, MOVES, newBattle, PATTERN_COUNT, RULES } from '../battle.js';

function play(state, ...moves) {
  for (const move of moves) assert.ok(act(state, move).length, `${move} on turn ${state.turn}`);
}

test('order, armor, interruption and next-turn AP', () => {
  const state = newBattle();
  play(state, 'strike', 'guard', 'focus');
  assert.equal(state.heat, 2);
  assert.deepEqual(act(state, 'strike'), []);
  endTurn(state);
  assert.equal(state.hp, 25);
  assert.equal(state.ap, 4);
  assert.equal(getIntent(state).armor, 3);

  const unbroken = { ...state };
  act(unbroken, 'heavy');
  play(state, 'break', 'heavy');
  assert.equal(unbroken.enemyHP - state.enemyHP, 5);
  assert.equal(state.heat, 0);
  assert.equal(getIntent(state).armor, 0);
  endTurn(state);
  assert.equal(state.ap, 3);

  play(state, 'break');
  assert.equal(getIntent(state).interrupted, true);
  const hp = state.hp;
  endTurn(state);
  assert.equal(state.hp, hp);
});

function offenseCanWin(pattern, relic) {
  const stack = [newBattle(pattern, relic)];
  const seen = new Set();
  const attacks = MOVES.filter(move => ['strike', 'heavy'].includes(move.id));
  while (stack.length) {
    const state = stack.pop();
    if (state.result === 'win') return true;
    if (state.result === 'lose') continue;
    const snapshot = JSON.stringify(state);
    if (seen.has(snapshot)) continue;
    seen.add(snapshot);

    for (const move of attacks) {
      if (!canAct(state, move)) continue;
      const next = { ...state };
      act(next, move.id);
      stack.push(next);
    }
    const next = { ...state };
    endTurn(next);
    stack.push(next);
  }
  return false;
}

test('strike and heavy alone cannot clear any pattern with either relic', () => {
  for (let pattern = 0; pattern < PATTERN_COUNT; pattern++) {
    assert.equal(offenseCanWin(pattern, 'ember'), false);
    assert.equal(offenseCanWin(pattern, 'iron'), false);
  }
});

test('both relics support distinct winning strategies against all patterns', () => {
  for (let pattern = 0; pattern < PATTERN_COUNT; pattern++) {
    const ember = newBattle(pattern, 'ember');
    play(ember, 'strike', 'guard', 'focus');
    endTurn(ember);
    for (let turn = 2; turn <= 3; turn++) {
      play(ember, 'break', 'heavy', 'focus');
      endTurn(ember);
    }
    play(ember, 'strike', 'heavy', 'guard');
    endTurn(ember);
    assert.equal(getIntent(ember).id, 'core');
    play(ember, 'strike', 'heavy');
    assert.equal(ember.result, 'win');
    assert.equal(ember.turn, 5);
    assert.equal(ember.hp, 14);

    const iron = newBattle(pattern, 'iron');
    while (!iron.result && iron.turn <= 8) {
      const { id } = getIntent(iron);
      if (id === 'plate' || id === 'charge') {
        play(iron, 'break');
        if (!iron.result) play(iron, 'strike');
        if (!iron.result) play(iron, id === 'plate' ? 'guard' : 'strike');
      } else {
        play(iron, 'guard', 'guard', 'strike');
      }
      endTurn(iron);
    }
    assert.equal(iron.result, 'win');
    assert.equal(iron.hp, RULES.playerHP);
  }
});

test('enrage increments each hit and knockout stops remaining attacks', () => {
  const state = newBattle();
  state.turn = RULES.enrageTurn;
  state.hp = 8;
  assert.deepEqual(getIntent(state).hits, [8, 8]);
  const hits = endTurn(state);
  assert.equal(hits.length, 1);
  assert.equal(state.hp, 0);
  assert.equal(state.result, 'lose');
  assert.equal(state.turn, RULES.enrageTurn);
  assert.deepEqual(endTurn(state), []);
});
