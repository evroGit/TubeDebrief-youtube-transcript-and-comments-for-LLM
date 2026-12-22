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
