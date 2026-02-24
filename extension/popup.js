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

// Load saved settings
chrome.storage.sync.get({ apiKey: '', systemPrompt: DEFAULT_SYSTEM_PROMPT }, (items) => {
  document.getElementById('apiKey').value = items.apiKey;
  document.getElementById('systemPrompt').value = items.systemPrompt;
});

// Save
document.getElementById('save').addEventListener('click', () => {
  const apiKey = document.getElementById('apiKey').value.trim();
  const systemPrompt = document.getElementById('systemPrompt').value.trim();
  chrome.storage.sync.set({ apiKey, systemPrompt }, () => {
    const status = document.getElementById('status');
    status.classList.add('show');
    setTimeout(() => status.classList.remove('show'), 2000);
  });
});

// Reset prompt to default
document.getElementById('resetPrompt').addEventListener('click', () => {
  document.getElementById('systemPrompt').value = DEFAULT_SYSTEM_PROMPT;
});
