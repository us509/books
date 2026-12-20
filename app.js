/* US Books Hub v2 — Core Application Engine */
(function () {
  "use strict";

  var siteMeta = {
    site_name: "US Books Hub",
    site_url: "",
    site_description: "",
    feedback_email: ""
  };
  var categoryStructure = [];
  var allBooks = [];
  var activeCategory = "All";
  var activeSubCategory = "All";
  var searchQuery = "";
  var downloadDelay = 5;

  var savedIds = [];
  var lastRead = null; // { id: "1", page: 1 }
  var readerFontSize = 16;
  var readerTheme = "default";
  var dlTimer = null;

  // Active reader state
  var readerBook = null;
  var readerPage = 1;
  var readerTotalPages = 1;
  var pdfDocObj = null;
  var pdfScale = 1.25;
  var pdfUsingFallback = false;

  try {
    savedIds = JSON.parse(localStorage.getItem("us_bh_saved_v2") || "[]") || [];
    lastRead = JSON.parse(localStorage.getItem("us_bh_last_v2") || "null");
    if (localStorage.getItem("us_bh_theme_v2") === "light") {
      document.body.classList.add("light-theme");
    }
  } catch (e) {}

  function esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var toastEl = document.getElementById("toast");
  var toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 2300);
  }

  // ==================== 1. LIVE WELCOME GREETING + DAY & DATE ====================
  function updateWelcomeBar() {
    var now = new Date();
    var hr = now.getHours();
    var greet = "Good Night";
    if (hr >= 5 && hr < 12) greet = "Good Morning";
    else if (hr >= 12 && hr < 17) greet = "Good Afternoon";
    else if (hr >= 17 && hr < 21) greet = "Good Evening";

    var days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var dayName = days[now.getDay()];
    var dateStr = dayName + ", " + now.getDate() + " " + months[now.getMonth()] + " " + now.getFullYear();

    var gEl = document.getElementById("welcomeGreet");
    var dEl = document.getElementById("welcomeDate");
    if (gEl) gEl.textContent = "Welcome! " + greet;
    if (dEl) dEl.textContent = dateStr;
  }
  updateWelcomeBar();
  setInterval(updateWelcomeBar, 60000);

  // Theme Toggle
  var themeBtn = document.getElementById("themeBtn");
  function syncThemeLabel() {
    var isLight = document.body.classList.contains("light-theme");
    if (themeBtn) themeBtn.textContent = isLight ? "Dark" : "Light";
  }
  syncThemeLabel();
  function toggleTheme() {
    document.body.classList.toggle("light-theme");
    var isLight = document.body.classList.contains("light-theme");
    try { localStorage.setItem("us_bh_theme_v2", isLight ? "light" : "dark"); } catch (e) {}
    syncThemeLabel();
  }
  if (themeBtn) themeBtn.addEventListener("click", toggleTheme);

  // ==================== 2. SAFE AD SLOT MOUNTER ====================
  function mountAdSlot(el, slotKey, previewText) {
    if (!el) return;
    var cfg = window.US_ADS_CONFIG || { enabled: false, showTestPreview: false, slots: {} };
    var code = (cfg.slots && cfg.slots[slotKey]) ? String(cfg.slots[slotKey]).trim() : "";
    if (cfg.enabled && code) {
      el.classList.add("active");
      el.innerHTML = '<span class="ad-label">Advertisement</span><div class="ad-slot-inner"></div>';
      var inner = el.querySelector(".ad-slot-inner");
      var range = document.createRange();
      range.selectNode(inner);
      inner.appendChild(range.createContextualFragment(code));
    } else if (cfg.showTestPreview) {
      el.classList.add("active");
      el.innerHTML = '<span class="ad-label">Ad Slot Preview</span><div class="ad-preview-box">' + esc(previewText) + '</div>';
    } else {
      el.classList.remove("active");
      el.innerHTML = "";
    }
  }

  // ==================== 3. HELPERS (BOOKS, SHORT LINK, SAVED, CONTINUE) ====================
  function findBook(id) {
    var target = String(id || "").trim();
    for (var i = 0; i < allBooks.length; i++) {
      if (String(allBooks[i].id) === target) return allBooks[i];
    }
    return null;
  }

  function getShortBookUrl(bookId) {
    var base = window.location.origin + window.location.pathname;
    if (window.location.protocol === "file:" && siteMeta.site_url) {
      base = siteMeta.site_url;
    }
    base = base.replace(/index\.html$/i, "");
    if (base.charAt(base.length - 1) !== "/") base += "/";
    return base + "#" + encodeURIComponent(String(bookId));
  }

  function isSaved(id) {
    return savedIds.indexOf(String(id)) !== -1;
  }

  function toggleSave(id) {
    var sid = String(id);
    var idx = savedIds.indexOf(sid);
    var added = false;
    if (idx === -1) {
      savedIds.push(sid);
      added = true;
      showToast("Saved to your Saved list!");
    } else {
      savedIds.splice(idx, 1);
      showToast("Removed from Saved list");
    }
    try { localStorage.setItem("us_bh_saved_v2", JSON.stringify(savedIds)); } catch (e) {}
    updateSavedBadge();
    renderBooks();
    return added;
  }

  function updateSavedBadge() {
    var b = document.getElementById("savedBadge");
    if (b) b.textContent = String(savedIds.length);
  }

  function saveLastRead(id, page) {
    lastRead = { id: String(id), page: Math.max(1, page || 1) };
    try { localStorage.setItem("us_bh_last_v2", JSON.stringify(lastRead)); } catch (e) {}
  }

  function clearLastRead() {
    lastRead = null;
    try { localStorage.removeItem("us_bh_last_v2"); } catch (e) {}
    showToast("Continue history cleared");
  }

  function getCategoriesList() {
    var map = {};
    var order = [];
    for (var i = 0; i < categoryStructure.length; i++) {
      var nm = categoryStructure[i].name;
      order.push(nm);
      map[nm] = (categoryStructure[i].subcategories || []).slice();
    }
    for (var j = 0; j < allBooks.length; j++) {
      var b = allBooks[j];
      if (!map[b.category]) {
        order.push(b.category);
        map[b.category] = [];
      }
      if (b.subcategory && map[b.category].indexOf(b.subcategory) === -1) {
        map[b.category].push(b.subcategory);
      }
    }
    return { order: order, subs: map };
  }

  function countBooks(cat, sub) {
    var c = 0;
    for (var i = 0; i < allBooks.length; i++) {
      var b = allBooks[i];
      if (cat !== "All" && b.category !== cat) continue;
      if (sub && sub !== "All" && b.subcategory !== sub) continue;
      c++;
    }
    return c;
  }

  // ==================== 4. CATEGORY-SMART TOP SEARCH + SUB-CATEGORY BAR ====================
  var searchInput = document.getElementById("searchInput");
  var searchScopeBtn = document.getElementById("searchScopeBtn");
  var searchClear = document.getElementById("searchClear");

  function syncTopBannerAndSearch() {
    var scopeLabel = activeCategory === "All"
      ? "All"
      : (activeSubCategory === "All" ? activeCategory : activeSubCategory);

    if (searchScopeBtn) searchScopeBtn.textContent = scopeLabel;
    if (searchInput) {
      if (activeCategory === "All") {
        searchInput.placeholder = "Search all books, PDFs & stories...";
      } else if (activeSubCategory === "All") {
        searchInput.placeholder = "Search in " + activeCategory + "...";
      } else {
        searchInput.placeholder = "Search in " + activeCategory + " > " + activeSubCategory + "...";
      }
    }

    var titleEl = document.getElementById("catBannerTitle");
    var badgeEl = document.getElementById("catTotalBadge");
    var stripEl = document.getElementById("subcatStrip");

    var totalInScope = countBooks(activeCategory, activeSubCategory);
    if (titleEl) {
      titleEl.textContent = activeCategory === "All"
        ? "All Books & Stories"
        : (activeSubCategory === "All" ? activeCategory : (activeCategory + " — " + activeSubCategory));
    }
    if (badgeEl) badgeEl.textContent = totalInScope + " Book(s)";

    if (stripEl) {
      stripEl.innerHTML = "";
      var info = getCategoriesList();
      if (activeCategory === "All") {
        // Show Main Categories with exact counts in order
        appendSubChip(stripEl, "All (" + allBooks.length + ")", true, function () {
          selectScope("All", "All");
        });
        for (var i = 0; i < info.order.length; i++) {
          (function (cn) {
            appendSubChip(stripEl, cn + " (" + countBooks(cn, "All") + ")", false, function () {
              selectScope(cn, "All");
            });
          })(info.order[i]);
        }
      } else {
        // Show Back to All + All in this Category + Ordered Sub-Categories with counts!
        appendSubChip(stripEl, "← All", false, function () {
          selectScope("All", "All");
        });
        appendSubChip(stripEl, "All " + activeCategory + " (" + countBooks(activeCategory, "All") + ")", activeSubCategory === "All", function () {
          selectScope(activeCategory, "All");
        });
        var subs = info.subs[activeCategory] || [];
        for (var s = 0; s < subs.length; s++) {
          (function (sn) {
            appendSubChip(stripEl, sn + " (" + countBooks(activeCategory, sn) + ")", activeSubCategory === sn, function () {
              selectScope(activeCategory, sn);
            });
          })(subs[s]);
        }
      }
    }
  }

  function appendSubChip(parent, text, isActive, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sub-chip" + (isActive ? " active" : "");
    btn.textContent = text;
    btn.addEventListener("click", onClick);
    parent.appendChild(btn);
  }

  function selectScope(cat, sub) {
    activeCategory = cat || "All";
    activeSubCategory = sub || "All";
    syncTopBannerAndSearch();
    renderBooks();
  }

  if (searchInput) {
    searchInput.addEventListener("input", function () {
      searchQuery = searchInput.value;
      if (searchClear) searchClear.classList.toggle("visible", searchQuery.length > 0);
      renderBooks();
    });
  }
  if (searchClear) {
    searchClear.addEventListener("click", function () {
      searchQuery = "";
      searchInput.value = "";
      searchClear.classList.remove("visible");
      renderBooks();
    });
  }
  if (searchScopeBtn) {
    searchScopeBtn.addEventListener("click", function () {
      openCategoriesModal();
    });
  }

  // ==================== 5. RENDER BOOKS GRID ====================
  var bookGrid = document.getElementById("bookGrid");
  function renderBooks() {
    if (!bookGrid) return;
    var q = searchQuery.toLowerCase().trim();
    var list = allBooks.filter(function (b) {
      if (activeCategory !== "All" && b.category !== activeCategory) return false;
      if (activeSubCategory !== "All" && b.subcategory !== activeSubCategory) return false;
      if (!q) return true;
      return (b.title || "").toLowerCase().indexOf(q) !== -1
        || (b.subcategory || "").toLowerCase().indexOf(q) !== -1
        || (b.category || "").toLowerCase().indexOf(q) !== -1
        || (b.description || "").toLowerCase().indexOf(q) !== -1;
    });

    if (!list.length) {
      bookGrid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">No books found here.<br>Try another search word or tap <strong>Categories</strong> below.</div>';
      return;
    }

    var html = "";
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      var sv = isSaved(b.id);
      var typeBadge = b.type === "pdf" ? "PDF" : "BOOK";
      html += '<article class="b-card" data-book-id="' + esc(b.id) + '">'
        + '<div class="b-cover">'
        + '<img src="' + esc(b.cover) + '" alt="' + esc(b.title) + '" loading="lazy">'
        + '<span class="b-type-pill">' + typeBadge + '</span>'
        + (sv ? '<span class="b-saved-dot">Saved</span>' : '')
        + '</div>'
        + '<div class="b-body">'
        + '<span class="b-sub">' + esc(b.subcategory || b.category) + '</span>'
        + '<h3 class="b-title">' + esc(b.title) + '</h3>'
        + '<div class="b-foot"><span>' + esc(b.size || (b.pages_count + " Pages")) + '</span><span>Open →</span></div>'
        + '</div>'
        + '</article>';

      if (i === 3) {
        html += '<div id="inFeedAdSlot" class="ad-slot-wrap grid-ad-cell"></div>';
      }
    }
    bookGrid.innerHTML = html;
    mountAdSlot(document.getElementById("inFeedAdSlot"), "inFeedBanner", "In-Feed Auto Banner Ad Slot (Between Books)");
  }

  if (bookGrid) {
    bookGrid.addEventListener("click", function (e) {
      var card = e.target.closest("[data-book-id]");
      if (card) {
        openBookDetailModal(card.getAttribute("data-book-id"), true);
      }
    });
  }

  // ==================== 6. BOOK DETAIL SCREEN (NAME + DESCRIPTION + 4 BUTTONS) ====================
  var detailModal = document.getElementById("detailModal");
  var detailBody = document.getElementById("detailBody");

  function openBookDetailModal(bookId, updateHash) {
    var b = findBook(bookId);
    if (!b) return;
    if (updateHash) {
      try { history.replaceState(null, "", "#" + encodeURIComponent(String(b.id))); } catch (e) {}
    }

    var sv = isSaved(b.id);
    var pCount = b.pages_count || (b.pages ? b.pages.length : 1);
    document.getElementById("detailHeadTitle").textContent = b.category + " › " + (b.subcategory || "Book");

    detailBody.innerHTML =
      '<div class="detail-top">'
      + '<img class="detail-cover" src="' + esc(b.cover) + '" alt="' + esc(b.title) + '">'
      + '<div class="detail-meta">'
      + '<h3>' + esc(b.title) + '</h3>'
      + '<div class="detail-tags">'
      + '<span class="d-tag">' + esc(b.category) + '</span>'
      + (b.subcategory ? '<span class="d-tag">' + esc(b.subcategory) + '</span>' : '')
      + '<span class="d-tag">' + esc(b.type === "pdf" ? "PDF Book" : "Online Book") + ' • ' + pCount + ' Pages</span>'
      + '</div>'
      + '<div style="font-size:0.78rem;color:var(--muted);">By ' + esc(b.author || "US Books Hub") + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="detail-desc"><strong>Description:</strong><br>' + esc(b.description || "Free digital book available on US Books Hub.") + '</div>'
      + '<div class="detail-actions">'
      + '<button id="dtOpenBtn" class="btn btn-green" type="button">Open Book</button>'
      + '<button id="dtSaveBtn" class="btn ' + (sv ? 'btn-amber' : 'btn-outline') + '" type="button">' + (sv ? 'Saved ★' : 'Save Book') + '</button>'
      + '<button id="dtDlBtn" class="btn btn-blue" type="button">Download</button>'
      + '<button id="dtShareBtn" class="btn btn-purple" type="button">Share Link</button>'
      + '</div>';

    document.getElementById("dtOpenBtn").addEventListener("click", function () {
      detailModal.classList.remove("open");
      var startPg = (lastRead && lastRead.id === String(b.id)) ? lastRead.page : 1;
      openReaderModal(b.id, startPg);
    });

    document.getElementById("dtSaveBtn").addEventListener("click", function () {
      var nowSaved = toggleSave(b.id);
      this.textContent = nowSaved ? "Saved ★" : "Save Book";
      this.className = "btn " + (nowSaved ? "btn-amber" : "btn-outline");
    });

    document.getElementById("dtDlBtn").addEventListener("click", function () {
      detailModal.classList.remove("open");
      openDownloadGate(b.id);
    });

    document.getElementById("dtShareBtn").addEventListener("click", function () {
      openShareModal(b);
    });

    detailModal.classList.add("open");
  }

  // ==================== 7. SHORT LINK SHARE MODAL (#1, #2...) ====================
  var shareModal = document.getElementById("shareModal");
  var shareBody = document.getElementById("shareBody");

  function openShareModal(b) {
    var shortUrl = getShortBookUrl(b.id);
    var shareText = b.title + " (" + (b.subcategory || b.category) + ")\nRead or Download Free on US Books Hub:\n" + shortUrl;

    shareBody.innerHTML =
      '<p style="font-size:0.86rem;color:var(--muted);margin-bottom:8px;">Direct link to open <strong>' + esc(b.title) + '</strong> directly on US Books Hub:</p>'
      + '<div class="share-link-box">' + esc(shortUrl) + '</div>'
      + '<div class="list-stack">'
      + '<button id="shWaBtn" class="btn btn-green" type="button">Share on WhatsApp</button>'
      + '<button id="shCopyBtn" class="btn btn-blue" type="button">Copy Short Link</button>'
      + '<button id="shNativeBtn" class="btn btn-outline" type="button">Share to Other Apps</button>'
      + '</div>';

    document.getElementById("shWaBtn").addEventListener("click", function () {
      window.open("https://wa.me/?text=" + encodeURIComponent(shareText), "_blank");
    });

    document.getElementById("shCopyBtn").addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shortUrl).then(function () {
          showToast("Short link copied!");
        }).catch(function () {
          fallbackCopy(shortUrl);
        });
      } else {
        fallbackCopy(shortUrl);
      }
    });

    document.getElementById("shNativeBtn").addEventListener("click", function () {
      if (navigator.share) {
        navigator.share({ title: b.title + " — US Books Hub", text: b.description || b.title, url: shortUrl }).catch(function () {});
      } else {
        fallbackCopy(shortUrl);
      }
    });

    shareModal.classList.add("open");
  }

  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast("Short link copied!"); } catch (e) {}
    document.body.removeChild(ta);
  }

  // ==================== 8. PAGE-BY-PAGE READER (PDF.js + TEXT PAGES) ====================
  var readerModal = document.getElementById("readerModal");
  var readerTitle = document.getElementById("readerTitle");
  var readerBody = document.getElementById("readerBody");
  var rdPrevBtn = document.getElementById("rdPrevBtn");
  var rdNextBtn = document.getElementById("rdNextBtn");
  var rdGotoBtn = document.getElementById("rdGotoBtn");

  function openReaderModal(bookId, startPage) {
    var b = findBook(bookId);
    if (!b) return;
    readerBook = b;
    pdfDocObj = null;
    pdfUsingFallback = false;
    readerPage = Math.max(1, startPage || 1);

    readerTitle.textContent = b.title;
    readerModal.classList.add("open");

    if (b.type === "pdf" && b.pdf_url) {
      renderPdfReaderInit(b);
    } else {
      var pgs = (Array.isArray(b.pages) && b.pages.length) ? b.pages : [b.description || "Content unavailable."];
      readerTotalPages = pgs.length;
      if (readerPage > readerTotalPages) readerPage = 1;
      renderTextReaderPage();
    }
  }

  function updateReaderNavButtons() {
    var ind = document.getElementById("pageIndicator");
    if (ind) {
      ind.textContent = pdfUsingFallback
        ? ("PDF Viewer (" + (readerBook.pages_count || "Online") + " Pages)")
        : ("Page " + readerPage + " of " + readerTotalPages);
    }
    if (rdPrevBtn) rdPrevBtn.disabled = pdfUsingFallback || readerPage <= 1;
    if (rdNextBtn) rdNextBtn.disabled = pdfUsingFallback || readerPage >= readerTotalPages;
    if (rdGotoBtn) rdGotoBtn.disabled = pdfUsingFallback || readerTotalPages <= 1;
    if (readerBook) saveLastRead(readerBook.id, readerPage);
  }

  function renderTextReaderPage() {
    var pgs = (Array.isArray(readerBook.pages) && readerBook.pages.length) ? readerBook.pages : [readerBook.description || ""];
    readerTotalPages = pgs.length;
    readerPage = Math.max(1, Math.min(readerPage, readerTotalPages));

    readerBody.innerHTML =
      '<div id="readerAdSlot" class="ad-slot-wrap"></div>'
      + '<div class="reader-head-bar">'
      + '<span id="pageIndicator" class="page-indicator">Page ' + readerPage + ' of ' + readerTotalPages + '</span>'
      + '<div class="reader-tools">'
      + '<button class="btn btn-outline" type="button" id="fDec">A-</button>'
      + '<button class="btn btn-outline" type="button" id="fInc">A+</button>'
      + '<button class="btn btn-outline" type="button" id="tDark">Dark</button>'
      + '<button class="btn btn-outline" type="button" id="tSepia">Sepia</button>'
      + '<button class="btn btn-outline" type="button" id="tPaper">Light</button>'
      + '<button class="btn btn-blue" type="button" id="rDlBtn">Download</button>'
      + '</div>'
      + '</div>'
      + '<div id="readerSurface" class="reader-surface" dir="auto">' + esc(pgs[readerPage - 1]) + '</div>';

    mountAdSlot(document.getElementById("readerAdSlot"), "readerTopBanner", "Reader Top Banner Ad (Shown When Opening Book)");

    var surf = document.getElementById("readerSurface");
    function applyStyle() {
      if (!surf) return;
      surf.style.fontSize = readerFontSize + "px";
      surf.classList.remove("sepia", "paper");
      if (readerTheme === "sepia") surf.classList.add("sepia");
      if (readerTheme === "paper") surf.classList.add("paper");
    }
    applyStyle();

    document.getElementById("fDec").addEventListener("click", function () { readerFontSize = Math.max(13, readerFontSize - 2); applyStyle(); });
    document.getElementById("fInc").addEventListener("click", function () { readerFontSize = Math.min(26, readerFontSize + 2); applyStyle(); });
    document.getElementById("tDark").addEventListener("click", function () { readerTheme = "default"; applyStyle(); });
    document.getElementById("tSepia").addEventListener("click", function () { readerTheme = "sepia"; applyStyle(); });
    document.getElementById("tPaper").addEventListener("click", function () { readerTheme = "paper"; applyStyle(); });
    document.getElementById("rDlBtn").addEventListener("click", function () {
      readerModal.classList.remove("open");
      openDownloadGate(readerBook.id);
    });

    updateReaderNavButtons();
    readerBody.scrollTop = 0;
  }

  function renderPdfReaderInit(b) {
    readerTotalPages = b.pages_count || 1;
    readerBody.innerHTML =
      '<div id="readerAdSlot" class="ad-slot-wrap"></div>'
      + '<div class="reader-head-bar">'
      + '<span id="pageIndicator" class="page-indicator">Loading PDF...</span>'
      + '<div class="reader-tools">'
      + '<button class="btn btn-outline" type="button" id="zOut">Zoom -</button>'
      + '<button class="btn btn-outline" type="button" id="zIn">Zoom +</button>'
      + '<a class="btn btn-outline" href="' + esc(b.pdf_url) + '" target="_blank" rel="noopener">Full PDF</a>'
      + '<button class="btn btn-blue" type="button" id="rDlBtn">Download</button>'
      + '</div>'
      + '</div>'
      + '<div id="pdfStage" class="pdf-canvas-wrap"><canvas id="pdfCanvas"></canvas></div>';

    mountAdSlot(document.getElementById("readerAdSlot"), "readerTopBanner", "Reader Top Banner Ad (Shown When Opening PDF)");

    document.getElementById("zOut").addEventListener("click", function () {
      if (!pdfDocObj) return;
      pdfScale = Math.max(0.75, pdfScale - 0.2);
      renderPdfPage(readerPage);
    });
    document.getElementById("zIn").addEventListener("click", function () {
      if (!pdfDocObj) return;
      pdfScale = Math.min(2.4, pdfScale + 0.2);
      renderPdfPage(readerPage);
    });
    document.getElementById("rDlBtn").addEventListener("click", function () {
      readerModal.classList.remove("open");
      openDownloadGate(b.id);
    });

    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      window.pdfjsLib.getDocument(b.pdf_url).promise.then(function (pdf) {
        pdfDocObj = pdf;
        readerTotalPages = pdf.numPages;
        if (readerPage > readerTotalPages) readerPage = 1;
        renderPdfPage(readerPage);
      }).catch(function () {
        activatePdfFallback(b);
      });
    } else {
      activatePdfFallback(b);
    }
  }

  function renderPdfPage(num) {
    if (!pdfDocObj) return;
    readerPage = Math.max(1, Math.min(num, readerTotalPages));
    updateReaderNavButtons();
    pdfDocObj.getPage(readerPage).then(function (page) {
      var canvas = document.getElementById("pdfCanvas");
      if (!canvas) return;
      var ctx = canvas.getContext("2d");
      var vp = page.getViewport({ scale: pdfScale });
      canvas.width = vp.width;
      canvas.height = vp.height;
      page.render({ canvasContext: ctx, viewport: vp });
    });
  }

  function activatePdfFallback(b) {
    pdfUsingFallback = true;
    var stage = document.getElementById("pdfStage");
    var fullUrl = b.pdf_url;
    if (!/^https?:\/\//i.test(fullUrl)) {
      fullUrl = new URL(fullUrl, window.location.href).href;
    }
    var gview = "https://docs.google.com/gview?embedded=true&url=" + encodeURIComponent(fullUrl);
    if (stage) {
      stage.innerHTML = '<iframe class="pdf-fallback-frame" src="' + esc(gview) + '" title="' + esc(b.title) + '"></iframe>';
    }
    updateReaderNavButtons();
  }

  rdPrevBtn.addEventListener("click", function () {
    if (!readerBook || pdfUsingFallback || readerPage <= 1) return;
    readerPage -= 1;
    if (pdfDocObj) renderPdfPage(readerPage);
    else renderTextReaderPage();
  });

  rdNextBtn.addEventListener("click", function () {
    if (!readerBook || pdfUsingFallback || readerPage >= readerTotalPages) return;
    readerPage += 1;
    if (pdfDocObj) renderPdfPage(readerPage);
    else renderTextReaderPage();
  });

  rdGotoBtn.addEventListener("click", function () {
    if (!readerBook || pdfUsingFallback) return;
    var val = window.prompt("Go to Page (1 - " + readerTotalPages + "):", String(readerPage));
    var num = parseInt(val, 10);
    if (!isNaN(num) && num >= 1 && num <= readerTotalPages) {
      readerPage = num;
      if (pdfDocObj) renderPdfPage(readerPage);
      else renderTextReaderPage();
    }
  });

  // ==================== 9. 5-SECOND DOWNLOAD GATE (PHONE STORAGE) ====================
  var dlModal = document.getElementById("dlModal");
  var dlBody = document.getElementById("dlBody");

  function openDownloadGate(id) {
    var b = findBook(id);
    if (!b) return;
    clearInterval(dlTimer);
    document.getElementById("dlTitle").textContent = "Download: " + b.title;

    var left = downloadDelay;
    dlBody.innerHTML =
      '<div style="text-align:center;">'
      + '<p style="color:var(--muted);font-size:0.88rem;">Preparing free ' + (b.type === "pdf" ? "PDF file" : "book text file") + ' for phone storage...</p>'
      + '<div id="dlTimerNum" class="timer-circle">' + left + '</div>'
      + '<div id="dlGateAdSlot" class="ad-slot-wrap"></div>'
      + '<button id="dlGoBtn" class="btn btn-green" type="button" style="width:100%;padding:12px;" disabled>Please wait (' + left + 's)...</button>'
      + '</div>';

    mountAdSlot(document.getElementById("dlGateAdSlot"), "downloadGateBanner", "Pre-Download Ad Slot (Shown Before Download)");

    var numEl = document.getElementById("dlTimerNum");
    var goBtn = document.getElementById("dlGoBtn");

    dlTimer = setInterval(function () {
      left -= 1;
      if (left > 0) {
        if (numEl) numEl.textContent = String(left);
        if (goBtn) goBtn.textContent = "Please wait (" + left + "s)...";
      } else {
        clearInterval(dlTimer);
        if (numEl) numEl.textContent = "OK";
        if (goBtn) {
          goBtn.disabled = false;
          goBtn.textContent = b.type === "pdf" ? "Download PDF to Phone" : "Download Book (.TXT)";
        }
      }
    }, 1000);

    goBtn.addEventListener("click", function () {
      if (b.type === "pdf" && b.pdf_url) {
        var a = document.createElement("a");
        a.href = b.pdf_url;
        a.setAttribute("download", b.title.replace(/[^a-zA-Z0-9]+/g, "_") + ".pdf");
        a.target = "_blank";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast("PDF download started!");
      } else {
        var txt = b.title + "\nCategory: " + b.category + " > " + (b.subcategory || "") + "\n\n"
          + (Array.isArray(b.pages) ? b.pages.join("\n\n---\n\n") : (b.description || ""))
          + "\n\nDownloaded from US Books Hub: " + getShortBookUrl(b.id);
        var blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
        var url = URL.createObjectURL(blob);
        var a2 = document.createElement("a");
        a2.href = url;
        a2.download = b.title.replace(/[^a-zA-Z0-9]+/g, "_") + ".txt";
        document.body.appendChild(a2);
        a2.click();
        document.body.removeChild(a2);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        showToast("Book saved to Downloads!");
      }
      dlModal.classList.remove("open");
    });

    dlModal.classList.add("open");
  }

  // ==================== 10. 4 FIXED BOTTOM BUTTONS (Categories, Saved, Continue, Menu) ====================
  function setActiveNav(id) {
    var btns = document.querySelectorAll(".nav-btn");
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle("active", btns[i].id === id);
    }
  }

  // Button 1: Categories (Main Categories + Ordered Sub-Categories with Counts)
  var catModal = document.getElementById("catModal");
  function openCategoriesModal() {
    setActiveNav("navCat");
    var box = document.getElementById("catList");
    box.innerHTML = "";
    var info = getCategoriesList();

    var allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "list-item-btn" + (activeCategory === "All" ? " active" : "");
    allBtn.innerHTML = '<span>All Books &amp; Stories</span><span class="cnt-pill">' + allBooks.length + '</span>';
    allBtn.addEventListener("click", function () {
      selectScope("All", "All");
      catModal.classList.remove("open");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    box.appendChild(allBtn);

    for (var i = 0; i < info.order.length; i++) {
      (function (cn) {
        var blk = document.createElement("div");
        blk.className = "sub-block";

        var head = document.createElement("div");
        head.className = "sub-block-head";
        head.innerHTML = '<span>' + esc(cn) + '</span><span class="cnt-pill">' + countBooks(cn, "All") + ' Books</span>';
        head.style.cursor = "pointer";
        head.addEventListener("click", function () {
          selectScope(cn, "All");
          catModal.classList.remove("open");
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
        blk.appendChild(head);

        var strip = document.createElement("div");
        strip.className = "subcat-strip";
        appendSubChip(strip, "All (" + countBooks(cn, "All") + ")", activeCategory === cn && activeSubCategory === "All", function () {
          selectScope(cn, "All");
          catModal.classList.remove("open");
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
        var subs = info.subs[cn] || [];
        for (var s = 0; s < subs.length; s++) {
          (function (sn) {
            appendSubChip(strip, sn + " (" + countBooks(cn, sn) + ")", activeCategory === cn && activeSubCategory === sn, function () {
              selectScope(cn, sn);
              catModal.classList.remove("open");
              window.scrollTo({ top: 0, behavior: "smooth" });
            });
          })(subs[s]);
        }
        blk.appendChild(strip);
        box.appendChild(blk);
      })(info.order[i]);
    }
    catModal.classList.add("open");
  }
  document.getElementById("navCat").addEventListener("click", openCategoriesModal);

  // Button 2: Saved Books
  var savedModal = document.getElementById("savedModal");
  function openSavedModal() {
    setActiveNav("navSaved");
    var box = document.getElementById("savedList");
    var items = allBooks.filter(function (b) { return isSaved(b.id); });
    if (!items.length) {
      box.innerHTML = '<div class="empty-state">No saved books yet.<br>Open any book and tap <strong>Save Book</strong> to keep it here.</div>';
    } else {
      var html = "";
      for (var i = 0; i < items.length; i++) {
        var b = items[i];
        html += '<div class="saved-row">'
          + '<img src="' + esc(b.cover) + '" alt="' + esc(b.title) + '">'
          + '<div class="saved-info"><h4>' + esc(b.title) + '</h4><span>' + esc(b.category) + ' • ' + esc(b.subcategory || "") + '</span></div>'
          + '<button class="btn btn-green" style="padding:7px 11px;font-size:0.78rem;" type="button" data-sv-open="' + esc(b.id) + '">Open</button>'
          + '<button class="btn btn-outline" style="padding:7px 10px;" type="button" data-sv-del="' + esc(b.id) + '">&times;</button>'
          + '</div>';
      }
      box.innerHTML = html;
    }
    savedModal.classList.add("open");
  }
  document.getElementById("navSaved").addEventListener("click", openSavedModal);
  document.getElementById("savedList").addEventListener("click", function (e) {
    var op = e.target.getAttribute("data-sv-open");
    var dl = e.target.getAttribute("data-sv-del");
    if (op) {
      savedModal.classList.remove("open");
      openBookDetailModal(op, true);
    } else if (dl) {
      toggleSave(dl);
      openSavedModal();
    }
  });

  // Button 3: Continue Reading (Resume Exact Page OR Delete/Clear History)
  var continueModal = document.getElementById("continueModal");
  function openContinueModal() {
    setActiveNav("navContinue");
    var box = document.getElementById("continueBody");
    var b = lastRead ? findBook(lastRead.id) : null;
    if (!b) {
      box.innerHTML = '<div class="empty-state">You have not started reading any book yet.<br>Open any book and your current page will be saved automatically.</div>';
    } else {
      box.innerHTML =
        '<div class="detail-top">'
        + '<img class="detail-cover" style="width:76px;" src="' + esc(b.cover) + '" alt="' + esc(b.title) + '">'
        + '<div class="detail-meta">'
        + '<h3>' + esc(b.title) + '</h3>'
        + '<div class="detail-tags"><span class="d-tag">Last Read: Page ' + lastRead.page + ' of ' + (b.pages_count || 1) + '</span></div>'
        + '<div style="font-size:0.78rem;color:var(--muted);">' + esc(b.category) + ' › ' + esc(b.subcategory || "") + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="detail-actions">'
        + '<button id="contResumeBtn" class="btn btn-green" type="button">Continue Page ' + lastRead.page + '</button>'
        + '<button id="contClearBtn" class="btn btn-danger" type="button">Delete History</button>'
        + '</div>';

      document.getElementById("contResumeBtn").addEventListener("click", function () {
        continueModal.classList.remove("open");
        openReaderModal(b.id, lastRead.page);
      });
      document.getElementById("contClearBtn").addEventListener("click", function () {
        clearLastRead();
        openContinueModal();
      });
    }
    continueModal.classList.add("open");
  }
  document.getElementById("navContinue").addEventListener("click", openContinueModal);

  // Button 4: Menu (Back to Home, Theme, About/Site Description, Feedback/Request Book, Privacy, DMCA)
  var menuModal = document.getElementById("menuModal");
  var infoModal = document.getElementById("infoModal");

  document.getElementById("navMenu").addEventListener("click", function () {
    setActiveNav("navMenu");
    menuModal.classList.add("open");
  });

  document.getElementById("menuHomeBtn").addEventListener("click", function () {
    menuModal.classList.remove("open");
    searchQuery = "";
    if (searchInput) searchInput.value = "";
    if (searchClear) searchClear.classList.remove("visible");
    selectScope("All", "All");
    window.scrollTo({ top: 0, behavior: "smooth" });
    setActiveNav("navCat");
  });

  document.getElementById("menuThemeBtn").addEventListener("click", function () {
    toggleTheme();
    showToast("Theme changed!");
  });

  document.getElementById("menuAboutBtn").addEventListener("click", function () {
    menuModal.classList.remove("open");
    document.getElementById("infoTitle").textContent = "About " + siteMeta.site_name;
    document.getElementById("infoBody").innerHTML =
      '<p style="color:var(--muted);line-height:1.75;margin-bottom:12px;">' + esc(siteMeta.site_description) + '</p>'
      + '<div class="share-link-box">' + esc(window.location.origin + window.location.pathname) + '</div>';
    infoModal.classList.add("open");
  });

  document.getElementById("menuFeedbackBtn").addEventListener("click", function () {
    menuModal.classList.remove("open");
    openFeedbackModal();
  });

  document.getElementById("menuPrivacyBtn").addEventListener("click", function () {
    menuModal.classList.remove("open");
    document.getElementById("infoTitle").textContent = "Privacy Policy";
    document.getElementById("infoBody").innerHTML =
      '<p style="color:var(--muted);line-height:1.75;">US Books Hub respects your privacy. Saved books and reading page history are stored locally on your own device. We do not collect sensitive personal data. When ad networks are enabled, they may use standard cookies to serve relevant ads.</p>';
    infoModal.classList.add("open");
  });

  document.getElementById("menuDmcaBtn").addEventListener("click", function () {
    menuModal.classList.remove("open");
    document.getElementById("infoTitle").textContent = "Copyright & DMCA";
    document.getElementById("infoBody").innerHTML =
      '<p style="color:var(--muted);line-height:1.75;">US Books Hub shares original stories, public-domain texts, and freely distributable educational PDF books. If you own rights to any linked content and want it removed, please send us a notice via the Feedback / Report option and it will be removed promptly.</p>';
    infoModal.classList.add("open");
  });

  // Feedback / Request Book Modal (Auto-Saves to Firebase once connected, with safe local/copy fallback)
  function openFeedbackModal() {
    document.getElementById("infoTitle").textContent = "Feedback / Request a Book";
    document.getElementById("infoBody").innerHTML =
      '<form id="fbForm">'
      + '<div class="form-group"><label for="fbName">Your Name (Optional)</label><input id="fbName" type="text" placeholder="e.g. Ali"></div>'
      + '<div class="form-group"><label for="fbType">Topic</label><select id="fbType"><option>Request a Book</option><option>Website Feedback</option><option>Report Broken Link</option></select></div>'
      + '<div class="form-group"><label for="fbMsg">Message / Book Name *</label><textarea id="fbMsg" rows="3" required placeholder="Write book name or your feedback..."></textarea></div>'
      + '<button class="btn btn-green" type="submit" style="width:100%;">Submit Feedback</button>'
      + '</form>';
    infoModal.classList.add("open");

    document.getElementById("fbForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var payload = {
        name: document.getElementById("fbName").value.trim() || "Reader",
        topic: document.getElementById("fbType").value,
        message: document.getElementById("fbMsg").value.trim(),
        time: new Date().toISOString()
      };
      if (!payload.message) return;

      var fbCfg = window.US_FIREBASE_CONFIG || { enabled: false, databaseUrl: "" };
      if (fbCfg.enabled && fbCfg.databaseUrl) {
        var url = fbCfg.databaseUrl.replace(/\/+$/, "") + "/feedback.json";
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }).then(function () {
          showToast("Thank you! Feedback submitted.");
          infoModal.classList.remove("open");
        }).catch(function () {
          showToast("Network error — try again.");
        });
      } else {
        try {
          var prev = JSON.parse(localStorage.getItem("us_bh_fb_local") || "[]") || [];
          prev.push(payload);
          localStorage.setItem("us_bh_fb_local", JSON.stringify(prev));
        } catch (err) {}
        showToast("Feedback saved! Live delivery activates when Firebase is connected.");
        infoModal.classList.remove("open");
      }
    });
  }

  // ==================== 11. MODAL CLOSE & DEEP-LINK (#1 / ?b=1) HANDLER ====================
  var closeBtns = document.querySelectorAll("[data-close]");
  for (var c = 0; c < closeBtns.length; c++) {
    closeBtns[c].addEventListener("click", function () {
      var target = document.getElementById(this.getAttribute("data-close"));
      if (target) target.classList.remove("open");
      clearInterval(dlTimer);
    });
  }
  var overlays = document.querySelectorAll(".overlay");
  for (var o = 0; o < overlays.length; o++) {
    overlays[o].addEventListener("click", function (e) {
      if (e.target === this) {
        this.classList.remove("open");
        clearInterval(dlTimer);
      }
    });
  }

  function checkDeepLink() {
    var targetId = "";
    var hash = (window.location.hash || "").replace(/^#/, "").trim();
    if (hash) {
      targetId = decodeURIComponent(hash);
    } else if (window.location.search) {
      var sp = new URLSearchParams(window.location.search);
      targetId = sp.get("b") || sp.get("book") || "";
    }
    if (targetId && findBook(targetId)) {
      openBookDetailModal(targetId, false);
    }
  }
  window.addEventListener("hashchange", checkDeepLink);

  // ==================== 12. INITIALIZE DATA (books.json + Optional Firebase Live Sync) ====================
  updateSavedBadge();
  mountAdSlot(document.getElementById("homeTopAdSlot"), "homeTopBanner", "Home Top Fixed Banner Ad Slot");

  function applyLibraryData(data) {
    if (!data) return;
    if (data.site_name) siteMeta.site_name = data.site_name;
    if (data.site_url) siteMeta.site_url = data.site_url;
    if (data.site_description) siteMeta.site_description = data.site_description;
    if (data.feedback_email) siteMeta.feedback_email = data.feedback_email;
    if (typeof data.download_delay_seconds === "number") downloadDelay = data.download_delay_seconds;
    if (Array.isArray(data.category_structure)) categoryStructure = data.category_structure;
    if (Array.isArray(data.books)) allBooks = data.books;
    syncTopBannerAndSearch();
    renderBooks();
    checkDeepLink();
  }

  fetch("./books.json")
    .then(function (r) { return r.json(); })
    .then(function (localData) {
      applyLibraryData(localData);
      var fbCfg = window.US_FIREBASE_CONFIG || { enabled: false, databaseUrl: "" };
      if (fbCfg.enabled && fbCfg.databaseUrl) {
        var fbUrl = fbCfg.databaseUrl.replace(/\/+$/, "") + "/library.json";
        fetch(fbUrl)
          .then(function (r2) { return r2.json(); })
          .then(function (remoteData) {
            if (remoteData && Array.isArray(remoteData.books) && remoteData.books.length) {
              applyLibraryData(remoteData);
            }
          })
          .catch(function () {});
      }
    })
    .catch(function () {
      if (bookGrid) {
        bookGrid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">Unable to load books.json. Please verify all ZIP files are uploaded.</div>';
      }
    });
})();
