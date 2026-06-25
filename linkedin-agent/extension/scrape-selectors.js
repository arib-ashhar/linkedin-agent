// SINGLE SOURCE OF TRUTH for LinkedIn DOM selectors.
// LinkedIn changes its markup periodically. When scraping breaks, fix it HERE —
// nothing else in the extension hardcodes selectors.
//
// Tip for re-finding selectors: open the feed, right-click a post → Inspect,
// and look for the outer container's data-* attributes (they're the most stable).

globalThis.LHA_SELECTORS = {
  // The outer container element for each feed post.
  // `data-urn` / `data-id` on this element doubles as our stable dedupe key.
  feedPost: 'div.feed-shared-update-v2[data-urn], div[data-id^="urn:li:activity"]',

  // Attributes (checked in order) that hold the post URN on the container.
  urnAttributes: ['data-urn', 'data-id'],

  // The main text body of a post.
  postText: [
    '.feed-shared-update-v2__description .update-components-text',
    '.update-components-text',
    '.feed-shared-text',
  ],

  // "see more" button to expand truncated posts before reading text.
  seeMore: 'button.feed-shared-inline-show-more-text__see-more-less-toggle, button.see-more',

  // Author name + profile link inside a post.
  authorName: [
    '.update-components-actor__title span[aria-hidden="true"]',
    '.update-components-actor__name',
    '.update-components-actor__title',
  ],
  authorLink: 'a.update-components-actor__meta-link, a.update-components-actor__image',

  // Any anchors inside the post body — used to detect job/apply links.
  postLinks: 'a[href]',
};
