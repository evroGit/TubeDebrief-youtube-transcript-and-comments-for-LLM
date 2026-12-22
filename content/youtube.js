// Injects "Copy" + per-LLM "Open" buttons on YouTube watch pages.
// Copy runs the collect -> filter -> build prompt -> copy pipeline once and
// stores the result; each Open button reuses that stored prompt, so opening
// several different LLMs never re-runs collection. "Copy → <LLM>" is both in one
// click, for the LLM chosen as the favourite in the options.

const WRAPPER_ID = 'yt-llm-wrapper';
const COPY_BUTTON_ID = 'yt-llm-copy-button';
const COPY_OPEN_BUTTON_ID = 'yt-llm-copy-open-button';
const COPY_CHECK_ID = 'yt-llm-copy-check';
const STATUS_ID = 'yt-llm-copy-status';
const OPEN_TARGETS = ['chatgpt', 'claude', 'gemini', 'perplexity', 'deepseek'];
const OPEN_BUTTON_CLASS = 'yt-llm-open-button';

// The script is loaded on every YouTube page, and YouTube keeps the previous
// page's DOM around (hidden) after an in-page navigation. Generic names such as
// ytd-menu-renderer#menu or #title also exist on video cards and playlists
// there, so everything is looked up inside the watch page only.
const WATCH_ROOT = ':is(ytd-watch-flexy, ytd-watch-grid, ytd-watch-metadata)';

// Reasons to abandon a run midway. Unlike a failed source, these are never
// softened into a partial result.
const VIDEO_CHANGED = 'video-changed';
const CONTEXT_INVALIDATED = 'context-invalidated';

const ABORT_NOTICE_MS = 8000;

let mounting = false;

// Kept outside of storage because it is needed exactly when storage is gone:
// to report an invalidated extension context.
let uiLanguage = DEFAULT_UI_LANGUAGE;

// The Copy run in progress, as { videoId, promise }, or null.
let currentRun = null;

// The same for "Copy → <LLM>", which includes a Copy run and the opening.
let currentCopyOpen = null;

// The video the status line was last written for.
let statusVideoId = null;

// The last video that was on screen. Tracked rather than read from the URL when
// a navigation starts: on Back/Forward the URL has already changed by then.
let shownVideoId = null;

// null anywhere but on a watch page, so leaving it counts as a video change.
function currentVideoId() {
  return location.pathname === '/watch' ? extractVideoId(location.href) : null;
}

function getVideoInfo() {
  const titleNode = document.querySelector(
    `h1.ytd-watch-metadata yt-formatted-string, ${WATCH_ROOT} #title h1`
  );
  return {
    title: titleNode?.textContent?.trim() || document.title,
    url: location.href,
  };
}

function setStatus(text, isError) {
  const status = document.getElementById(STATUS_ID);
  if (!status) return;
  statusVideoId = currentVideoId();
  status.textContent = text;
  status.style.color = isError ? '#e33' : '#3aa757';
}

// For a message about a video that is no longer on screen: it has to be seen,
// but must not stay behind as if it described the new one.
function setTemporaryStatus(text) {
  setStatus(text, true);
  setTimeout(() => {
    if (document.getElementById(STATUS_ID)?.textContent === text) setStatus('', false);
  }, ABORT_NOTICE_MS);
}

// The icon and badge are a convenience, so failing to update them must never
// fail the run. sendMessage throws synchronously once the extension has been
// reloaded, and rejects when nobody is listening.
function sendProgress(status, filtered) {
  try {
    chrome.runtime.sendMessage({ type: 'progress-update', status, filtered })?.catch(() => {});
  } catch (err) {
    console.warn('[yt-llm] progress update failed', err?.message);
  }
}

// After the extension is updated or reloaded, content scripts in already open
// tabs keep running but lose every chrome.* API, including storage.
function isContextInvalidated(err) {
  return !chrome.runtime?.id || /context.invalidated/i.test(err?.message || '');
}

function openButtonStyle() {
  return [
    'margin-left:6px',
    'padding:0 10px',
    'height:30px',
    'border-radius:15px',
    'border:1px solid #ccc',
    'background:#fff',
    'color:#065fd4',
    'font-size:12px',
    'font-weight:500',
    'cursor:pointer',
  ].join(';');
}

// Labels are baked in at mount time from the language saved at that moment;
// if the user changes the language later, a YouTube tab already open needs a
// reload to pick it up (documented limitation, not worth a live-sync layer).
function createWrapper(lang) {
  const wrapper = document.createElement('span');
  wrapper.id = WRAPPER_ID;
  wrapper.style.cssText = 'display:inline-flex;align-items:center;flex-wrap:wrap;';

  const copyButton = document.createElement('button');
  copyButton.id = COPY_BUTTON_ID;
  copyButton.style.cssText = [
    'margin-left:8px',
    'padding:0 16px',
    'height:36px',
    'border-radius:18px',
    'border:none',
    'background:#065fd4',
    'color:#fff',
    'font-size:14px',
    'font-weight:500',
    'cursor:pointer',
  ].join(';');

  const copyLabel = document.createElement('span');
  copyLabel.textContent = t(lang, 'buttonCopy');
  copyButton.appendChild(copyLabel);

  const copyCheck = document.createElement('span');
  copyCheck.id = COPY_CHECK_ID;
  copyCheck.textContent = ' ✓';
  copyCheck.style.cssText = 'display:none;color:#fff;font-weight:700;';
  copyButton.appendChild(copyCheck);

  copyButton.addEventListener('click', onCopyClick);
  wrapper.appendChild(copyButton);

  // Always created, shown only once a favourite is chosen: see syncCopyOpenButton.
  const copyOpenButton = document.createElement('button');
  copyOpenButton.id = COPY_OPEN_BUTTON_ID;
  copyOpenButton.style.cssText = `${copyButton.style.cssText};display:none;`;
  copyOpenButton.addEventListener('click', () => onCopyOpenClick(copyOpenButton.dataset.target));
  wrapper.appendChild(copyOpenButton);

  for (const targetKey of OPEN_TARGETS) {
    const label = LLM_TARGETS[targetKey].label;
    const openButton = document.createElement('button');
    openButton.classList.add(OPEN_BUTTON_CLASS);
    openButton.textContent = `${t(lang, 'buttonOpenPrefix')} ${label}`;
    openButton.style.cssText = `${openButtonStyle()};opacity:0.5;cursor:default;`;
    openButton.disabled = true;
    openButton.addEventListener('click', () => onOpenClick(targetKey));
    wrapper.appendChild(openButton);
  }

  const status = document.createElement('span');
  status.id = STATUS_ID;
  status.style.cssText = 'margin-left:10px;font-size:13px;vertical-align:middle;';
  wrapper.appendChild(status);

  return wrapper;
}

function syncCopyOpenButton(targetKey) {
  const button = document.getElementById(COPY_OPEN_BUTTON_ID);
  if (!button) return;
  const target = LLM_TARGETS[targetKey];
  button.style.display = target ? '' : 'none';
  if (!target) return;
  button.dataset.target = targetKey;
  button.textContent = t(uiLanguage, 'buttonCopyOpen', target.label);
}

// Reflects whether a prompt has actually been collected for the video
// currently on screen: enables/disables the Open buttons accordingly and
// shows/hides the checkmark on Copy. Called on mount, after navigating to a
// different video, and right after a successful Copy.
async function refreshButtonState() {
  const wrapper = document.getElementById(WRAPPER_ID);
  if (!wrapper) return;

  const matched = await hasLastPromptForVideo(location.href);

  wrapper.querySelectorAll(`.${OPEN_BUTTON_CLASS}`).forEach((button) => {
    button.disabled = !matched;
    button.style.opacity = matched ? '1' : '0.5';
    button.style.cursor = matched ? 'pointer' : 'default';
  });

  const copyCheck = document.getElementById(COPY_CHECK_ID);
  if (copyCheck) copyCheck.style.display = matched ? 'inline' : 'none';
}

// The collectors' sentinels are keys, not sentences; these are the sentences.
const SOURCE_ERROR_KEYS = {
  [TRANSCRIPT_UNAVAILABLE]: 'statusNoTranscript',
  [TRANSCRIPT_PANEL_BLOCKED]: 'statusTranscriptBlocked',
  [COMMENTS_NOT_FOUND]: 'statusCommentsNotFound',
};

// Runs the collectors the current contentSource asks for. The transcript is
// collected first: it opens a side panel, whereas comment collection scrolls
// the page, and doing it the other way round would fight over scroll position.
//
// In 'both' mode one missing source is not fatal — a video without captions
// still has comments worth collecting, and a transcript is worth keeping when
// the comments fail — so it degrades to the other one and reports what was left
// out. Only the requested-and-nothing-collected case is an error.
//
// `checkActive` throws when the whole run has to stop (see runCopy).
async function collectSources(settings, lang, checkActive) {
  const wantTranscript = settings.contentSource !== 'comments';
  const wantComments = settings.contentSource !== 'transcript';

  let transcript = null;
  let transcriptUnavailable = false;
  let commentsUnavailable = false;
  // What to tell the user about each failed source if nothing at all comes back.
  const failures = [];

  if (wantTranscript) {
    setStatus(t(lang, 'statusCollectingTranscript'), false);
    try {
      transcript = await collectTranscript({
        checkActive,
        onProgress: ({ segments }) => {
          setStatus(t(lang, 'statusCollectingTranscript'), false);
          sendProgress('collecting', segments);
        },
      });
    } catch (err) {
      const noTranscript =
        err?.message === TRANSCRIPT_UNAVAILABLE || err?.message === TRANSCRIPT_PANEL_BLOCKED;
      if (!noTranscript || !wantComments) throw err;
      // 'both' mode: carry on with comments alone. If they do turn up, the
      // status line reports the successful copy and the specific reason stays in
      // the console; if they don't, the user needs to see it.
      console.warn('[yt-llm] continuing without a transcript:', err.message);
      transcriptUnavailable = true;
      failures.push(SOURCE_ERROR_KEYS[err.message]);
    }
  }

  let comments = [];
  if (wantComments) {
    setStatus(t(lang, 'statusCollecting'), false);
    try {
      const rawComments = await collectComments(settings, {
        checkActive,
        onProgress: ({ raw, filtered }) => {
          setStatus(t(lang, 'statusCollectingProgress', raw, filtered), false);
          sendProgress('collecting', filtered);
        },
      });
      comments = filterComments(rawComments, settings);
    } catch (err) {
      const aborted = err?.message === VIDEO_CHANGED || err?.message === CONTEXT_INVALIDATED;
      const nothingElse = !transcript && !(transcriptUnavailable && SOURCE_ERROR_KEYS[err?.message]);
      if (aborted || nothingElse) throw err;
      console.warn('[yt-llm] continuing without comments:', err?.message);
      commentsUnavailable = true;
      failures.push(SOURCE_ERROR_KEYS[err?.message]);
    }
    if (comments.length === 0 && !commentsUnavailable) failures.push('statusNoComments');
  }

  return { transcript, comments, transcriptUnavailable, commentsUnavailable, failures };
}

// Which template to use and what to tell the user, based on what actually came
// back rather than on what was requested.
function describeCollected(parts, lang) {
  const hasTranscript = Boolean(parts.transcript);
  const hasComments = parts.comments.length > 0;

  if (hasTranscript && hasComments) {
    return { source: 'both', what: t(lang, 'collectedBoth', parts.comments.length) };
  }
  if (hasTranscript) {
    const what = parts.commentsUnavailable
      ? `${t(lang, 'collectedTranscript')} (${t(lang, 'noticeCommentsUnavailable')})`
      : t(lang, 'collectedTranscript');
    return { source: 'transcript', what };
  }
  const what = parts.transcriptUnavailable
    ? `${t(lang, 'collectedComments', parts.comments.length)} (${t(lang, 'noticeTranscriptUnavailable')})`
    : t(lang, 'collectedComments', parts.comments.length);
  return { source: 'comments', what };
}

// The URL changes before the page content does, so right after a navigation the
// DOM may still show the previous video's title. Waits for the watch page to
// catch up, using the video id YouTube puts on it; goes on if it isn't there.
async function waitForVideoPage(videoId, checkActive) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const shownId = document.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
    if (!shownId || shownId === videoId) return;
    await sleep(250);
    checkActive();
  }
}

// Shows the error on the page and the icon, and returns the result for the
// popup. Storing it is best-effort: the run has already failed for its own
// reason, which is the one worth reporting.
async function reportFailure(message) {
  setStatus(message, true);
  sendProgress('error');
  try {
    await saveLastError(message);
  } catch (err) {
    console.warn('[yt-llm] could not store the error', err?.message);
  }
  return { ok: false, reason: message };
}

function reportCopyError(err, videoId) {
  // Checked first and handled without any chrome.* call: none of them work here.
  if (isContextInvalidated(err)) {
    const message = t(uiLanguage, 'statusExtensionReloaded');
    setStatus(message, true);
    return { ok: false, reason: message };
  }

  // Whatever failed, it failed for a video that is gone. Not stored as the last
  // error and not put on the icon, since both would be read as the new video's.
  if (currentVideoId() !== videoId) {
    const message = t(uiLanguage, 'statusVideoChangedWhileCollecting');
    setTemporaryStatus(message);
    sendProgress('clear');
    return { ok: false, reason: message };
  }

  console.error('[yt-llm] collect failed', err);
  const message = SOURCE_ERROR_KEYS[err?.message]
    ? t(uiLanguage, SOURCE_ERROR_KEYS[err.message])
    : err?.message || t(uiLanguage, 'statusErrorGeneric');
  return reportFailure(message);
}

// One collect -> build -> copy -> store run for `videoId`. Never rejects.
async function runCopy(videoId) {
  // The button may be missing: the popup can start a run before it is mounted.
  const button = document.getElementById(COPY_BUTTON_ID);

  const checkActive = () => {
    if (isContextInvalidated()) throw new Error(CONTEXT_INVALIDATED);
    if (currentVideoId() !== videoId) throw new Error(VIDEO_CHANGED);
  };

  try {
    if (button) button.disabled = true;
    checkActive();
    sendProgress('collecting', 0);

    const settings = await getSettings();
    const lang = settings.uiLanguage;
    uiLanguage = lang;

    // Taken before collecting, so that the prompt can only ever be labelled with
    // the video it was collected from.
    await waitForVideoPage(videoId, checkActive);
    checkActive();
    const videoInfo = getVideoInfo();

    const parts = await collectSources(settings, lang, checkActive);
    checkActive();

    if (!parts.transcript && parts.comments.length === 0) {
      // One sentence per requested source: naming only the comments would hide
      // that the transcript was tried too, and why it failed.
      const reasons = parts.failures.map((key) => t(lang, key).replace(/\.$/, ''));
      return await reportFailure(reasons.join('. '));
    }

    const { source, what } = describeCollected(parts, lang);
    const prompt = buildPrompt(parts, videoInfo, promptTemplateFor(settings, source), settings, lang);
    const copied = await copyTextToClipboard(prompt);
    checkActive();
    if (!copied) return await reportFailure(t(lang, 'statusCopyFailed'));

    await saveLastPrompt(prompt, videoInfo.url, settings);
    await clearLastError();
    await refreshButtonState();

    // Copied and stored correctly, but if the user has moved on in the meantime,
    // "done" would be shown for a video nothing was collected for.
    if (currentVideoId() === videoId) {
      setStatus(t(lang, 'statusDone', what), false);
      sendProgress('done', parts.comments.length);
    } else {
      setStatus('', false);
      sendProgress('clear');
    }
    return { ok: true, what };
  } catch (err) {
    return await reportCopyError(err, videoId);
  } finally {
    if (button) button.disabled = false;
  }
}

// Entry point for both the on-page button and the popup. Two runs would fight
// over the scroll position and the clipboard, so a repeated call joins the run
// in progress and gets its result.
async function onCopyClick() {
  // A run for a video that has been navigated away from is already aborting;
  // wait it out instead of reporting its failure for the new video.
  while (currentRun && currentRun.videoId !== currentVideoId()) await currentRun.promise;

  if (!currentRun) {
    const videoId = currentVideoId();
    if (!videoId) return { ok: false, reason: t(uiLanguage, 'statusOpenYouTube') };

    const promise = runCopy(videoId).finally(() => {
      currentRun = null;
    });
    currentRun = { videoId, promise };
  }
  return currentRun.promise;
}

// Entry point of "Copy → <LLM>", for the page and the popup. As with Copy, a
// repeated call joins the one in progress, so it can't open a second tab.
async function onCopyOpenClick(targetKey) {
  while (currentCopyOpen && currentCopyOpen.videoId !== currentVideoId()) await currentCopyOpen.promise;

  if (!currentCopyOpen) {
    const videoId = currentVideoId();
    if (!videoId) return { ok: false, reason: t(uiLanguage, 'statusOpenYouTube') };

    const promise = copyAndOpen(targetKey, videoId).finally(() => {
      currentCopyOpen = null;
    });
    currentCopyOpen = { videoId, promise };
  }
  return currentCopyOpen.promise;
}

// Collects and copies unless an up-to-date prompt is there already, then opens
// the LLM. Anything that goes wrong is shown and returned, and nothing is opened.
// Never rejects.
async function copyAndOpen(targetKey, videoId) {
  const button = document.getElementById(COPY_OPEN_BUTTON_ID);

  // Nothing is stored as the last error: it would be read as the new video's.
  const videoChanged = () => {
    const reason = t(uiLanguage, 'statusVideoChanged');
    setTemporaryStatus(reason);
    return { ok: false, reason };
  };

  try {
    if (button) button.disabled = true;

    // A plain Copy may be running already. Its prompt will do if the settings
    // haven't changed since it started, which the check below finds out.
    if (currentRun?.videoId === videoId) {
      const joined = await currentRun.promise;
      if (!joined.ok) return joined;
    }

    const reusable = await hasReusablePrompt(videoId, await getSettings());
    if (currentVideoId() !== videoId) return videoChanged();
    if (!reusable) {
      const result = await onCopyClick();
      if (!result.ok) return result;
      // A run that had copied its prompt before the user moved on is a success
      // for Copy, but the tab would open over another video.
      if (currentVideoId() !== videoId) return videoChanged();
    }

    const opened = await openTarget(targetKey);
    if (opened.ok) setStatus(t(uiLanguage, 'statusOpening'), false);
    return opened;
  } catch (err) {
    return reportOpenError(err);
  } finally {
    if (button) button.disabled = false;
  }
}

function reportOpenError(err) {
  console.error('[yt-llm] open failed', err);
  const reason = t(uiLanguage, isContextInvalidated(err) ? 'statusExtensionReloaded' : 'statusErrorGeneric');
  setStatus(reason, true);
  return { ok: false, reason };
}

async function onOpenClick(targetKey) {
  try {
    await openTarget(targetKey);
  } catch (err) {
    reportOpenError(err);
  }
}

async function openTarget(targetKey) {
  const settings = await getSettings();
  const lang = settings.uiLanguage;
  const result = await openLLMTarget(targetKey, location.href);
  if (result.ok) return result;

  const REASON_KEYS = { 'no-text': 'statusFirstCopy', 'stale-video': 'statusVideoChanged' };
  const message = t(lang, REASON_KEYS[result.reason] || 'statusErrorGeneric');
  setStatus(message, true);
  await saveLastError(message);
  return { ok: false, reason: message };
}

async function mountButton() {
  if (document.getElementById(WRAPPER_ID) || mounting) return;

  const anchor =
    document.querySelector(`${WATCH_ROOT} #top-level-buttons-computed`) ||
    document.querySelector(`${WATCH_ROOT} ytd-menu-renderer#menu`);
  if (!anchor) return;

  mounting = true;
  try {
    const settings = await getSettings();
    uiLanguage = settings.uiLanguage;
    if (document.getElementById(WRAPPER_ID) || !currentVideoId()) return;
    anchor.appendChild(createWrapper(settings.uiLanguage));
    syncCopyOpenButton(settings.favoriteLLM);
    // Only reached the first time the wrapper is actually created for this
    // page — cheap, so no need to gate it further.
    await refreshButtonState();
  } finally {
    mounting = false;
  }
}

// YouTube is a SPA; watch pages load without a full page reload, possibly in a
// tab opened on the home page or a channel — hence the manifest matches all of
// youtube.com, while everything here is gated on /watch. So poll for the
// action-bar anchor and re-mount after in-page navigation. This fires on every
// DOM mutation, so it stays a plain (cheap, early-returning) mount — no storage
// reads here.
const observer = new MutationObserver(() => {
  if (location.pathname === '/watch') mountButton();
});
observer.observe(document.documentElement, { childList: true, subtree: true });

// The panel still holds the video being left at this point, which is the only
// moment its transcript can be told apart from the next one's.
document.addEventListener('yt-navigate-start', () => {
  if (shownVideoId) rememberTranscriptOwner(shownVideoId);
});

// yt-navigate-finish fires once per actual video change (not per DOM
// mutation), so it's the right place to force a re-check: the wrapper may
// already exist (YouTube reused the anchor across the navigation), which
// would make mountButton() a no-op that skips its internal refresh above.
document.addEventListener('yt-navigate-finish', () => {
  if (location.pathname === '/watch') {
    shownVideoId = currentVideoId();
    // The wrapper may have been carried over with the previous video's "Done".
    // A status already written for the new video (an aborted run, a new Copy) stays.
    if (statusVideoId !== shownVideoId) setStatus('', false);
    mountButton().then(refreshButtonState);
    sendProgress('clear');
  }
});

if (location.pathname === '/watch') {
  shownVideoId = currentVideoId();
  mountButton().then(refreshButtonState);
}

// A tab opened on another page mounts nothing yet, but may already have to
// answer the popup in the user's language.
getSettings()
  .then((settings) => {
    uiLanguage = settings.uiLanguage;
  })
  .catch(() => {});

// Unlike the language, the favourite is worth following live: right after it is
// chosen in the options, the button is looked for in the tab that is already open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.favoriteLLM) syncCopyOpenButton(changes.favoriteLLM.newValue);
});

// Lets the popup's buttons trigger the same pipeline as the in-page ones, without
// duplicating the collection logic. "Copy → <LLM>" in particular has to finish
// here: the popup may be closed long before the collection is over.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'run-copy-for-llm') {
    onCopyClick().then((result) => sendResponse?.(result));
    return true;
  }
  if (message?.type === 'run-copy-and-open') {
    onCopyOpenClick(message.target).then((result) => sendResponse?.(result));
    return true;
  }
});
