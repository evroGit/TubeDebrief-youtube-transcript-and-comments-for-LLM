// Prompt variants: what the LLM is asked to do with the collected text.
// Requires core/i18n.js (DEFAULT_UI_LANGUAGE, DEFAULT_CONTENT_SOURCE).
//
// A prompt is assembled from three parts instead of being written out for every
// variant × source × language:
//   intro   — what the material is and its quirks; depends on the source only
//   task    — what to do with it; depends on the variant
//   closing — the line that leads over to the collected text; source only
// Placeholders are filled in later, by core/promptBuilder.js.

const DEFAULT_PROMPT_VARIANT = 'standard';

// The user's own text. Not in VARIANT_TASKS: it lives in settings.customPrompts.
const CUSTOM_PROMPT_VARIANT = 'custom';

const PROMPT_INTROS = {
  comments: {
    ru: `Ты анализируешь комментарии под YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}`,

    en: `You are analyzing comments under a YouTube video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}`,

    de: `Du analysierst Kommentare unter einem YouTube-Video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}`,
  },
  transcript: {
    ru: `Ты анализируешь транскрипт (субтитры) YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации, ошибки в словах и именах, разбиение фраз не по смыслу. Учитывай это и не цитируй дословно явные ошибки распознавания.
Строки, начинающиеся с "## ", — это названия глав, заданные автором видео, а не произнесённый текст; используй их как готовую структуру.`,

    en: `You are analyzing the transcript (captions) of a YouTube video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation, misheard words and names, and phrases split at odd places. Take that into account and don't quote obvious recognition errors verbatim.
Lines starting with "## " are the video's own chapter titles rather than spoken words — use them as a ready-made outline.`,

    de: `Du analysierst das Transkript (die Untertitel) eines YouTube-Videos.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen, falsch erkannte Wörter und Namen sowie unsinnig getrennte Sätze sind möglich. Berücksichtige das und zitiere offensichtliche Erkennungsfehler nicht wörtlich.
Zeilen, die mit "## " beginnen, sind die Kapiteltitel des Videos selbst und kein gesprochener Text — nutze sie als vorgegebene Gliederung.`,
  },
  both: {
    ru: `Ты анализируешь YouTube-видео: его транскрипт (субтитры) и комментарии под ним.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации и ошибки в словах и именах. Учитывай это.
Строки, начинающиеся с "## ", — это названия глав, заданные автором видео, а не произнесённый текст.
Комментарии отобраны локальным фильтром по числу лайков и/или длине — это не все комментарии под видео, а только {{count}} из них.`,

    en: `You are analyzing a YouTube video: its transcript (captions) and the comments under it.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation and misheard words and names. Take that into account.
Lines starting with "## " are the video's own chapter titles rather than spoken words.
The comments were picked by a local filter based on likes and/or length — not every comment under the video, only {{count}} of them.`,

    de: `Du analysierst ein YouTube-Video: sein Transkript (die Untertitel) und die Kommentare darunter.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen und falsch erkannte Wörter und Namen sind möglich. Berücksichtige das.
Zeilen, die mit "## " beginnen, sind die Kapiteltitel des Videos selbst und kein gesprochener Text.
Die Kommentare wurden von einem lokalen Filter nach Likes und/oder Länge ausgewählt — nicht alle Kommentare unter dem Video, sondern nur {{count}} davon.`,
  },
};

const PROMPT_CLOSINGS = {
  comments: {
    ru: 'Ниже {{count}} комментариев:',
    en: 'Below are {{count}} comments:',
    de: 'Es folgen {{count}} Kommentare:',
  },
  transcript: {
    ru: 'Ниже транскрипт:',
    en: 'Below is the transcript:',
    de: 'Es folgt das Transkript:',
  },
  both: {
    ru: 'Ниже транскрипт и комментарии:',
    en: 'Below are the transcript and the comments:',
    de: 'Es folgen Transkript und Kommentare:',
  },
};

// The standard task differs by source in substance, not just in wording, so it is
// the only one written out for each of them.
const STANDARD_TASKS = {
  comments: {
    ru: `Выдели среди комментариев:
- содержательные комментарии по теме видео;
- личный опыт и личные истории авторов;
- тематические наблюдения и мнения по существу.

Отбрось при анализе:
- короткие и бессодержательные реплики;
- generic-похвалу без содержания ("круто", "супер видео" и т.п.);
- оффтоп, не относящийся к теме видео.

В ответе верни (на русском):
1. Общий summary обсуждения в комментариях.
2. Лучшие комментарии (переведи на русский, если нужно) и краткий summary под каждым из комментариев.`,

    en: `Highlight among the comments:
- substantive comments related to the video's topic;
- personal experience and personal stories from the authors;
- thematic observations and opinions of substance.

Discard from the analysis:
- short and uninformative remarks;
- generic praise with no content ("great video", "awesome", etc.);
- off-topic remarks unrelated to the video.

In your answer return:
1. An overall summary of the discussion in the comments.
2. The best comments (translate to English if needed) with a short summary under each one.`,

    de: `Hebe unter den Kommentaren hervor:
- inhaltsreiche Kommentare zum Thema des Videos;
- persönliche Erfahrungen und persönliche Geschichten der Autoren;
- thematische Beobachtungen und inhaltliche Meinungen.

Verwirf bei der Analyse:
- kurze und nichtssagende Bemerkungen;
- generisches Lob ohne Inhalt ("tolles Video", "super" usw.);
- Off-Topic-Kommentare, die nichts mit dem Video zu tun haben.

Gib in deiner Antwort zurück:
1. Eine Gesamtzusammenfassung der Diskussion in den Kommentaren.
2. Die besten Kommentare (bei Bedarf ins Deutsche übersetzen) mit einer kurzen Zusammenfassung zu jedem.`,
  },
  transcript: {
    ru: `В ответе верни:
1. Очень краткое summary: о чём видео и какие в нём основные тезисы.
2. Разбор по смысловым блокам — с таймкодами, если они есть в транскрипте, если нет таймкодов, то кратко изложи содержание в 20 пунктах.
3. Самые главные выводы, факты и цифры.`,

    en: `In your answer return:
1. A very short summary: what the video is about and its main points.
2. A breakdown by topic — with timestamps, if the transcript has timestamps, otherwise, briefly outline the content in 20 points.
3. The key conclusions, facts and figures.`,

    de: `Gib in deiner Antwort zurück (auf Deutsch):
1. Eine sehr kurze Zusammenfassung: worum es im Video geht und welche Kernaussagen es enthält.
2. Eine Gliederung nach Sinnabschnitten — mit Zeitmarken, sofern das Transkript welche Zeitmarken enthält_ andernfalls den Inhalt in maximal 20 Punkten zusammenfassen.
3. Die wichtigsten Schlussfolgerungen, Fakten und Zahlen.`,
  },
  both: {
    ru: `В ответе верни:
1. Краткое summary самого видео по транскрипту.
2. Summary обсуждения в комментариях.
3. Где комментарии дополняют, уточняют или опровергают сказанное в видео.
4. Лучшие комментарии с краткой пометкой, почему каждый из них важен.`,

    en: `In your answer return:
1. A short summary of the video itself, based on the transcript.
2. A summary of the discussion in the comments.
3. Where the comments add to, refine, or contradict what the video says.
4. The best comments, each with a short note on why it matters.`,

    de: `Gib in deiner Antwort zurück:
1. Eine kurze Zusammenfassung des Videos selbst anhand des Transkripts.
2. Eine Zusammenfassung der Diskussion in den Kommentaren.
3. Wo die Kommentare das Gesagte ergänzen, präzisieren oder widerlegen.
4. Die besten Kommentare mit einer kurzen Notiz, warum sie jeweils wichtig sind.`,
  },
};

// What the other tasks are about. In the genitive for ru and de: every task below
// is phrased to take that case.
const TASK_SUBJECTS = {
  comments: { ru: 'комментариев', en: 'the comments', de: 'der Kommentare' },
  transcript: { ru: 'видео', en: 'the video', de: 'des Videos' },
  both: { ru: 'видео и комментариев', en: 'the video and the comments', de: 'des Videos und der Kommentare' },
};

// Whose words these are. Without it an LLM readily puts a commenter's opinion in
// the video's mouth. A transcript alone has nothing to mix up.
const SOURCE_CAVEATS = {
  comments: {
    ru: 'У тебя есть только комментарии, а не само видео: не приписывай видео то, о чём говорят комментаторы.',
    en: 'You only have the comments, not the video itself: do not attribute to the video what the commenters say.',
    de: 'Dir liegen nur die Kommentare vor, nicht das Video selbst: Schreibe dem Video nichts zu, was die Kommentierenden sagen.',
  },
  both: {
    ru: 'Не смешивай сказанное в видео со словами комментаторов: всегда указывай, откуда взята мысль.',
    en: 'Keep what is said in the video apart from what the commenters say: always make clear where a point comes from.',
    de: 'Vermische das im Video Gesagte nicht mit den Aussagen der Kommentierenden: Mache immer klar, woher ein Gedanke stammt.',
  },
};

const VARIANT_TASKS = {
  summary: {
    ru: (subject) => `Сделай краткое содержание ${subject}. В ответе верни (на русском):
1. Суть в 2–3 предложениях.
2. От 5 до 7 главных тезисов, каждый одним предложением.
3. Главный вывод одной фразой.

Пиши сжато, без вступлений и повторов. Не добавляй того, чего нет в материале.`,

    en: (subject) => `Write a brief summary of ${subject}. In your answer return (in English):
1. The essence in 2–3 sentences.
2. The 5 to 7 main points, one sentence each.
3. The main takeaway in a single phrase.

Be concise, with no preamble or repetition. Do not add anything that is not in the material.`,

    de: (subject) => `Erstelle eine Kurzfassung ${subject}. Gib in deiner Antwort zurück (auf Deutsch):
1. Das Wesentliche in 2–3 Sätzen.
2. Die 5 bis 7 wichtigsten Punkte, je ein Satz.
3. Das Fazit in einem einzigen Satz.

Schreibe knapp, ohne Einleitung und Wiederholungen. Füge nichts hinzu, was nicht im Material steht.`,
  },

  notes: {
    ru: (subject) => `Составь подробный конспект ${subject}, по которому можно разобраться в теме, не обращаясь к оригиналу. В ответе верни (на русском):
1. Тематические разделы с заголовками, в каждом — ключевые мысли списком, с примерами, цифрами и именами.
2. Термины и понятия с короткими определениями, если они встречаются.
3. Практические советы и шаги, если они есть.
4. Вопросы, которые остались без ответа.

Сохраняй логику изложения и не добавляй того, чего нет в материале. Пункты, для которых материала нет, пропусти.`,

    en: (subject) => `Take detailed study notes of ${subject}, good enough to understand the topic without going back to the original. In your answer return (in English):
1. Thematic sections with headings, each listing its key ideas with the examples, figures and names given.
2. Terms and concepts with short definitions, if any come up.
3. Practical advice and steps, if there are any.
4. Questions that were left open.

Follow the original line of reasoning and do not add anything that is not in the material. Skip the points there is no material for.`,

    de: (subject) => `Erstelle eine ausführliche Mitschrift ${subject}, mit der man das Thema ohne das Original verstehen kann. Gib in deiner Antwort zurück (auf Deutsch):
1. Thematische Abschnitte mit Überschriften, darin jeweils die Kerngedanken als Liste, mit den genannten Beispielen, Zahlen und Namen.
2. Begriffe und Konzepte mit kurzen Definitionen, falls welche vorkommen.
3. Praktische Ratschläge und Schritte, falls es welche gibt.
4. Fragen, die offen geblieben sind.

Folge dem Gedankengang des Originals und füge nichts hinzu, was nicht im Material steht. Lass Punkte weg, zu denen es kein Material gibt.`,
  },

  critique: {
    ru: (subject) => `Сделай критический разбор ${subject}. В ответе верни (на русском):
1. Главные утверждения и то, чем каждое из них подкреплено: данными, примером, личным опытом или ничем.
2. Слабые места: логические ошибки, скрытые допущения, преувеличения, упущенный контекст.
3. Сильные стороны: что обосновано хорошо.
4. Какие возражения и другие точки зрения стоит учесть.
5. Итог: чему здесь можно доверять, а к чему отнестись осторожно.

Разбирай аргументы, а не людей. Отделяй сказанное в материале от собственных оценок.`,

    en: (subject) => `Give a critical analysis of ${subject}. In your answer return (in English):
1. The main claims and what backs each of them: data, an example, personal experience or nothing.
2. Weak points: logical errors, hidden assumptions, exaggerations, missing context.
3. Strong points: what is well argued.
4. Objections and other points of view worth considering.
5. The bottom line: what can be trusted here and what calls for caution.

Assess the arguments, not the people. Keep what the material says apart from your own judgement.`,

    de: (subject) => `Erstelle eine kritische Analyse ${subject}. Gib in deiner Antwort zurück (auf Deutsch):
1. Die wichtigsten Behauptungen und womit jede belegt wird: Daten, ein Beispiel, persönliche Erfahrung oder nichts.
2. Schwachstellen: logische Fehler, versteckte Annahmen, Übertreibungen, fehlender Kontext.
3. Stärken: was gut begründet ist.
4. Einwände und andere Sichtweisen, die man berücksichtigen sollte.
5. Fazit: worauf man sich hier verlassen kann und wo Vorsicht geboten ist.

Beurteile die Argumente, nicht die Personen. Trenne das im Material Gesagte von deinen eigenen Einschätzungen.`,
  },

  factcheck: {
    ru: (subject) => `Проверь факты: разбери проверяемые утверждения из ${subject}. В ответе верни (на русском):
1. Список самых важных фактических утверждений: цифры, даты, события, причины и следствия. Мнения и оценки пропусти.
2. Для каждого — вердикт: подтверждается, опровергается, спорно или проверить не удалось, и короткое обоснование.
3. Основание вердикта: проверено по источнику, который ты действительно открыл, или это предположение по твоим общим знаниям. Не выдавай второе за первое.
4. Что стоит перепроверить самостоятельно и где искать.

Не выдумывай источники, ссылки, цитаты и цифры. Если источника нет, так и напиши.`,

    en: (subject) => `Fact-check the verifiable claims made in ${subject}. In your answer return (in English):
1. A list of the most important factual claims: figures, dates, events, causes and effects. Skip opinions and value judgements.
2. A verdict for each: confirmed, refuted, disputed or could not be verified, with a short justification.
3. What the verdict rests on: checked against a source you actually opened, or an assumption based on your general knowledge. Do not present the latter as the former.
4. What is worth double-checking, and where to look.

Do not invent sources, links, quotes or figures. If you have no source, say so.`,

    de: (subject) => `Mache einen Faktencheck der überprüfbaren Behauptungen ${subject}. Gib in deiner Antwort zurück (auf Deutsch):
1. Eine Liste der wichtigsten Tatsachenbehauptungen: Zahlen, Daten, Ereignisse, Ursachen und Folgen. Lass Meinungen und Wertungen weg.
2. Zu jeder ein Urteil: bestätigt, widerlegt, umstritten oder nicht überprüfbar, mit kurzer Begründung.
3. Worauf das Urteil beruht: anhand einer Quelle geprüft, die du tatsächlich geöffnet hast, oder eine Annahme aus deinem Allgemeinwissen. Gib Letzteres nicht als Ersteres aus.
4. Was man selbst nachprüfen sollte und wo man suchen kann.

Erfinde keine Quellen, Links, Zitate oder Zahlen. Wenn du keine Quelle hast, sage es.`,
  },
};

function buildTask(variant, source, lang) {
  const task = VARIANT_TASKS[variant];
  if (!task) return STANDARD_TASKS[source][lang];
  return [SOURCE_CAVEATS[source]?.[lang], task[lang](TASK_SUBJECTS[source][lang])].filter(Boolean).join('\n\n');
}

// The text of a built-in variant. Anything unknown falls back to the default, so
// a value left in storage by another version can't produce an empty prompt.
function getPromptText(variant, source, lang) {
  const knownSource = PROMPT_INTROS[source] ? source : DEFAULT_CONTENT_SOURCE;
  const knownLang = PROMPT_INTROS[knownSource][lang] ? lang : DEFAULT_UI_LANGUAGE;
  return [
    PROMPT_INTROS[knownSource][knownLang],
    buildTask(variant, knownSource, knownLang),
    PROMPT_CLOSINGS[knownSource][knownLang],
  ].join('\n\n');
}

// The instructions a Copy run should use. `source` is what was actually collected
// rather than the setting, so a 'both' run that found no transcript still gets
// comment-only instructions instead of a prompt that promises a transcript
// section that isn't there.
//
// "Custom" may have a text for some sources only. The others keep using the
// built-in variant the user started from.
function promptTemplateFor(settings, source) {
  if (settings.promptVariant !== CUSTOM_PROMPT_VARIANT) {
    return getPromptText(settings.promptVariant, source, settings.uiLanguage);
  }
  const own = settings.customPrompts?.[source];
  return typeof own === 'string' ? own : getPromptText(settings.customPromptBase, source, settings.uiLanguage);
}
