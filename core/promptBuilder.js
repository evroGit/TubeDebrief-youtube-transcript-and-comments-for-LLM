// Builds the single large text blob to copy into an LLM chat.
// `template` is user-editable (options page) and supports placeholders
// {{videoTitle}}, {{videoUrl}}, {{count}}; the transcript and/or the numbered
// comment list are always appended after it, since that part is mechanical,
// not instructional. Label words ("Video:", "Link:", etc.) live inside the
// per-language template itself (see core/i18n.js), not in this logic.

// The replacement is a function because a replacement string has its own syntax:
// "$$" or "$&" in a video title would be interpreted instead of inserted. All
// placeholders are filled in one pass, so one that happens to be part of a title
// is left as it is.
function fillPromptTemplate(template, comments, videoInfo) {
  const values = {
    videoTitle: videoInfo?.title || '',
    videoUrl: videoInfo?.url || '',
    count: String(comments.length),
  };
  return template.replace(/\{\{(videoTitle|videoUrl|count)\}\}/g, (_match, name) => values[name]);
}

function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  return `${hours > 0 ? `${hours}:` : ''}${mm}:${String(secs).padStart(2, '0')}`;
}

// Caption segments are ~2-5 seconds each, which as one line per segment is
// mostly timestamps by volume and reads as noise to an LLM. Grouping them into
// paragraphs that start no more often than every `intervalSeconds` keeps a
// usable time reference at a fraction of the character cost.
//
// A chapter boundary always starts its own group, whatever the interval: the
// heading has to sit above the text it introduces, and with timestamps switched
// off the transcript would otherwise collapse into a single paragraph and lose
// the structure YouTube already worked out. Segments carry no chapter on a panel
// that has none, which reproduces the previous grouping exactly.
function groupTranscriptSegments(segments, intervalSeconds) {
  const groups = [];
  let current = null;
  let chapter = null;

  for (const segment of segments) {
    const start = intervalSeconds ? segment.seconds : null;
    const newChapter = segment.chapter && segment.chapter !== chapter ? segment.chapter : null;
    const intervalElapsed =
      Boolean(intervalSeconds) &&
      (start == null || current?.start == null || start - current.start >= intervalSeconds);

    if (!current || newChapter || intervalElapsed) {
      current = { start, chapter: newChapter, parts: [] };
      groups.push(current);
    }
    if (newChapter) chapter = newChapter;
    current.parts.push(segment.text);
  }

  return groups.map((group) => ({
    start: group.start,
    chapter: group.chapter,
    text: group.parts.join(' '),
  }));
}

// A run this long with no space in it is a script written without spaces (or a
// URL), not a word worth keeping whole.
const LONGEST_WORD_CHARS = 50;

// The longest prefix of `text` that fits into `maxChars` without splitting a
// word; empty when not even the first word fits.
function cutAtWord(text, maxChars) {
  if (maxChars <= 0) return '';
  if (text.length <= maxChars) return text;
  // Searching from maxChars itself, not one before it: a space right past the
  // cut means the last word fits whole.
  const lastSpace = text.lastIndexOf(' ', maxChars);
  const end = maxChars - lastSpace > LONGEST_WORD_CHARS ? maxChars : Math.max(lastSpace, 0);
  return text.slice(0, end).trimEnd();
}

// Fills the limit to the last word that fits, and says so in the text — a
// silently truncated transcript would have the LLM summarizing half a video as
// if it were the whole thing.
function formatTranscript(segments, settings, lang) {
  // The chapter heading and the timestamp are kept as a prefix of their
  // paragraph rather than as entries of their own, so the budget below counts
  // every character emitted and neither can be left without text after it.
  const paragraphs = groupTranscriptSegments(segments, settings.transcriptTimestampInterval).map(
    (group) => {
      const heading = group.chapter ? `## ${group.chapter}\n` : '';
      const timestamp = group.start == null ? '' : `[${formatTimestamp(group.start)}] `;
      return { prefix: heading + timestamp, text: group.text };
    }
  );

  const limit = settings.maxTranscriptChars;
  const kept = [];
  let totalChars = 0;
  let truncated = false;

  for (const { prefix, text } of paragraphs) {
    // One character is the newline that joins this paragraph to the next line.
    const available = limit - totalChars - prefix.length - 1;
    if (text.length > available) {
      // With timestamps switched off a paragraph is a whole chapter (or the
      // whole transcript), so stopping at its boundary could throw away nearly
      // everything. Keep the part of it that fits.
      const head = cutAtWord(text, available);
      if (head) kept.push(prefix + head);
      truncated = true;
      break;
    }
    kept.push(prefix + text);
    totalChars += prefix.length + text.length + 1;
  }

  if (truncated) {
    kept.push(t(lang, 'transcriptTruncated', limit));
  }

  return kept.join('\n');
}

function formatComments(comments) {
  return comments
    .map((comment, index) => `[${index + 1}] (👍 ${comment.likes}, ${comment.length} chars) ${comment.text}`)
    .join('\n');
}

// `parts` is { transcript: segments|null, comments: array }. Section headers are
// only added when both are present — with a single source the template's own
// closing line ("Below is the transcript:") already introduces it, so a
// comments-only prompt stays byte-identical to what this built before.
function buildPrompt(parts, videoInfo, template, settings, lang) {
  const comments = parts.comments || [];
  const header = fillPromptTemplate(template, comments, videoInfo).trim();

  const transcriptText = parts.transcript ? formatTranscript(parts.transcript, settings, lang) : '';
  const useSectionHeaders = Boolean(transcriptText) && comments.length > 0;

  const blocks = [];
  if (transcriptText) {
    blocks.push(useSectionHeaders ? `${t(lang, 'sectionTranscript')}\n${transcriptText}` : transcriptText);
  }
  if (comments.length > 0) {
    const list = formatComments(comments);
    blocks.push(useSectionHeaders ? `${t(lang, 'sectionComments', comments.length)}\n${list}` : list);
  }

  return [header, ...blocks].join('\n\n');
}
