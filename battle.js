export const RULES = {
  playerHP: 30,
  enemyHP: 72,
  baseAP: 3,
  maxHeat: 3,
  phaseThreshold: 36,
  enrageTurn: 9,
};

export const MOVES = [
  { id: 'strike', name: '斬撃', cost: 1, detail: '4 ダメージ・火種＋1', icon: 'sword' },
  { id: 'heavy', name: '強撃', cost: 2, detail: '9 ダメージ・火種で強化', icon: 'axe' },
  { id: 'guard', name: '防御', cost: 1, detail: '盾＋7・全防御で火種＋1', icon: 'shield' },
  { id: 'break', name: '崩し', cost: 1, detail: '2 貫通・装甲解除／妨害', icon: 'break' },
  { id: 'focus', name: '構え', cost: 1, detail: '火種＋1・次ターン AP＋1', icon: 'flame' },
];

export const RELICS = {
  ember: { name: '熾火の護符', icon: 'flame', effect: '強撃が火種1つにつき＋3ダメージ', short: '火種1つにつき強撃＋3', heatDamage: 3, counter: 0 },
  iron: { name: '灰鉄の護符', icon: 'shield', effect: '敵の攻撃をすべて防ぐと5ダメージで反撃', short: '全防御で5ダメージ反撃', heatDamage: 2, counter: 5 },
};

const INTENTS = {
  rush: {
    name: 'Double Strike', icon: 'sword', tone: 'red',
    hint: 'Two quick strikes. Block both to build an Ember.',
    hits: [[6, 6], [7, 7]],
  },
  plate: {
    name: 'Iron Stance', icon: 'shield', tone: 'stone',
    hint: 'Armor blunts every hit. Break it before attacking.',
    hits: [[6], [7]], armor: [3, 4],
  },
  charge: {
    name: 'Crushing Blow', icon: 'axe', tone: 'red',
    hint: 'A heavy blow is coming. Interrupt the charge.',
    hits: [[16], [19]],
  },
  core: {
    name: 'Exposed Core', icon: 'flame', tone: 'gold',
    hint: 'The core is exposed. Heavy attacks deal +5 damage.',
    hits: [[10], [10]],
  },
};

export const PATTERN_COUNT = 4;
const FIRST_PHASE = [
  ['rush', 'plate', 'charge'],
  ['rush', 'charge', 'plate'],
];
const SECOND_PHASE = [
  ['core', 'rush', 'charge', 'plate'],
  ['core', 'plate', 'charge', 'rush'],
];

export function newBattle(pattern = 0, relic = 'ember') {
  return {
    pattern,
    relic,
    hp: RULES.playerHP,
    enemyHP: RULES.enemyHP,
    ap: RULES.baseAP,
    maxAP: RULES.baseAP,
    turn: 1,
    phase: 1,
    intentIndex: 0,
    block: 0,
    heat: 0,
    prepared: false,
    broken: false,
    result: null,
  };
}

export function getIntent(state) {
  const phaseIndex = state.phase - 1;
  const sequence = state.phase === 1
    ? FIRST_PHASE[state.pattern % FIRST_PHASE.length]
    : SECOND_PHASE[Math.floor(state.pattern / FIRST_PHASE.length)];
  const id = sequence[state.intentIndex % sequence.length];
  const intent = INTENTS[id];
  const enrage = Math.max(0, state.turn - RULES.enrageTurn + 1) * 2;
  return {
    ...intent,
    id,
    enrage,
    armor: state.broken ? 0 : (intent.armor?.[phaseIndex] ?? 0),
    interrupted: id === 'charge' && state.broken,
    hits: intent.hits[phaseIndex].map(hit => hit + enrage),
  };
}

export function canAct(state, move) {
  return Boolean(move && !state.result && state.ap >= move.cost
    && !(move.id === 'focus' && state.prepared)
    && !(move.id === 'break' && state.broken));
}

function gainHeat(state) {
  const previous = state.heat;
  state.heat = Math.min(state.heat + 1, RULES.maxHeat);
  return state.heat - previous;
}

function damageEnemy(state, amount) {
  const dealt = Math.min(amount, state.enemyHP);
  state.enemyHP -= dealt;
  if (state.enemyHP === 0) state.result = 'win';
  return dealt;
}

export function act(state, id) {
  const move = MOVES.find(candidate => candidate.id === id);
  if (!canAct(state, move)) return [];

  state.ap -= move.cost;
  const intent = getIntent(state);

  switch (id) {
    case 'guard':
      state.block += 7;
      return [{ kind: id, value: '+7', text: '防御で盾が7増えた。' }];
    case 'focus': {
      state.prepared = true;
      const heat = gainHeat(state);
      return [{ kind: id, value: 'AP +1', text: `構えた。次のターンは4 AP。${heat ? ' 火種＋1。' : ''}` }];
    }
    case 'break': {
      state.broken = true;
      const damage = damageEnemy(state, 2);
      const extra = {
        plate: ' 装甲を砕いた。',
        charge: ' 溜めを中断した。',
      }[intent.id] ?? '';
      return [{ kind: id, value: damage, text: `崩しで${damage}ダメージ。${extra}` }];
    }
    case 'strike': {
      const damage = damageEnemy(state, Math.max(0, 4 - intent.armor));
      const heat = gainHeat(state);
      return [{ kind: id, value: damage, text: `斬撃で${damage}ダメージ。${heat ? ' 火種＋1。' : ''}` }];
    }
    case 'heavy': {
      const heat = state.heat;
      state.heat = 0;
      const coreBonus = intent.id === 'core' ? 5 : 0;
      const damage = damageEnemy(state, 9 + heat * RELICS[state.relic].heatDamage + coreBonus - intent.armor);
      return [{ kind: id, value: damage, text: `強撃で${damage}ダメージ。${heat ? ` 火種${heat}を消費。` : ''}${coreBonus ? ' 核に命中。' : ''}` }];
    }
  }
}

export function endTurn(state) {
  if (state.result) return [];

  const intent = getIntent(state);
  const events = [];
  if (intent.interrupted) {
    events.push({ kind: 'interrupt', value: '中断', text: '溜めを崩したため、守護者は動けない。' });
  } else {
    for (const hit of intent.hits) {
      const absorbed = Math.min(state.block, hit);
      state.block -= absorbed;
      const lost = Math.min(state.hp, hit - absorbed);
      state.hp -= lost;
      events.push({
        kind: 'hit', value: lost || '防御', hp: state.hp, block: state.block,
        text: lost ? `守護者から${lost}ダメージ。${absorbed ? ` 盾で${absorbed}吸収。` : ''}` : `${hit}ダメージを防いだ。`,
      });
      if (state.hp === 0) {
        state.result = 'lose';
        return events;
      }
    }

    if (events.every(event => event.value === '防御')) {
      const heat = gainHeat(state);
      const counter = RELICS[state.relic].counter;
      if (counter) {
        const damage = damageEnemy(state, counter);
        events.push({ kind: 'counter', value: damage, text: `全防御から${damage}ダメージで反撃。${heat ? ' 火種＋1。' : ''}` });
      } else if (heat) {
        events.push({ kind: 'ember', text: 'すべての攻撃を防ぎ、火種を得た。' });
      }
    }
  }

  if (state.result) return events;

  state.turn++;
  state.maxAP = RULES.baseAP + Number(state.prepared);
  state.ap = state.maxAP;
  state.block = 0;
  state.prepared = false;
  state.broken = false;
  state.intentIndex++;

  if (state.phase === 1 && state.enemyHP <= RULES.phaseThreshold) {
    state.phase = 2;
    state.intentIndex = 0;
    events.push({ kind: 'phase', value: '第二形態', text: '外殻が崩れ、守護者の核が露出した。' });
  }
  if (state.turn === RULES.enrageTurn) {
    events.push({ kind: 'rage', text: '守護者が暴走した。毎ターン攻撃力が上がる。' });
  }

  return events;
}
