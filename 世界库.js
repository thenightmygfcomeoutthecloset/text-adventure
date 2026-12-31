(() => {
  const library = document.getElementById("world-screen");
  const main = document.getElementById("main-content");
  const game = window.YijieGame;
  const settings = library.querySelector(".settings-section");
  const known = {
    奇幻仙侠: { cover: "world_cloud.jpg", category: "东方仙侠", description: "访山入宗，从一介散修闯出自己的路。" },
    赛博朋克: { cover: "world_neon.jpg", category: "赛博科幻", description: "在义体、企业和地下组织之间作出选择。" },
    悬疑灵异: { cover: "world_fog.jpg", category: "悬疑志怪", description: "沿着日常中的异常线索，查清旧事。" },
    武侠江湖: { cover: "world_wuxia.jpg", category: "武侠江湖" },
  };
  const collections = [
    { key: "all", label: "全部" },
    { key: "xianxia", label: "仙侠", genres: ["奇幻仙侠", "都市修真", "玄幻言情"] },
    { key: "scifi", label: "科幻", genres: ["科幻", "赛博朋克", "蒸汽朋克"] },
    { key: "mystery", label: "悬疑", genres: ["悬疑灵异", "克苏鲁"] },
    { key: "male", label: "男频" },
    { key: "female", label: "女频" },
  ];
  const catalog = [...library.querySelectorAll("#grid-male .genre-card, #grid-female .genre-card")].map((card) => ({
    genre: card.dataset.genre,
    frequency: card.closest("#grid-male") ? "male" : "female",
    description: card.querySelector(".desc").textContent,
    ...known[card.dataset.genre],
  }));
  const data = { query: "", filter: "all" };

  function create(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function image(filename, className) {
    const asset = create("img", className);
    asset.src = "assets/ui/" + filename;
    asset.alt = "";
    return asset;
  }

  function chip(collection, onClick) {
    const control = create("button", "", collection.label);
    control.type = "button";
    control.dataset.catalogFilter = collection.key;
    control.setAttribute("aria-pressed", String(collection.key === data.filter));
    control.addEventListener("click", () => onClick(collection.key));
    return control;
  }

  function titleButton(value, action, icon) {
    const button = create("button", icon ? "app-icon-button" : "app-back");
    button.type = "button";
    button.dataset.uiAction = action;
    button.setAttribute("aria-label", value);
    button.append(icon ? image(icon, "app-icon") : document.createTextNode("‹"));
    return button;
  }

  function worldCard(entry) {
    const card = create("button", "catalog-card");
    card.type = "button";
    card.dataset.uiAction = "inspect-world";
    card.dataset.genre = entry.genre;
    const cover = entry.cover
      ? image(entry.cover, "catalog-thumb")
      : create("span", "catalog-thumb catalog-thumb-placeholder", entry.genre.slice(0, 2));
    const copy = create("span", "catalog-copy");
    copy.append(
      create("small", "", entry.category || (entry.frequency === "male" ? "男频题材" : "女频题材")),
      create("strong", "", entry.genre),
      create("span", "", entry.description),
    );
    const arrow = create("span", "catalog-chevron", "›");
    arrow.setAttribute("aria-hidden", "true");
    card.append(cover, copy, arrow);
    return card;
  }

  const results = create("section", "screen app-page hidden");
  results.id = "results-screen";
  results.inert = true;
  const page = create("div", "app-page-content");
  const header = create("header", "app-header");
  header.append(titleButton("返回世界库", "library"), create("h1", "", "题材筛选结果"));

  const form = create("form", "app-search");
  form.setAttribute("role", "search");
  const input = create("input");
  input.type = "search";
  input.placeholder = "在结果中搜索";
  input.setAttribute("aria-label", "在结果中搜索");
  const submit = create("button", "", "搜索");
  submit.type = "submit";
  form.append(image("library_search.png", "app-icon"), input, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    data.query = input.value.trim();
    renderResults();
  });

  const resultFilters = create("div", "app-genre-tabs catalog-result-tabs");
  resultFilters.setAttribute("aria-label", "筛选题材");
  const resultCount = create("p", "catalog-count");
  resultCount.setAttribute("role", "status");
  const resultList = create("div", "catalog-stack");
  const empty = create("p", "catalog-empty", "没有找到符合条件的题材，试试另一个关键词。");
  function filterResults(key) {
    data.filter = key;
    data.query = input.value.trim();
    renderResults();
  }
  resultFilters.append(...collections.slice(0, 4).map((entry) => chip(entry, filterResults)));
  const frequency = create("details", "catalog-frequency");
  const frequencyFilters = create("div", "app-genre-tabs");
  frequencyFilters.append(...collections.slice(4).map((entry) => chip(entry, filterResults)));
  const random = create("button", "ghost", "随机世界");
  random.type = "button";
  random.addEventListener("click", () => {
    const cards = [...resultList.querySelectorAll(".catalog-card")];
    if (cards.length) cards[Math.floor(Math.random() * cards.length)].click();
  });
  frequency.append(create("summary", "", "更多筛选"), frequencyFilters, random);
  page.append(header, form, resultFilters, create("h2", "catalog-heading", "匹配的世界"), resultCount, resultList, empty, frequency);
  results.append(page);
  main.append(results);

  function renderResults() {
    const group = collections.find((item) => item.key === data.filter);
    const query = data.query.toLocaleLowerCase();
    const matches = catalog.filter((item) => {
      const inGroup = group.key === "all" || ((group.genres || []).includes(item.genre)) || group.key === item.frequency;
      const hasQuery = !query || [item.genre, item.description, item.category].join(" ").toLocaleLowerCase().includes(query);
      return inGroup && hasQuery;
    });
    resultCount.textContent = "共 " + matches.length + " 个题材";
    resultList.replaceChildren(...matches.map(worldCard));
    empty.hidden = matches.length > 0;
    random.disabled = matches.length === 0;
    for (const control of [...resultFilters.children, ...frequencyFilters.children]) {
      control.setAttribute("aria-pressed", String(control.dataset.catalogFilter === data.filter));
    }
  }

  function openResults(filter, query = "") {
    data.filter = filter;
    data.query = query;
    input.value = query;
    renderResults();
    game.open("results");
  }

  const libraryForm = document.getElementById("app-library-search");
  const libraryQuery = document.getElementById("app-world-query");
  libraryForm.addEventListener("submit", (event) => {
    event.preventDefault();
    openResults("all", libraryQuery.value.trim());
  });
  const viewAll = titleButton("查看全部题材", "library", "library_filter.png");
  viewAll.removeAttribute("data-ui-action");
  viewAll.classList.add("catalog-view-all");
  viewAll.addEventListener("click", () => openResults("all"));
  library.querySelector(".app-header").append(viewAll);

  const libraryFilters = library.querySelector(".app-genre-tabs");
  libraryFilters.classList.add("catalog-feature-tabs");
  libraryFilters.replaceChildren(...collections.slice(0, 4).map((entry) => chip(entry, openResults)));

  const recommended = create("div", "catalog-recommended");
  const heading = create("h2", "catalog-heading", "推荐世界");
  const featureList = create("div", "catalog-stack");
  const topGenres = ["奇幻仙侠", "赛博朋克", "悬疑灵异"];
  for (const genre of topGenres) {
    featureList.append(worldCard(catalog.find((entry) => entry.genre === genre)));
  }
  recommended.append(heading, featureList);
  settings.prepend(recommended);

  for (const card of document.querySelectorAll("#tab-common-world .genre-card")) {
    const novel = card.dataset.genre === "穿越小说";
    card.replaceChildren(
      image(novel ? "reader_chapters.png" : "library_filter.png", "app-icon"),
      create("strong", "", novel ? "导入小说" : "自定义世界"),
      create("span", "catalog-chevron", "›"),
    );
  }

  document.addEventListener("yijie:screen", (event) => {
    if (event.detail.name === "results") renderResults();
  });
})();
