import { act, canAct, endTurn, getIntent, MOVES, newBattle, PATTERN_COUNT, RELICS, RULES } from './battle.js';

const $ = id => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const time = () => performance.now();
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const randomPattern = () => Math.floor(Math.random() * PATTERN_COUNT);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function load(key) {
  try {
    return JSON.parse(localStorage.getItem(`30dd.day1.${key}`));
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(`30dd.day1.${key}`, JSON.stringify(value));
  } catch {
    // Private browsing and blocked storage still allow a full playthrough.
  }
}

const savedRecord = load('record');
let record = Number.isInteger(savedRecord?.turn) && Number.isInteger(savedRecord?.hp) ? savedRecord : null;
let sound = load('sound') === true;
let audio;
let state;
let startedAt;
let busy = false;

const actionButtons = new Map(MOVES.map((move, index) => {
  const key = index + 1;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'action';
  button.dataset.move = move.id;
  button.setAttribute('aria-keyshortcuts', String(key));
  button.innerHTML = `${icon(move.icon)}<span class="cost">${move.cost} AP</span>
    <strong>${move.name} <kbd aria-hidden="true">${key}</kbd></strong><small>${move.detail}</small>`;
  button.addEventListener('click', () => runAction(move));
  $('actions').append(button);
  return [move.id, button];
}));

for (const [id, relic] of Object.entries(RELICS)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet-button relic-option';
  button.dataset.relic = id;
  button.innerHTML = `<span class="relic-icon">${icon(relic.icon)}</span><span><strong>${relic.name}</strong><small>${relic.effect}</small></span>`;
  button.addEventListener('click', () => {
    const { pattern } = state;
    save('relic', id);
    reset(pattern, id);
    $('relic-dialog').close();
  });
  $('relic-options').append(button);
}

for (let index = 0; index < 17; index++) {
  const ember = document.createElement('i');
  ember.style.setProperty('--left', `${5 + (index * 23 % 89)}%`);
  ember.style.setProperty('--start', `${12 + index * 11 % 43}%`);
  ember.style.setProperty('--size', `${index % 4 ? 2 : 3}px`);
  ember.style.setProperty('--drift', `${index * 7 % 33 - 16}px`);
  ember.style.setProperty('--duration', `${3.8 + index * .21}s`);
  ember.style.setProperty('--delay', `${-index * .47}s`);
  $('embers').append(ember);
}

function setHP(side, hp, max) {
  $(`${side}-hp`).textContent = `${hp} / ${max}`;
  $(`${side}-bar`).style.width = `${hp / max * 100}%`;
  $(`${side}-meter`).setAttribute('aria-valuenow', hp);
}

function setShield(block) {
  $('player-status').textContent = `盾 ${block}`;
  $('player-status').classList.toggle('active', block > 0);
}

function setResource(id, value, max) {
  const pips = Array.from({ length: max }, (_, position) => {
    const pip = document.createElement('i');
    pip.classList.toggle('on', position < value);
    return pip;
  });
  $(`${id}-pips`).replaceChildren(...pips);
  $(`${id}-value`).textContent = `${value} / ${max}`;
}

function renderIntent() {
  const intent = getIntent(state);
  $('intent-panel').dataset.tone = intent.tone;
  $('intent-icon').setAttribute('href', `#i-${intent.icon}`);
  $('intent-name').textContent = intent.name;
  $('intent-hint').textContent = intent.hint;
  const tags = [];

  if (intent.interrupted) {
    tags.push(['cancel', '攻撃を中断']);
  } else {
    tags.push(['damage', intent.hits.length > 1 ? `攻撃 ${intent.hits[0]} × ${intent.hits.length}` : `攻撃 ${intent.hits[0]}`]);
  }
  if (intent.armor) tags.push(['armor', `装甲 ${intent.armor}`]);
  if (intent.id === 'plate' && state.broken) tags.push(['armor', '装甲を解除']);
  if (intent.enrage) tags.push(['rage', `暴走 ＋${intent.enrage}／撃`]);
  $('intent-tags').replaceChildren(...tags.map(([type, text]) => {
    const tag = document.createElement('span');
    tag.dataset.type = type;
    tag.textContent = text;
    return tag;
  }));
}

function renderControls() {
  for (const move of MOVES) {
    actionButtons.get(move.id).setAttribute('aria-disabled', busy || !canAct(state, move));
  }
  $('end-turn').setAttribute('aria-disabled', busy || Boolean(state.result));
  $('turn-note').textContent = state.prepared
    ? '次のターンは4 AP。'
    : 'APは次のターンに持ち越せません。';
  $('arena-caption').textContent = state.result ? '戦闘終了' : 'あなたのターン';
}

function render() {
  setHP('player', state.hp, RULES.playerHP);
  setHP('enemy', state.enemyHP, RULES.enemyHP);
  setShield(state.block);
  setResource('ap', state.ap, state.maxAP);
  setResource('heat', state.heat, RULES.maxHeat);
  $('turn').textContent = String(state.turn).padStart(2, '0');
  $('enemy-status').textContent = state.phase === 2 ? '第二形態' : '第一形態';
  $('enemy-status').classList.toggle('active', state.phase === 2);
  $('arena').dataset.phase = state.phase;
  $('guardian').classList.toggle('is-phased', state.phase === 2);
  $('guardian').classList.toggle('is-fallen', state.result === 'win');
  $('hero').classList.toggle('is-fallen', state.result === 'lose');
  $('record').textContent = record ? `${record.turn}ターン · HP ${record.hp}` : '未踏破';
  const relic = RELICS[state.relic];
  $('relic-icon').setAttribute('href', `#i-${relic.icon}`);
  $('relic-name').textContent = relic.name;
  $('relic-effect').textContent = relic.short;
  renderIntent();
  renderControls();
}

function addLog(turn, message) {
  const item = document.createElement('li');
  const marker = document.createElement('span');
  marker.className = 'log-turn';
  marker.textContent = `T${String(turn).padStart(2, '0')}`;
  item.append(marker, message);
  const log = $('battle-log');
  log.prepend(item);
  if (log.children.length > 16) log.lastElementChild.remove();
  log.scrollTop = 0;
}

function reset(pattern, relic) {
  state = newBattle(pattern, relic);
  startedAt = null;
  $('effects').replaceChildren();
  $('battle-log').replaceChildren();
  addLog(1, '祭殿の奥で、石の守護者が目を覚ました。');
  $('announcement').textContent = '戦闘開始。1ターン目、3 AP。';
  render();
}

const SOUNDS = {
  strike: [[570, 150, .15, 'triangle']],
  heavy: [[330, 80, .24, 'sawtooth']],
  guard: [[510, 330, .14, 'sine'], [760, 540, .18, 'triangle', .04]],
  break: [[290, 130, .13, 'square'], [180, 70, .12, 'triangle', .06]],
  focus: [[440, 640, .19, 'sine'], [660, 880, .20, 'sine', .08]],
  hit: [[132, 43, .20, 'triangle']],
  phase: [[78, 47, .28, 'sawtooth']],
  win: [[329.6, 329.6, .22, 'sine'], [392, 392, .24, 'sine', .14], [523.3, 523.3, .36, 'triangle', .28]],
  lose: [[261.6, 220, .22, 'sine'], [164.8, 130.8, .32, 'sine', .17]],
};

function unlockAudio() {
  if (!sound) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!audio && AudioContext) audio = new AudioContext();
    if (audio?.state === 'suspended') audio.resume().catch(() => {});
  } catch {
    // The game can run in browsers without Web Audio.
  }
}

function playSound(name) {
  if (!sound || !audio || audio.state !== 'running') return;
  for (const [from, to, duration, wave, offset = 0] of SOUNDS[name]) {
    const start = audio.currentTime + offset;
    const voice = audio.createOscillator();
    const gain = audio.createGain();
    voice.type = wave;
    voice.frequency.setValueAtTime(from, start);
    voice.frequency.exponentialRampToValueAtTime(to, start + duration);
    gain.gain.setValueAtTime(.001, start);
    gain.gain.exponentialRampToValueAtTime(.075, start + .018);
    gain.gain.exponentialRampToValueAtTime(.001, start + duration);
    voice.connect(gain).connect(audio.destination);
    voice.start(start);
    voice.stop(start + duration);
  }
}

function renderAudio() {
  $('sound').setAttribute('aria-pressed', String(sound));
  $('sound').querySelector('use').setAttribute('href', sound ? '#i-audio' : '#i-mute');
  $('sound-label').textContent = sound ? '効果音 ON' : '効果音 OFF';
}
$('sound').addEventListener('click', () => {
  sound = !sound;
  save('sound', sound);
  renderAudio();
  unlockAudio();
  if (sound && audio) audio.resume().then(() => playSound('focus')).catch(() => {});
});

function addEffect(className, side, tone, text = '') {
  const effect = document.createElement('div');
  effect.className = className;
  effect.dataset.side = side;
  effect.dataset.tone = tone;
  effect.textContent = text;
  $('effects').append(effect);
  setTimeout(() => effect.remove(), className === 'float' ? 690 : 565);
}

function animateActor(id, kind, heavy = false) {
  if (reducedMotion.matches) return;
  const actor = $(id);
  const lunge = getComputedStyle(actor).getPropertyValue('--lunge');
  const frames = kind === 'attack'
    ? [{ transform: 'none' }, { transform: `translateX(${lunge}) rotate(${id === 'hero' ? 5 : -4}deg)`, offset: .43 }, { transform: 'none' }]
    : [{ filter: 'brightness(1)' }, { filter: `brightness(${heavy ? 2.4 : 1.8})`, transform: 'translateX(4px)', offset: .23 }, { filter: 'brightness(1)' }];
  actor.querySelector('.sprite').animate(frames, { duration: heavy ? 295 : 205, easing: 'ease-out' });
}

async function animateEvent(event) {
  const { kind, value } = event;
  const blocked = kind === 'hit' && typeof value !== 'number';

  if (['strike', 'heavy', 'break', 'counter'].includes(kind)) {
    animateActor('hero', 'attack', kind === 'heavy');
    if (!reducedMotion.matches) await wait(83);
    animateActor('guardian', 'impact', kind === 'heavy');
    addEffect('impact', 'enemy', 'gold');
    addEffect('float', 'enemy', 'gold', value);
    if (kind === 'heavy') addEffect('wash', 'field', 'gold');
    setHP('enemy', state.enemyHP, RULES.enemyHP);
    playSound(kind === 'counter' ? 'strike' : kind);
  } else if (kind === 'hit') {
    animateActor('guardian', 'attack');
    if (!reducedMotion.matches) await wait(105);
    if (!blocked) animateActor('hero', 'impact', true);
    addEffect('impact', 'player', blocked ? 'blue' : 'red');
    addEffect('float', 'player', blocked ? 'blue' : 'red', value);
    setHP('player', event.hp, RULES.playerHP);
    setShield(event.block);
    playSound(blocked ? 'guard' : 'hit');
  } else if (kind === 'guard' || kind === 'focus') {
    addEffect('float', 'player', kind === 'guard' ? 'blue' : 'gold', value);
    if (kind === 'guard') addEffect('impact', 'player', 'blue');
    playSound(kind);
  } else if (kind === 'phase' || kind === 'interrupt') {
    addEffect('float', kind === 'phase' ? 'field' : 'enemy', 'gold', value);
    if (kind === 'phase') addEffect('wash', 'field', 'gold');
    playSound(kind === 'phase' ? 'phase' : 'break');
  }

  const longEffect = kind === 'hit' || kind === 'phase';
  await wait(reducedMotion.matches ? (longEffect ? 210 : 125) : (longEffect ? 290 : 160));
}

function showResult() {
  const won = state.result === 'win';
  const best = won && (!record || state.turn < record.turn || (state.turn === record.turn && state.hp > record.hp));
  if (best) {
    record = { turn: state.turn, hp: state.hp };
    save('record', record);
  }
  const seconds = Math.round((time() - startedAt) / 1000);
  $('result-icon').setAttribute('href', won ? '#i-trophy' : '#i-break');
  $('result-kicker').textContent = won ? 'DAY 01 CLEAR' : 'FALLEN';
  $('result-title').textContent = won ? '灰を越えて' : '灰に沈む';
  $('result-description').textContent = won
    ? '守護者の核が砕け、封じられた門が開いた。'
    : '巡礼者は倒れた。次の挑戦では、敵の予告を頼りに立ち回ろう。';
  $('result-turn').textContent = state.turn;
  $('result-hp').textContent = `${state.hp} / ${RULES.playerHP}`;
  $('result-time').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  $('result-record').textContent = best ? '最速踏破を更新' : '';
  playSound(won ? 'win' : 'lose');
  $('result').showModal();
}

async function runTurn(resolve, enemyTurn = false) {
  if (busy || state.result) return;
  startedAt ??= time();
  unlockAudio();
  const turn = state.turn;
  const events = resolve();
  if (!events.length) return;

  busy = true;
  renderControls();
  if (enemyTurn) $('arena-caption').textContent = '守護者のターン';

  for (const event of events) {
    addLog(event.kind === 'phase' || event.kind === 'rage' ? state.turn : turn, event.text);
    await animateEvent(event);
  }

  busy = false;
  const messages = events.map(event => event.text).join(' ');
  $('announcement').textContent = enemyTurn && !state.result
    ? `${messages} ${state.turn}ターン目、${state.ap} AP。`
    : messages;
  if (state.result) showResult();
  render();
}

function runAction(move) {
  if (canAct(state, move)) return runTurn(() => act(state, move.id));
}

function runEnemy() {
  return runTurn(() => endTurn(state), true);
}

function openRelics() {
  if (busy) return;
  if ($('result').open) $('result').close();
  $('relic-note').textContent = startedAt === null
    ? 'この戦いに持ち込む護符は1つです。'
    : '護符を替えると、同じ相手に1ターン目から挑みます。';
  for (const button of $('relic-options').children) {
    button.disabled = button.dataset.relic === state.relic;
  }
  $('relic-dialog').showModal();
}

$('open-guide').addEventListener('click', () => {
  if (!busy) $('guide').showModal();
});
$('restart').addEventListener('click', () => {
  reset(state.pattern, state.relic);
  $('guide').close();
});
$('open-relic').addEventListener('click', openRelics);
$('result-relic').addEventListener('click', openRelics);
$('relic-dialog').addEventListener('close', () => {
  if (state.result && !$('result').open) $('result').showModal();
});
$('end-turn').setAttribute('aria-keyshortcuts', 'E');
$('end-turn').addEventListener('click', runEnemy);
$('result').addEventListener('cancel', event => event.preventDefault());
$('retry').addEventListener('click', () => {
  reset(state.pattern, state.relic);
  $('result').close();
});
$('new-pattern').addEventListener('click', () => {
  const pattern = (state.pattern + 1 + Math.floor(Math.random() * (PATTERN_COUNT - 1))) % PATTERN_COUNT;
  reset(pattern, state.relic);
  $('result').close();
});

document.addEventListener('keydown', event => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]')) return;
  if (event.key.toLowerCase() === 'e') {
    event.preventDefault();
    runEnemy();
  }
  const move = /^[1-5]$/.test(event.key) ? MOVES[Number(event.key) - 1] : null;
  if (move) {
    event.preventDefault();
    runAction(move);
  }
});

renderAudio();
const savedRelic = load('relic');
reset(randomPattern(), Object.hasOwn(RELICS, savedRelic) ? savedRelic : 'ember');
