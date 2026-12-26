import { expect, it } from 'vitest';
import { startAsk } from '../../src/core/start-ask';

it('a page without a button says what begins it', () => {
  for (const [text, click, key] of [
    ['Click anywhere to start', true, null], ['CLICK TO PLAY', true, null], ['Tap the screen to continue', true, null], ['Click or press SPACE to start', false, 'Space'],
    ['Press [ENTER] to begin', false, 'Enter'], ['Press Space bar to start', false, 'Space'], ['PRESS ANY KEY', false, 'Enter'], ['Click to start or press SPACE to start', true, 'Space'], ['Press any key or click to start', true, 'Enter'],
    ['Нажмите пробел, чтобы начать', false, 'Space'], ['Нажмите любую клавишу', false, 'Enter'], ['Кликните, чтобы начать', true, null], ['Press\nENTER\nto play', false, 'Enter'],
    ['NEON DRIFT\nClick anywhere to\nstart the game\nv1.2', true, null], ['Press any button to continue', false, 'Enter'],
  ] as const) expect(startAsk(text), text).toEqual({ click, key });
});

it('help for the game that goes on is no such thing', () => {
  for (const text of ['Press SPACE to jump', 'Press ENTER to enter the car', 'Click to shoot', 'Press E to start the engine', 'Space — jump', 'Нажмите E, чтобы открыть дверь', 'Tap to boost', 'Click a card to see it', 'Press space to playback', 'START', '',
    'Press SPACE to start the engine', 'Press ENTER to start wave 3', 'Click to play music', 'Press any key to skip', 'Hold any key to brake', 'Tap to enter the shop', 'Click to continue building']) expect(startAsk(text), text).toBeNull();
});
