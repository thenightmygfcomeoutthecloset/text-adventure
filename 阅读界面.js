(() => {
  const byId = (id) => document.getElementById(id);
  const game = window.YijieGame;
  const screen = byId("game-screen");
  const narrative = byId("narrative-area");
  const dock = byId("input-dock");
  const composer = byId("input-area");
  const suggested = byId("suggestion-buttons");
  const send = byId("btn-send");
  const command = byId("command-input");
  const suggest = byId("btn-suggest");

  const body = document.createElement("div");
  body.className = "reader-page-body";
  body.tabIndex = 0;
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "章节正文和可选行动");
  body.innerHTML = `    <div class="reader-chapter">
      <p data-reader-chapter></p>
      <h2 data-reader-scene></h2>
      <p class="reader-character-line" data-reader-identity></p>
    </div>`;
  const choices = document.createElement("section");
  choices.className = "reader-next-actions";
  choices.setAttribute("aria-labelledby", "reader-action-title");
  choices.innerHTML = `    <h2 id="reader-action-title">你要怎么做？</h2>
    <div class="reader-default-actions">
      <button type="button" class="app-primary" data-reader-action="observe">观察周围环境</button>
      <button type="button" class="ghost" data-reader-action="clues">查看当前线索</button>
    </div>`;
  const minorLinks = document.createElement("div");
  minorLinks.className = "reader-minor-links";
  minorLinks.innerHTML = `    <button type="button" data-reader-action="character">角色与行囊</button>
    <button type="button" data-reader-action="hints" aria-controls="suggestion-buttons" aria-expanded="false">行动提示</button>
    <button type="button" data-reader-action="outcome" hidden>行动结算</button>`;
  const tools = document.createElement("details");
  tools.className = "reader-tools";
  tools.innerHTML = '<summary>阅读工具</summary>';

  const oldSuggestions = byId("suggestion-bar");
  choices.append(suggested);
  tools.append(byId("stats-bar"), oldSuggestions);
  body.append(narrative, choices, tools);
  dock.before(body);
  const status = make("p", "", "visually-hidden");
  status.setAttribute("role", "status");
  dock.replaceChildren(status, composer, minorLinks);
  const hintButton = minorLinks.querySelector('[data-reader-action="hints"]');
  const outcomeButton = minorLinks.querySelector('[data-reader-action="outcome"]');
  let detailTrigger = null;

  const main = byId("main-content");
  const detailsMarkup = `    <section id="reader-character-screen" class="screen app-page hidden" inert>
      <div class="app-page-content reader-secondary">
        <header class="app-header">
          <button type="button" class="app-back" aria-label="返回互动阅读" data-reader-action="back">‹</button>
          <h1>角色状态与行囊</h1>
        </header>
        <div class="reader-character-cover">
          <span class="reader-avatar"><img src="assets/ui/reader_character.png" width="28" height="28" alt=""></span>
          <h2 data-reader-name></h2>
          <p data-reader-character-title></p>
        </div>
        <div class="app-section-title"><h2>核心属性</h2></div>
        <div class="app-card reader-gauges" data-reader-stats></div>
        <div class="app-section-title"><h2>当前行囊</h2></div>
        <div class="app-list" data-reader-inventory></div>
        <button type="button" class="ghost" data-reader-action="back">返回互动阅读</button>
      </div>
    </section>
    <section id="reader-outcome-screen" class="screen app-page hidden" inert>
      <div class="app-page-content reader-secondary reader-outcome-page">
        <header class="app-header">
          <button type="button" class="app-back" aria-label="返回互动阅读" data-reader-action="back">‹</button>
          <h1>行动结算</h1>
        </header>
        <p class="app-pill" data-reader-chapter></p>
        <h2 class="app-display" data-reader-outcome-title></h2>
        <p class="reader-outcome-action" data-reader-outcome-action></p>
        <div class="reader-dice-summary">
          <div><p>行动结果</p><strong data-reader-outcome-roll></strong></div>
          <span data-reader-outcome-status></span>
        </div>
        <p class="reader-outcome-story" data-reader-outcome-story></p>
        <div class="app-section-title"><h2>剧情记录</h2></div>
        <dl class="app-facts">
          <div><dt>当前角色</dt><dd data-reader-name></dd></div>
          <div><dt>进度</dt><dd data-reader-outcome-progress></dd></div>
        </dl>
        <div class="app-actions reader-outcome-buttons">
          <button type="button" class="app-primary" data-reader-action="save">保存进度</button>
          <button type="button" class="ghost" data-reader-action="back">返回剧情</button>
        </div>
      </div>
    </section>`;
  main.insertAdjacentHTML("beforeend", detailsMarkup);

  function display(root, selector, content) {
    root.querySelector(selector).textContent = content;
  }

  function make(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function chapterTitle() {
    const number = Number(state.plot?.chapter);
    return (number > 0 ? "第" + number + "章" : "当前章节") + (state.plot?.chapterTitle ? " · " + state.plot.chapterTitle : "");
  }

  function latestSceneTitle() {
    if (!state.fullHistory.length) return state.location || "故事即将开始";
    const response = [...narrative.querySelectorAll(".world-response:not(.streaming-cursor)")].at(-1);
    return response?.parentElement.querySelector(".scene-title")?.textContent.trim().replace(/^[—\s]+|[—\s]+$/g, "") ||
      state.location || (state.fullHistory.length === 1 ? "故事开场" : "当前剧情");
  }

  function completedTurn() {
    const story = state.fullHistory.at(-1);
    const action = state.fullHistory.at(-2);
    if (story?.role !== "world" || action?.role !== "player" || !story.content) return null;
    const narrativeAction = [...narrative.querySelectorAll(".player-action")].at(-1)?.parentElement;
    const dice = narrativeAction?.previousElementSibling?.querySelector(".dice-roll");
    const rawRoll = dice?.textContent.replace(/^🎲\s*命运判定[：:]\s*/, "").trim() || "";
    return {
      action: action.content,
      story: story.content.trim(),
      title: latestSceneTitle(),
      roll: action.roll,
      legacyRoll: rawRoll.split("，"),
    };
  }

  function setHintsExpanded(expanded) {
    suggested.classList.toggle("reader-hints-expanded", expanded);
    hintButton.setAttribute("aria-expanded", String(expanded));
  }

  function actionAvailable() {
    return state.gameStarted && state.fullHistory.length > 0 && !state.isDead && !send.disabled;
  }

  function updateReader() {
    display(body, "[data-reader-chapter]", chapterTitle());
    display(body, "[data-reader-scene]", latestSceneTitle());
    display(body, "[data-reader-identity]", [state.playerName, state.location].filter(Boolean).join(" / ") || "当前剧情");
    const suggestionsReady = Boolean(suggested.querySelector(".suggestion-btn"));
    if (!suggestionsReady) setHintsExpanded(false);
    choices.hidden = !actionAvailable();
    tools.hidden = !state.fullHistory.length;
    composer.hidden = !send.disabled && !state.fullHistory.length;
    choices.querySelector(".reader-default-actions").hidden = suggestionsReady;
    hintButton.hidden = state.isDead || composer.hidden;
    hintButton.disabled = !actionAvailable() || (!suggestionsReady && suggest.disabled);
    const loadingHints = actionAvailable() && !suggestionsReady && suggest.disabled;
    const hintLabel = loadingHints ? "正在获取提示" : "行动提示";
    if (hintButton.textContent !== hintLabel) hintButton.textContent = hintLabel;
    outcomeButton.hidden = !completedTurn() || (send.disabled && !state.isDead);
    let readStatus = "";
    if (state.gameStarted) {
      if (state.isDead) readStatus = "本次冒险已结束";
      else if (send.disabled) readStatus = "正在生成剧情";
      else if (!state.fullHistory.length) readStatus = "开场生成失败";
      else readStatus = "剧情就绪，可以选择下一步行动";
    }
    if (status.textContent !== readStatus) status.textContent = readStatus;
  }

  function renderCharacter() {
    const panel = byId("reader-character-screen");
    display(panel, "[data-reader-name]", state.playerName || "未命名角色");
    const attributes = state.characterSheet?.attributes || {};
    const identity = attributes[characterIdentitySection(state.worldGenre)?.id] ||
      attributes.identity || attributes.background || attributes.origin;
    const destiny = DESTINIES.find((record) => record.id === state.characterSheet?.destiny)?.name;
    display(panel, "[data-reader-character-title]", [identity, destiny, state.worldGenre].filter(Boolean).join(" / "));

    const gauges = panel.querySelector("[data-reader-stats]");
    const flatStats = [];
    gauges.replaceChildren();
    for (const entry of getWorldStats(state.worldGenre).display) {
      const value = state.stats[entry.id];
      if (value === undefined || value === null) continue;
      const max = state.stats["max" + entry.id.charAt(0).toUpperCase() + entry.id.slice(1)];
      if (entry.showMax && Number.isFinite(Number(max)) && Number(max) > 0 && Number.isFinite(Number(value))) {
        const label = make("div", undefined, "reader-gauge-label");
        label.append(make("span", entry.label), make("strong", value + " / " + max));
        const gauge = make("progress");
        gauge.max = Number(max);
        gauge.value = Math.min(Math.max(0, Number(value)), Number(max));
        gauge.setAttribute("aria-label", entry.label);
        gauges.append(label, gauge);
      } else {
        flatStats.push(entry.label + " " + value);
      }
    }
    if (flatStats.length) gauges.append(make("p", flatStats.join("　")));
    if (!gauges.children.length) gauges.append(make("p", "当前没有可显示的属性。"));

    const inventory = panel.querySelector("[data-reader-inventory]");
    inventory.replaceChildren();
    for (const item of state.inventory || []) {
      const row = make("button", undefined, "app-list-row");
      row.type = "button";
      row.dataset.readerAction = "item";
      row.dataset.readerItem = item;
      const image = make("img", undefined, "app-icon");
      image.src = "assets/ui/character_inventory.png";
      image.alt = "";
      const label = make("span", undefined, "reader-item-label");
      label.append(make("strong", item), make("small", "选择后填入行动输入框"));
      const cue = make("span", "›", "app-chevron");
      cue.setAttribute("aria-hidden", "true");
      row.append(image, label, cue);
      inventory.append(row);
    }
    if (!inventory.children.length) inventory.append(make("p", "行囊空空如也。", "app-card app-empty"));
  }

  function renderOutcome(turn) {
    const panel = byId("reader-outcome-screen");
    display(panel, "[data-reader-chapter]", chapterTitle());
    display(panel, "[data-reader-outcome-title]", turn.title || "当前剧情");
    display(panel, "[data-reader-outcome-action]", "你的行动 · " + turn.action);
    const roll = turn.roll;
    const summary = panel.querySelector(".reader-dice-summary");
    summary.dataset.tone = roll ? (["critFail", "fail"].includes(roll.tier) ? "failure" : "success") : "neutral";
    const equation = roll && (roll.modifier === 0
      ? roll.d20 + " / 20"
      : roll.d20 + (roll.modifier < 0 ? " − " : " + ") + Math.abs(roll.modifier) + " = " + roll.total);
    display(panel, "[data-reader-outcome-roll]", equation || turn.legacyRoll[0] || "行动已完成");
    display(panel, "[data-reader-outcome-status]", roll ? DICE_TIER_NAMES[roll.tier] : turn.legacyRoll[1] || "");
    panel.querySelector("[data-reader-outcome-status]").hidden = !(roll || turn.legacyRoll[1]);
    display(panel, "[data-reader-outcome-story]", turn.story);
    display(panel, "[data-reader-name]", state.playerName || "未命名角色");
    display(panel, "[data-reader-outcome-progress]", game.ownsRun() ? "可保存本回合进度" : "当前故事已结束");
    panel.querySelector('[data-reader-action="save"]').hidden = !game.ownsRun();
  }

  function submit(text) {
    if (!actionAvailable()) return;
    command.value = text;
    send.click();
  }

  main.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("[data-reader-action]");
    if (!button) return;
    switch (button.dataset.readerAction) {
      case "character":
        renderCharacter();
        detailTrigger = button;
        byId("reader-character-screen").scrollTop = 0;
        game.open("reader-character");
        break;
      case "outcome": {
        const turn = completedTurn();
        if (!turn) return;
        renderOutcome(turn);
        detailTrigger = button;
        byId("reader-outcome-screen").scrollTop = 0;
        game.open("reader-outcome");
        break;
      }
      case "back":
        if (game.open("game")) detailTrigger?.focus({ preventScroll: true });
        break;
      case "item":
        if (game.open("game")) useItem(button.dataset.readerItem);
        break;
      case "save":
        if (game.ownsRun()) {
          try {
            saveState();
            game.open("archive");
            toast("本机进度已保存");
          } catch {
            toast("暂时无法保存，请重试。", "error");
          }
        }
        break;
      case "chapters":
        showAnnals();
        break;
      case "observe":
        submit(state.location ? "观察「" + state.location + "」的周围环境" : "观察周围环境");
        break;
      case "clues":
        submit("查看当前线索");
        break;
      case "hints":
        if (suggested.querySelector(".suggestion-btn")) {
          const expanded = !suggested.classList.contains("reader-hints-expanded");
          setHintsExpanded(expanded);
          if (expanded) choices.scrollIntoView({ block: "nearest" });
        } else if (!suggest.disabled && actionAvailable()) {
          requestSuggestions().then(() => {
            if (state.screen === "game" && suggested.querySelector(".suggestion-btn")) {
              setHintsExpanded(true);
              choices.scrollIntoView({ block: "nearest" });
              suggested.querySelector(".suggestion-btn").focus({ preventScroll: true });
            }
          });
        }
        break;
    }
  });

  document.addEventListener("yijie:screen", (event) => {
    if (event.detail.name === "game") {
      byId("app-reader-title").focus({ preventScroll: true });
      updateReader();
    }
  });
  document.addEventListener("yijie:progress", () => {
    if (state.screen === "game") updateReader();
  });
  const observer = new MutationObserver(() => {
    if (state.screen === "game") updateReader();
  });
  observer.observe(suggested, { childList: true });
  observer.observe(narrative, { childList: true });
  observer.observe(send, { attributes: true, attributeFilter: ["disabled"] });
  observer.observe(suggest, { attributes: true, attributeFilter: ["disabled"] });

  function keepComposerAboveKeyboard() {
    const viewport = window.visualViewport;
    const inset = viewport && viewport.scale === 1 && document.activeElement === command
      ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
      : 0;
    screen.style.setProperty("--reader-keyboard-inset", inset + "px");
    screen.classList.toggle("reader-typing", inset > 0);
  }

  window.visualViewport?.addEventListener("resize", keepComposerAboveKeyboard);
  window.visualViewport?.addEventListener("scroll", keepComposerAboveKeyboard);
  command.addEventListener("focus", keepComposerAboveKeyboard);
  command.addEventListener("blur", keepComposerAboveKeyboard);
})();
