const contentSourceInput = document.getElementById('contentSource');
const promptVariantInput = document.getElementById('promptVariant');
const minCharsInput = document.getElementById('minChars');
const maxCommentsInput = document.getElementById('maxComments');
const includeRepliesInput = document.getElementById('includeReplies');
const copyButton = document.getElementById('copy-button');
const copyOpenButton = document.getElementById('copy-open-button');
const statusEl = document.getElementById('status');
const optionsLink = document.getElementById('options-link');
const copyCheck = document.getElementById('copy-check');

let currentLang = DEFAULT_UI_LANGUAGE;
let currentVariant = DEFAULT_PROMPT_VARIANT;

function setStatus(text, isError) {
  statusEl.textContent = text;
  statusEl.style.color = isError ? '#c62828' : '#2e7d32';
}

function applyTranslations(lang) {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(lang, el.dataset.i18n);
  });
  document.querySelectorAll('.open-targets button').forEach((button) => {
    button.textContent = `${t(lang, 'buttonOpenPrefix')} ${LLM_TARGETS[button.dataset.target].label}`;
  });
}

// The popup shows this while it waits for the content script, which reports its
// own per-phase status on the page. Every mode that includes the transcript
// collects it first, so that is what is actually happening at this moment —
// saying "collecting comments" in transcript mode would just be wrong.
function collectingStatusKey() {
  return contentSourceInput.value === 'comments' ? 'statusCollecting' : 'statusCollectingTranscript';
}

// The comment-only filter inputs are pointless while collecting a transcript
// alone, so they follow the selected source instead of sitting there inert.
function syncCommentFieldsVisibility() {
  const relevant = contentSourceInput.value !== 'transcript';
  document.querySelectorAll('.comment-setting').forEach((el) => {
    el.style.display = relevant ? '' : 'none';
  });
}

async function loadForm() {
  const settings = await getSettings();
  currentLang = settings.uiLanguage;
  contentSourceInput.value = settings.contentSource;
  promptVariantInput.value = settings.promptVariant;
  currentVariant = settings.promptVariant;
  syncCommentFieldsVisibility();
  minCharsInput.value = settings.minChars;
  maxCommentsInput.value = settings.maxComments;
  includeRepliesInput.checked = settings.includeReplies;
  applyTranslations(currentLang);

  const favorite = LLM_TARGETS[settings.favoriteLLM];
  if (favorite) {
    copyOpenButton.dataset.target = settings.favoriteLLM;
    copyOpenButton.textContent = t(currentLang, 'buttonCopyOpen', favorite.label);
    copyOpenButton.style.display = 'block';
  }
}

// Open <LLM> only makes sense once a prompt was actually collected for the
// video on the active tab — otherwise it would silently reuse whatever
// prompt happens to be stored from a different video.
function setOpenButtonsEnabled(enabled) {
  document.querySelectorAll('.open-targets button').forEach((button) => {
    button.disabled = !enabled;
  });
  copyCheck.style.display = enabled ? 'inline' : 'none';
}

async function refreshOpenButtonsState() {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  setOpenButtonsEnabled(await hasLastPromptForVideo(activeTab?.url));
}

async function showLastErrorIfAny() {
  const lastError = await getLastError();
  if (!lastError) return;
  const time = new Date(lastError.at).toLocaleTimeString();
  setStatus(t(currentLang, 'statusLastError', time, lastError.message), true);
}

async function persistForm() {
  await saveSettings({
    contentSource: contentSourceInput.value,
    promptVariant: promptVariantInput.value,
    minChars: Number(minCharsInput.value) || 0,
    maxComments: Number(maxCommentsInput.value) || 1,
    includeReplies: includeRepliesInput.checked,
  });
}

[contentSourceInput, promptVariantInput, minCharsInput, maxCommentsInput, includeRepliesInput].forEach((el) => {
  el.addEventListener('change', persistForm);
});

contentSourceInput.addEventListener('change', syncCommentFieldsVisibility);

// "Custom" picked here before anything was written for it: go on with the variant
// that was selected, as the editor on the options page would start from it. Once
// there are own texts, only that editor changes what they are based on.
promptVariantInput.addEventListener('change', async () => {
  const previous = currentVariant;
  currentVariant = promptVariantInput.value;
  if (currentVariant !== CUSTOM_PROMPT_VARIANT || previous === CUSTOM_PROMPT_VARIANT) return;
  const { customPrompts } = await getSettings();
  if (Object.keys(customPrompts).length === 0) await saveSettings({ customPromptBase: previous });
});

optionsLink.addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// Copy only collects + copies + stores the prompt. Opening an LLM is a
// separate action below, so the user can open several LLMs from one Copy run
// without re-running collection each time.
copyButton.addEventListener('click', () =>
  runOnPage({ type: 'run-copy-for-llm' }, (result) => t(currentLang, 'statusDonePopup', result.what))
);

// Collecting, copying and opening all happen on the page: this popup closes as
// soon as it loses focus, which would cut the sequence short.
copyOpenButton.addEventListener('click', () =>
  runOnPage({ type: 'run-copy-and-open', target: copyOpenButton.dataset.target }, () =>
    t(currentLang, 'statusOpening')
  )
);

// Saves the form, has the content script of the active tab do `message`, and
// shows how it went.
async function runOnPage(message, successText) {
  copyButton.disabled = true;
  copyOpenButton.disabled = true;
  setStatus(t(currentLang, collectingStatusKey()), false);

  await persistForm();

  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab?.url?.includes('youtube.com/watch')) {
      const reason = t(currentLang, 'statusOpenYouTube');
      setStatus(reason, true);
      await saveLastError(reason);
      return;
    }

    const result = await chrome.tabs.sendMessage(activeTab.id, message);
    if (result?.ok) {
      setStatus(successText(result), false);
      setOpenButtonsEnabled(true);
    } else {
      setStatus(result?.reason || t(currentLang, 'statusCopyFailed'), true);
    }
  } catch (err) {
    console.error('[yt-llm popup] failed', err);
    const reason = t(currentLang, 'statusCopyRunFailed');
    setStatus(reason, true);
    await saveLastError(reason);
  } finally {
    copyButton.disabled = false;
    copyOpenButton.disabled = false;
  }
}

async function handleOpen(targetKey) {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const result = await openLLMTarget(targetKey, activeTab?.url);
  if (!result.ok && result.reason === 'no-text') {
    const message = t(currentLang, 'statusFirstCopy');
    setStatus(message, true);
    await saveLastError(message);
  } else if (!result.ok && result.reason === 'stale-video') {
    const message = t(currentLang, 'statusVideoChanged');
    setStatus(message, true);
    await saveLastError(message);
  } else if (!result.ok) {
    const message = t(currentLang, 'statusErrorGeneric');
    setStatus(message, true);
    await saveLastError(message);
  } else {
    setStatus(t(currentLang, 'statusOpening'), false);
  }
}

document.querySelectorAll('.open-targets button').forEach((button) => {
  button.addEventListener('click', () => handleOpen(button.dataset.target));
});

loadForm().then(showLastErrorIfAny);
refreshOpenButtonsState();
