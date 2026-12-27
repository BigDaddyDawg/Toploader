/**
 * Phone "Add set" flow: resolve set via Supabase edge function or local
 * set-catalogs.json, pick cards, write to toploader_wishlist_cards.
 */
(function () {
  const CHASE_NEEDLES = [
    "illustration",
    "hyper rare",
    "secret",
    "rainbow",
    "ultra rare",
    "special illustration",
    "double rare",
    "futuristic",
    "mega ultra",
  ];

  const QUICK_SETS = [
    { id: "Chase picks", label: "Your picks" },
    { id: "30th Celebration", label: "30th Celebration" },
    { id: "Delta Reign", label: "Delta Reign" },
  ];

  let lastResult = null;
  let selected = new Set();
  let adding = false;
  let catalogs = null;
  let catalogsPromise = null;
  const SAVE_WAIT_MS = 20000;

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isChase(rarity) {
    const low = String(rarity || "").toLowerCase();
    if (!low) return false;
    return CHASE_NEEDLES.some(n => low.includes(n));
  }

  function setNameForCard(card) {
    return card.set_name || lastResult?.set_name || "";
  }

  function cardKeyFor(card, setName) {
    const set = setName || setNameForCard(card);
    if (window.showSync?.makeCardKey) {
      return showSync.makeCardKey(card.name, card.number, set);
    }
    return `${String(card.name || "").toLowerCase()}|${card.number}|${String(set || "").toLowerCase()}`;
  }

  /** Why a card can't be ticked: it is already on the list, or already bought. */
  function haveLabel(key) {
    if (window.showSync?.isOwned?.({ card_key: key })) return "Bought";
    if (window.showSync?.isWishlisted?.({ card_key: key })) return "On your list";
    return "";
  }

  function statusEl() {
    return document.getElementById("addSetStatus");
  }

  function listEl() {
    return document.getElementById("listAddSet");
  }

  function setStatus(msg, isError) {
    const el = statusEl();
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("error", Boolean(isError));
  }

  function loadCatalogs() {
    if (catalogs) return Promise.resolve(catalogs);
    if (catalogsPromise) return catalogsPromise;
    catalogsPromise = fetch(`set-catalogs.json?v=${Date.now()}`, { cache: "no-store" })
      .then(r => {
        if (!r.ok) throw new Error(`Catalog HTTP ${r.status}`);
        return r.json();
      })
      .then(data => {
        catalogs = data;
        return data;
      })
      .catch(err => {
        catalogsPromise = null;
        throw err;
      });
    return catalogsPromise;
  }

  function catalogToResult(entry) {
    const cards = (entry.cards || []).map(c => ({ ...c }));
    return {
      status: "ok",
      group_id: entry.group_id || null,
      set_name: entry.set_name,
      card_count: cards.length,
      cards,
      note: entry.note || "",
      from_catalog: true,
    };
  }

  function applyResult(result, { preselectChase = false } = {}) {
    lastResult = result;
    selected = new Set();
    if (preselectChase) {
      (result.cards || []).forEach(card => {
        if (isChase(card.rarity)) selected.add(cardKeyFor(card));
      });
    }
    document.getElementById("addSetFilters")?.removeAttribute("hidden");
    setStatus(
      `${result.set_name}: ${result.card_count} cards. Tick the ones you want, then tap the blue Add button.`
    );
    renderPicker();
  }

  async function openCatalogSet(setId) {
    setStatus("Loading card list…");
    try {
      const data = await loadCatalogs();
      const entry = data?.sets?.[setId];
      if (!entry) {
        setStatus(`No local list for ${setId}.`, true);
        return;
      }
      // Never auto-check — Rachel picks what goes on wishlist.
      applyResult(catalogToResult(entry), { preselectChase: false });
      const input = document.getElementById("addSetQuery");
      if (input) input.value = entry.set_name;
    } catch (err) {
      setStatus(String(err.message || err), true);
    }
  }

  function renderQuickChips() {
    const host = document.getElementById("addSetQuick");
    if (!host || host.dataset.wired === "1") return;
    host.dataset.wired = "1";
    host.innerHTML = QUICK_SETS.map(
      s =>
        `<button type="button" class="toggle-btn add-set-chip" data-catalog-set="${escapeHtml(s.id)}">${escapeHtml(s.label)}</button>`
    ).join("");
    host.querySelectorAll("[data-catalog-set]").forEach(btn => {
      btn.addEventListener("click", () => openCatalogSet(btn.dataset.catalogSet || ""));
    });
  }

  function renderPicker() {
    const list = listEl();
    if (!list || !lastResult) return;
    const chaseOnly = document.getElementById("addSetChaseOnly")?.checked === true;
    const q = (document.getElementById("addSetCardSearch")?.value || "").trim().toLowerCase();
    let cards = lastResult.cards || [];
    if (chaseOnly) cards = cards.filter(c => isChase(c.rarity));
    if (q) {
      cards = cards.filter(c =>
        [c.name, c.number, c.rarity, c.set_name].join(" ").toLowerCase().includes(q)
      );
    }

    if (!cards.length) {
      list.innerHTML =
        '<div class="empty">No cards match that search.</div>';
      updateSelectedCount();
      return;
    }

    list.innerHTML = cards
      .map(card => {
        const key = cardKeyFor(card);
        const have = haveLabel(key);
        const checked = selected.has(key) ? "checked" : "";
        const img = card.image_small_url
          ? `<img class="card-image" src="${escapeHtml(card.image_small_url)}" alt="" loading="lazy">`
          : '<div class="card-image" aria-hidden="true"></div>';
        const setLine = card.set_name && card.set_name !== lastResult.set_name
          ? `${escapeHtml(card.set_name || "")} · ${escapeHtml(card.rarity || "—")}`
          : escapeHtml(card.rarity || "—");
        return `
          <label class="card add-set-card" data-key="${escapeHtml(key)}">
            <div class="wish-row">
              ${img}
              <div class="wish-copy">
                <h2>${escapeHtml(card.name)} <span style="color:var(--muted)">#${escapeHtml(card.number)}</span></h2>
                <p class="wish-set-line">${setLine}</p>
              </div>
              ${
                have
                  ? `<span class="have-label">${have}</span>`
                  : `<input type="checkbox" ${checked} data-add-set-key="${escapeHtml(key)}" aria-label="Select ${escapeHtml(card.name)}">`
              }
            </div>
          </label>
        `;
      })
      .join("");

    list.querySelectorAll("[data-add-set-key]").forEach(input => {
      input.addEventListener("change", () => {
        const key = input.dataset.addSetKey || "";
        if (!key) return;
        if (input.checked) selected.add(key);
        else selected.delete(key);
        updateSelectedCount();
      });
    });
    updateSelectedCount();
  }

  /** Keep the Add bar in step with the ticks: it shows only while something is ticked. */
  function updateSelectedCount() {
    const cards = selected.size === 1 ? "1 card" : `${selected.size} cards`;
    const el = document.getElementById("addSetSelectedCount");
    if (el) el.textContent = `${cards} ticked`;
    const btn = document.getElementById("addSetAddBtn");
    if (btn) {
      btn.textContent = adding ? `Adding ${cards}…` : `Add ${cards}`;
      btn.disabled = adding;
    }
    const bar = document.getElementById("addSetActions");
    if (bar) bar.hidden = !selected.size;
    document.getElementById("viewAddSet")?.classList.toggle("has-ticks", selected.size > 0);
    setAddError("");
  }

  /** Shown in the Add bar, because the status line may be scrolled off the screen. */
  function setAddError(msg) {
    const el = document.getElementById("addSetError");
    if (!el) return;
    el.textContent = msg;
    el.hidden = !msg;
  }

  /** Save the cards; a dropped connection comes back as an error instead of hanging. */
  async function saveCards(rows) {
    let timer = 0;
    const slow = new Promise(resolve => {
      timer = setTimeout(resolve, SAVE_WAIT_MS, { ok: false, error: "No answer after 20 seconds" });
    });
    try {
      return await Promise.race([showSync.addWishlistCards(rows), slow]);
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function resolveFromCatalogFallback(q) {
    const data = await loadCatalogs();
    const low = String(q || "").toLowerCase();
    for (const entry of Object.values(data?.sets || {})) {
      const aliases = [entry.set_name, ...(entry.aliases || [])].map(a =>
        String(a).toLowerCase()
      );
      if (aliases.some(a => low.includes(a) || a.includes(low))) {
        return catalogToResult(entry);
      }
    }
    return null;
  }

  async function resolveSet() {
    const input = document.getElementById("addSetQuery");
    const q = (input?.value || "").trim();
    if (!q) {
      setStatus("Tap a set, or type a set name.", true);
      return;
    }
    setStatus("Finding that set…");
    selected = new Set();
    lastResult = null;
    updateSelectedCount();

    // Prefer local catalogs for the big new sets (TCGCSV is incomplete / sealed-only).
    try {
      const local = await resolveFromCatalogFallback(q);
      if (local && ["Delta Reign", "Chase picks", "30th Celebration"].includes(local.set_name)) {
        applyResult(local, { preselectChase: false });
        return;
      }
    } catch (_) {
      /* ignore */
    }

    if (!window.showSync?.resolveSetCatalog) {
      try {
        const local = await resolveFromCatalogFallback(q);
        if (local) {
          applyResult(local, { preselectChase: false });
          return;
        }
      } catch (err) {
        setStatus(String(err.message || err), true);
        return;
      }
      setStatus("Sync not ready yet — check Supabase config.", true);
      return;
    }

    try {
      const result = await showSync.resolveSetCatalog(q);
      if (result.status === "ok" && (result.card_count || 0) > 0) {
        applyResult(result, { preselectChase: false });
        return;
      }

      const local = await resolveFromCatalogFallback(q);
      if (local) {
        applyResult(local, { preselectChase: false });
        return;
      }
      setStatus(result.message || "Could not find that set.", true);
      listEl().innerHTML = "";
    } catch (err) {
      try {
        const local = await resolveFromCatalogFallback(q);
        if (local) {
          applyResult(local, { preselectChase: false });
          return;
        }
      } catch (_) {
        /* ignore */
      }
      setStatus(String(err.message || err), true);
    }
  }

  async function addSelected() {
    if (adding) return;
    if (!lastResult) {
      setStatus("Find a set first.", true);
      return;
    }
    if (!selected.size) {
      setStatus("Tick at least one card.", true);
      return;
    }
    const byKey = new Map();
    (lastResult.cards || []).forEach(card => {
      byKey.set(cardKeyFor(card), card);
    });
    const rows = [...selected]
      .map(key => {
        const card = byKey.get(key);
        if (!card) return null;
        const setName = setNameForCard(card);
        return {
          card_key: key,
          card_name: card.name,
          number: card.number,
          set_name: setName,
          rarity: card.rarity || "",
          image_small_url: card.image_small_url || "",
          image_large_url: card.image_large_url || "",
          scrape_query: [card.name, setName, card.number].join(" "),
        };
      })
      .filter(Boolean);

    setStatus(`Adding ${rows.length} card${rows.length === 1 ? "" : "s"}…`);
    adding = true;
    updateSelectedCount();
    const result = await saveCards(rows);
    adding = false;
    updateSelectedCount();
    if (!result.ok) {
      const raw = String(result.error || "could not save");
      const offline = /fetch|network|load failed|sync not ready|no answer/i.test(raw);
      const why = offline ? "no connection" : raw;
      setStatus("Those cards were not added.", true);
      setAddError(`Not added: ${why}. Check your signal and try again, or reopen the app.`);
      return;
    }
    setStatus(
      `Added ${result.count} card${result.count === 1 ? "" : "s"}. Looking up prices now.`
    );
    rows.forEach(row => selected.delete(row.card_key));
    renderPicker();
    // Look the prices up straight away instead of one "Get price" tap per card.
    showSync.requestPriceChecks(rows).catch(() => {});
    if (typeof window.chaseOnWishlistChanged === "function") {
      window.chaseOnWishlistChanged();
    }
  }

  function clearSelection() {
    selected = new Set();
    renderPicker();
  }

  function wire() {
    renderQuickChips();
    document.getElementById("addSetFindBtn")?.addEventListener("click", resolveSet);
    document.getElementById("addSetQuery")?.addEventListener("keydown", ev => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        resolveSet();
      }
    });
    document.getElementById("addSetChaseOnly")?.addEventListener("change", renderPicker);
    document.getElementById("addSetCardSearch")?.addEventListener("input", renderPicker);
    document.getElementById("addSetAddBtn")?.addEventListener("click", addSelected);
    document.getElementById("addSetClearSel")?.addEventListener("click", clearSelection);
    // Warm the catalog cache; ignore failures until user taps.
    loadCatalogs().catch(() => {});
  }

  window.chaseSetIntake = { wire, renderPicker, openCatalogSet };
})();
