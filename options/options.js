const fields = {
  uiLanguage: document.getElementById('uiLanguage'),
  contentSource: document.getElementById('contentSource'),
  minChars: document.getElementById('minChars'),
  minWords: document.getElementById('minWords'),
  maxComments: document.getElementById('maxComments'),
  maxTotalChars: document.getElementById('maxTotalChars'),
  includeReplies: document.getElementById('includeReplies'),
  commentRanking: document.getElementById('commentRanking'),
  transcriptTimestampInterval: document.getElementById('transcriptTimestampInterval'),
  maxTranscriptChars: document.getElementById('maxTranscriptChars'),
  promptVariant: document.getElementById('promptVariant'),
  favoriteLLM: document.getElementById('favoriteLLM'),
};
const saveButton = document.getElementById('save');
const resetPromptButton = document.getElementById('reset-prompt');
const savedLabel = document.getElementById('saved');
const promptLabel = document.getElementById('prompt-label');
const promptText = document.getElementById('prompt-text');

const PROMPT_LABEL_KEYS = {
  comments: 'labelPromptComments',
  transcript: 'labelPromptTranscript',
  both: 'labelPromptBoth',
};

// One textarea shows the prompt for the selected variant, source and language.
// Built-in variants are read-only previews. What the user writes is kept here by
// source until Save, so switching the source, the variant or the language never
// loses it.
let ownPrompts = {};
// The built-in variant "custom" starts from wherever there is no own text yet.
let customBase = DEFAULT_PROMPT_VARIANT;
// The variant on screen, to know which one a switch comes from.
let shownVariant = DEFAULT_PROMPT_VARIANT;

function isCustomSelected() {
  return fields.promptVariant.value === CUSTOM_PROMPT_VARIANT;
}

function renderPrompt() {
  const lang = fields.uiLanguage.value;
  const source = fields.contentSource.value;

  promptText.value = promptTemplateFor(
    {
      promptVariant: fields.promptVariant.value,
      customPrompts: ownPrompts,
      customPromptBase: customBase,
      uiLanguage: lang,
    },
    source
  );
  promptText.readOnly = !isCustomSelected();
  promptLabel.textContent = t(lang, PROMPT_LABEL_KEYS[source]);

  const baseLabel = fields.promptVariant.querySelector(`option[value="${customBase}"]`).textContent;
  resetPromptButton.textContent = t(lang, 'buttonResetPrompt', baseLabel);
  resetPromptButton.style.display = isCustomSelected() ? '' : 'none';
}

function applyTranslations(lang) {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(lang, el.dataset.i18n);
  });
  document.title = t(lang, 'optionsTitle');
}

// Comment-only limits and transcript-only limits each hide when the selected
// source can't use them; in 'both' mode everything applies.
function syncSourceVisibility() {
  const source = fields.contentSource.value;

  document.querySelectorAll('.comment-setting').forEach((el) => {
    el.style.display = source === 'transcript' ? 'none' : '';
  });
  document.querySelectorAll('.transcript-setting').forEach((el) => {
    el.style.display = source === 'comments' ? 'none' : '';
  });
}

async function load() {
  const settings = await getSettings();
  fields.uiLanguage.value = settings.uiLanguage;
  fields.contentSource.value = settings.contentSource;
  fields.minChars.value = settings.minChars;
  fields.minWords.value = settings.minWords;
  fields.maxComments.value = settings.maxComments;
  fields.maxTotalChars.value = settings.maxTotalChars;
  fields.includeReplies.checked = settings.includeReplies;
  fields.commentRanking.value = settings.commentRanking;
  fields.transcriptTimestampInterval.value = settings.transcriptTimestampInterval;
  fields.maxTranscriptChars.value = settings.maxTranscriptChars;
  fields.favoriteLLM.value = settings.favoriteLLM;
  ownPrompts = { ...settings.customPrompts };
  customBase = settings.customPromptBase;
  fields.promptVariant.value = settings.promptVariant;
  shownVariant = settings.promptVariant;
  syncSourceVisibility();
  applyTranslations(settings.uiLanguage);
  renderPrompt();
}

fields.contentSource.addEventListener('change', () => {
  syncSourceVisibility();
  renderPrompt();
});

// Switching language re-translates the page and the built-in texts immediately.
// The user's own wording is not touched.
fields.uiLanguage.addEventListener('change', () => {
  applyTranslations(fields.uiLanguage.value);
  renderPrompt();
});

// "Custom" starts from the variant that was on screen. A text saved earlier is
// shown instead of being replaced; the button below the editor is the explicit
// way to start over from that variant.
fields.promptVariant.addEventListener('change', () => {
  if (isCustomSelected()) customBase = shownVariant;
  shownVariant = fields.promptVariant.value;
  renderPrompt();
});

// A text that says exactly what the built-in one does is not the user's own: it
// isn't kept, so it goes on following updates and the language.
promptText.addEventListener('input', () => {
  const source = fields.contentSource.value;
  if (promptText.value === getPromptText(customBase, source, fields.uiLanguage.value)) {
    delete ownPrompts[source];
  } else {
    ownPrompts[source] = promptText.value;
  }
});

resetPromptButton.addEventListener('click', () => {
  delete ownPrompts[fields.contentSource.value];
  renderPrompt();
});

saveButton.addEventListener('click', async () => {
  await saveSettings({
    uiLanguage: fields.uiLanguage.value,
    contentSource: fields.contentSource.value,
    minChars: Number(fields.minChars.value) || 0,
    minWords: Number(fields.minWords.value) || 0,
    maxComments: Number(fields.maxComments.value) || 1,
    maxTotalChars: Number(fields.maxTotalChars.value) || 1000,
    includeReplies: fields.includeReplies.checked,
    commentRanking: fields.commentRanking.value,
    // 0 is meaningful here (no timestamps at all), so it must survive the
    // "empty input" fallback that the other numeric fields use.
    transcriptTimestampInterval: Math.max(0, Number(fields.transcriptTimestampInterval.value) || 0),
    maxTranscriptChars: Number(fields.maxTranscriptChars.value) || 1000,
    favoriteLLM: fields.favoriteLLM.value,
    promptVariant: fields.promptVariant.value,
    customPrompts: ownPrompts,
    ...(isCustomSelected() && { customPromptBase: customBase }),
  });
  savedLabel.textContent = t(fields.uiLanguage.value, 'savedLabel');
  setTimeout(() => (savedLabel.textContent = ''), 1500);
});

load();
