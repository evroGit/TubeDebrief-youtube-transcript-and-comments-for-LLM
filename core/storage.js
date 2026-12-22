// Settings persistence via chrome.storage.local.
// Requires core/i18n.js, core/prompts.js and core/legacyPrompts.js to be loaded first.

// contentSource defaults to 'comments' so an existing install keeps behaving
// exactly as before the transcript source was added; the transcript settings
// below only come into play once it is switched to 'transcript' or 'both'.
const DEFAULT_SETTINGS = {
  contentSource: DEFAULT_CONTENT_SOURCE,
  minChars: 150,
  minWords: 20,
  maxComments: 40,
  maxTotalChars: 60000,
  includeReplies: true,
  commentRanking: 'balanced',
  uiLanguage: DEFAULT_UI_LANGUAGE,
  transcriptTimestampInterval: 30,
  maxTranscriptChars: 100000,
  promptVariant: DEFAULT_PROMPT_VARIANT,
  // The user's own texts only, by content source; a source without one is absent.
  // The built-in texts are never stored, so their updates reach everybody.
  customPrompts: {},
  // The built-in variant that "custom" uses for the sources without an own text.
  customPromptBase: DEFAULT_PROMPT_VARIANT,
  // A key of LLM_TARGETS (core/targets.js); empty means none is chosen.
  favoriteLLM: '',
};

// Before variants existed, each source had its template stored under a key of its
// own, untouched defaults included.
const LEGACY_TEMPLATE_KEYS = {
  comments: 'promptTemplate',
  transcript: 'transcriptPromptTemplate',
  both: 'combinedPromptTemplate',
};

function isDefaultTemplate(text, source) {
  const plain = (value) => value.replace(/\r\n/g, '\n').trim();
  const current = Object.keys(UI_STRINGS).map((lang) => getPromptText(DEFAULT_PROMPT_VARIANT, source, lang));
  return [...LEGACY_DEFAULT_TEMPLATES[source], ...current].some((known) => plain(known) === plain(text));
}

// Works out the move from the old template keys to promptVariant/customPrompts:
// { set, remove } for chrome.storage, or null when there is nothing to do.
// `stored` holds only what is really in storage, without defaults.
//
// Text the user wrote is never dropped. If a source already has an own text that
// differs from the old one, the newer text wins and the old key stays where it
// is. That can only happen after going back to an older version for a while.
function planPromptMigration(stored) {
  const customPrompts = { ...stored.customPrompts };
  const remove = [];
  let found = false;

  for (const [source, key] of Object.entries(LEGACY_TEMPLATE_KEYS)) {
    const text = stored[key];
    if (text === undefined) continue;

    if (typeof text === 'string' && !isDefaultTemplate(text, source)) {
      if (customPrompts[source] === undefined) {
        customPrompts[source] = text;
        found = true;
      } else if (customPrompts[source] !== text) {
        continue;
      }
    }
    remove.push(key);
  }

  if (remove.length === 0) return null;
  const set = found ? { customPrompts } : {};
  // A variant that is already there is the user's later choice.
  if (stored.promptVariant === undefined) {
    set.promptVariant = Object.keys(customPrompts).length > 0 ? CUSTOM_PROMPT_VARIANT : DEFAULT_PROMPT_VARIANT;
  }
  return { set, remove };
}

// Runs before every read and write of settings, whichever page comes first after
// the update. Written before anything is removed, so an interruption in between
// loses nothing and the next run finishes the job.
async function migratePromptSettings() {
  const stored = await chrome.storage.local.get([
    ...Object.values(LEGACY_TEMPLATE_KEYS),
    'promptVariant',
    'customPrompts',
  ]);
  const plan = planPromptMigration(stored);
  if (!plan) return;
  await chrome.storage.local.set(plan.set);
  await chrome.storage.local.remove(plan.remove);
}

async function getSettings() {
  await migratePromptSettings();
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function saveSettings(partial) {
  await migratePromptSettings();
  await chrome.storage.local.set(partial);
}

function extractVideoId(url) {
  try {
    return new URL(url).searchParams.get('v');
  } catch {
    return null;
  }
}

// The address of the video and nothing else: the page URL may also carry a
// playlist, a start time or tracking parameters. Left as it is without an id.
function cleanVideoUrl(url) {
  const videoId = extractVideoId(url);
  return videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : url;
}

// Holds the most recently built prompt so "Open <LLM>" can be clicked
// multiple times (for different targets) without re-running collection.
// The source video is stored alongside it so Open can refuse to reuse a
// prompt collected for a different video (see openLLMTarget), and the settings
// it was built with so "Copy → <LLM>" can tell whether it is still up to date.
async function saveLastPrompt(text, videoUrl, settings) {
  await chrome.storage.local.set({
    lastPromptText: text,
    lastPromptVideoId: extractVideoId(videoUrl),
    lastPromptSettings: promptSettingsKey(settings),
  });
}

const COMMENT_SETTINGS = ['minChars', 'minWords', 'maxComments', 'maxTotalChars', 'includeReplies', 'commentRanking'];
const TRANSCRIPT_SETTINGS = ['transcriptTimestampInterval', 'maxTranscriptChars'];

// Everything in the settings that shapes the prompt, as one comparable string.
// Settings of a source that isn't collected are left out, since changing them
// changes nothing. The instructions go in as text rather than as a variant name,
// so an edited prompt, or a built-in one updated with the extension, counts too.
// A 'both' run may end up with any of the three, depending on what it finds.
function promptSettingsKey(settings) {
  const { contentSource, uiLanguage } = settings;
  const names = [
    ...(contentSource === 'transcript' ? [] : COMMENT_SETTINGS),
    ...(contentSource === 'comments' ? [] : TRANSCRIPT_SETTINGS),
  ];
  const sources = contentSource === 'both' ? ['both', 'comments', 'transcript'] : [contentSource];
  return JSON.stringify([
    contentSource,
    uiLanguage,
    ...names.map((name) => settings[name]),
    ...sources.map((source) => promptTemplateFor(settings, source)),
  ]);
}

// Whether "Copy → <LLM>" may open the stored prompt right away instead of
// collecting again. `last` is what saveLastPrompt stored.
function canReusePrompt(last, videoId, settings) {
  return Boolean(
    last.lastPromptText &&
      videoId &&
      last.lastPromptVideoId === videoId &&
      last.lastPromptSettings === promptSettingsKey(settings)
  );
}

async function hasReusablePrompt(videoId, settings) {
  const last = await chrome.storage.local.get(['lastPromptText', 'lastPromptVideoId', 'lastPromptSettings']);
  return canReusePrompt(last, videoId, settings);
}

async function getLastPrompt() {
  const { lastPromptText } = await chrome.storage.local.get('lastPromptText');
  return lastPromptText || null;
}

async function getLastPromptVideoId() {
  const { lastPromptVideoId } = await chrome.storage.local.get('lastPromptVideoId');
  return lastPromptVideoId || null;
}

// True only if a prompt was successfully collected for this exact video —
// drives whether "Open <LLM>" is enabled/disabled in the popup and on-page UI.
async function hasLastPromptForVideo(videoUrl) {
  const storedId = await getLastPromptVideoId();
  const currentId = extractVideoId(videoUrl);
  return Boolean(storedId && currentId && storedId === currentId);
}

// Keeps only the single most recent error (no growing log), so the popup can
// show what went wrong even after the on-page status text is gone.
async function saveLastError(message) {
  await chrome.storage.local.set({ lastError: { message, at: Date.now() } });
}

async function getLastError() {
  const { lastError } = await chrome.storage.local.get('lastError');
  return lastError || null;
}

async function clearLastError() {
  await chrome.storage.local.remove('lastError');
}
