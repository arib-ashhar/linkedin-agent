const $ = (id) => document.getElementById(id);

chrome.storage.local.get(['serviceUrl', 'ingestToken'], (s) => {
  $('serviceUrl').value = s.serviceUrl || 'http://localhost:8787';
  $('ingestToken').value = s.ingestToken || '';
});

$('save').addEventListener('click', () => {
  const serviceUrl = $('serviceUrl').value.trim().replace(/\/$/, '') || 'http://localhost:8787';
  const ingestToken = $('ingestToken').value.trim();
  chrome.storage.local.set({ serviceUrl, ingestToken }, () => {
    const el = $('saved');
    el.style.display = 'inline';
    setTimeout(() => (el.style.display = 'none'), 1800);
  });
});
