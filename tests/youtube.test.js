// The Copy flow in content/youtube.js, with the collectors replaced by fakes and
// just enough of chrome and the DOM to run it. All scripts come from the
// manifest, so the load order is exercised too.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, readManifest, readStore } = require('./load.js');

const YOUTUBE = readManifest().content_scripts[0];
const urlOf = (id) => `https://www.youtube.com/watch?v=${id}`;

function setup({ url = urlOf('A'), settings = {}, withButton = true } = {}) {
  const location = new URL(url);
  const store = { uiLanguage: 'en', contentSource: 'both', ...settings };
  const messages = [];
  const copied = [];
  const timers = [];
  const elements = {};
  const listeners = {};
  const state = { title: 'Video A', selectors: [] };

  if (withButton) {
    elements['yt-llm-copy-button'] = { disabled: false };
    elements['yt-llm-copy-open-button'] = { disabled: false, style: {}, dataset: {} };
    elements['yt-llm-copy-status'] = { textContent: '', style: {} };
  }

  const chrome = {
    runtime: {
      id: 'extension-id',
      onMessage: { addListener: (listener) => (listeners.message = listener) },
      sendMessage: async (message) => {
        messages.push(message);
        if (message.type === 'copy-text') {
          copied.push(message.text);
          return { ok: true };
        }
      },
    },
    storage: {
      local: {
        get: async (query) => readStore(store, query),
        set: async (values) => Object.assign(store, values),
        remove: async (keys) => [].concat(keys).forEach((key) => delete store[key]),
      },
      onChanged: { addListener: (listener) => (listeners.storage = listener) },
    },
  };

  const run = loadScripts(YOUTUBE.js, {
    chrome,
    location,
    console: { ...console, warn() {}, error() {} },
    // The delayed clean-up of a temporary status is fired by hand.
    setTimeout: (fn, ms) => (ms >= 5000 ? timers.push(fn) : setImmediate(fn)),
    MutationObserver: class {
      constructor(callback) {
        listeners.mutation = callback;
      }
      observe() {}
    },
    document: {
      title: 'YouTube',
      documentElement: {},
      addEventListener: (type, listener) => (listeners[type] = listener),
      getElementById: (id) => elements[id] || null,
      querySelectorAll: () => [],
      querySelector: (selector) => {
        state.selectors.push(selector);
        return selector.includes('h1.ytd-watch-metadata') ? { textContent: state.title } : null;
      },
    },
  });

  run('collectTranscript = async () => [{ text: "spoken words", seconds: 0, chapter: null }]');
  run('collectComments = async () => [{ text: "word ".repeat(40), likes: "3" }]');

  return {
    run,
    chrome,
    store,
    messages,
    copied,
    timers,
    listeners,
    state,
    button: elements['yt-llm-copy-button'],
    status: elements['yt-llm-copy-status'],
    copy: () => run('onCopyClick()'),
    copyOpen: (target = 'claude') => run('onCopyOpenClick')(target),
    copyOpenFromPopup: (target = 'claude') =>
      new Promise((resolve) => listeners.message({ type: 'run-copy-and-open', target }, {}, resolve)),
    opened: () => messages.filter((m) => m.type === 'open-llm-tab'),
    openButton: elements['yt-llm-copy-open-button'],
    // What the popup does: a runtime message with an async response.
    copyFromPopup: () =>
      new Promise((resolve) => listeners.message({ type: 'run-copy-for-llm' }, {}, resolve)),
    navigate: (id) => {
      location.href = id ? urlOf(id) : 'https://www.youtube.com/';
      state.title = `Video ${id}`;
    },
    // Swaps in a collector that waits until released, then checks checkActive
    // the way the real ones do after each pause.
    holdComments: () => {
      const hold = { calls: 0 };
      const released = new Promise((resolve) => (hold.release = resolve));
      hold.reached = new Promise((resolve) => (hold.onReached = resolve));
      hold.collect = async (_settings, { checkActive }) => {
        hold.calls += 1;
        hold.onReached();
        await released;
        checkActive();
        return [{ text: 'word '.repeat(40), likes: '3' }];
      };
      run('(fake) => { collectComments = fake; }')(hold.collect);
      return hold;
    },
    icons: () => messages.filter((m) => m.type === 'progress-update').map((m) => m.status),
  };
}

test('the script is injected on all of youtube.com but idle outside /watch', async () => {
  assert.deepEqual(YOUTUBE.matches, ['https://www.youtube.com/*']);

  const page = setup({ url: 'https://www.youtube.com/' });
  await new Promise(setImmediate); // the language is read once at load
  page.listeners.mutation();
  page.listeners['yt-navigate-finish']();
  const result = await page.copyFromPopup();

  assert.equal(result.ok, false);
  assert.equal(result.reason, page.run('t("en", "statusOpenYouTube")'));
  assert.deepEqual(page.state.selectors, []);
  assert.deepEqual(page.messages, []);
});

test('a normal run copies and stores the prompt for the current video', async () => {
  const page = setup();
  assert.equal((await page.copy()).ok, true);
  assert.match(page.copied[0], /Video A[\s\S]*v=A[\s\S]*=== TRANSCRIPT ===[\s\S]*=== COMMENTS \(1\) ===/);
  assert.equal(page.store.lastPromptVideoId, 'A');
  assert.equal(page.icons().at(-1), 'done');
  assert.equal(page.button.disabled, false);
});

for (const target of ['B', null]) {
  test(`navigating to ${target ? 'another video' : 'the home page'} aborts the run`, async () => {
    const page = setup();
    const hold = page.holdComments();
    const running = page.copy();
    await hold.reached;
    page.navigate(target);
    hold.release();

    const message = page.run('t("en", "statusVideoChangedWhileCollecting")');
    const result = await running;
    assert.equal(result.ok, false);
    assert.equal(result.reason, message);
    assert.deepEqual(page.copied, []);
    assert.equal(page.store.lastPromptText, undefined);
    assert.equal(page.store.lastError, undefined);
    assert.equal(page.icons().at(-1), 'clear');
    assert.equal(page.button.disabled, false);

    assert.equal(page.status.textContent, message);
    page.timers.forEach((fire) => fire());
    assert.equal(page.status.textContent, '');
  });
}

test('a changed URL with the same video id does not abort', async () => {
  const page = setup();
  const hold = page.holdComments();
  const running = page.copy();
  await hold.reached;
  page.run('location').href = `${urlOf('A')}&t=90s`;
  hold.release();
  assert.equal((await running).ok, true);
  assert.equal(page.store.lastPromptVideoId, 'A');
});

test('switching videos while the clipboard is being written stores nothing', async () => {
  const page = setup();
  const send = page.chrome.runtime.sendMessage;
  page.chrome.runtime.sendMessage = async (message) => {
    if (message.type === 'copy-text') page.navigate('B');
    return send(message);
  };
  assert.equal((await page.copy()).ok, false);
  assert.equal(page.store.lastPromptText, undefined);
  assert.equal(page.icons().at(-1), 'clear');
});

test('Copy from the popup joins the run started on the page', async () => {
  const page = setup();
  const hold = page.holdComments();
  const first = page.copy();
  await hold.reached;
  const second = page.copyFromPopup();
  hold.release();

  assert.equal((await first).ok, true);
  assert.equal(await second, await first);
  assert.equal(hold.calls, 1);
  assert.equal(page.copied.length, 1);

  await page.copy();
  assert.equal(page.copied.length, 2, 'a later Copy starts a fresh run');
});

test('Copy on the new video waits for the old run to abort, then runs', async () => {
  const page = setup();
  const hold = page.holdComments();
  const first = page.copy();
  await hold.reached;
  page.navigate('B');
  const second = page.copyFromPopup();
  hold.release();

  assert.equal((await first).ok, false);
  assert.equal((await second).ok, true);
  assert.equal(page.copied.length, 1);
  assert.match(page.copied[0], /Video B/);
  assert.equal(page.store.lastPromptVideoId, 'B');
});

test('a run works without the on-page button', async () => {
  const page = setup({ withButton: false });
  assert.equal((await page.copyFromPopup()).ok, true);
});

test('failing progress updates do not fail the run', async () => {
  for (const fail of [
    () => { throw new Error('sync'); },
    () => Promise.reject(new Error('async')),
  ]) {
    const page = setup();
    const send = page.chrome.runtime.sendMessage;
    page.chrome.runtime.sendMessage = (message) =>
      message.type === 'progress-update' ? fail() : send(message);
    assert.equal((await page.copy()).ok, true);
  }
});

test('an invalidated extension context asks for a reload and frees the button', async () => {
  for (const moment of ['before', 'during']) {
    const page = setup();
    const hold = page.holdComments();
    await new Promise(setImmediate); // the language is read once at load
    // What Chrome leaves behind in a tab that outlived its extension.
    const invalidate = () => {
      page.chrome.runtime = { sendMessage: () => { throw new Error('Extension context invalidated.'); } };
      page.chrome.storage = undefined;
    };
    if (moment === 'before') invalidate();
    const running = page.copy();
    if (moment === 'during') {
      await hold.reached;
      invalidate();
      hold.release();
    }

    const result = await running;
    assert.equal(result.reason, page.run('t("en", "statusExtensionReloaded")'), moment);
    assert.equal(page.status.textContent, result.reason);
    assert.equal(page.button.disabled, false);
    assert.deepEqual(page.copied, []);
  }
});

test('failed comments keep the transcript that was already collected', async () => {
  const page = setup();
  page.run('collectComments = async () => { throw new Error(COMMENTS_NOT_FOUND); }');
  const result = await page.copy();
  assert.equal(result.ok, true);
  assert.match(result.what, /comments unavailable/);
  assert.match(page.copied[0], /Below is the transcript:[\s\S]*<<<BEGIN DATA (\w+)>>>\n\[0:00\] spoken words\n<<<END DATA \1>>>$/);
});

test('failed comments with nothing else collected are a translated error', async () => {
  for (const uiLanguage of ['ru', 'en', 'de']) {
    const page = setup({ settings: { uiLanguage, contentSource: 'comments' } });
    page.run('collectComments = async () => { throw new Error(COMMENTS_NOT_FOUND); }');
    const result = await page.copy();
    assert.equal(result.reason, page.run(`UI_STRINGS.${uiLanguage}.statusCommentsNotFound`));
    assert.equal(page.store.lastError.message, result.reason);
    assert.equal(page.icons().at(-1), 'error');
  }
});

test('every interface string exists in all three languages', () => {
  const keys = (lang) => setup().run(`Object.keys(UI_STRINGS.${lang}).sort().join()`);
  assert.equal(keys('en'), keys('ru'));
  assert.equal(keys('de'), keys('ru'));
});

test('the title is read only once the page shows the requested video', async () => {
  const page = setup();
  let shownId = 'OLD';
  page.state.title = 'Old title';
  const query = page.run('document').querySelector;
  let polls = 0;
  page.run('document').querySelector = (selector) => {
    if (selector !== 'ytd-watch-flexy') return query(selector);
    polls += 1;
    if (polls === 3) {
      shownId = 'A';
      page.state.title = 'Video A';
    }
    return { getAttribute: () => shownId };
  };
  assert.equal((await page.copy()).ok, true);
  assert.match(page.copied[0], /Video A/);
});

test('the previous video\'s status is cleared on navigation, the abort notice is not', async () => {
  const page = setup();
  await page.copy();
  page.listeners['yt-navigate-finish']();
  assert.match(page.status.textContent, /^Done/, 'same video');
  page.navigate('B');
  page.listeners['yt-navigate-finish']();
  assert.equal(page.status.textContent, '');

  const hold = page.holdComments();
  const running = page.copy();
  await hold.reached;
  page.navigate('C');
  hold.release();
  const { reason } = await running;
  page.listeners['yt-navigate-finish']();
  assert.equal(page.status.textContent, reason);
});

test('Open in a tab that outlived its extension asks for a reload', async () => {
  const page = setup();
  await new Promise(setImmediate);
  page.chrome.runtime = undefined;
  page.chrome.storage = undefined;
  await page.run('onOpenClick("claude")');
  assert.equal(page.status.textContent, page.run('t("en", "statusExtensionReloaded")'));
});

test('segments left over from the previous video are not read as the new one\'s', () => {
  const page = setup();
  const show = page.run('(lines) => { readRenderedSegments = () => lines; }');
  const read = () => page.run('readTranscriptSegments()').map((s) => s.text).join();
  const go = (id) => {
    page.listeners['yt-navigate-start']();
    page.navigate(id);
    page.listeners['yt-navigate-finish']();
  };

  show([{ text: 'from A', seconds: 0 }]);
  assert.equal(read(), 'from A');
  go('B');
  assert.equal(read(), '');
  go(null);
  go('C');
  assert.equal(read(), '', 'still the leftovers of A');
  go('A');
  assert.equal(read(), 'from A', 'back on the video they belong to');
  go('B');
  show([{ text: 'from B', seconds: 0 }]);
  assert.equal(read(), 'from B');
});

test('Copy → LLM collects, copies and opens the LLM with the prompt', async () => {
  for (const start of ['copyOpen', 'copyOpenFromPopup']) {
    const page = setup();
    assert.equal((await page[start]()).ok, true);
    assert.equal(page.copied.length, 1);
    assert.equal(page.opened().length, 1);
    assert.equal(page.opened()[0].url, 'https://claude.ai/new');
    assert.equal(page.opened()[0].text, page.copied[0]);
    assert.equal(page.openButton.disabled, false);
  }
});

test('Copy → LLM opens a collected prompt at once, until a setting that matters changes', async () => {
  const page = setup();
  await page.copy();
  await page.copyOpen('gemini');
  assert.equal(page.copied.length, 1, 'nothing changed');
  page.store.favoriteLLM = 'gemini';
  await page.copyOpen('gemini');
  assert.equal(page.copied.length, 1, 'the favourite does not affect the prompt');
  assert.equal(page.opened().length, 2);

  page.store.promptVariant = 'summary';
  await page.copyOpen('gemini');
  assert.equal(page.copied.length, 2);
  assert.equal(page.opened().at(-1).text, page.copied[1]);

  page.navigate('B');
  await page.copyOpen('gemini');
  assert.match(page.copied[2], /Video B/);
  assert.equal(page.opened().length, 4);
});

test('repeated clicks during collection open one tab', async () => {
  const page = setup();
  const hold = page.holdComments();
  const runs = [page.copyOpen(), page.copyOpen(), page.copyOpenFromPopup()];
  await hold.reached;
  assert.equal(page.openButton.disabled, true);
  runs.push(page.copyOpen());
  hold.release();
  for (const result of await Promise.all(runs)) assert.equal(result.ok, true);
  assert.equal(hold.calls, 1);
  assert.equal(page.opened().length, 1);
});

test('Copy → LLM joins a running Copy, but not with settings it was not made for', async () => {
  for (const [change, runs] of [[{}, 1], [{ maxComments: 7 }, 2]]) {
    const page = setup();
    const hold = page.holdComments();
    const copying = page.copy();
    await hold.reached;
    Object.assign(page.store, change);
    const opening = page.copyOpen();
    hold.release();
    await copying;
    assert.equal((await opening).ok, true);
    assert.equal(page.copied.length, runs);
    assert.equal(page.opened().length, 1);
  }
});

test('Copy → LLM opens nothing when collecting or copying fails', async () => {
  const failing = {
    statusCommentsNotFound: (page) => page.run('collectComments = async () => { throw new Error(COMMENTS_NOT_FOUND); }'),
    statusNoComments: (page) => page.run('collectComments = async () => []'),
    statusCopyFailed: (page) => page.run('copyTextToClipboard = async () => false'),
  };
  for (const [key, fail] of Object.entries(failing)) {
    const page = setup({ settings: { contentSource: 'comments' } });
    fail(page);
    const result = await page.copyOpen();
    assert.equal(result.ok, false);
    assert.equal(result.reason, page.run(`t("en", "${key}")`));
    assert.equal(page.status.textContent, result.reason);
    assert.deepEqual(page.opened(), []);
    assert.equal(page.openButton.disabled, false);
  }
});

test('Copy → LLM opens nothing when the video changes, however late', async () => {
  for (const target of ['B', null]) {
    const page = setup();
    const hold = page.holdComments();
    const running = page.copyOpen();
    await hold.reached;
    page.navigate(target);
    hold.release();
    assert.equal((await running).reason, page.run('t("en", "statusVideoChangedWhileCollecting")'));
    assert.deepEqual(page.opened(), []);

    // After the prompt was stored, when Copy itself has already succeeded.
    const late = setup();
    const { set } = late.chrome.storage.local;
    late.chrome.storage.local.set = async (values) => {
      await set(values);
      if (values.lastPromptText) late.navigate(target);
    };
    const result = await late.copyOpen();
    assert.equal(result.ok, false);
    assert.equal(late.status.textContent, result.reason);
    assert.deepEqual(late.opened(), []);
  }
});

test('Copy → LLM outside a video, or after an extension reload, says so', async () => {
  const home = setup({ url: 'https://www.youtube.com/' });
  await new Promise(setImmediate);
  assert.equal((await home.copyOpen()).reason, home.run('t("en", "statusOpenYouTube")'));

  const page = setup();
  await new Promise(setImmediate);
  page.chrome.runtime = undefined;
  page.chrome.storage = undefined;
  assert.equal((await page.copyOpen()).reason, page.run('t("en", "statusExtensionReloaded")'));
});

test('the Copy → LLM button follows the favourite', () => {
  const page = setup();
  const choose = (newValue) => page.listeners.storage({ favoriteLLM: { newValue } }, 'local');
  choose('claude');
  assert.equal(page.openButton.textContent, 'Copy → Claude');
  assert.equal(page.openButton.dataset.target, 'claude');
  assert.equal(page.openButton.style.display, '');
  choose('');
  assert.equal(page.openButton.style.display, 'none');
});

test('a video without comments still gets its transcript copied', async () => {
  const page = setup();
  page.run('collectComments = async () => []');
  assert.equal((await page.copy()).ok, true);
  assert.match(page.copied[0], /spoken words/);
});

test('when both sources fail, both reasons are reported', async () => {
  for (const [transcriptError, transcriptKey] of [
    ['TRANSCRIPT_UNAVAILABLE', 'statusNoTranscript'],
    ['TRANSCRIPT_PANEL_BLOCKED', 'statusTranscriptBlocked'],
  ]) {
    for (const [comments, commentsKey] of [
      ['return []', 'statusNoComments'],
      ['throw new Error(COMMENTS_NOT_FOUND)', 'statusCommentsNotFound'],
    ]) {
      const page = setup();
      page.run(`collectTranscript = async () => { throw new Error(${transcriptError}); }`);
      page.run(`collectComments = async () => { ${comments}; }`);
      const { ok, reason } = await page.copy();
      assert.equal(ok, false);
      for (const key of [transcriptKey, commentsKey]) {
        const sentence = page.run(`t("en", "${key}")`).replace(/\.$/, '');
        assert.ok(reason.includes(sentence), `${reason} lacks ${key}`);
      }
      assert.deepEqual(page.copied, []);
    }
  }
});
