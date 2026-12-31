
/* =========================================================
   日本語→英文 タイピングクイズ - app.js
   4択クイズ版と同じ words.json を単語データとして使用します。
   ========================================================= */
(() => {
  "use strict";

  /* ---------- DOM参照 ---------- */
  const el = {
    screenStart: document.getElementById("screen-start"),
    screenQuiz: document.getElementById("screen-quiz"),
    screenResult: document.getElementById("screen-result"),

    dataStatus: document.getElementById("data-status"),
    unitOptions: document.getElementById("unit-options"),
    whField: document.getElementById("wh-field"),
    whBtn: document.getElementById("wh-btn"),
    arrangedTag: document.getElementById("arranged-tag"),
    countOptions: document.getElementById("count-options"),
    startBtn: document.getElementById("start-btn"),
    startHint: document.getElementById("start-hint"),
    mistakeBtn: document.getElementById("mistake-btn"),

    progressText: document.getElementById("progress-text"),
    scoreText: document.getElementById("score-text"),
    progressFill: document.getElementById("progress-fill"),

    replyTo: document.getElementById("reply-to"),
    promptDisplay: document.getElementById("prompt-display"),
    promptHint: document.getElementById("prompt-hint"),
    answerForm: document.getElementById("answer-form"),
    answerInput: document.getElementById("answer-input"),
    submitBtn: document.getElementById("submit-btn"),

    feedback: document.getElementById("feedback"),
    replayRow: document.getElementById("replay-row"),
    speakBtn: document.getElementById("speak-btn"),
    speechNote: document.getElementById("speech-note"),
    nextBtn: document.getElementById("next-btn"),

    scoreFraction: document.getElementById("score-fraction"),
    scoreRate: document.getElementById("score-rate"),
    wrongSection: document.getElementById("wrong-section"),
    wrongList: document.getElementById("wrong-list"),
    reviewBtn: document.getElementById("review-btn"),
    retryBtn: document.getElementById("retry-btn"),
    homeBtn: document.getElementById("home-btn"),
  };

  /* ---------- 状態 ---------- */
  const state = {
    allWords: [],
    selectedUnits: [],      // 選択中のUnit（空 = すべて）
    whMode: false,          // 特集「疑問詞」を選んでいるか
    arranged: [],           // 疑問詞のアレンジ問題（gimonshi.json）
    selectedCount: 20,
    sessionWords: [],
    currentIndex: 0,
    correctCount: 0,
    wrongWords: [],      // {english, japanese, userAnswer}
    answered: false,
    lastResultWrongWords: [],
  };

  const SPEECH_SUPPORTED = "speechSynthesis" in window;

  /* ---------- まちがえた問題の記録（mistakes.js） ---------- */
  const MEMO = "bunsho-mondai-nihongo-eigo";
  // 単語（文）ごとに記録する。words.json を差しかえても、同じ単語なら記録が続く
  function idOf(w) {
    return w.english + "|" + w.japanese;
  }

  /* ---------- 名前のつづり ---------- */
  // 人の名前は、日本語の横に英語のつづりを出す（判定はゆるめない）。
  // 英文にそのつづりがあるときだけ出すので、新しい名前が出てきたらここに足せばよい。
  const NAMES = [
    ["エドワード・トラウト", "Edward Trout"], ["カフェジャスミン", "Cafe Jasmine"],
    ["ケンタ", "Kenta"], ["ケン", "Ken"], ["チェン", "Chen"], ["エディ", "Eddy"], ["アナ", "Anna"],
    ["トム", "Tom"], ["マリア", "Maria"], ["ナナ", "Nana"], ["文也", "Fumiya"], ["理子", "Riko"],
    ["純", "Jun"], ["鈴木", "Suzuki"], ["伊藤", "Ito"], ["小次郎", "Kojiro"],
  ];

  // 記録のIDがかわらないよう、w.japanese はそのままにして、画面に出すときだけつづりを足す
  function japaneseWithNames(w) {
    return NAMES.reduce((text, [ja, en]) =>
      new RegExp("\\b" + en + "\\b").test(w.english) ? text.replace(ja, `${ja}（${en}）`) : text, w.japanese);
  }

  /* ---------- データ読み込み ---------- */
  async function loadWords() {
    try {
      const res = await fetch("words.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();

      if (!Array.isArray(data)) throw new Error("words.json の形式が不正です");

      const valid = data.filter(
        (w) => w && typeof w.english === "string" && typeof w.japanese === "string" &&
               w.english.trim() !== "" && w.japanese.trim() !== ""
      );

      state.allWords = valid;

      if (valid.length < 1) {
        showDataError("問題データがありません。words.json を確認してください。");
        return;
      }

      if (valid.length !== data.length) {
        el.dataStatus.textContent = `注意: words.json 内に読み込めない項目が ${data.length - valid.length} 件ありました。`;
      }

      await loadArranged();
      renderUnitOptions();
      el.startBtn.disabled = false;
    } catch (err) {
      console.error(err);
      showDataError(
        "words.json を読み込めませんでした。ブラウザで直接 index.html を開いている場合、" +
        "ローカルサーバーやホスティング経由（Vercel等）で開き直してください。"
      );
    }
  }

  // アレンジ問題が読めなくても、ほかの問題はそのまま使えるようにする
  async function loadArranged() {
    try {
      const res = await fetch("gimonshi.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      state.arranged = await res.json();
      el.whField.classList.remove("hidden");
    } catch (err) {
      console.warn("gimonshi.json を読み込めませんでした:", err);
    }
  }

  function showDataError(message) {
    el.dataStatus.textContent = message;
    el.startHint.textContent = "";
    el.startBtn.disabled = true;
  }

  /* ---------- ユーティリティ ---------- */
  function shuffle(array) {
    const a = array.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 答えの比較用に文字列をそろえる。次の違いは正解として扱う:
  //  - 大文字・小文字、空白、記号 . , ! ? ( ) など
  //  - 「~」「…」、ハイフン、ダッシュ「—」、スラッシュ「/」
  //  - 短縮形と正式形（I'm = I am / don't = do not / can't = cannot / She's = She is など）
  //  - 数字と英語（21 = twenty-one, 10 = ten）
  //  - U.K. と UK
  const NUM_WORDS = { zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10,
    eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16, seventeen:17, eighteen:18, nineteen:19, twenty:20 };

  // sixth → 6th のような対応表（1st〜31st）
  const ORDINALS = (() => {
    const base = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
      "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"];
    const names = [...base, ...base.slice(0, 9).map((w) => "twenty " + w), "thirtieth", "thirty first"];
    const suffix = { 1: "st", 2: "nd", 3: "rd", 21: "st", 22: "nd", 23: "rd", 31: "st" };
    return Object.fromEntries(names.map((w, i) => [w, (i + 1) + (suffix[i + 1] || "th")]));
  })();
  const ORDINAL_RE = new RegExp("\\b(" + Object.keys(ORDINALS).sort((x, y) => y.length - x.length).join("|") + ")\\b", "g");

  function normalizeAnswer(str) {
    let s = str
      .toLowerCase()
      .replace(/[\u2018\u2019\u02BC\u0060\u00B4]/g, "'")
      .replace(/[~\uFF5E\u301C\u2026]/g, " ")
      .replace(/(\d):00/g, "$1")                              // 7:00 → 7
      .replace(/[\u2014\u2013\u2015\u2212]/g, " ")        // ダッシュ類
      .replace(/\b([a-z])\./g, "$1")                          // U.K. → uk
      .replace(/[.,!?;:"\u201C\u201D()\[\]\/]/g, " ")
      .replace(/-/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // 短縮形を正式形にそろえる
    s = s
      .replace(/\bcan't\b/g, "cannot")
      .replace(/\bcan not\b/g, "cannot")
      .replace(/\bwon't\b/g, "will not")
      .replace(/\b(\w+)n't\b/g, "$1 not")
      .replace(/\bi'm\b/g, "i am")
      .replace(/\bi'd\b/g, "i would")
      .replace(/\b(you|we|they)'re\b/g, "$1 are")
      .replace(/\b(she|he|it|that|how|what|there|here|who|where|when)'s\b/g, "$1 is");
    // a lot of / lots of は many と同じ扱いにする（How many の many は言いかえられないので除く）
    s = s.replace(/(^|\bhow )?\b(a lot of|lots of)\b/g, (m, how) => (how ? m : "many"));
    // 順番の数をそろえる（sixth → 6th, twenty first → 21st）
    s = s.replace(ORDINAL_RE, (m) => ORDINALS[m]);
    // 日付は March 6th / March 6 / March the 6th のどれでも同じ扱いにする（March six は×のまま）
    s = s.replace(/\b(january|february|march|april|may|june|july|august|september|october|november|december) (?:the )?(\d+)(?:st|nd|rd|th)?\b/g, "$1 day$2");
    // 数字と英語をそろえる（twenty one → 21, ten → 10）
    s = s.replace(/\btwenty one\b/g, "21");
    s = s.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/g, (m) => String(NUM_WORDS[m]));
    return s.replace(/\s+/g, " ").trim();
  }

  // 「A / B」や「A — B」のように2つ書かれている答えは、
  // 全部入力しても、片方だけ入力しても正解にする
  // 「cook [make] dinner」のような [ ] の言い換えにも対応
  function expandAnswerVariants(answer) {
    const m = answer.match(/(\S+)\s*\[([^\]]+)\]/);
    if (!m) return [answer];
    const withFirst = answer.replace(m[0], m[1]);
    const withAlt = answer.replace(m[0], m[2]);
    return [...expandAnswerVariants(withFirst), ...expandAnswerVariants(withAlt)];
  }

  function isAnswerCorrect(userInput, correctEnglish) {
    const user = normalizeAnswer(userInput);
    if (user === "") return false;
    const candidates = [correctEnglish];
    const parts = correctEnglish.split(/\s+\/\s+|\s+[\u2014\u2013]\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) candidates.push(...parts);
    // 「three (o'clock)」のような ( ) の中は、打っても打たなくても正解
    candidates.push(...candidates.map((c) => c.replace(/\s*\([^)]*\)/g, "")));
    const variants = candidates.flatMap((c) => [c, ...expandAnswerVariants(c)]);
    return variants.some((variant) => normalizeAnswer(variant) === user);
  }

  function speak(text) {
    if (!SPEECH_SUPPORTED) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text.replace(/\s+\/\s+/g, ", ").replace(/\s+[\u2014\u2013]\s+/g, ", "));
      utterance.rate = 0.9;
      utterance.lang = "en-US";
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn("音声再生に失敗しました:", err);
    }
  }

  function pickSessionWords(count) {
    // ふつうは選んだ範囲から、「まちがえた問題だけ」のときは記録にある問題だけから出す
    return Mistakes.pick(MEMO, state.whMode ? whPool() : shuffle(wordsInSelectedUnits()), count, idOf);
  }

  /* ---------- 画面遷移・レンダリング ---------- */
  function showScreen(name) {
    el.screenStart.classList.toggle("hidden", name !== "start");
    el.screenQuiz.classList.toggle("hidden", name !== "quiz");
    el.screenResult.classList.toggle("hidden", name !== "result");
  }

  // words.json の unit から選択ボタンを作る（Unitを足すとボタンも自動で増える）
  function renderUnitOptions() {
    const units = Array.from(new Set(state.allWords.map((w) => w.unit).filter(Boolean)));
    el.unitOptions.innerHTML = "";
    ["", ...units].forEach((unit) => {
      const btn = document.createElement("button");
      const selected = state.whMode ? false : unit === "" ? state.selectedUnits.length === 0 : state.selectedUnits.includes(unit);
      btn.type = "button";
      btn.className = "count-btn" + (selected ? " is-selected" : "");
      btn.dataset.unit = unit;
      btn.setAttribute("aria-pressed", String(selected));
      btn.textContent = unit || "すべて";
      el.unitOptions.appendChild(btn);
    });
    const words = wordsInSelectedUnits();
    el.whBtn.classList.toggle("is-selected", state.whMode);
    el.whBtn.setAttribute("aria-pressed", String(state.whMode));
    el.startHint.textContent = state.whMode
      ? `もとの文 ${words.length - state.arranged.length} 文＋アレンジ ${state.arranged.length} 文から、1回に最大 ${WH_MAX} 問出ます`
      : `選んだ範囲：${words.length} 文`;
    Mistakes.showButton(MEMO, words, idOf);
  }

  /* ---------- 特集「疑問詞」 ---------- */
  const WH_MAX = 20; // 1回の出題数の上限

  // もとの文のうち、疑問詞で始まる質問の文（What a funny excuse! などの「！」の文は入れない）
  function whOriginals() {
    return state.allWords
      .filter((w) => /^(What|Who|Whose|When|Where|Which|Why|How)\b[^!]*\?/.test(w.english))
      .map((w) => /\s\u2014\s/.test(w.english)
        ? { ...w, questionPart: w.english.split(/\s\u2014\s/)[0], hint: "質問の文だけでも正解" }
        : w);
  }

  // もとの文とアレンジ問題を交互に並べて、半分ずつくらい出るようにする
  function whPool() {
    const a = shuffle(whOriginals());
    const b = shuffle(state.arranged);
    const pool = [];
    while (a.length || b.length) {
      if (a.length) pool.push(a.pop());
      if (b.length) pool.push(b.pop());
    }
    return pool;
  }

  function wordsInSelectedUnits() {
    if (state.whMode) return [...whOriginals(), ...state.arranged];
    if (state.selectedUnits.length === 0) return state.allWords;
    return state.allWords.filter((w) => state.selectedUnits.includes(w.unit));
  }

  function renderCountOptions() {
    // 特集のときは 10問・20問だけ
    const tooMany = (c) => c === "all" || Number(c) > WH_MAX;
    if (state.whMode && tooMany(state.selectedCount)) state.selectedCount = WH_MAX;
    el.countOptions.querySelectorAll(".count-btn").forEach((btn) => {
      btn.classList.toggle("hidden", state.whMode && tooMany(btn.dataset.count));
    });
    const buttons = el.countOptions.querySelectorAll(".count-btn");
    buttons.forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.count === String(state.selectedCount));
    });
  }

  function renderQuestion() {
    state.answered = false;
    const word = state.sessionWords[state.currentIndex];

    const total = state.sessionWords.length;
    const current = state.currentIndex + 1;
    el.progressText.textContent = `第 ${current} 問 / ${total} 問`;
    el.scoreText.textContent = `正解 ${state.correctCount}`;
    el.progressFill.style.width = `${((current - 1) / total) * 100}%`;

    el.promptDisplay.textContent = japaneseWithNames(word);
    el.arrangedTag.classList.toggle("hidden", !word.arranged);
    // question：「Yes, 〜.」などの答えの文は、何を聞かれたのかも出す
    el.replyTo.textContent = word.question ? `${word.question} に対する答え` : "";
    el.replyTo.classList.toggle("hidden", !word.question);
    el.promptHint.textContent = word.hint ? `ヒント：${word.hint}` : "";
    el.promptHint.classList.toggle("hidden", !word.hint);

    el.speechNote.classList.toggle("hidden", SPEECH_SUPPORTED);

    // 入力欄をリセットして有効化・フォーカス
    el.answerInput.value = "";
    el.answerInput.disabled = false;
    el.answerInput.classList.remove("is-correct", "is-wrong");
    el.submitBtn.disabled = false;
    el.submitBtn.classList.remove("hidden");

    el.feedback.className = "feedback hidden";
    el.feedback.innerHTML = "";
    el.replayRow.classList.add("hidden");
    el.nextBtn.classList.add("hidden");

    // モバイルでキーボードが自動で開くようフォーカス
    window.setTimeout(() => el.answerInput.focus(), 50);
  }

  function handleSubmit() {
    if (state.answered) return;
    const word = state.sessionWords[state.currentIndex];
    const userAnswerRaw = el.answerInput.value;

    if (userAnswerRaw.trim() === "") {
      el.answerInput.focus();
      return;
    }

    state.answered = true;
    el.answerInput.disabled = true;
    el.submitBtn.disabled = true;

    // also：日本語が同じ別の文（Thank you. と Thanks.）も正解にする
    const isCorrect = [word.english, ...(word.also || [])].some((e) => isAnswerCorrect(userAnswerRaw, e)) &&
      // 疑問詞の練習では、答えの文だけ（I walk to school. など）は正解にしない
      (!word.questionPart || normalizeAnswer(userAnswerRaw).startsWith(normalizeAnswer(word.questionPart)));
    Mistakes.record(MEMO, idOf(word), isCorrect);

    if (isCorrect) {
      state.correctCount++;
      el.answerInput.classList.add("is-correct");
      el.feedback.className = "feedback is-correct";
      el.feedback.textContent = "正解！";
    } else {
      el.answerInput.classList.add("is-wrong");
      el.feedback.className = "feedback is-wrong";
      el.feedback.innerHTML = `不正解<span class="feedback-sub">正解：${word.english}</span>`;
      state.wrongWords.push({
        english: word.english,
        japanese: word.japanese,
        hint: word.hint,
        question: word.question,
        also: word.also,
        arranged: word.arranged,
        questionPart: word.questionPart,
        userAnswer: userAnswerRaw.trim(),
      });
    }

    el.scoreText.textContent = `正解 ${state.correctCount}`;
    const total = state.sessionWords.length;
    el.progressFill.style.width = `${((state.currentIndex + 1) / total) * 100}%`;

    if (SPEECH_SUPPORTED) {
      el.replayRow.classList.remove("hidden");
    }
    speak(word.english);

    const isLast = state.currentIndex === state.sessionWords.length - 1;
    el.nextBtn.textContent = isLast ? "結果を見る" : "次の問題";
    el.nextBtn.classList.remove("hidden");
  }

  function goToNextQuestion() {
    state.currentIndex++;
    if (state.currentIndex >= state.sessionWords.length) {
      showResult();
    } else {
      renderQuestion();
    }
  }

  function showResult() {
    if (SPEECH_SUPPORTED) window.speechSynthesis.cancel();

    const total = state.sessionWords.length;
    const percent = total > 0 ? Math.round((state.correctCount / total) * 100) : 0;

    el.scoreFraction.textContent = `${state.correctCount} / ${total} 正解`;
    el.scoreRate.textContent = `${percent}%`;

    state.lastResultWrongWords = state.wrongWords.slice();

    if (state.lastResultWrongWords.length > 0) {
      el.wrongSection.classList.remove("hidden");
      el.reviewBtn.classList.remove("hidden");
      el.wrongList.innerHTML = "";
      state.lastResultWrongWords.forEach((w) => {
        const li = document.createElement("li");
        li.innerHTML = `
          <div class="w-ja"></div>
          <div class="w-row">
            <span class="w-correct"></span>
            <span class="w-yours"></span>
          </div>
        `;
        li.querySelector(".w-ja").textContent = w.question ? `${japaneseWithNames(w)}（${w.question}）` : japaneseWithNames(w);
        li.querySelector(".w-correct").textContent = `正解: ${w.english}`;
        li.querySelector(".w-yours").textContent = `あなたの解答: ${w.userAnswer || "(未入力)"}`;
        el.wrongList.appendChild(li);
      });
    } else {
      el.wrongSection.classList.add("hidden");
      el.reviewBtn.classList.add("hidden");
      el.wrongList.innerHTML = "";
    }

    Mistakes.showRetry(MEMO, wordsInSelectedUnits(), idOf);
    showScreen("result");
  }

  /* ---------- イベントハンドラ ---------- */
  function startQuiz(count) {
    state.sessionWords = pickSessionWords(count);
    state.currentIndex = 0;
    state.correctCount = 0;
    state.wrongWords = [];

    if (state.sessionWords.length === 0) {
      showDataError("出題できる英文がありません。");
      showScreen("start");
      return;
    }

    showScreen("quiz");
    renderQuestion();
  }

  function startReview() {
    const reviewSource = state.lastResultWrongWords;
    if (reviewSource.length === 0) return;

    // 復習セッションでは japanese/english をそのまま単語として再利用
    state.sessionWords = shuffle(reviewSource.map((w) => ({ english: w.english, japanese: w.japanese, hint: w.hint, question: w.question, also: w.also, arranged: w.arranged, questionPart: w.questionPart })));
    state.currentIndex = 0;
    state.correctCount = 0;
    state.wrongWords = [];

    showScreen("quiz");
    renderQuestion();
  }

  el.unitOptions.addEventListener("click", (e) => {
    const btn = e.target.closest(".count-btn");
    if (!btn) return;
    const unit = btn.dataset.unit;
    state.whMode = false;
    if (unit === "") state.selectedUnits = [];
    else if (state.selectedUnits.includes(unit)) state.selectedUnits = state.selectedUnits.filter((u) => u !== unit);
    else state.selectedUnits = [...state.selectedUnits, unit];
    renderUnitOptions();
    renderCountOptions();
  });

  // もう一度押すと、Unitの選択にもどる
  el.whBtn.addEventListener("click", () => {
    state.whMode = !state.whMode;
    if (state.whMode) state.selectedUnits = [];
    renderUnitOptions();
    renderCountOptions();
  });

  el.homeBtn.addEventListener("click", () => {
    renderUnitOptions();
    showScreen("start");
  });

  el.countOptions.addEventListener("click", (e) => {
    const btn = e.target.closest(".count-btn");
    if (!btn) return;
    const raw = btn.dataset.count;
    state.selectedCount = raw === "all" ? "all" : Number(raw);
    renderCountOptions();
  });

  el.startBtn.addEventListener("click", () => {
    Mistakes.setOnly(false);
    startQuiz(state.selectedCount);
  });

  el.mistakeBtn.addEventListener("click", () => {
    Mistakes.setOnly(true);
    startQuiz(state.selectedCount);
  });

  el.answerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    handleSubmit();
  });

  el.speakBtn.addEventListener("click", () => {
    const word = state.sessionWords[state.currentIndex];
    if (word) speak(word.english);
  });

  el.nextBtn.addEventListener("click", goToNextQuestion);

  el.retryBtn.addEventListener("click", () => {
    startQuiz(state.selectedCount);
  });

  el.reviewBtn.addEventListener("click", startReview);

  // 回答後、Enterキーで次の問題へ進めるようにする
  document.addEventListener("keydown", (e) => {
    if (el.screenQuiz.classList.contains("hidden")) return;
    if (!state.answered) return;
    if (e.key === "Enter" && !el.nextBtn.classList.contains("hidden")) {
      el.nextBtn.click();
    }
  });

  /* ---------- 初期化 ---------- */
  renderCountOptions();
  loadWords();
})();
