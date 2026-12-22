const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./load.js');

const SETTINGS = { minChars: 1, minWords: 1, maxComments: 1000, maxTotalChars: 10000, includeReplies: false };

// A comment feed that grows by one batch per scroll.
function setup(commentAt, perScroll = 5) {
  const state = { scrolls: 0, sleeps: 0 };
  const container = (index) => ({
    querySelector: (selector) => (selector === '#content-text' ? { textContent: commentAt(index) } : null),
  });
  const run = loadScripts(['core/filter.js', 'core/commentCollector.js'], {
    setTimeout: (fn) => {
      state.sleeps += 1;
      setImmediate(fn);
    },
    window: { scrollBy: () => (state.scrolls += 1) },
    document: {
      querySelector: (selector) => (selector === 'ytd-comments#comments' ? { scrollIntoView() {} } : null),
      querySelectorAll: () => Array.from({ length: state.scrolls * perScroll }, (_, i) => container(i)),
    },
  });
  return { state, collectComments: run('collectComments'), filterComments: run('filterComments') };
}

test('scrolling stops once matching comments reach maxTotalChars', async () => {
  // 5 comments of ~300 characters per scroll: 10000 is passed on scroll 7.
  const { state, collectComments } = setup((i) => `${i} ${'text '.repeat(60)}`);
  await collectComments(SETTINGS);
  assert.equal(state.scrolls, 7);
});

test('a comment too long to ever fit does not stop the search', async () => {
  const { state, collectComments, filterComments } = setup(
    (i) => (i === 0 ? 'long '.repeat(3000) : `${i} short comment`),
    1
  );
  const raw = await collectComments({ ...SETTINGS, maxComments: 3 });
  assert.equal(state.scrolls, 4);
  assert.equal(filterComments(raw, { ...SETTINGS, maxComments: 3 }).length, 3);
});

test('checkActive interrupts collection mid-scroll', async () => {
  const { state, collectComments } = setup((i) => `${i} comment`);
  const checkActive = () => {
    if (state.scrolls === 3) throw new Error('stop');
  };
  await assert.rejects(collectComments(SETTINGS, { checkActive }), /stop/);
  assert.equal(state.scrolls, 3);
});

test('ranking by likes loads twice as many candidates, ranking by length does not', async () => {
  for (const [commentRanking, scrolls] of [['length', 2], ['likes', 4], ['balanced', 4]]) {
    const { state, collectComments } = setup((i) => `${i} comment`);
    await collectComments({ ...SETTINGS, maxComments: 10, commentRanking });
    assert.equal(state.scrolls, scrolls, commentRanking);
  }
});

test('the larger pool does not raise the scroll cap', async () => {
  const { state, collectComments } = setup((i) => `${i} comment`, 1);
  await collectComments({ ...SETTINGS, commentRanking: 'balanced' });
  assert.equal(state.scrolls, 60);
});
