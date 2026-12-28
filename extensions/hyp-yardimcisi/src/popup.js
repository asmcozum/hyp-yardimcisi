// popup.js — ayarlar ve hızlı erişim
const sekmeAc = (url) => chrome.tabs.create({ url });

document.getElementById('btn-ayarlar').addEventListener('click',
  () => sekmeAc(chrome.runtime.getURL('src/settings.html')));
document.getElementById('btn-maas').addEventListener('click',
  () => sekmeAc(chrome.runtime.getURL('src/maas.html')));
document.getElementById('btn-sina').addEventListener('click', () => sekmeAc('https://sina.saglik.gov.tr'));
document.getElementById('btn-hyp').addEventListener('click',  () => sekmeAc('https://hyp.saglik.gov.tr'));
