// Content script: reads feed posts from the DOM as they render and forwards
// new ones to the background service worker (which POSTs them to the local API).
(() => {
  const S = globalThis.LHA_SELECTORS;
  const seen = new Set();           // URNs sent this page-session (cheap dedupe)
  const queue = [];                  // posts waiting to be flushed
  let enabled = true;

  function firstMatchText(root, selectors) {
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el && el.innerText.trim()) return el.innerText.trim();
    }
    return '';
  }

  function getUrn(el) {
    for (const attr of S.urnAttributes) {
      const v = el.getAttribute(attr);
      if (v) return v;
    }
    return null;
  }

  // Detect a likely job/apply link among the post's anchors.
  function findJobLink(el) {
    const anchors = el.querySelectorAll(S.postLinks);
    for (const a of anchors) {
      const href = a.href || '';
      if (/linkedin\.com\/jobs\//i.test(href)) return href;
      if (/(lever\.co|greenhouse\.io|workday|ashbyhq|boards\.|\/careers|\/jobs)/i.test(href)) return href;
    }
    return null;
  }

  function buildPermalink(urn) {
    // Feed activity URNs map to a public permalink.
    const m = urn && urn.match(/urn:li:activity:(\d+)/);
    return m ? `https://www.linkedin.com/feed/update/urn:li:activity:${m[1]}/` : null;
  }

  function extractPost(el) {
    const urn = getUrn(el);
    if (!urn || seen.has(urn)) return null;

    // Expand "see more" so we capture full text (best-effort, sync click).
    const more = el.querySelector(S.seeMore);
    if (more) { try { more.click(); } catch {} }

    const text = firstMatchText(el, S.postText);
    if (!text) return null; // skip ads / non-text cards

    seen.add(urn);
    const authorLinkEl = el.querySelector(S.authorLink);

    return {
      urn,
      author: firstMatchText(el, S.authorName),
      authorUrl: authorLinkEl ? authorLinkEl.href.split('?')[0] : null,
      text,
      permalink: buildPermalink(urn),
      jobLink: findJobLink(el),
      postedAt: null, // relative time on feed is unreliable; service stamps scraped_at
    };
  }

  function scan() {
    if (!enabled) return;
    const nodes = document.querySelectorAll(S.feedPost);
    for (const el of nodes) {
      const post = extractPost(el);
      if (post) queue.push(post);
    }
    flush();
  }

  function flush() {
    if (queue.length === 0) return;
    const batch = queue.splice(0, queue.length);
    chrome.runtime.sendMessage({ type: 'LHA_POSTS', posts: batch }, (resp) => {
      // If the SW couldn't reach the local service, re-queue for next flush.
      if (chrome.runtime.lastError || !resp?.ok) {
        queue.unshift(...batch);
        batch.forEach((p) => seen.delete(p.urn));
      }
    });
  }

  // Re-scan when the feed mutates (new posts lazy-load on scroll).
  const observer = new MutationObserver(() => {
    clearTimeout(observer._t);
    observer._t = setTimeout(scan, 800);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // React to enable/disable toggled from the popup.
  chrome.storage.local.get(['enabled'], ({ enabled: e }) => {
    enabled = e !== false;
    if (enabled) globalThis.LHA_AUTOSCROLL?.start();
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.enabled) {
      enabled = changes.enabled.newValue !== false;
      if (enabled) { globalThis.LHA_AUTOSCROLL?.start(); scan(); }
      else globalThis.LHA_AUTOSCROLL?.stop();
    }
  });

  setTimeout(scan, 2500); // initial pass after the feed settles
  setInterval(scan, 10000); // periodic safety sweep
})();
