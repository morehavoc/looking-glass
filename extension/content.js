/**
 * content.js — Extracts image + surrounding text context from the page DOM.
 * Injected into every page. Listens for messages from the background worker.
 */

// Track the last right-clicked image
let lastRightClickedImg = null;

document.addEventListener('contextmenu', (e) => {
  const img = e.target.closest('img');
  if (img) lastRightClickedImg = img;
});

// Listen for messages from background
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'ping') {
    sendResponse('pong');
    return;
  }
  if (msg.action === 'extractContext') {
    // Use lastRightClickedImg if available, otherwise find by srcUrl fallback
    let img = lastRightClickedImg;
    if (!img && msg.srcUrl) {
      img = document.querySelector(`img[src="${CSS.escape(msg.srcUrl)}"]`);
    }
    const result = extractContext(img);
    sendResponse(result);
    return true; // keep channel open
  }
  if (msg.action === 'showLoading') showLoadingPanel();
  else if (msg.action === 'showResult') showResultPanel(msg.altText, msg.shortText, msg.context);
  else if (msg.action === 'showError') showErrorPanel(msg.error);
});

function extractContext(img) {
  if (!img) return { error: 'No image selected' };

  const context = {
    imageUrl: img.src,
    existingAlt: img.alt || '',
    pageTitle: document.title || '',
    pageUrl: window.location.href,
    heading: '',
    caption: '',
    textBefore: '',
    textAfter: '',
  };

  // 1. Check for figcaption (if image is inside a <figure>)
  const figure = img.closest('figure');
  if (figure) {
    const cap = figure.querySelector('figcaption');
    if (cap) context.caption = cap.textContent.trim();
  }

  // 2. Find nearest heading above the image
  context.heading = findNearestHeading(img);

  // 3. Gather text BEFORE and AFTER the image (~800 words each side)
  const { before, after } = gatherSurroundingText(img, 800);
  context.textBefore = before;
  context.textAfter = after;

  return context;
}

function findNearestHeading(el) {
  // Walk backwards through preceding siblings and parents to find a heading
  let node = el;
  while (node) {
    // Check previous siblings
    let sib = node.previousElementSibling;
    while (sib) {
      if (/^H[1-6]$/.test(sib.tagName)) return sib.textContent.trim();
      // Check if sibling contains a heading (e.g. a div wrapping an h2)
      const h = sib.querySelector('h1,h2,h3,h4,h5,h6');
      if (h) return h.textContent.trim();
      sib = sib.previousElementSibling;
    }
    node = node.parentElement;
    if (node && /^H[1-6]$/.test(node.tagName)) return node.textContent.trim();
  }
  return '';
}

function gatherSurroundingText(img, maxWords) {
  // Get all text-bearing block elements on the page
  const blocks = getTextBlocks();
  const imgRect = img.getBoundingClientRect();
  const imgTop = imgRect.top + window.scrollY;

  let beforeParts = [];
  let afterParts = [];
  let beforeWords = 0;
  let afterWords = 0;

  for (const block of blocks) {
    // Skip elements that contain the image itself
    if (block.el.contains(img)) continue;
    // Skip hidden elements
    if (block.el.offsetParent === null && block.el.style.display !== 'contents') continue;

    const blockRect = block.el.getBoundingClientRect();
    const blockTop = blockRect.top + window.scrollY;
    const words = block.text.split(/\s+/).length;

    if (blockTop < imgTop) {
      beforeParts.push(block.text);
      beforeWords += words;
    } else {
      afterParts.push(block.text);
      afterWords += words;
    }
  }

  // Trim to maxWords — keep the parts closest to the image
  const before = trimToWords(beforeParts.reverse(), maxWords).reverse().join('\n\n');
  const after = trimToWords(afterParts, maxWords).join('\n\n');

  return { before, after };
}

function getTextBlocks() {
  const blockTags = 'p, li, blockquote, td, th, dt, dd, figcaption, h1, h2, h3, h4, h5, h6, .post-content > div';
  const elements = document.querySelectorAll(blockTags);
  const blocks = [];
  for (const el of elements) {
    const text = el.textContent.trim();
    if (text.length > 10) { // skip tiny fragments
      blocks.push({ el, text });
    }
  }
  return blocks;
}

function trimToWords(parts, maxWords) {
  const result = [];
  let count = 0;
  for (const part of parts) {
    const words = part.split(/\s+/).length;
    if (count + words > maxWords) break;
    result.push(part);
    count += words;
  }
  return result;
}

// === Result panel UI ===

function showResultPanel(altText, shortText, context) {
  removeResultPanel();

  const panel = document.createElement('div');
  panel.id = 'alt-text-panel';
  panel.innerHTML = `
    <div class="alt-text-panel-header">
      <span class="alt-text-panel-title">Contextual Alt Text</span>
      <button class="alt-text-panel-close">&times;</button>
    </div>
    <div class="alt-text-panel-body">
      <label class="alt-text-label">
        <span>Full Alt Text</span>
        <div class="alt-text-output-row">
          <textarea class="alt-text-output" id="alt-text-full" rows="3" readonly>${escapeHtml(altText)}</textarea>
          <button class="alt-text-copy" data-target="alt-text-full" title="Copy">Copy</button>
        </div>
      </label>
      <label class="alt-text-label">
        <span>Short Version <span class="alt-text-hint">(for headlines, thumbnails — under 125 chars)</span></span>
        <div class="alt-text-output-row">
          <textarea class="alt-text-output alt-text-short" id="alt-text-short" rows="2" readonly>${escapeHtml(shortText)}</textarea>
          <button class="alt-text-copy" data-target="alt-text-short" title="Copy">Copy</button>
        </div>
      </label>
      ${context.existingAlt ? `<div class="alt-text-existing"><strong>Current alt:</strong> ${escapeHtml(context.existingAlt)}</div>` : ''}
      <div class="alt-text-actions">
        <button class="alt-text-regen" id="alt-text-regen">Regenerate</button>
      </div>
    </div>
  `;

  document.body.appendChild(panel);

  // Event listeners
  panel.querySelector('.alt-text-panel-close').addEventListener('click', removeResultPanel);
  panel.querySelectorAll('.alt-text-copy').forEach(btn => {
    btn.addEventListener('click', () => {
      const textarea = panel.querySelector(`#${btn.dataset.target}`);
      navigator.clipboard.writeText(textarea.value);
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = 'Copy', 1500);
    });
  });
  panel.querySelector('#alt-text-regen').addEventListener('click', () => {
    panel.querySelector('.alt-text-panel-body').innerHTML = '<div class="alt-text-loading">Regenerating...</div>';
    chrome.runtime.sendMessage({ action: 'regenerate' });
  });
}

function showLoadingPanel() {
  removeResultPanel();
  const panel = document.createElement('div');
  panel.id = 'alt-text-panel';
  panel.innerHTML = `
    <div class="alt-text-panel-header">
      <span class="alt-text-panel-title">Contextual Alt Text</span>
      <button class="alt-text-panel-close">&times;</button>
    </div>
    <div class="alt-text-panel-body">
      <div class="alt-text-loading">
        <div class="alt-text-spinner"></div>
        Analyzing image and page context...
      </div>
    </div>
  `;
  document.body.appendChild(panel);
  panel.querySelector('.alt-text-panel-close').addEventListener('click', removeResultPanel);
}

function showErrorPanel(error) {
  removeResultPanel();
  const panel = document.createElement('div');
  panel.id = 'alt-text-panel';
  panel.innerHTML = `
    <div class="alt-text-panel-header">
      <span class="alt-text-panel-title">Contextual Alt Text</span>
      <button class="alt-text-panel-close">&times;</button>
    </div>
    <div class="alt-text-panel-body">
      <div class="alt-text-error">${escapeHtml(error)}</div>
    </div>
  `;
  document.body.appendChild(panel);
  panel.querySelector('.alt-text-panel-close').addEventListener('click', removeResultPanel);
}

function removeResultPanel() {
  const existing = document.getElementById('alt-text-panel');
  if (existing) existing.remove();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

