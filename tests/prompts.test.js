const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, readStore } = require('./load.js');

const FILES = [
  'core/i18n.js',
  'core/prompts.js',
  'core/legacyPrompts.js',
  'core/storage.js',
  'core/promptBuilder.js',
];
const run = loadScripts(FILES);
const getPromptText = run('getPromptText');
const promptTemplateFor = run('promptTemplateFor');
const buildPrompt = run('buildPrompt');
const LEGACY = run('LEGACY_DEFAULT_TEMPLATES');

const VARIANTS = ['standard', 'summary', 'notes', 'critique', 'factcheck'];
const SOURCES = ['comments', 'transcript', 'both'];
const LANGS = ['ru', 'en', 'de'];

test('every variant, source and language gives a complete prompt of its own', () => {
  const video = { title: 'The title', url: 'https://www.youtube.com/watch?v=abc' };
  const all = {
    transcript: [{ text: 'spoken', seconds: 0 }],
    comments: [{ text: 'written', likes: '1', length: 7 }],
  };
  const seen = new Set();

  for (const variant of VARIANTS) {
    for (const source of SOURCES) {
      for (const uiLanguage of LANGS) {
        const name = `${variant}/${source}/${uiLanguage}`;
        const settings = { ...run('DEFAULT_SETTINGS'), promptVariant: variant, uiLanguage };
        const template = promptTemplateFor(settings, source);
        assert.ok(template.length > 300, name);
        assert.ok(!seen.has(template), name);
        seen.add(template);

        const parts = {
          transcript: source === 'comments' ? null : all.transcript,
          comments: source === 'transcript' ? [] : all.comments,
        };
        const prompt = buildPrompt(parts, video, template, settings, uiLanguage);
        assert.doesNotMatch(prompt, /\{\{|\}\}|\$\{|undefined|null|\[object|=>/, name);
        assert.ok(prompt.includes('"The title"') && prompt.includes(video.url), name);
      }
    }
  }
  assert.equal(seen.size, 45);
});

test('the standard variant kept its instructions, except for how comments are picked', () => {
  for (const [index, lang] of LANGS.entries()) {
    for (const source of ['comments', 'transcript']) {
      assert.ok(LEGACY[source].includes(getPromptText('standard', source, lang)), `${source}/${lang}`);
    }
    const now = getPromptText('standard', 'both', lang).split('\n');
    const before = LEGACY.both.slice(-3)[index].split('\n');
    assert.equal(now.length, before.length);
    const changed = now.filter((line, i) => line !== before[i]);
    assert.equal(changed.length, 1, lang);
    assert.match(changed[0], /\{\{count\}\}/);
  }
});

test('fact checking asks to separate checked from assumed and to invent no sources', () => {
  const comments = getPromptText('factcheck', 'comments', 'ru');
  assert.match(comments, /утверждения из комментариев/);
  assert.match(comments, /предположение/);
  assert.match(comments, /Не выдумывай источники/);
});

test('an unknown variant, source or language falls back to the defaults', () => {
  assert.equal(getPromptText('gone', 'gone', 'fr'), getPromptText('standard', 'comments', 'ru'));
});

test('"custom" uses own texts and the base variant where there is none', () => {
  const settings = {
    promptVariant: 'custom',
    customPromptBase: 'notes',
    customPrompts: { transcript: 'mine' },
    uiLanguage: 'en',
  };
  assert.equal(promptTemplateFor(settings, 'transcript'), 'mine');
  assert.equal(promptTemplateFor(settings, 'both'), getPromptText('notes', 'both', 'en'));
  assert.equal(promptTemplateFor({ ...settings, promptVariant: 'summary' }, 'transcript'), getPromptText('summary', 'transcript', 'en'));
});

// A page of the extension with its own storage.
function setup(store) {
  const calls = { set: 0, remove: 0 };
  const chrome = {
    storage: {
      local: {
        get: async (query) => readStore(store, query),
        set: async (values) => {
          calls.set += 1;
          Object.assign(store, values);
        },
        remove: async (keys) => {
          calls.remove += 1;
          [].concat(keys).forEach((key) => delete store[key]);
        },
      },
    },
  };
  const page = loadScripts(FILES, { chrome });
  // Copied out of the vm context: deepEqual also compares prototypes.
  return {
    calls,
    chrome,
    getSettings: async () => JSON.parse(JSON.stringify(await page('getSettings()'))),
    saveSettings: page('saveSettings'),
  };
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const LEGACY_KEYS = { comments: 'promptTemplate', transcript: 'transcriptPromptTemplate', both: 'combinedPromptTemplate' };

test('migration: current and earlier defaults become the standard variant', async () => {
  for (const source of SOURCES) {
    const known = [...LEGACY[source], ...LANGS.map((lang) => getPromptText('standard', source, lang))];
    for (const text of [...known, `${known[0].replace(/\n/g, '\r\n')}\r\n`]) {
      const store = { [LEGACY_KEYS[source]]: text, minChars: 99 };
      const settings = await setup(store).getSettings();
      assert.equal(settings.promptVariant, 'standard');
      assert.deepEqual(settings.customPrompts, {});
      assert.deepEqual(plain(store), { minChars: 99, promptVariant: 'standard' });
    }
  }
});

test('migration: a changed text of one source is kept, the others stay standard', async () => {
  const mine = `${LEGACY.transcript.at(-1)}\nAnd be brief.`;
  const store = {
    uiLanguage: 'en',
    promptTemplate: LEGACY.comments[0],
    transcriptPromptTemplate: mine,
    combinedPromptTemplate: LEGACY.both[0],
  };
  const settings = await setup(store).getSettings();
  assert.equal(settings.promptVariant, 'custom');
  assert.deepEqual(settings.customPrompts, { transcript: mine });
  assert.equal(promptTemplateFor(settings, 'transcript'), mine);
  assert.equal(promptTemplateFor(settings, 'comments'), getPromptText('standard', 'comments', 'en'));
  assert.deepEqual(Object.keys(store).sort(), ['customPrompts', 'promptVariant', 'uiLanguage']);
});

test('migration: a default of another source is a deliberate choice, an empty text too', async () => {
  const store = { transcriptPromptTemplate: LEGACY.comments[0], promptTemplate: '' };
  const { customPrompts } = await setup(store).getSettings();
  assert.deepEqual(customPrompts, { transcript: LEGACY.comments[0], comments: '' });
});

test('migration runs once, and does nothing on a fresh install', async () => {
  const store = { promptTemplate: 'mine' };
  const page = setup(store);
  const first = await page.getSettings();
  const snapshot = plain(store);
  assert.deepEqual(await page.getSettings(), first);
  assert.deepEqual(plain(store), snapshot);
  assert.deepEqual(page.calls, { set: 1, remove: 1 });

  const fresh = setup({});
  assert.equal((await fresh.getSettings()).promptVariant, 'standard');
  assert.deepEqual(fresh.calls, { set: 0, remove: 0 });
});

test('migration survives an interruption and never overrides later choices', async () => {
  const store = { promptTemplate: 'mine' };
  const page = setup(store);
  const { remove } = page.chrome.storage.local;
  page.chrome.storage.local.remove = async () => {
    throw new Error('interrupted');
  };
  await assert.rejects(page.getSettings());
  assert.equal(store.promptTemplate, 'mine');
  page.chrome.storage.local.remove = remove;

  store.promptVariant = 'summary';
  const settings = await page.getSettings();
  assert.equal(settings.promptVariant, 'summary');
  assert.deepEqual(settings.customPrompts, { comments: 'mine' });
  assert.equal('promptTemplate' in store, false);
});

test('migration: an old text that differs from a newer own one is left in place', async () => {
  const store = { promptTemplate: 'old', promptVariant: 'custom', customPrompts: { comments: 'new' } };
  const settings = await setup(store).getSettings();
  assert.deepEqual(settings.customPrompts, { comments: 'new' });
  assert.equal(store.promptTemplate, 'old');
});

test('saving settings first migrates what is there', async () => {
  const store = { promptTemplate: 'mine' };
  await setup(store).saveSettings({ minChars: 5 });
  assert.deepEqual(plain(store), { customPrompts: { comments: 'mine' }, promptVariant: 'custom', minChars: 5 });
});

test('a stored prompt is reused only for the same video and the same result', () => {
  const canReusePrompt = run('canReusePrompt');
  const promptSettingsKey = run('promptSettingsKey');
  const base = { ...run('DEFAULT_SETTINGS'), contentSource: 'comments' };
  const decide = (before, after, last = {}) =>
    canReusePrompt(
      { lastPromptText: 'text', lastPromptVideoId: 'A', lastPromptSettings: promptSettingsKey(before), ...last },
      'A',
      after
    );
  const comments = base;
  const transcript = { ...base, contentSource: 'transcript' };
  const both = { ...base, contentSource: 'both' };

  assert.equal(decide(base, { ...base }), true);
  assert.equal(decide(base, { ...base, favoriteLLM: 'claude' }), true);
  assert.equal(decide(base, base, { lastPromptVideoId: 'B' }), false);
  assert.equal(decide(base, base, { lastPromptText: undefined }), false);
  assert.equal(decide(base, base, { lastPromptSettings: undefined }), false, 'stored by an older version');
  assert.equal(decide(comments, both), false);

  const commentChanges = { minChars: 1, minWords: 1, maxComments: 1, maxTotalChars: 1, includeReplies: false, commentRanking: 'likes' };
  const transcriptChanges = { transcriptTimestampInterval: 0, maxTranscriptChars: 1 };
  for (const [changes, relevant, irrelevant] of [
    [commentChanges, comments, transcript],
    [transcriptChanges, transcript, comments],
  ]) {
    for (const [key, value] of Object.entries(changes)) {
      assert.equal(decide(relevant, { ...relevant, [key]: value }), false, key);
      assert.equal(decide(both, { ...both, [key]: value }), false, key);
      assert.equal(decide(irrelevant, { ...irrelevant, [key]: value }), true, key);
    }
  }

  assert.equal(decide(base, { ...base, uiLanguage: 'en' }), false);
  assert.equal(decide(base, { ...base, promptVariant: 'summary' }), false);
  const own = (customPrompts) => ({ ...base, promptVariant: 'custom', customPrompts });
  assert.equal(decide(own({ comments: 'one' }), own({ comments: 'two' })), false);
  assert.equal(decide(own({ comments: 'one' }), own({ comments: 'one', both: 'x' })), true);
});
