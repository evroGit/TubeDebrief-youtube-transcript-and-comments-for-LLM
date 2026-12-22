const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./load.js');

const run = loadScripts(['core/filter.js']);
const countWords = run('countWords');
const filterComments = run('filterComments');

const SETTINGS = { minChars: 150, minWords: 20, maxComments: 40, maxTotalChars: 60000 };

test('a long comment in a language without spaces passes minWords', () => {
  const text = 'この動画はとても勉強になりました。私も同じ問題で長い間悩んでいましたが、'.repeat(8);
  assert.ok(countWords(text) >= 20);
  assert.equal(filterComments([{ text, likes: '1' }], SETTINGS).length, 1);
});

test('word counts for spaced languages match a plain whitespace split', () => {
  for (const text of [
    "I don't think this is right, but it's a great video anyway.",
    'Очень интересное видео, спасибо автору за подробный разбор темы!',
    'Das ist wirklich ein sehr gutes Video, vielen Dank für die Erklärung.',
  ]) {
    assert.equal(countWords(text), text.split(/\s+/).length, text);
  }
});

test('punctuation and emoji are not words', () => {
  assert.equal(countWords('great — video !!! 🔥 🔥'), 2);
});

test('filterComments still sorts by length, dedupes and applies both limits', () => {
  const settings = { minChars: 1, minWords: 1, maxComments: 2, maxTotalChars: 12 };
  const raw = ['aaaa', 'bbbbbbbbbbbbbbbb', 'cccccccc', 'aaaa', 'ddd'].map((text) => ({ text, likes: '0' }));
  assert.equal(filterComments(raw, settings).map((c) => c.text).join(), 'cccccccc,aaaa');
});

const parseLikes = run('parseLikes');

test('like counts are parsed in the formats YouTube uses', () => {
  const cases = {
    '0': 0, '7': 7, '1234': 1234,
    '1.2K': 1200, '1,2 тыс.': 1200, '1,2\u00a0тыс.': 1200, '1,2\u202fтыс.': 1200, '15 тыс.': 15000,
    '1.234': 1234, '1,234': 1234, '1\u00a0234': 1234, '1\u202f234': 1234, '1.234.567': 1234567, '1,23,456': 123456,
    '3 Mio.': 3000000, '3\u00a0Mio.': 3000000, '1,2\u00a0Mio.': 1200000, '2.5M': 2500000, '1,1 млн': 1100000,
    '1,2 k': 1200, '1,2 mil': 1200, '1,2 tys.': 1200, '1.2万': 12000, ' 45 ': 45, '\u200e45': 45,
  };
  for (const [text, expected] of Object.entries(cases)) assert.equal(parseLikes(text), expected, text);
});

test('unrecognized like counts are unknown, not an error', () => {
  for (const value of ['', 'Like', '1.2', '1.2 zillion', '1.2.3K', '1,2B', '-5', 'K', '1.234,5', '5 constructor', null, undefined, {}]) {
    assert.equal(parseLikes(value), null, String(value));
  }
});

const RANKED = { minChars: 1, minWords: 1, maxComments: 40, maxTotalChars: 60000 };
const sized = (name, length, likes) => ({ text: `${name} ${'word '.repeat(length)}`.slice(0, length), likes });
const order = (comments, commentRanking, settings = RANKED) =>
  filterComments(comments, { ...settings, commentRanking }).map((c) => c.text.split(' ')[0]).join();

test('each ranking orders comments its own way', () => {
  const comments = [
    sized('long', 1500, '0'),
    sized('liked', 60, '5K'),
    sized('both', 700, '800'),
    sized('neither', 60, '0'),
  ];
  assert.equal(order(comments, 'length'), 'long,both,liked,neither');
  assert.equal(order(comments, 'likes'), 'liked,both,long,neither');
  assert.equal(order(comments, 'balanced'), 'both,liked,long,neither');
});

test('in balanced neither likes nor length wins on its own', () => {
  assert.equal(order([sized('long', 2000, '0'), sized('liked', 40, '5 тыс.')], 'balanced'), 'liked,long');
  assert.equal(order([sized('long', 2000, '20'), sized('liked', 40, '60')], 'balanced'), 'long,liked');
});

test('unknown likes rank below known ones and reach the prompt as they were', () => {
  const comments = [sized('unknown', 300, '??'), sized('known', 200, '0')];
  assert.equal(order(comments, 'likes'), 'known,unknown');
  assert.equal(order(comments, 'balanced'), 'unknown,known');
  const kept = filterComments([sized('a', 200, '1,2\u00a0тыс.')], { ...RANKED, commentRanking: 'likes' });
  assert.equal(kept[0].likes, '1,2\u00a0тыс.');
});

test('popular short comments pass the thresholds, except when ranking by length', () => {
  const comments = [
    { text: 'The calibration drift explains it', likes: '5K' },
    { text: 'A different short comment nobody liked', likes: '3' },
    { text: 'Another short comment, likes unknown', likes: 'n/a' },
    { text: 'First!', likes: '9K' },
    { text: '🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥', likes: '9K' },
    { text: 'https://example.com/a-long-enough-link', likes: '9K' },
    { text: 'the calibration drift explains it', likes: '4K' },
    { text: '   ', likes: '9K' },
  ];
  assert.equal(order(comments, 'balanced', SETTINGS), 'The');
  assert.equal(order(comments, 'likes', SETTINGS), 'The');
  assert.equal(order(comments, 'length', SETTINGS), '');
});
