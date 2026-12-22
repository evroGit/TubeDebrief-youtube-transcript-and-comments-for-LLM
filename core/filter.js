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

// What YouTube appends to an abbreviated count. Its interface language has
// nothing to do with ours, so the common ones are all listed. Left out on
// purpose: "B", a billion in English but a thousand in Turkish.
const LIKE_SUFFIXES = {
  k: 1e3, tsd: 1e3, тыс: 1e3, тис: 1e3, tys: 1e3, tis: 1e3, mil: 1e3, 千: 1e3, 천: 1e3,
  万: 1e4, 萬: 1e4, 만: 1e4,
  m: 1e6, mi: 1e6, mio: 1e6, mln: 1e6, млн: 1e6,
};

const PLAIN_NUMBER_RE = /^\d+$/;
// "1,234", "1.234.567", "1 234" — also the Indian "1,23,456".
const GROUPED_NUMBER_RE = /^\d{1,3}([.,'’ ])(?:\d{2,3}\1)*\d{3}$/;
const DECIMAL_NUMBER_RE = /^\d+[.,]\d{1,2}$/;

// YouTube's formatted like count as a number, or null when it isn't recognized.
// "1.234" is grouping while "1.2K" is a decimal: a count is a whole number, so a
// fraction only makes sense in front of a suffix.
function parseLikes(value) {
  const text = String(value ?? '')
    .replace(/[\u200e\u200f\u061c]/g, '') // invisible direction marks
    .replace(/\s+/g, ' ') // \s includes the no-break spaces
    .trim()
    .toLowerCase();
  const [, number, suffix] = text.match(/^(\d(?:[\d.,'’ ]*\d)?) ?(\p{L}*)\.?$/u) || [];
  if (!number) return null;

  if (suffix && !Object.hasOwn(LIKE_SUFFIXES, suffix)) return null;
  const multiplier = suffix ? LIKE_SUFFIXES[suffix] : 1;

  if (PLAIN_NUMBER_RE.test(number)) return Number(number) * multiplier;
  if (GROUPED_NUMBER_RE.test(number)) return Number(number.replace(/\D/g, '')) * multiplier;
  if (suffix && DECIMAL_NUMBER_RE.test(number)) {
    return Math.round(Number(number.replace(',', '.')) * multiplier);
  }
  return null;
}

// Likes and length differ by orders of magnitude and are both long-tailed, so
// each goes through a logarithm and is divided by the logarithm of a value that
// is already "a lot" for it:
//
//   score = ln(1 + likes) / ln(1 + 10000) + ln(1 + length) / ln(1 + 2000)
//
// Both terms then run from 0 to about 1, so neither can drown the other out:
// going from 10 to 100 likes adds as much as going from 100 to 1000. The scale is
// fixed rather than taken from the loaded comments, so a score doesn't change
// while more of them load. Unknown likes add nothing.
const MANY_LIKES = 10000;
const LONG_COMMENT_CHARS = 2000;

function balancedScore({ likeCount, length }) {
  return (
    Math.log1p(likeCount ?? 0) / Math.log1p(MANY_LIKES) +
    Math.log1p(length) / Math.log1p(LONG_COMMENT_CHARS)
  );
}

// Sort orders by `commentRanking`; `length` is also the fallback. Unknown likes
// go after a known zero.
const byLength = (a, b) => b.length - a.length;
const byLikes = (a, b) => (b.likeCount ?? -1) - (a.likeCount ?? -1) || byLength(a, b);
const COMMENT_ORDERS = {
  balanced: (a, b) => balancedScore(b) - balancedScore(a) || byLikes(a, b),
  likes: byLikes,
  length: byLength,
};

function ranksByLikes(settings) {
  return settings.commentRanking === 'balanced' || settings.commentRanking === 'likes';
}

// Many likes vouch for a comment that is too short on its own, so they lower
// minChars/minWords — to a fraction, not to zero: "First!" stays out however
// popular it is. Only where likes count at all.
const POPULAR_TIERS = [
  { likes: 1000, divisor: 10 },
  { likes: 100, divisor: 5 },
];

function lengthThresholds(likeCount, settings) {
  const tier = ranksByLikes(settings) && POPULAR_TIERS.find(({ likes }) => (likeCount ?? 0) >= likes);
  const divisor = tier ? tier.divisor : 1;
  return {
    minChars: Math.ceil(settings.minChars / divisor),
    minWords: Math.ceil(settings.minWords / divisor),
  };
}

// Applies minChars/minWords/emoji/link/empty checks and dedupes.
// `rawComments` is an array of { text, likes }, where likes is YouTube's own
// formatted string, e.g. "1.2K". It is parsed for ranking only and reaches the
// prompt as it was.
// Returns every match as { text, likes, likeCount, length }, best first, before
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

    const likes = raw?.likes || '0';
    const likeCount = parseLikes(likes);
    const { minChars, minWords } = lengthThresholds(likeCount, settings);

    if (withoutUrls.length < minChars) continue;
    // Longer than the whole budget: applyCommentLimits could never pick it, so
    // it must not count towards "enough collected" either.
    if (withoutUrls.length > settings.maxTotalChars) continue;
    if (countWords(withoutUrls) < minWords) continue;

    const dedupeKey = withoutUrls.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    candidates.push({ text: withoutUrls, likes, likeCount, length: withoutUrls.length });
  }

  return candidates.sort(COMMENT_ORDERS[settings.commentRanking] || COMMENT_ORDERS.length);
}

// The limits spend their budget from the best-ranked candidate down.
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
