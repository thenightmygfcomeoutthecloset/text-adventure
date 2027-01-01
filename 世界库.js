(() => {
  const library = document.getElementById("world-screen");
  const main = document.getElementById("main-content");
  const game = window.YijieGame;
  const settings = library.querySelector(".settings-section");
  const collections = [
    { key: "all", label: "全部" },
    { key: "xianxia", label: "仙侠", genres: ["奇幻仙侠", "都市修真", "玄幻言情"] },
    { key: "scifi", label: "科幻", genres: ["科幻", "赛博朋克", "蒸汽朋克"] },
    { key: "mystery", label: "悬疑", genres: ["悬疑灵异", "克苏鲁"] },
    { key: "male", label: "男频" },
    { key: "female", label: "女频" },
  ];
  const catalog = [...library.querySelectorAll("#grid-male .genre-card, #grid-female .genre-card")]
    .map((card) => game.getWorldPresentation(card.dataset.genre));
  const data = { query: "", filter: "all" };
  let libraryTrigger = null;
  let libraryScroll = 0;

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
    control.addEventListener("click", () => onClick(collection.key, control));
    return control;
  }

  function titleButton(value, icon) {
    const button = create("button", icon ? "app-icon-button" : "app-back");
    button.type = "button";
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
      : create("span", "catalog-thumb catalog-thumb-placeholder", entry.title.slice(0, 2));
    cover.setAttribute("aria-hidden", "true");
    const copy = create("span", "catalog-copy");
    const category = create("small", "", entry.category);
    if (entry.title !== entry.genre) {
      category.append(create("span", "visually-hidden", "，题材：" + entry.genre));
    }
    copy.append(
      category,
      create("strong", "", entry.title),
      create("span", "", entry.teaser),
    );
    const arrow = create("span", "catalog-chevron", "›");
    arrow.setAttribute("aria-hidden", "true");
    card.append(cover, copy, arrow);
    return card;
  }

  const results = create("section", "screen app-page hidden");
  results.id = "results-screen";
  results.inert = true;
  results.setAttribute("aria-labelledby", "app-results-heading");
  const page = create("div", "app-page-content catalog-results-content");
  page.id = "app-results-scroll";
  const header = create("header", "app-header catalog-detail-header");
  const back = titleButton("返回世界库");
  back.addEventListener("click", () => {
    if (!game.open("world")) return;
    library.scrollTop = libraryScroll;
    libraryTrigger?.focus({ preventScroll: true });
  });
  const title = create("h1", "", "题材筛选结果");
  title.id = "app-results-heading";
  header.append(back, title);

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
  input.addEventListener("input", () => {
    if (input.value || !data.query) return;
    data.query = "";
    renderResults();
  });

  const resultFilters = create("div", "app-genre-tabs catalog-result-tabs");
  resultFilters.setAttribute("role", "group");
  resultFilters.setAttribute("aria-label", "筛选题材");
  const resultCount = create("p", "catalog-count");
  resultCount.setAttribute("role", "status");
  const resultList = create("div", "catalog-stack");
  const empty = create("div", "catalog-empty");
  empty.append(
    create("strong", "", "没有匹配的世界"),
    create("p", "", "换个关键词，或清除筛选查看全部题材。"),
  );
  const resultLead = create("div", "catalog-result-lead");
  const reset = create("button", "catalog-reset", "清除筛选");
  reset.type = "button";
  reset.addEventListener("click", () => {
    data.filter = "all";
    data.query = "";
    input.value = "";
    renderResults();
    resultFilters.querySelector('[data-catalog-filter="all"]').focus({ preventScroll: true });
  });
  resultLead.append(create("h2", "catalog-heading", "匹配的世界"), reset);
  function filterResults(key) {
    data.filter = key;
    data.query = input.value.trim();
    renderResults();
  }
  resultFilters.append(...collections.slice(0, 4).map((entry) => chip(entry, filterResults)));
  const frequency = create("details", "catalog-frequency");
  const frequencyLabel = create("summary", "", "更多筛选");
  const frequencyFilters = create("div", "app-genre-tabs");
  frequencyFilters.setAttribute("role", "group");
  frequencyFilters.setAttribute("aria-label", "按阅读分区筛选");
  frequencyFilters.append(...collections.slice(4).map((entry) => chip(entry, filterResults)));
  const random = create("button", "ghost", "随机世界");
  random.type = "button";
  random.addEventListener("click", () => {
    const cards = [...resultList.querySelectorAll(".catalog-card")];
    if (cards.length) cards[Math.floor(Math.random() * cards.length)].click();
  });
  frequency.append(frequencyLabel, frequencyFilters, random);
  page.append(form, resultFilters, frequency, resultLead, resultCount, resultList, empty);
  results.append(header, page);
  main.append(results);

  function renderResults() {
    const group = collections.find((item) => item.key === data.filter);
    const terms = data.query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matches = catalog.filter((item) => {
      const inGroup = group.key === "all" || group.genres?.includes(item.genre) || group.key === item.frequency;
      const description = [item.title, item.genre, item.teaser, item.category, item.keywords].join(" ").toLocaleLowerCase();
      const hasQuery = terms.every((term) => description.includes(term));
      return inGroup && hasQuery;
    });
    resultCount.textContent = "共 " + matches.length + " 个世界";
    resultList.replaceChildren(...matches.map(worldCard));
    resultList.hidden = matches.length === 0;
    empty.hidden = matches.length > 0;
    reset.hidden = !data.query && data.filter === "all";
    random.disabled = matches.length === 0;
    frequencyLabel.textContent = group.key === "male" || group.key === "female" ? "更多筛选 · " + group.label : "更多筛选";
    for (const control of [...resultFilters.children, ...frequencyFilters.children]) {
      control.setAttribute("aria-pressed", String(control.dataset.catalogFilter === data.filter));
    }
  }

  function openResults(filter, query, trigger, showMore = false) {
    data.filter = filter;
    data.query = query;
    input.value = query;
    libraryTrigger = trigger;
    libraryScroll = library.scrollTop;
    frequency.open = showMore;
    renderResults();
    if (game.open("results")) page.scrollTop = 0;
  }

  const libraryForm = document.getElementById("app-library-search");
  const libraryQuery = document.getElementById("app-world-query");
  libraryForm.addEventListener("submit", (event) => {
    event.preventDefault();
    openResults("all", libraryQuery.value.trim(), libraryQuery);
  });
  const viewAll = titleButton("打开筛选", "library_filter.png");
  viewAll.classList.add("catalog-view-all");
  viewAll.addEventListener("click", () => openResults("all", libraryQuery.value.trim(), viewAll, true));
  library.querySelector(".app-header").append(viewAll);

  const libraryFilters = library.querySelector(".app-genre-tabs");
  libraryFilters.classList.add("catalog-feature-tabs");
  libraryFilters.replaceChildren(...collections.slice(0, 4).map((entry) => chip(entry, (key, trigger) => {
    openResults(key, libraryQuery.value.trim(), trigger);
  })));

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
})();
