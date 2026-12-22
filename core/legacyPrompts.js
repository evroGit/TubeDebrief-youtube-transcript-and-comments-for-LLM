// Every default prompt template shipped before prompt variants existed, taken from
// the git history of core/i18n.js (and of core/storage.js before it). Save used to
// store the defaults as text, so this is what tells an untouched default from
// the user's own wording when settings are migrated (see core/storage.js).
//
// Frozen: templates are no longer stored unless the user wrote them, so nothing
// ever has to be added here, and the texts must not be edited.
const LEGACY_DEFAULT_TEMPLATES = {
  comments: [
    `Ты анализируешь комментарии под YouTube-видео.
{{videoTitle}}
{{videoUrl}}

Выдели среди комментариев:
- содержательные комментарии по теме видео;
- личный опыт и личные истории авторов;
- тематические наблюдения и мнения по существу.

Отбрось при анализе:
- короткие и бессодержательные реплики;
- generic-похвалу без содержания ("круто", "супер видео" и т.п.);
- оффтоп, не относящийся к теме видео.

В ответе верни:
1. Общий summary обсуждения в комментариях.
2. Лучшие комментарии (переведи на русский, если нужно) и краткий summary под каждым из комментариев.

Ниже {{count}} комментариев:`,

    `Ты анализируешь комментарии под YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Выдели среди комментариев:
- содержательные комментарии по теме видео;
- личный опыт и личные истории авторов;
- тематические наблюдения и мнения по существу.

Отбрось при анализе:
- короткие и бессодержательные реплики;
- generic-похвалу без содержания ("круто", "супер видео" и т.п.);
- оффтоп, не относящийся к теме видео.

В ответе верни:
1. Общий summary обсуждения в комментариях.
2. Лучшие комментарии (переведи на русский, если нужно) и краткий summary под каждым из комментариев.

Ниже {{count}} комментариев:`,

    `You are analyzing comments under a YouTube video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Highlight among the comments:
- substantive comments related to the video's topic;
- personal experience and personal stories from the authors;
- thematic observations and opinions of substance.

Discard from the analysis:
- short and uninformative remarks;
- generic praise with no content ("great video", "awesome", etc.);
- off-topic remarks unrelated to the video.

In your answer return:
1. An overall summary of the discussion in the comments.
2. The best comments (translate to English if needed) with a short summary under each one.

Below are {{count}} comments:`,

    `Du analysierst Kommentare unter einem YouTube-Video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Hebe unter den Kommentaren hervor:
- inhaltsreiche Kommentare zum Thema des Videos;
- persönliche Erfahrungen und persönliche Geschichten der Autoren;
- thematische Beobachtungen und inhaltliche Meinungen.

Verwirf bei der Analyse:
- kurze und nichtssagende Bemerkungen;
- generisches Lob ohne Inhalt ("tolles Video", "super" usw.);
- Off-Topic-Kommentare, die nichts mit dem Video zu tun haben.

Gib in deiner Antwort zurück:
1. Eine Gesamtzusammenfassung der Diskussion in den Kommentaren.
2. Die besten Kommentare (bei Bedarf ins Deutsche übersetzen) mit einer kurzen Zusammenfassung zu jedem.

Es folgen {{count}} Kommentare:`,

    `Ты анализируешь комментарии под YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Выдели среди комментариев:
- содержательные комментарии по теме видео;
- личный опыт и личные истории авторов;
- тематические наблюдения и мнения по существу.

Отбрось при анализе:
- короткие и бессодержательные реплики;
- generic-похвалу без содержания ("круто", "супер видео" и т.п.);
- оффтоп, не относящийся к теме видео.

В ответе верни (на русском):
1. Общий summary обсуждения в комментариях.
2. Лучшие комментарии (переведи на русский, если нужно) и краткий summary под каждым из комментариев.

Ниже {{count}} комментариев:`,
  ],
  transcript: [
    `Ты анализируешь транскрипт (субтитры) YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации, ошибки в словах и именах, разбиение фраз не по смыслу. Учитывай это и не цитируй дословно явные ошибки распознавания.

В ответе верни:
1. Краткое summary: о чём видео и какие в нём основные тезисы.
2. Разбор по смысловым блокам — с таймкодами, если они есть в транскрипте.
3. Главные выводы, факты и цифры.

Ниже транскрипт:`,

    `You are analyzing the transcript (captions) of a YouTube video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation, misheard words and names, and phrases split at odd places. Take that into account and don't quote obvious recognition errors verbatim.

In your answer return:
1. A short summary: what the video is about and its main points.
2. A breakdown by topic — with timestamps, if the transcript has them.
3. The key conclusions, facts and figures.

Below is the transcript:`,

    `Du analysierst das Transkript (die Untertitel) eines YouTube-Videos.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen, falsch erkannte Wörter und Namen sowie unsinnig getrennte Sätze sind möglich. Berücksichtige das und zitiere offensichtliche Erkennungsfehler nicht wörtlich.

Gib in deiner Antwort zurück:
1. Eine kurze Zusammenfassung: worum es im Video geht und welche Kernaussagen es enthält.
2. Eine Gliederung nach Sinnabschnitten — mit Zeitmarken, sofern das Transkript welche enthält.
3. Die wichtigsten Schlussfolgerungen, Fakten und Zahlen.

Es folgt das Transkript:`,

    `Ты анализируешь транскрипт (субтитры) YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации, ошибки в словах и именах, разбиение фраз не по смыслу. Учитывай это и не цитируй дословно явные ошибки распознавания.

В ответе верни:
1. Очень краткое summary: о чём видео и какие в нём основные тезисы.
2. Разбор по смысловым блокам — с таймкодами, если они есть в транскрипте, если нет таймкодов, то кратко изложи содержание в 20 пунктах.
3. Самые главные выводы, факты и цифры.

Ниже транскрипт:`,

    `You are analyzing the transcript (captions) of a YouTube video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation, misheard words and names, and phrases split at odd places. Take that into account and don't quote obvious recognition errors verbatim.

In your answer return:
1. A very short summary: what the video is about and its main points.
2. A breakdown by topic — with timestamps, if the transcript has timestamps, otherwise, briefly outline the content in 20 points.
3. The key conclusions, facts and figures.

Below is the transcript:`,

    `Du analysierst das Transkript (die Untertitel) eines YouTube-Videos.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen, falsch erkannte Wörter und Namen sowie unsinnig getrennte Sätze sind möglich. Berücksichtige das und zitiere offensichtliche Erkennungsfehler nicht wörtlich.

Gib in deiner Antwort zurück:
1. Eine sehr kurze Zusammenfassung: worum es im Video geht und welche Kernaussagen es enthält.
2. Eine Gliederung nach Sinnabschnitten — mit Zeitmarken, sofern das Transkript welche Zeitmarken enthält_ andernfalls den Inhalt in maximal 20 Punkten zusammenfassen.
3. Die wichtigsten Schlussfolgerungen, Fakten und Zahlen.

Es folgt das Transkript:`,

    `Ты анализируешь транскрипт (субтитры) YouTube-видео.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации, ошибки в словах и именах, разбиение фраз не по смыслу. Учитывай это и не цитируй дословно явные ошибки распознавания.
Строки, начинающиеся с "## ", — это названия глав, заданные автором видео, а не произнесённый текст; используй их как готовую структуру.

В ответе верни:
1. Очень краткое summary: о чём видео и какие в нём основные тезисы.
2. Разбор по смысловым блокам — с таймкодами, если они есть в транскрипте, если нет таймкодов, то кратко изложи содержание в 20 пунктах.
3. Самые главные выводы, факты и цифры.

Ниже транскрипт:`,

    `You are analyzing the transcript (captions) of a YouTube video.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation, misheard words and names, and phrases split at odd places. Take that into account and don't quote obvious recognition errors verbatim.
Lines starting with "## " are the video's own chapter titles rather than spoken words — use them as a ready-made outline.

In your answer return:
1. A very short summary: what the video is about and its main points.
2. A breakdown by topic — with timestamps, if the transcript has timestamps, otherwise, briefly outline the content in 20 points.
3. The key conclusions, facts and figures.

Below is the transcript:`,

    `Du analysierst das Transkript (die Untertitel) eines YouTube-Videos.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen, falsch erkannte Wörter und Namen sowie unsinnig getrennte Sätze sind möglich. Berücksichtige das und zitiere offensichtliche Erkennungsfehler nicht wörtlich.
Zeilen, die mit "## " beginnen, sind die Kapiteltitel des Videos selbst und kein gesprochener Text — nutze sie als vorgegebene Gliederung.

Gib in deiner Antwort zurück:
1. Eine sehr kurze Zusammenfassung: worum es im Video geht und welche Kernaussagen es enthält.
2. Eine Gliederung nach Sinnabschnitten — mit Zeitmarken, sofern das Transkript welche Zeitmarken enthält_ andernfalls den Inhalt in maximal 20 Punkten zusammenfassen.
3. Die wichtigsten Schlussfolgerungen, Fakten und Zahlen.

Es folgt das Transkript:`,

    `Du analysierst das Transkript (die Untertitel) eines YouTube-Videos.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen, falsch erkannte Wörter und Namen sowie unsinnig getrennte Sätze sind möglich. Berücksichtige das und zitiere offensichtliche Erkennungsfehler nicht wörtlich.
Zeilen, die mit "## " beginnen, sind die Kapiteltitel des Videos selbst und kein gesprochener Text — nutze sie als vorgegebene Gliederung.

Gib in deiner Antwort zurück (auf Deutsch):
1. Eine sehr kurze Zusammenfassung: worum es im Video geht und welche Kernaussagen es enthält.
2. Eine Gliederung nach Sinnabschnitten — mit Zeitmarken, sofern das Transkript welche Zeitmarken enthält_ andernfalls den Inhalt in maximal 20 Punkten zusammenfassen.
3. Die wichtigsten Schlussfolgerungen, Fakten und Zahlen.

Es folgt das Transkript:`,
  ],
  both: [
    `Ты анализируешь YouTube-видео: его транскрипт (субтитры) и комментарии под ним.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации и ошибки в словах и именах. Учитывай это.
Комментарии отобраны локальным фильтром по длине — это не все комментарии под видео, а {{count}} самых развёрнутых.

В ответе верни:
1. Краткое summary самого видео по транскрипту.
2. Summary обсуждения в комментариях.
3. Где комментарии дополняют, уточняют или опровергают сказанное в видео.
4. Лучшие комментарии с краткой пометкой, почему каждый из них важен.

Ниже транскрипт и комментарии:`,

    `You are analyzing a YouTube video: its transcript (captions) and the comments under it.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation and misheard words and names. Take that into account.
The comments were picked by a local length filter — not every comment under the video, but the {{count}} most detailed ones.

In your answer return:
1. A short summary of the video itself, based on the transcript.
2. A summary of the discussion in the comments.
3. Where the comments add to, refine, or contradict what the video says.
4. The best comments, each with a short note on why it matters.

Below are the transcript and the comments:`,

    `Du analysierst ein YouTube-Video: sein Transkript (die Untertitel) und die Kommentare darunter.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen und falsch erkannte Wörter und Namen sind möglich. Berücksichtige das.
Die Kommentare wurden von einem lokalen Längenfilter ausgewählt — nicht alle Kommentare unter dem Video, sondern die {{count}} ausführlichsten.

Gib in deiner Antwort zurück:
1. Eine kurze Zusammenfassung des Videos selbst anhand des Transkripts.
2. Eine Zusammenfassung der Diskussion in den Kommentaren.
3. Wo die Kommentare das Gesagte ergänzen, präzisieren oder widerlegen.
4. Die besten Kommentare mit einer kurzen Notiz, warum sie jeweils wichtig sind.

Es folgen Transkript und Kommentare:`,

    `Ты анализируешь YouTube-видео: его транскрипт (субтитры) и комментарии под ним.
Видео: "{{videoTitle}}"
Ссылка: {{videoUrl}}

Транскрипт взят из субтитров и может быть распознан автоматически: возможны отсутствие пунктуации и ошибки в словах и именах. Учитывай это.
Строки, начинающиеся с "## ", — это названия глав, заданные автором видео, а не произнесённый текст.
Комментарии отобраны локальным фильтром по длине — это не все комментарии под видео, а {{count}} самых развёрнутых.

В ответе верни:
1. Краткое summary самого видео по транскрипту.
2. Summary обсуждения в комментариях.
3. Где комментарии дополняют, уточняют или опровергают сказанное в видео.
4. Лучшие комментарии с краткой пометкой, почему каждый из них важен.

Ниже транскрипт и комментарии:`,

    `You are analyzing a YouTube video: its transcript (captions) and the comments under it.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

The transcript comes from captions and may be auto-generated: expect missing punctuation and misheard words and names. Take that into account.
Lines starting with "## " are the video's own chapter titles rather than spoken words.
The comments were picked by a local length filter — not every comment under the video, but the {{count}} most detailed ones.

In your answer return:
1. A short summary of the video itself, based on the transcript.
2. A summary of the discussion in the comments.
3. Where the comments add to, refine, or contradict what the video says.
4. The best comments, each with a short note on why it matters.

Below are the transcript and the comments:`,

    `Du analysierst ein YouTube-Video: sein Transkript (die Untertitel) und die Kommentare darunter.
Video: "{{videoTitle}}"
Link: {{videoUrl}}

Das Transkript stammt aus den Untertiteln und kann automatisch erzeugt sein: fehlende Satzzeichen und falsch erkannte Wörter und Namen sind möglich. Berücksichtige das.
Zeilen, die mit "## " beginnen, sind die Kapiteltitel des Videos selbst und kein gesprochener Text.
Die Kommentare wurden von einem lokalen Längenfilter ausgewählt — nicht alle Kommentare unter dem Video, sondern die {{count}} ausführlichsten.

Gib in deiner Antwort zurück:
1. Eine kurze Zusammenfassung des Videos selbst anhand des Transkripts.
2. Eine Zusammenfassung der Diskussion in den Kommentaren.
3. Wo die Kommentare das Gesagte ergänzen, präzisieren oder widerlegen.
4. Die besten Kommentare mit einer kurzen Notiz, warum sie jeweils wichtig sind.

Es folgen Transkript und Kommentare:`,
  ],
};
