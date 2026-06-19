/**
 * background.js — Service worker for Contextual Alt Text extension.
 * Handles context menu, Claude API calls, and result routing.
 */

const DEFAULT_SYSTEM_PROMPT = `You are an accessibility expert writing alt text for images on web pages.

Your goal is to write high-quality alt text following ADA/WCAG best practices:
- Concise but descriptive (1-2 sentences for full version)
- Contextual — describe the image's role in the article, not just its visual content
- Written from the perspective of what information a sighted reader gains from seeing this image here
- Informative for screen reader users navigating the article

Rules:
- Do NOT start with "Image of", "Photo of", "Picture of", or "Screenshot of"
- Do NOT repeat information already in the caption or heading
- DO describe data, text, or key details visible in the image
- DO connect the image to the article's narrative when relevant
- For charts/graphs: describe the key finding or trend, not every data point
- For screenshots: describe the UI state or action being demonstrated
- For decorative images: write "" (empty string) — but only if truly decorative`;

// Create context menu on install
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'generate-alt-text',
    title: 'Generate Alt Text',
    contexts: ['image'],
  });
});

// Ensure content script is loaded in the target frame (handles dynamic iframes like Ghost editor)
async function ensureContentScript(tabId, frameId) {
  try {
    // Try sending a ping — if the content script is already there, it'll respond
    await chrome.tabs.sendMessage(tabId, { action: 'ping' }, { frameId });
  } catch {
    // Content script not loaded in this frame — inject it now
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ['content.js'],
    });
    await chrome.scripting.insertCSS({
      target: { tabId, frameIds: [frameId] },
      files: ['content.css'],
    });
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'generate-alt-text') return;

  // Use frameId to target the specific frame where the right-click happened.
  // This is critical for Ghost editor and other iframe-based editors.
  const frameId = info.frameId || 0;
  const msgOpts = { frameId };

  try {
    // Inject content script into the frame if not already present
    await ensureContentScript(tab.id, frameId);

    // Show loading state in the correct frame
    chrome.tabs.sendMessage(tab.id, { action: 'showLoading' }, msgOpts);

    // Extract context from the correct frame (pass srcUrl as fallback for dynamic iframes)
    const context = await chrome.tabs.sendMessage(tab.id, { action: 'extractContext', srcUrl: info.srcUrl }, msgOpts);
    if (context.error) {
      chrome.tabs.sendMessage(tab.id, { action: 'showError', error: context.error }, msgOpts);
      return;
    }

    await generateAndShow(tab.id, context, frameId);
  } catch (err) {
    try {
      chrome.tabs.sendMessage(tab.id, {
        action: 'showError',
        error: `Failed to extract context: ${err.message}`,
      }, msgOpts);
    } catch { /* frame truly unreachable */ }
  }
});

// Handle regeneration — re-extract context fresh (service worker state is ephemeral)
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.action === 'regenerate' && sender.tab) {
    (async () => {
      const tabId = sender.tab.id;
      const frameId = sender.frameId || 0;
      const msgOpts = { frameId };
      chrome.tabs.sendMessage(tabId, { action: 'showLoading' }, msgOpts);
      try {
        const context = await chrome.tabs.sendMessage(tabId, { action: 'extractContext' }, msgOpts);
        if (context.error) {
          chrome.tabs.sendMessage(tabId, { action: 'showError', error: context.error }, msgOpts);
          return;
        }
        await generateAndShow(tabId, context, frameId);
      } catch (err) {
        chrome.tabs.sendMessage(tabId, {
          action: 'showError',
          error: `Failed to regenerate: ${err.message}`,
        }, msgOpts);
      }
    })();
  }
});

async function generateAndShow(tabId, context, frameId = 0) {
  const msgOpts = { frameId };
  try {
    const { apiKey, systemPrompt } = await getSettings();
    if (!apiKey) {
      chrome.tabs.sendMessage(tabId, {
        action: 'showError',
        error: 'No API key set. Click the extension icon to add your Anthropic API key.',
      }, msgOpts);
      return;
    }

    // Fetch the image as base64
    let imageData;
    try {
      imageData = await fetchImageAsBase64(context.imageUrl);
    } catch (err) {
      chrome.tabs.sendMessage(tabId, {
        action: 'showError',
        error: `Could not fetch image: ${err.message}`,
      }, msgOpts);
      return;
    }

    // Build the user message with context
    const userMessage = buildUserMessage(context);

    // Call Claude API for both versions in parallel
    const [fullResponse, shortResponse] = await Promise.all([
      callClaude(apiKey, systemPrompt, userMessage, imageData),
      callClaude(
        apiKey,
        systemPrompt,
        userMessage + '\n\nIMPORTANT: Write an ultra-short version (under 125 characters). This is for a headline image, thumbnail, or other space-constrained context. Be direct and terse.',
        imageData
      ),
    ]);

    chrome.tabs.sendMessage(tabId, {
      action: 'showResult',
      altText: fullResponse,
      shortText: shortResponse,
      context,
    }, msgOpts);
  } catch (err) {
    chrome.tabs.sendMessage(tabId, {
      action: 'showError',
      error: `API error: ${err.message}`,
    }, msgOpts);
  }
}

function buildUserMessage(context) {
  const parts = [];

  parts.push(`Page: "${context.pageTitle}"`);
  if (context.heading) parts.push(`Section heading: "${context.heading}"`);
  if (context.caption) parts.push(`Image caption: "${context.caption}"`);
  if (context.existingAlt) parts.push(`Current alt text: "${context.existingAlt}"`);

  if (context.textBefore) {
    parts.push(`\nText BEFORE the image:\n${context.textBefore}`);
  }
  if (context.textAfter) {
    parts.push(`\nText AFTER the image:\n${context.textAfter}`);
  }

  parts.push('\nWrite the alt text for the attached image as it appears in this context.');

  return parts.join('\n');
}

async function fetchImageAsBase64(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  const mediaType = blob.type || 'image/png';
  return { base64, mediaType };
}

async function callClaude(apiKey, systemPrompt, userText, imageData) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6', // unpinned alias; don't re-pin to a dated version (those get retired)
      max_tokens: 300,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: imageData.mediaType,
                data: imageData.base64,
              },
            },
            {
              type: 'text',
              text: userText,
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `HTTP ${response.status}`);
  }

  const data = await response.json();
  const text = data.content?.[0]?.text;
  if (!text) throw new Error('Unexpected API response format');
  return text.trim();
}

async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(
      { apiKey: '', systemPrompt: DEFAULT_SYSTEM_PROMPT },
      (items) => resolve(items)
    );
  });
}
