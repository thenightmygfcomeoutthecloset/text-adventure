
(() => {

  // The mobile shell projects existing game data without changing saved records.
  let runScope = "";
  let draft = null;

  function scope() {
    return currentUser ? currentUser.type + ":" + currentUser.id : "device";
  }

  function readLocalSave(slot) {
    if (!currentUser) return null;
    try {
      const key = slot === AUTO_SAVE_SLOT ? getAutoSaveKey() : getSaveKey(slot);
      const data = JSON.parse(localStorage.getItem(key) || "null");
      if (!data || typeof data !== "object" || (slot === AUTO_SAVE_SLOT && data.gameStarted !== true)) return null;
      return { data, source: "local", slot };
    } catch (error) {
      return null;
    }
  }

  function summary(record) {
    const { data, source, slot } = record;
    return {
      source,
      slot,
      worldName: data.worldName || data.worldGenre,
      worldGenre: data.worldGenre,
      playerName: data.playerName,
      turnCount: data.turnCount,
      preview: data.preview,
      savedAt: data.savedAt,
    };
  }

  function gameBusy() {
    return state.gameStarted && !state.isDead &&
      (document.getElementById("command-input").disabled ||
        (document.getElementById("btn-suggest").disabled && document.getElementById("btn-suggest").style.display !== "none"));
  }

  function ownsRun() {
    return state.gameStarted && runScope === scope() && !draft;
  }

  function discardDraft() {
    if (!draft) return;
    Object.assign(state, draft.fields);
    _novelCharacters = draft.novelCharacters;
    _novelKeyFacts = draft.novelFacts;
    novelFileContent = draft.novelFile;
    draft = null;
  }

  function clearWorldForm() {
    for (const id of ["custom-world-desc", "ai-gen-world-btn", "novel-upload-area", "app-custom-next", "app-custom-back"]) {
      document.getElementById(id).classList.add("hidden");
    }
    document.getElementById("tab-common-world").style.display = "";
    delete document.getElementById("world-screen").dataset.custom;
  }

  function open(name) {
    if (name !== "game" && state.screen === "game" && gameBusy()) {
      toast("请等这一回合结束后再返回");
      return false;
    }
    if (draft && !["char", "game"].includes(name)) discardDraft();
    if (name === "world") clearWorldForm();
    if (state.screen === name) {
      render(name);
    } else {
      showScreen(name);
    }
    return true;
  }

  function beginDraft(genre, frequency) {
    if (gameBusy()) {
      toast("请等这一回合结束后再开新冒险");
      return false;
    }
    discardDraft();
    const fields = {};
    for (const key of ["activeFrequency", "worldGenre", "customWorldDesc", "playerName", "characterSheet", "storyStyle", "chaosLevel"]) {
      fields[key] = state[key];
    }
    draft = { fields, novelCharacters: _novelCharacters, novelFacts: _novelKeyFacts, novelFile: novelFileContent };
    state.activeFrequency = frequency || fields.activeFrequency || "male";
    state.worldGenre = genre;
    state.customWorldDesc = "";
    state.playerName = "";
    state.characterSheet = { gender: "", attributes: {} };
    _novelCharacters = null;
    _novelKeyFacts = null;
    novelFileContent = "";
    return true;
  }

  const game = {
    open,
    getOverview() {
      const local = readLocalSave(AUTO_SAVE_SLOT);
      const active = ownsRun() || (state.screen === "game" && runScope === scope());
      return {
        scope: scope(),
        user: currentUser ? { name: currentUser.displayName, type: currentUser.type } : null,
        recent: local ? summary(local) : null,
        active: active ? {
          worldName: state.worldGenre,
          worldGenre: state.worldGenre,
          playerName: state.playerName,
          turnCount: state.apiHistory.filter((entry) => entry.role === "user").length,
        } : null,
        hasAutoSave: !!local,
        hasCloud: hasCloud(),
      };
    },
    async listSaves() {
      if (!currentUser) return [];
      const owner = scope();
      const slots = new Map();
      for (let slot = AUTO_SAVE_SLOT; slot <= SAVE_SLOTS; slot++) {
        const local = readLocalSave(slot);
        if (local) slots.set(slot, summary(local));
      }
      if (hasCloud()) {
        const remote = await cloudListSlots();
        if (owner !== scope()) return [];
        if (!remote.ok && slots.size === 0) throw new Error("无法读取云端存档");
        if (remote.ok) {
          for (const item of remote.data || []) {
            const slot = Number(item.slot);
            if (!Number.isInteger(slot) || slot < AUTO_SAVE_SLOT || slot > SAVE_SLOTS) continue;
            let data;
            try {
              data = typeof item.save_data === "string" ? JSON.parse(item.save_data) : item.save_data;
            } catch (error) {
              continue;
            }
            data = data || {};
            if (slot === AUTO_SAVE_SLOT && data.gameStarted === false) continue;
            const cloud = summary({
              slot, source: "cloud",
              data: {
                ...data,
                savedAt: item.updated_at || data.savedAt,
                playerName: item.character_name || data.playerName,
                worldName: data.worldName || item.world_name || data.worldGenre,
              },
            });
            if (!slots.has(slot) || (cloud.savedAt || "") >= (slots.get(slot).savedAt || "")) slots.set(slot, cloud);
          }
        }
      }
      return [...slots.values()].sort((a, b) => (b.savedAt || "").localeCompare(a.savedAt || "") || a.slot - b.slot);
    },
    async getSaveInfo(slot) {
      return (await game.listSaves()).find((info) => info.slot === slot);
    },
    loadSave(slot, source) {
      discardDraft();
      if (slot === AUTO_SAVE_SLOT) return continueGame(source);
      if (slot > AUTO_SAVE_SLOT && slot <= SAVE_SLOTS) return loadSlot(slot - 1, source);
    },
    selectGenre(genre) {
      if (!genres.has(genre) || !beginDraft(genre, genres.get(genre).group)) return;
      goToCharScreen();
    },
    selectCustomGenre(genre) {
      if (!beginDraft(genre)) return;
      detailGenre = "";
      document.getElementById("world-screen").dataset.custom = "true";
      selectGenreCard(genre);
      document.getElementById("app-custom-back").classList.remove("hidden");
      document.getElementById("app-custom-next").classList.toggle("hidden", genre !== "自定义");
    },
    finishDraft() {
      draft = null;
    },
    ownsRun,
    startCharacter,
    continueAdventure() {
      discardDraft();
      if (ownsRun()) return open("game");
      return continueGame();
    },
    async saveApiKey() {
      if (await serverModelAvailability !== null) return;
      const input = document.getElementById("api-key-input");
      const key = input.value.trim();
      if (!key) {
        toast("请输入 DeepSeek API 密钥", "error");
        return;
      }
      state.apiKey = key;
      try {
        await _saveApiKey(key);
        toast("模型设置已保存");
      } catch (error) {
        toast("模型密钥仅在当前页面有效，浏览器未能保存", "error");
      }
    },
  };
  window.YijieGame = game;
  const byId = (id) => document.getElementById(id);
  const images = {
    奇幻仙侠: "world_cloud.jpg",
    赛博朋克: "world_neon.jpg",
    悬疑灵异: "world_fog.jpg",
    武侠江湖: "world_wuxia.jpg",
  };
  const summaries = {
    奇幻仙侠: "踏入灵气充盈的天地。你可以加入宗门、走访秘境，或从一介散修闯出自己的路。",
    赛博朋克: "霓虹灯下，企业、义体与地下组织争夺城市的控制权。你要决定相信谁，为谁行动。",
    悬疑灵异: "熟悉的日常里出现无法解释的线索。追查背后的来历，也要留意你触碰的禁忌。",
    武侠江湖: "各派在江湖上明争暗斗。从一身初学武艺出发，在恩怨与约定之间做出选择。",
  };
  const papers = {
    home: "home", world: "world", archive: "archive", profile: "profile",
    results: "world", "world-detail": "world", saves: "archive", "save-detail": "archive", favorites: "profile",
  };
  const nav = document.querySelector(".app-tabbar");
  const cards = [...document.querySelectorAll("#grid-male .genre-card, #grid-female .genre-card")];
  const genres = new Map(cards.map((card) => [
    card.dataset.genre,
    {
      card,
      group: card.closest("#grid-male") ? "male" : "female",
      description: card.querySelector(".desc").textContent,
    },
  ]));
  const favoritesCache = new Map();
  let detailGenre = "";
  let detailOrigin = "world";
  let detailTrigger = null;
  let detailOriginScroll = 0;
  let selectedSave = null;
  let archiveResume = null;
  let savesOrigin = "archive";
  let saveListRequest = 0;

  function create(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function action(label, name, className) {
    const control = create("button", className, label);
    control.type = "button";
    control.dataset.uiAction = name;
    return control;
  }

  function readImage(name, className = "") {
    const image = create("img", className);
    image.src = "assets/ui/" + name;
    image.alt = "";
    return image;
  }

  function renderCover(id, genre) {
    const cover = byId(id);
    const filename = images[genre];
    cover.replaceChildren(filename ? readImage(filename) : create("span", "app-cover-label", genre || "异界卷"));
    cover.classList.toggle("app-cover-placeholder", !filename);
  }

  function favoriteKey() {
    return "yijie_ui_favorites_" + (game.getOverview().scope || "device");
  }

  function favorites() {
    const key = favoriteKey();
    if (!favoritesCache.has(key)) {
      let saved = [];
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(parsed)) saved = parsed.filter((genre) => genres.has(genre));
      } catch (error) {
        console.warn("无法读取本机收藏", error.message);
      }
      favoritesCache.set(key, new Set(saved));
    }
    return favoritesCache.get(key);
  }

  function renderFavoriteButtons() {
    const saved = favorites().has(detailGenre);
    byId("app-favorite-count").textContent = String(favorites().size);
    byId("world-detail-screen").querySelectorAll('[data-ui-action="favorite"]').forEach((control) => {
      control.setAttribute("aria-pressed", String(saved));
      control.setAttribute("aria-label", saved ? "取消收藏世界" : "收藏世界");
      if (control.classList.contains("app-favorite-label")) control.textContent = saved ? "已收藏" : "收藏世界";
    });
  }

  function toggleFavorite() {
    if (!genres.has(detailGenre)) return;
    const saved = favorites();
    if (saved.has(detailGenre)) saved.delete(detailGenre);
    else saved.add(detailGenre);
    try {
      localStorage.setItem(favoriteKey(), JSON.stringify([...saved]));
    } catch (error) {
      toast("收藏保留在当前页面，浏览器未能保存", "error");
    }
    renderFavoriteButtons();
  }

  const featuredWorlds = {
    奇幻仙侠: { title: "云海之上", category: "东方仙侠", teaser: "踏上仙途，从宗门、秘境与山野之间走出自己的路。" },
    赛博朋克: { title: "第七霓虹", category: "赛博科幻", teaser: "霓虹之下，企业、义体与地下组织角力。" },
    悬疑灵异: { title: "阴阳诡录", category: "悬疑志怪", teaser: "循着日常中的异象，追查夜路上的旧事。" },
    武侠江湖: { category: "武侠" },
  };

  game.getWorldPresentation = (genre) => {
    const entry = genres.get(genre);
    if (!entry) return undefined;
    return {
      genre,
      title: genre,
      category: entry.group === "male" ? "男频题材" : "女频题材",
      frequency: entry.group,
      keywords: entry.description.replaceAll("·", "、"),
      teaser: entry.description.replaceAll("·", "、"),
      cover: images[genre],
      summary: summaries[genre] || entry.description.replaceAll("·", "、"),
      ...featuredWorlds[genre],
    };
  };

  const homeWorldColumns = [
    ["赛博朋克", "奇幻仙侠"],
    ["悬疑灵异", "武侠江湖"],
  ];
  byId("app-home-worlds").replaceChildren(...homeWorldColumns.map((genresInColumn, columnIndex) => {
    const column = create("div", "app-featured-column");
    genresInColumn.forEach((genre, rowIndex) => {
      const world = game.getWorldPresentation(genre);
      const tile = action("", "inspect-world", "app-world-tile");
      tile.dataset.genre = genre;
      tile.classList.toggle("app-world-tile-tall", rowIndex === columnIndex);
      const cover = readImage(world.cover);
      cover.loading = "lazy";
      tile.append(cover, create("strong", "", world.title), create("small", "", world.category));
      column.append(tile);
    });
    return column;
  }));

  function inspectWorld(genre, origin = "world", trigger = null) {
    const match = game.getWorldPresentation(genre);
    if (!match) return;
    detailGenre = genre;
    detailOrigin = origin;
    detailTrigger = trigger;
    detailOriginScroll = byId(origin === "results" ? "app-results-scroll" : origin + "-screen")?.scrollTop || 0;
    byId("app-world-detail-label").textContent = match.category;
    byId("app-world-detail-title").textContent = match.title;
    byId("app-world-detail-summary").textContent = match.summary;
    renderCover("app-world-detail-cover", genre);
    renderFavoriteButtons();
    if (game.open("world-detail")) byId("app-world-detail-scroll").scrollTop = 0;
  }

  function backFromWorldDetail() {
    if (!game.open(detailOrigin)) return;
    const previous = byId(detailOrigin + "-screen");
    const scroller = detailOrigin === "results" ? byId("app-results-scroll") : previous;
    scroller.scrollTop = detailOriginScroll;
    const trigger = detailTrigger?.isConnected
      ? detailTrigger
      : [...previous.querySelectorAll('[data-ui-action="inspect-world"]')].find((card) => card.dataset.genre === detailGenre);
    trigger?.focus({ preventScroll: true });
  }

  function renderFavorites() {
    const container = byId("app-favorite-list");
    const items = [...favorites()].map((genre) => {
      const world = game.getWorldPresentation(genre);
      const control = action("", "inspect-world", "app-list-row");
      control.dataset.genre = genre;
      const cover = world.cover
        ? readImage(world.cover, "app-row-thumb app-favorite-cover")
        : create("span", "app-row-thumb app-favorite-cover app-favorite-placeholder", genre.slice(0, 2));
      cover.setAttribute("aria-hidden", "true");
      const copy = create("span", "app-save-copy");
      copy.append(create("small", "app-favorite-kind", world.category), create("strong", "", world.title));
      if (world.teaser) copy.append(create("small", "app-favorite-teaser", world.teaser));
      const chevron = create("span", "app-chevron", "›");
      chevron.setAttribute("aria-hidden", "true");
      control.append(cover, copy, chevron);
      return control;
    });
    byId("app-favorites-heading").hidden = !items.length;
    byId("app-favorites-total").textContent = String(items.length);
    if (!items.length) {
      const empty = create("div", "app-card app-empty");
      empty.append(create("p", "", "还没有收藏的世界。"), action("去世界库", "library", "ghost"));
      items.push(empty);
    }
    container.replaceChildren(...items);
  }

  function saveTitle(info) {
    if (!info) return "未命名冒险";
    if (info.worldName && info.worldName !== info.worldGenre) return info.worldName;
    return game.getWorldPresentation(info.worldGenre)?.title || info.worldGenre || "未命名冒险";
  }

  function saveLine(info) {
    const pieces = [];
    if (info.playerName) pieces.push(info.playerName);
    if (Number.isInteger(info.turnCount)) pieces.push("第 " + info.turnCount + " 回合");
    return pieces.join(" · ");
  }

  function saveCard(info, target) {
    const control = action("", target, "app-list-row app-save-row");
    if (info.slot !== undefined) control.dataset.slot = String(info.slot);
    const filename = images[info.worldGenre] || "home_hero.jpg";
    control.append(readImage(filename, "app-row-thumb"));
    const copy = create("span", "app-save-copy");
    copy.append(create("strong", "", saveTitle(info)));
    const line = saveLine(info);
    if (line) copy.append(create("small", "", line));
    if (target === "open-save") {
      const source = info.slot === AUTO_SAVE_SLOT ? "自动存档" : "手动存档 " + info.slot;
      const time = formatSaveTimeShort(info.savedAt);
      copy.append(create("small", "app-save-meta", [source, time].filter(Boolean).join(" · ")));
    }
    const chevron = create("span", "app-chevron", "›");
    chevron.setAttribute("aria-hidden", "true");
    control.append(copy, chevron);
    return control;
  }

  function fillHome(overview) {
    const main = document.querySelector('[data-ui-overview="home"]');
    const resume = overview.active || overview.recent;
    let record;
    if (resume) {
      record = saveCard(resume, "continue");
      const details = record.querySelector("small");
      record.setAttribute("aria-label", ["继续阅读", saveTitle(resume), details?.textContent].filter(Boolean).join("，"));
    } else if (overview.hasCloud) {
      record = action("", "saves", "app-list-row app-save-row");
      const copy = create("span", "app-save-copy");
      copy.append(create("strong", "", "查看云端存档"));
      copy.append(create("small", "", "可继续在其他设备保存的冒险"));
      record.append(copy, create("span", "app-chevron", "›"));
    } else {
      record = create("div", "app-home-empty");
      record.append(create("strong", "", "暂无续读进度"));
      record.append(create("p", "", "开始冒险后，最近的进度会出现在这里。"));
    }
    record.querySelector(".app-chevron")?.setAttribute("aria-hidden", "true");
    if (!main.firstElementChild?.isEqualNode(record)) {
      const restoreFocus = main.contains(document.activeElement);
      main.replaceChildren(record);
      if (restoreFocus) {
        (record instanceof HTMLButtonElement ? record : main.parentElement.querySelector("button"))?.focus({ preventScroll: true });
      }
    }
  }

  function archiveHero(resume) {
    archiveResume = resume || null;
    byId("app-archive-kicker").hidden = !resume;
    byId("app-archive-title").textContent = resume ? saveTitle(resume) : "还没有冒险记录";
    const picture = byId("archive-screen").querySelector(".app-archive-hero img");
    picture.src = "assets/ui/" + (images[resume?.worldGenre] || "world_cloud.jpg");
    byId("app-archive-subtitle").textContent = resume ? saveLine(resume) || "继续你的故事" : "从世界库选一个题材，创建你的角色。";
    byId("app-archive-resume").hidden = !resume;
    byId("app-archive-start").hidden = Boolean(resume);
    byId("app-archive-new").hidden = !resume;
  }

  function resumeArchive() {
    if (!archiveResume) return;
    if (archiveResume.slot === undefined) return game.continueAdventure();
    return game.loadSave(archiveResume.slot, archiveResume.source);
  }

  async function renderSaves(overview, name) {
    const isPreview = name === "archive";
    const resume = overview.active || overview.recent;
    if (isPreview) archiveHero(resume);
    else byId("app-saves-label").textContent = overview.hasCloud ? "本机与云端存档" : "本机存档";
    const request = ++saveListRequest;
    const container = byId(isPreview ? "app-archive-preview" : "app-save-list");
    container.replaceChildren(create("p", "app-empty", "正在读取存档…"));
    try {
      const items = await game.listSaves();
      if (request !== saveListRequest || document.body.dataset.appScreen !== name) return;
      if (isPreview) archiveHero(overview.active || items.find((item) => item.slot === AUTO_SAVE_SLOT) || items[0]);
      const rows = (isPreview ? items.slice(0, 1) : items).map((item) => saveCard(item, "open-save"));
      const empty = isPreview ? "开始冒险后，最近的存档会显示在这里。" : "还没有存档，开始冒险后会自动记录进度。";
      container.replaceChildren(...(rows.length ? rows : [create("p", "app-card app-empty", empty)]));
    } catch (error) {
      if (request !== saveListRequest || document.body.dataset.appScreen !== name) return;
      const row = create("div", "app-card app-empty");
      row.append(create("p", "", "暂时无法读取存档。"), action("重新读取", "retry-saves", "ghost"));
      container.replaceChildren(row);
    }
  }

  async function inspectSave(slot) {
    if (!Number.isInteger(slot)) return;
    const scope = game.getOverview().scope;
    const origin = document.body.dataset.appScreen;
    let info;
    try {
      info = await game.getSaveInfo(slot);
    } catch (error) {
      toast("暂时无法读取这条存档", "error");
      return;
    }
    if (scope !== game.getOverview().scope || origin !== document.body.dataset.appScreen) return;
    if (!info) {
      toast("这条存档暂时不可用", "error");
      return;
    }
    selectedSave = { slot: info.slot, source: info.source, scope, origin };
    byId("app-save-type").textContent = info.source === "cloud" ? "云端存档" : "本机存档";
    byId("app-save-title").textContent = saveTitle(info);
    renderCover("app-save-cover", info.worldGenre);
    const facts = [
      ["角色", info.playerName || "未命名"],
      ["题材", info.worldGenre || "未分类"],
      ["进度", Number.isInteger(info.turnCount) ? "第 " + info.turnCount + " 回合" : "已保存"],
      ["保存时间", info.savedAt ? formatSaveTime(info.savedAt) : "—"],
      ["槽位", info.slot === 0 ? "自动存档" : "手动槽位 " + info.slot],
    ];
    byId("app-save-event").hidden = !info.preview;
    byId("app-save-preview").textContent = info.preview || "";
    byId("app-save-facts").replaceChildren(...facts.map(([label, value]) => {
      const row = create("div");
      row.append(create("dt", "", label), create("dd", "", value));
      return row;
    }));
    game.open("save-detail");
    byId("save-detail-screen").querySelector(".app-save-detail-scroll").scrollTop = 0;
  }

  function syncReadingSizes() {
    byId("app-reading-settings").querySelectorAll("[data-size]").forEach((control) => {
      control.setAttribute("aria-pressed", String(Number(control.dataset.size) === _fontSizeIdx));
    });
  }

  const identityDescriptions = {
    山野散修: "自在修行，从山野独自踏上仙途。",
    小宗门弟子: "从宗门起步，跟随师门初入修行界。",
  };

  function identityControl(value, label, description) {
    const row = create("label", "app-identity-row");
    const radio = create("input", "visually-hidden");
    radio.type = "radio";
    radio.name = "character-identity";
    radio.value = value;
    const indicator = create("span", "app-identity-indicator");
    indicator.setAttribute("aria-hidden", "true");
    const text = create("span", "app-identity-copy");
    text.append(create("strong", "", label));
    if (description) text.append(create("small", "", description));
    row.append(radio, indicator, text);
    return row;
  }

  function showIdentitySelection(section, value, custom) {
    byId("app-custom-identity").hidden = !custom;
    const extra = custom ? "自定义身份" : section.options.indexOf(value) >= 2 ? value : "";
    byId("app-identity-more-label").textContent = extra ? "更多身份 · " + extra : "更多身份";
  }

  function syncIdentitySelection() {
    const section = characterIdentitySection(state.worldGenre);
    if (!section) return;
    const value = state.characterSheet.attributes[section.id] || section.options[0];
    const custom = !section.options.includes(value);
    const activeValue = custom ? "__custom__" : value;
    byId("app-character-identities").querySelectorAll('input[type="radio"]').forEach((input) => {
      input.checked = input.value === activeValue;
    });
    showIdentitySelection(section, value, custom);
  }

  function renderCharacterQuick() {
    const genre = state.worldGenre;
    const section = characterIdentitySection(genre);
    byId("app-character-world").textContent = game.getWorldPresentation(genre)?.title || genre;
    byId("app-character-question").textContent = section ? "你以谁的身份入局？" : "你的角色叫什么？";
    byId("app-character-lede").textContent = section
      ? "身份决定角色的出身，也会带进开场故事。"
      : "你也可以在详细设定中添加角色背景。";
    byId("app-character-identities").hidden = !section;
    if (!section) return;
    const choices = section.options.map((value) => identityControl(value, value, identityDescriptions[value]));
    byId("app-identity-primary").replaceChildren(...choices.slice(0, 2));
    byId("app-identity-extra").replaceChildren(...choices.slice(2), identityControl("__custom__", "自定义身份"));
    const current = state.characterSheet.attributes[section.id] || section.options[0];
    state.characterSheet.attributes[section.id] = current;
    const input = byId("app-custom-identity-input");
    input.value = section.options.includes(current) ? "" : current;
    input.setCustomValidity("");
    byId("app-identity-more").open = !section.options.slice(0, 2).includes(current);
    syncIdentitySelection();
  }

  byId("app-character-identities").addEventListener("change", (event) => {
    if (event.target.name !== "character-identity") return;
    const section = characterIdentitySection(state.worldGenre);
    const value = event.target.value;
    const custom = value === "__custom__";
    const input = byId("app-custom-identity-input");
    input.setCustomValidity("");
    state.characterSheet.attributes[section.id] = custom ? input.value.trim() : value;
    showIdentitySelection(section, value, custom);
  });
  byId("app-custom-identity-input").addEventListener("input", (event) => {
    const section = characterIdentitySection(state.worldGenre);
    event.target.setCustomValidity("");
    state.characterSheet.attributes[section.id] = event.target.value.trim();
  });
  document.addEventListener("yijie:character-identity", syncIdentitySelection);

  function startCharacter() {
    const section = characterIdentitySection(state.worldGenre);
    const custom = section && byId("app-identity-extra").querySelector('input[value="__custom__"]:checked');
    if (custom && !state.characterSheet.attributes[section.id]) {
      byId("app-identity-more").open = true;
      const input = byId("app-custom-identity-input");
      input.setCustomValidity("请输入身份描述，或选择一个现有身份。");
      input.reportValidity();
      return;
    }
    for (const attr of CHARACTER_TEMPLATES[state.worldGenre] || []) {
      if (!state.characterSheet.attributes[attr.id]) randomAttribute(attr.id);
    }
    if (!state.characterSheet.gender) selectGender("其他");
    if (!byId("player-name-input").value.trim()) randomName();
    return startNewGame();
  }

  function changeScreen(name) {
    document.body.dataset.appScreen = name;
    const tab = papers[name];
    nav.hidden = !["home", "world", "archive", "profile"].includes(name);
    nav.querySelectorAll("[data-ui-nav]").forEach((button) => {
      if (button.dataset.uiNav === tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (name === "game") runScope = scope();
    const active = byId(name + "-screen");
    if (active && name !== "game") {
      const heading = active.querySelector("h1, h2");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
    render(name);
  }

  function render(name) {
    const overview = game.getOverview();
    if (name === "home") fillHome(overview);
    if (name === "archive" || name === "saves") void renderSaves(overview, name);
    if (name === "char") renderCharacterQuick();
    if (name === "title") {
      byId("title-screen").querySelector("[data-ui-action=start-resume]").hidden = !(overview.active || overview.recent);
    }
    if (name === "game") byId("app-reader-title").textContent = overview.active ? saveTitle(overview.active) : "互动阅读";
    if (name === "favorites") renderFavorites();
    if (name === "profile") {
      byId("app-profile-name").textContent = overview.user?.name || "行者";
      byId("app-profile-status").textContent = overview.user?.type === "cloud" ? "已登录云端账户" : "游客与本机存档";
      syncReadingSizes();
    }
    renderFavoriteButtons();
  }

  for (const [genre, info] of genres) {
    info.card.classList.add("app-world-item");
    const filename = images[genre];
    if (filename) {
      const icon = info.card.querySelector(".icon");
      icon.replaceChildren(readImage(filename));
    }
    info.card.querySelector(".icon").setAttribute("aria-hidden", "true");
  }

  document.addEventListener("yijie:screen", (event) => changeScreen(event.detail.name));
  document.addEventListener("yijie:progress", () => render(document.body.dataset.appScreen || "title"));

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const direct = event.target.closest("#world-screen .genre-card[data-genre]");
    if (direct) {
      const genre = direct.dataset.genre;
      if (genres.has(genre) || ["穿越小说", "自定义"].includes(genre)) {
        event.preventDefault();
        event.stopPropagation();
        if (genres.has(genre)) inspectWorld(genre, "world", direct);
        else game.selectCustomGenre(genre);
        return;
      }
    }
    const control = event.target.closest("[data-ui-action]");
    if (!control) return;
    const name = document.body.dataset.appScreen || "title";
    const actionName = control.dataset.uiAction;
    const actions = {
      home: () => game.open("home"),
      library: () => game.open("world"),
      archive: () => game.open("archive"),
      saves: () => {
        savesOrigin = ["home", "archive", "profile", "reader-outcome"].includes(name) ? name : "archive";
        game.open("saves");
      },
      "back-from-saves": () => game.open(savesOrigin),
      "back-from-save": () => game.open(selectedSave?.origin || "saves"),
      "start-resume": () => game.continueAdventure(),
      "start-character": startCharacter,
      "leave-game": () => { if (game.open("archive")) toggleMenuDrawer(); },
      profile: () => game.open("profile"),
      favorites: () => game.open("favorites"),
      "back-to-world": () => {
        if (draft && byId("world-screen").dataset.custom) showScreen("world");
        else game.open(detailGenre ? "world-detail" : "world");
      },
      "back-world-detail": backFromWorldDetail,
      "manage-saves": () => showSaveManager(),
      "retry-saves": () => void renderSaves(game.getOverview(), name),
      "inspect-world": () => inspectWorld(control.dataset.genre, name, control),
      "choose-world": () => game.selectGenre(detailGenre),
      "open-save": () => void inspectSave(Number(control.dataset.slot)),
      "read-save": () => {
        if (selectedSave && selectedSave.scope === game.getOverview().scope) game.loadSave(selectedSave.slot, selectedSave.source);
        else game.open("archive");
      },
      "save-model-key": () => game.saveApiKey(),
      "resume-archive": resumeArchive,
      "reading-size": () => {
        const size = Number(control.dataset.size);
        if (size !== _fontSizeIdx) changeFontSize(size - _fontSizeIdx);
        syncReadingSizes();
      },
      continue: () => game.continueAdventure(),
      favorite: toggleFavorite,
      inventory: () => showInventory(),
    };
    if (Object.hasOwn(actions, actionName)) {
      event.preventDefault();
      actions[actionName]();
    }
  }, true);
  render("title");
})();
