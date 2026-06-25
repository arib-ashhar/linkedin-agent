// Gentle, randomized auto-scroll so new feed recommendations keep loading
// without hammering the page. Exposes start/stop on globalThis.LHA_AUTOSCROLL.
(() => {
  let timer = null;

  function step() {
    // Randomize scroll distance & timing so it doesn't look robotic.
    const distance = 400 + Math.floor(Math.random() * 500);
    window.scrollBy({ top: distance, behavior: 'smooth' });

    // Occasionally scroll back up a touch to trigger re-render of items.
    if (Math.random() < 0.1) {
      setTimeout(() => window.scrollBy({ top: -200, behavior: 'smooth' }), 800);
    }

    // If we've hit the bottom, jump back near the top to keep the feed cycling.
    const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 600;
    if (nearBottom) {
      setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 1500);
    }

    const nextDelay = 4000 + Math.floor(Math.random() * 4000); // 4–8s
    timer = setTimeout(step, nextDelay);
  }

  globalThis.LHA_AUTOSCROLL = {
    start() { if (!timer) step(); },
    stop() { if (timer) { clearTimeout(timer); timer = null; } },
    get running() { return timer !== null; },
  };
})();
