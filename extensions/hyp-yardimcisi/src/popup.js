// ============================================================
// popup.js — Eklenti simgesine basınca açılan pencere: bu ayın özeti ve üç sayfaya geçiş
// Yalnız tarayıcıda kayıtlı veriyi gösterir, SİNA'ya ya da HYP'ye istek göndermez.
// Sayılar HYP panelindekiyle (hyp-content.js) aynı kayıt ve kurallardan gelir.
// ============================================================
const $ = (id) => document.getElementById(id);
const sor = (mesaj) => chrome.runtime.sendMessage(mesaj).catch(() => null);

for (const tus of document.querySelectorAll('[data-ac]'))
  tus.addEventListener('click', async () => { await sor({ type: tus.dataset.ac }); window.close(); });

const KHT_TARAMALARI = ['HİPERTANSİYON TARAMASI', 'DİYABET TARAMASI', 'KVR TARAMASI', 'OBEZİTE TARAMASI'];

function zamanYaz(t) {
  const z = new Date(t), gun = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toDateString(); };
  const saat = z.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return (z.toDateString() === gun(0) ? 'bugün ' : z.toDateString() === gun(1) ? 'dün ' : z.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) + ' ') + saat;
}

// Üstte birimin adı, altında "İlçe / İl". Yer adı SİNA'daki yazımdan, yoksa HYP'dekinden alınır (HYP büyük harf yazar); ikisinde de yoksa alt satır çıkmaz.
function birimYaz(no, ...listeler) {
  const adlar = listeler.map((l) => Object.entries(l ?? {}).find(([k]) => asmOrtak.noSade(k) === asmOrtak.noSade(no))?.[1]);
  const yer = adlar.map((ad) => asmOrtak.birimYeri(ad)).find(Boolean) ?? '';
  const buyukBas = yer.toLocaleLowerCase('tr').replace(/(^|[^\p{L}'’])(\p{L})/gu, (_, once, harf) => once + harf.toLocaleUpperCase('tr'));
  const [il, ...ilce] = buyukBas.split(/\s+/); // kaynaklar önce ili yazar; il adları tek kelimedir
  $('birim').textContent = `${asmOrtak.noSade(no)} No'lu Aile Hekimliği Birimi`;
  $('yer').textContent = [ilce.join(' '), il].filter(Boolean).join(' / ');
}

function kutu(id, renk, deger, aciklama) {
  $(id).className = 'kutu ' + renk;
  $(id).querySelector('b').textContent = deger;
  $(id).title = aciklama;
}

async function ozetYaz() {
  const simdi = new Date(), ay = simdi.getMonth(), yil = simdi.getFullYear();
  $('ay').textContent = simdi.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  const sinaAdi = 'sinaVeri_' + asmOrtak.ayAnahtari(ay, yil, '_');
  const { hypBirim, hypCacheZaman, hypAyarlar, [sinaAdi]: sina } = await chrome.storage.local.get(['hypBirim', 'hypCacheZaman', 'hypAyarlar', sinaAdi]);
  const secili = hypBirim?.aktif || ''; // HYP'de seçili birim; bilinmiyorsa SİNA'daki ilk birim
  const v = await sor({ type: 'GET_HEDEFLER', birimNo: secili, ay, yil }), birimNo = secili || v?.birimNo;
  if (birimNo) birimYaz(birimNo, sina?.birimAdlari, hypBirim?.liste);
  if (!v?.ok) { $('not').textContent = 'Bu ayın verisi yok. Önce SİNA\'dan hedefleri çekin.'; return; }

  // Yapılan: HYP'de varsa HYP, yoksa SİNA; kanser taramaları ve otizm hep SİNA
  const hyp = await sor({ type: 'HYP_CACHE_GET', birimNo }) ?? {}, kriterler = {};
  for (const [tur, h] of Object.entries(v.gunlukHedefler)) {
    if (tur === 'OTİZM TARAMASI') continue; // aşağıda ayrıca eklenir
    kriterler[tur] = { gereken: h.aylikHedef || 0, yapilan: (!tur.startsWith('KANSER ') && hyp[tur]) || h.yapilan || 0, devir: h.devir || 0 };
  }
  let gereken = 0, yapilan = 0;
  for (const k of KHT_TARAMALARI.map((tur) => kriterler[tur]).filter(Boolean)) {
    gereken += k.gereken;
    yapilan += Math.min(k.yapilan >= k.gereken * 0.1 ? k.yapilan + k.devir : k.yapilan, k.gereken); // devreden, hedefin %10'undan sonra eklenir
  }
  if (gereken) {
    const { khtYesil, khtMavi } = { ...asmTT.VARSAYILAN_OZET, ...hypAyarlar?.ozetEsik }, yuzde = Math.round(yapilan / gereken * 100);
    kutu('kht', asmTT.yuzdeRenk(yuzde, khtYesil, khtMavi), '%' + yuzde, `${yapilan}/${gereken}`);
  }
  if (v.otizm) kriterler['OTİZM TARAMASI'] = { gereken: v.otizm.hedef || 0, yapilan: v.otizm.yapilan || 0 };
  const t = await sor({ type: 'TT_HESAPLA', birimNo, ay, yil, kriterler });
  if (t) {
    kutu('tt', asmTT.renk(t.tt, t.tavan, hypAyarlar?.ttEsik), asmTT.tam(t.tt), `Alınabilecek en yüksek TT ${asmTT.tam(t.tavan)}`);
    if (t.nufusDonem !== asmOrtak.ayAnahtari(ay, yil)) $('tt').querySelector('span').textContent = 'TT (nüfus?)';
  }
  const okunan = Object.keys(hyp).length ? hypCacheZaman?.[birimNo] : null;
  $('not').textContent = `SİNA: ${v.sinaOkuma ? zamanYaz(v.sinaOkuma) : 'okundu'} · HYP: ${okunan ? zamanYaz(okunan) : 'okunmadı'}`;
}
ozetYaz();
