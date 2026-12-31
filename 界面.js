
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
      (document.getElementById("command-input").disabled || document.getElementById("btn-suggest").disabled);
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
    document.querySelector("#world-screen .btn-random-all").style.display = "";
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
    continueAdventure() {
      discardDraft();
      if (ownsRun()) return open("game");
      return continueGame();
    },
    async saveApiKey() {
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
    "world-detail": "world", "save-detail": "archive", favorites: "profile",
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
  let libraryFilter = "all";
  let detailGenre = "";
  let detailOrigin = "world";
  let selectedSave = null;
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

  function libraryContent() {
    if (byId("world-screen").dataset.custom) return;
    const query = byId("app-world-query").value.trim().toLocaleLowerCase();
    let matches = 0;
    for (const [genre, record] of genres) {
      const matchesGroup = libraryFilter === "all" || libraryFilter === record.group;
      const matchesQuery = !query || (genre + " " + record.description + " " + (summaries[genre] || ""))
        .toLocaleLowerCase().includes(query);
      record.card.hidden = !(matchesGroup && matchesQuery);
      if (!record.card.hidden) matches++;
    }
    document.querySelectorAll("#world-screen [data-filter]").forEach((control) => {
      control.setAttribute("aria-pressed", String(control.dataset.filter === libraryFilter));
    });
    byId("app-world-empty").classList.toggle("hidden", matches !== 0);
    byId("world-freq-label").textContent = query ? "搜索结果" : "推荐世界";
    for (const id of ["grid-male", "grid-female"]) {
      const grid = byId(id);
      grid.style.display = [...grid.children].some((card) => !card.hidden) ? "grid" : "none";
    }
    byId("tab-common-world").style.display = "";
    byId("app-world-creative").hidden = false;
  }

  function inspectWorld(genre, origin = "world") {
    const match = genres.get(genre);
    if (!match) return;
    detailGenre = genre;
    detailOrigin = origin;
    byId("app-world-detail-label").textContent = match.group === "male" ? "男频题材" : "女频题材";
    byId("app-world-detail-title").textContent = genre;
    byId("app-world-detail-summary").textContent = summaries[genre] || match.description.replaceAll("·", "、");
    renderCover("app-world-detail-cover", genre);
    renderFavoriteButtons();
    game.open("world-detail");
  }

  function renderFavorites() {
    const container = byId("app-favorite-list");
    const items = [...favorites()].map((genre) => {
      const control = action("", "inspect-world", "app-list-row");
      control.dataset.genre = genre;
      if (images[genre]) control.append(readImage(images[genre], "app-row-thumb"));
      control.append(create("span", "", genre), create("span", "app-chevron", "›"));
      return control;
    });
    if (!items.length) {
      const empty = create("div", "app-card app-empty");
      empty.append(create("p", "", "还没有收藏的世界。"), action("去世界库", "library", "ghost"));
      items.push(empty);
    }
    container.replaceChildren(...items);
  }

  function saveTitle(info) {
    return info?.worldName || info?.worldGenre || "未命名冒险";
  }

  function saveLine(info) {
    const pieces = [];
    if (info.playerName) pieces.push(info.playerName);
    if (Number.isInteger(info.turnCount)) pieces.push("第 " + info.turnCount + " 回合");
    if (info.savedAt) {
      const date = new Date(info.savedAt);
      if (!Number.isNaN(date.valueOf())) pieces.push(new Intl.DateTimeFormat("zh-CN", {
        month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
      }).format(date));
    }
    return pieces.join(" / ");
  }

  function saveCard(info, target) {
    const control = action("", target, "app-list-row app-save-row");
    if (info.slot !== undefined) control.dataset.slot = String(info.slot);
    const filename = images[info.worldGenre] || "home_hero.jpg";
    control.append(readImage(filename, "app-row-thumb"));
    const copy = create("span", "app-save-copy");
    copy.append(create("strong", "", saveTitle(info)));
    const label = target === "open-save" ? (info.slot === AUTO_SAVE_SLOT ? "自动存档" : "槽位 " + info.slot) : "";
    const line = [label, saveLine(info)].filter(Boolean).join(" / ");
    if (line) copy.append(create("small", "", line));
    control.append(copy, create("span", "app-chevron", "›"));
    return control;
  }

  function fillHome(overview) {
    const main = document.querySelector('[data-ui-overview="home"]');
    const resume = overview.active || overview.recent;
    if (resume) {
      main.replaceChildren(saveCard(resume, "continue"));
    } else {
      const card = create("div", "app-card app-empty");
      const message = overview.hasAutoSave ? "已有云端进度，可以继续冒险。" : "选择一个世界，开启第一段故事。";
      card.append(create("p", "", message));
      card.append(action(overview.hasAutoSave ? "继续冒险" : "去世界库", overview.hasAutoSave ? "continue" : "library", "ghost"));
      if (overview.hasCloud) card.append(action("查看云端存档", "archive", "ghost"));
      main.replaceChildren(card);
    }
  }

  async function renderArchive(overview) {
    const resume = overview.active || overview.recent;
    byId("app-archive-title").textContent = resume ? saveTitle(resume) : "我的冒险";
    const image = byId("archive-screen").querySelector(".app-archive-hero img");
    image.src = "assets/ui/" + (images[resume?.worldGenre] || "world_cloud.jpg");
    byId("app-archive-subtitle").textContent = resume ? saveLine(resume) || "继续你的故事" : "在这里查看进度和存档。";
    const resumeButton = byId("btn-continue");
    const hasResume = !!resume || overview.hasAutoSave;
    resumeButton.style.display = hasResume ? "" : "none";
    resumeButton.classList.toggle("app-primary", hasResume);
    resumeButton.classList.toggle("ghost", !hasResume);
    const newAdventure = byId("archive-screen").querySelector(".app-archive-actions [data-ui-action=library]");
    newAdventure.classList.toggle("app-primary", !hasResume);
    newAdventure.classList.toggle("ghost", hasResume);
    byId("btn-load-slot").style.display = "";
    const request = ++saveListRequest;
    const container = byId("app-save-list");
    container.replaceChildren(create("p", "app-empty", "正在读取存档…"));
    try {
      const items = await game.listSaves();
      if (request !== saveListRequest || document.body.dataset.appScreen !== "archive") return;
      const rows = items.map((item) => saveCard(item, "open-save"));
      container.replaceChildren(...(rows.length ? rows : [create("p", "app-empty", "还没有已保存的冒险。")]));
    } catch (error) {
      if (request !== saveListRequest) return;
      const row = create("div", "app-card app-empty");
      row.append(create("p", "", "暂时无法读取存档。"), action("打开存档管理", "manage-saves", "ghost"));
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
    selectedSave = { slot: info.slot, source: info.source, scope };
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
    if (info.preview) facts.push(["剧情摘要", info.preview]);
    byId("app-save-facts").replaceChildren(...facts.map(([label, value]) => {
      const row = create("div");
      row.append(create("dt", "", label), create("dd", "", value));
      return row;
    }));
    game.open("save-detail");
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
    if (name === "world") libraryContent();
    if (name === "archive") void renderArchive(overview);
    if (name === "game") byId("app-reader-title").textContent = overview.active ? saveTitle(overview.active) : "互动阅读";
    if (name === "favorites") renderFavorites();
    if (name === "profile") {
      byId("app-profile-name").textContent = overview.user?.name || "行者";
      byId("app-profile-status").textContent = overview.user?.type === "cloud" ? "已登录云端账户" : "游客与本机存档";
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

  byId("app-library-search").addEventListener("submit", (event) => {
    event.preventDefault();
    libraryContent();
  });
  byId("app-world-query").addEventListener("input", libraryContent);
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
        if (genres.has(genre)) inspectWorld(genre);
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
      "leave-game": () => { if (game.open("archive")) toggleMenuDrawer(); },
      profile: () => game.open("profile"),
      favorites: () => game.open("favorites"),
      "back-to-world": () => {
        if (draft && byId("world-screen").dataset.custom) showScreen("world");
        else game.open(detailGenre ? "world-detail" : "world");
      },
      "back-world-detail": () => game.open(detailOrigin),
      "manage-saves": () => showSaveManager(),
      "filter-worlds": () => {
        libraryFilter = control.dataset.filter;
        libraryContent();
      },
      "inspect-world": () => inspectWorld(control.dataset.genre, name),
      "random-world": () => {
        const choices = [...genres].filter(([, info]) => !info.card.hidden);
        if (choices.length) inspectWorld(choices[Math.floor(Math.random() * choices.length)][0]);
      },
      "choose-world": () => game.selectGenre(detailGenre),
      "open-save": () => void inspectSave(Number(control.dataset.slot)),
      "read-save": () => {
        if (selectedSave && selectedSave.scope === game.getOverview().scope) game.loadSave(selectedSave.slot, selectedSave.source);
        else game.open("archive");
      },
      "save-model-key": () => game.saveApiKey(),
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
