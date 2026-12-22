// Local heuristic filter for YouTube comments. No network calls.

const EMOJI_ONLY_RE = /^[\s\p{Extended_Pictographic}\p{Emoji_Presentation}‍️]+$/u;
const URL_ONLY_RE = /^\s*(https?:\/\/|www\.)\S+\s*$/i;
const URL_RE = /https?:\/\/\S+/gi;

function stripUrls(text) {
  return text.replace(URL_RE, '').trim();
}

// Splitting on whitespace would count a whole Japanese, Chinese or Thai comment
// as a single word. Created once: constructing a segmenter is far more expensive
// than using it, and this runs over every loaded comment on every scroll.
const WORD_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'word' });

function countWords(text) {
  let count = 0;
  for (const segment of WORD_SEGMENTER.segment(text)) {
    if (segment.isWordLike) count += 1;
  }
  return count;
}

function isEmojiOnly(text) {
  return EMOJI_ONLY_RE.test(text);
}

function isLinkOnly(text) {
  return URL_ONLY_RE.test(text);
}

// Applies minChars/minWords/emoji/link/empty checks and dedupes.
// `rawComments` is an array of { text, likes } (likes is YouTube's own
// formatted string, e.g. "1.2K", kept as-is to avoid locale-specific parsing).
// Returns every match as { text, likes, length }, longest first, before
// maxComments/maxTotalChars are spent — the collector needs that full volume to
// tell when it has loaded enough.
function selectCommentCandidates(rawComments, settings) {
  const seen = new Set();
  const candidates = [];

  for (const raw of rawComments) {
    const text = (raw?.text || '').trim().replace(/\s+/g, ' ');
    if (!text) continue;
    if (isEmojiOnly(text)) continue;
    if (isLinkOnly(text)) continue;

    const withoutUrls = stripUrls(text);
    if (!withoutUrls) continue;

    if (withoutUrls.length < settings.minChars) continue;
    // Longer than the whole budget: applyCommentLimits could never pick it, so
    // it must not count towards "enough collected" either.
    if (withoutUrls.length > settings.maxTotalChars) continue;
    if (countWords(withoutUrls) < settings.minWords) continue;

    const dedupeKey = withoutUrls.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    candidates.push({ text: withoutUrls, likes: raw?.likes || '0', length: withoutUrls.length });
  }

  return candidates.sort((a, b) => b.length - a.length);
}

// Length is the proxy for substance this filter selects on, so the limits spend
// their budget from the longest candidate down.
function applyCommentLimits(candidates, settings) {
  const result = [];
  let totalChars = 0;

  for (const comment of candidates) {
    if (result.length >= settings.maxComments) break;
    if (totalChars + comment.length > settings.maxTotalChars) continue;
    result.push(comment);
    totalChars += comment.length;
  }

  return result;
}

function filterComments(rawComments, settings) {
  return applyCommentLimits(selectCommentCandidates(rawComments, settings), settings);
}
