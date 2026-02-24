# Looking Glass

A Chrome extension that helps you write better alt text for images by using their surrounding page context and AI vision.

Right-click any image on a web page, select **Generate Alt Text**, and get contextual, screen-reader-friendly descriptions that connect the image to the article it lives in.

> **Note:** This tool generates *suggestions* based on ADA/WCAG best practices, but AI can make mistakes. Always review the output before using it. This is an assistive tool, not a compliance guarantee.

## Why This Exists

Most alt text describes what an image *looks like*. Good alt text describes what the image *means* in context. A sighted reader sees a chart and instantly connects it to the paragraph about rising temperatures. A screen reader user needs that connection made explicit.

Looking Glass reads ~800 words of surrounding text on each side of an image, finds the nearest heading and caption, and sends it all to Claude along with the image. The result is alt text that describes the image the way a sighted reader experiences it.

## Features

- **Right-click any image** to generate alt text via context menu
- **Contextual** -- uses ~800 words of surrounding text, headings, captions, and page title
- **Two versions** -- full alt text (1-2 sentences) and a short version (under 125 characters for headlines/thumbnails)
- **Existing alt text aware** -- includes current alt text in the prompt so the AI can improve on it
- **Editable system prompt** -- customize the AI's behavior from the extension popup
- **Works in iframes** -- including CMS editors like Ghost
- **No server required** -- calls the Anthropic API directly from the browser with your API key

## Install

1. Download the latest release zip from [Releases](https://github.com/morehavoc/looking-glass/releases)
2. Unzip it to a permanent location (not your Downloads folder — Chrome references this folder directly, so if you move or delete it the extension will break)
3. Open `chrome://extensions` in Chrome (or your Chromium-based browser)
4. Enable **Developer mode** (toggle in top right)
5. Click **Load unpacked** and select the unzipped folder
6. Click the extension icon and enter your [Anthropic API key](https://console.anthropic.com/settings/keys)

## Usage

1. Right-click any image on a web page
2. Select **Generate Alt Text**
3. A panel appears with:
   - **Full Alt Text** -- 1-2 sentence contextual description
   - **Short Version** -- under 125 characters for headlines/thumbnails
   - **Copy** buttons for each version
   - **Regenerate** button for a fresh take

## Customization

Click the extension icon to open settings:

- **API Key** -- your Anthropic API key (stored locally in Chrome, never sent anywhere except the Anthropic API)
- **System Prompt** -- the instructions the AI follows when writing alt text. The default follows ADA/WCAG best practices. Adjust for tone, verbosity, or domain-specific needs.

## How It Works

1. **content.js** captures the right-clicked image and walks the DOM to gather surrounding text (~800 words each direction), the nearest heading, any figcaption, existing alt text, and the page title
2. **background.js** fetches the image as base64 and sends two parallel requests to Claude Sonnet -- one for full alt text, one for the short version
3. Results display in a panel overlaid on the page

For images inside iframes (like CMS editors), the extension dynamically injects the content script into the correct frame on demand.

## Privacy

- Your API key is stored locally in `chrome.storage.sync` and is only sent to `api.anthropic.com`
- Image data is sent to the Anthropic API for analysis -- it is not stored or logged by this extension
- No analytics, no tracking, no external servers

## License

MIT
