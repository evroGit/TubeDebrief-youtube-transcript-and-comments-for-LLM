const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./load.js');

const run = loadScripts(['core/i18n.js', 'core/promptBuilder.js']);
const formatTranscript = run('formatTranscript');
const fillPromptTemplate = run('fillPromptTemplate');
const t = run('t');

const words = (count, word = 'word') => Array(count).fill(word).join(' ');

function format(segments, limit, interval = 0) {
  const text = formatTranscript(
    segments,
    { maxTranscriptChars: limit, transcriptTimestampInterval: interval },
    'en'
  );
  const marker = t('en', 'transcriptTruncated', limit);
  const truncated = text.endsWith(marker);
  return { text, truncated, body: truncated ? text.slice(0, -marker.length).trimEnd() : text };
}

test('a long chapter after a short one fills the rest of the limit', () => {
  const { body, truncated } = format(
    [
      { text: words(20), seconds: 0, chapter: 'Intro' },
      { text: words(40000), seconds: 60, chapter: 'Main' },
    ],
    100000
  );
  assert.ok(truncated);
  assert.ok(body.length > 99900 && body.length <= 100000, `got ${body.length}`);
  assert.match(body, /\n## Main\nword/);
  assert.match(body, / word$/);
});

test('the cut never exceeds the limit or splits a word', () => {
  const segments = [
    { text: 'alpha bravo charlie', seconds: 0, chapter: 'One' },
    { text: 'delta echo foxtrot golf', seconds: 40, chapter: 'Two' },
  ];
  const known = new Set(['##', 'One', 'Two', '[0:00]', '[0:40]', ...segments.flatMap((s) => s.text.split(' '))]);

  for (const interval of [0, 30]) {
    for (let limit = 1; limit < 80; limit += 1) {
      const { body } = format(segments, limit, interval);
      assert.ok(body.length <= limit, `limit ${limit}: ${body.length}`);
      for (const word of body.split(/\s+/).filter(Boolean)) {
        assert.ok(known.has(word), `limit ${limit}: split word "${word}"`);
      }
      // Neither a heading nor a timestamp may be left with no speech after it.
      assert.doesNotMatch(body, /(## \w+|\[\d+:\d+\])$/, `limit ${limit}`);
    }
  }
});

test('text without spaces is cut too instead of being dropped', () => {
  const { body } = format(
    [
      { text: '短い章', seconds: 0, chapter: '一' },
      { text: '日本語の字幕'.repeat(1000), seconds: 60, chapter: '二' },
    ],
    2000
  );
  assert.ok(body.length > 1900 && body.length <= 2000, `got ${body.length}`);
});

test('a transcript within the limit is left alone', () => {
  const { text, truncated } = format([{ text: 'hello there', seconds: 0, chapter: 'Intro' }], 1000);
  assert.equal(truncated, false);
  assert.equal(text, '## Intro\nhello there');
});

test('placeholders inside a title are not expanded', () => {
  const info = { title: 'About {{videoUrl}} and {{count}}', url: 'URL' };
  assert.equal(fillPromptTemplate('{{videoTitle}} {{videoUrl}}', [1], info), `${info.title} URL`);
});

test('$ sequences in values reach the prompt literally', () => {
  const title = "How I made $$$ — $& $` $' $1";
  const url = 'https://www.youtube.com/watch?v=a$$b$&';
  assert.equal(
    fillPromptTemplate('{{videoTitle}}|{{videoUrl}}|{{count}}|{{videoTitle}}', [1, 2], { title, url }),
    `${title}|${url}|2|${title}`
  );
});
