// ============================================================
// maas.js — Maaş simülasyonu sayfası
// Bordro PDF'i ve sonuçlar yalnız bu sekmenin belleğinde durur:
// saklanmaz, ağa gönderilmez. Hesap src/bordro/ motorundadır.
// ============================================================
import * as pdfjs from '../lib/pdf.min.mjs';
import { bordroPdfOku, bordroDogrula, sonrakiAyGirdisi, motorOlustur, ayEkle, vergiDonemi, kriterAdi, GRUPLAR, resmiParametreler, dilimlerGecerli, sigortaDovizi, SIGORTA_ORANI, PARAMETRELER } from './bordro/index.js';
import { kayitliOranlar, oranlariIndir, elleYaz, sigortaKurlari } from './maas-oran.js';

pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.min.mjs');

const $ = (id) => document.getElementById(id);
const el = (ad, ozellik = {}, ...cocuklar) => {
  const e = Object.assign(document.createElement(ad), ozellik);
  e.append(...cocuklar);
  return e;
};
const AY_ISIM = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
const SINA_NUFUS = {
  gebe: 'Gebe', lohusa: 'Lohusa', gun0_28: '0-28 gün', gun29_365: '29-365 gün', ay13_59: '13-59 ay',
  hukumlu: 'Hükümlü', yas65: '65 yaş üzeri', diger: 'Diğer',
};
const grupAdi = (g) => SINA_NUFUS[g] ?? g.replace(/^yas(\d+)_(\d+)$/, '$1-$2 yaş');
const IZLEM_ADI = { asi: 'Aşı', gebe: 'Gebe izlem', lohusa: 'Lohusa izlem', bebekCocuk: 'Bebek-çocuk izlem' };
const KRITER_ADI = {
  htTarama: 'Hipertansiyon tarama', htTakip: 'Hipertansiyon izlem', dmTarama: 'Diyabet tarama', dmTakip: 'Diyabet izlem',
  kvrTarama: 'KVR tarama', kvrTakip: 'KVR izlem', obezTarama: 'Obezite tarama', obezTakip: 'Obezite izlem',
  yasliTakip: 'Yaşlı izlem', koroner: 'Koroner arter', inme: 'İnme', kbh: 'Kronik böbrek', koah: 'KOAH', astim: 'Astım',
  serviks: 'Serviks', mamografi: 'Mamografi', kolorektal: 'Kolorektal', otizm: 'Otizm',
};

const PERFORMANS = ['asi', 'gebe', 'lohusa', 'bebekCocuk'];
const AYLIK_ALANLAR = ['vekaletGunu', 'vekaletPuani', 'ucretli', 'izinGunu', 'raporGunu', 'sahuGunu', 'egitimGunu',
  'calismaGunu', 'maasAlacagi', 'giderAlacagi', 'muayeneTaban', 'ttTaban', 'terfiDerece', 'terfiKademe', 'isGoremezlikOdenegi', 'geziciKm', 'geziciKisi',
  'oncekiSigortaIndirimi', 'tekBirimIzinKullanilan', 'eksikNobetSaati', ...PERFORMANS.map((k) => 'p-' + k), 'gelmeyenToplam'];
// Bordrolarda görülen gelmeyen payı (yeni açılan birim hariç); sayı bazı aylar bu aralıkta topluca değişti
const GELMEYEN_PAYI = [0.01, 0.24];

let bordro = null;      // ayrıştırılmış önceki bordro (kişisel alanlar silinmiş)
let donem = null;       // hesaplanacak ay, "YYYY-AA"
let bordroBirimi = '';  // bordrodaki birim numarası
let birimler = {};      // { birimNo: birim adı }
let birimSecildi = false; // kullanıcı listeden kendisi seçti; HYP'deki birim artık izlenmez

const hedefAy = () => { const [yil, a] = donem.split('-').map(Number); return { yil, ay: a - 1 }; };
const birimNo = (s) => String(s ?? '').match(/(\d+)\s*NOLU/i)?.[1].replace(/^0+/, '') ?? '';
const noSade = (s) => String(s ?? '').replace(/^0+/, '');
const kayit = (nesne, no) => Object.entries(nesne ?? {}).find(([k]) => noSade(k) === noSade(no))?.[1];
const durum = (id, metin, hata = false) => { $(id).textContent = metin; $(id).classList.toggle('hata', hata); };
const hata = (metin, alan) => Object.assign(new Error(metin), { alan }); // alan: gösterilecek giriş kutusu
const oku = (id) => {
  const g = $(id), t = g.value.trim().replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) throw hata(`"${g.ariaLabel || g.closest('label')?.firstChild.textContent.trim()}" alanı sayı olmalı.`, id);
  return n;
};
const dolu = (id) => $(id).value.trim() !== '';

// Verinin nereden geldiği: 'sina' | 'hyp' | 'bordro' | 'resmi' | 'elle' | 'dikkat' (eksik, tahmin); renkler maas.css içinde
const isaretle = (e, tur) => { if (tur) e.dataset.kaynak = tur; else delete e.dataset.kaynak; };
const yaz = (id, v, tur) => { $(id).value = v ?? ''; isaretle($(id), dolu(id) && tur); };
const tikle = (id, acik, tur) => { $(id).checked = acik; isaretle($(id).closest('label'), tur); };
const kaynak = (id, metin, tur) => { $(id).textContent = metin; $(id).dataset.tur = tur; };
const tam = (n) => n.toLocaleString('tr-TR');
/** Açılır alanın özeti: sayı kalın, birim ve açıklama ince. */
const ozet = (id, sayi, birim = '') => $(id).replaceChildren(sayi ? el('b', {}, sayi) : '', sayi && birim ? ' ' : '', birim ? el('small', {}, birim) : '');
/** Tutar: kuruşu küçük ve ince. */
const para = (n) => { const [lira, krs] = tl.format(n).split(','); return el('span', { className: 'para' }, lira, el('small', {}, ',' + krs)); };

// ── Form kurulumu ─────────────────────────────────────────────
for (const [k, ad] of Object.entries(SINA_NUFUS))
  $('nufus').append(el('label', {}, ad + ' ', el('input', { type: 'number', min: 0, id: 'n-' + k })));
for (const g of GRUPLAR)
  $('gruplar').append(el('label', {}, grupAdi(g) + ' ', el('input', { type: 'number', min: 0, id: 'g-' + g })));
for (const [k, ad] of Object.entries(KRITER_ADI)) {
  const hucre = (alan) => el('td', {}, el('input', { type: 'number', min: 0, id: `k-${k}-${alan}`, ariaLabel: `${ad}, ${alan}` }));
  document.querySelector('#kriterler tbody')
    .append(el('tr', { id: 'r-' + k }, el('td', {}, ad), hucre('gereken'), hucre('yapilan'), hucre('devir')));
}
$('gelmeyenTipi').addEventListener('change', () => {
  $('gelmeyenToplam').hidden = $('gelmeyenTipi').value !== 'toplam';
  $('gruplar').hidden = $('gelmeyenTipi').value !== 'grup';
  gelmeyenKaynak();
});

const gelmeyenKaynak = () => { const b = $('gelmeyenTipi').value === 'onceki'; kaynak('kaynak-gelmeyen', b ? 'bordrodan' : 'elle girildi', b ? 'bordro' : 'elle'); };

// ── Adımlar ve sağ paneldeki rehber ───────────────────────────
const MUAYENE = ['muayeneSayisi', 'muayeneGunu', 'gunlukHedef'];
const TIKLAR = ['basvuruVar', 'memnuniyetVar', 'abVar', 'aeVar', 'ppiVar', 'destekVar', 'sendikali'];
const ISTISNA = ['calismaGunu', 'maasAlacagi', 'giderAlacagi', 'muayeneTaban', 'ttTaban', 'terfiDerece', 'terfiKademe', 'besOrani', 'digerKesinti', 'isGoremezlikOdenegi', 'geziciKm', 'geziciKisi', 'oncekiSigortaIndirimi'];

/** Kapalı alandaysa açar, görünür yere kaydırır. */
function goster(id) {
  const e = $(id), a = e.closest('details');
  if (a) a.open = true;
  e.scrollIntoView({ block: e.matches('section') ? 'start' : 'center' });
  if (e.matches('input, select')) e.focus({ preventScroll: true });
}

function ozetleriYaz() {
  const n = [...gecerliKriterler()].filter((k) => dolu(`k-${k}-gereken`)).length;
  ozet('ozet-kriterler', n && String(n), n ? 'kriter' : '');
  const kisi = Object.keys(SINA_NUFUS).reduce((t, k) => t + (Number($('n-' + k).value) || 0), 0);
  ozet('ozet-nufus', tam(kisi), `kişi (geçen ay ${tam(bordro.nufus.grup1)})`);
  if (MUAYENE.every(dolu)) ozet('ozet-muayene', tam(Number($('muayeneSayisi').value)), `muayene, ${tam(Number($('muayeneGunu').value))} gün`);
  else ozet('ozet-muayene');
  const p = PERFORMANS.filter((k) => dolu('p-' + k)).map((k) => [k, Number($('p-' + k).value)]), dusuk = p.filter(([, v]) => Math.round(v) < 99);
  ozet('ozet-izlem', dusuk.map(([, v]) => yuzde(v)).join(' · '), !p.length ? '' : dusuk.length ? dusuk.map(([k]) => IZLEM_ADI[k]).join(', ') : 'kesinti yok');
  const i = ISTISNA.filter(dolu).length + ($('engellilikDerecesi').value !== '0') + $('tekBirimli').checked;
  $('tek-birim-gun').hidden = !$('tekBirimli').checked;
  $('nobet-alani').hidden = $('birimTipi').value !== 'entegre';
  ozet('ozet-istisna', i && String(i), i ? 'alan dolu' : 'yok');
  ozet('ozet-birimTipi', '', $('birimTipi').selectedOptions[0].textContent);
}

/** Soldaki adım işaretlerini ve hesap yapılmadan önce sağda duran rehberi günceller. */
function adimlariYaz() {
  const { yil, ay } = bordro ? hedefAy() : {}, hesaplandi = !$('sonuc').hidden;
  if (bordro) ozetleriYaz();
  const hedefVar = !!bordro && $('ozet-kriterler').textContent !== '', muayeneVar = MUAYENE.every(dolu);
  const nufusVar = $('kaynak-nufus').dataset.tur !== 'bordro', okundu = muayeneVar && nufusVar;
  const tahmin = oran ? [oran.vergi.tahmini && `${oran.vergi.yil} vergi dilimleri`, oran.zam.durum === 'tahmin' && `${donemYaz(oran.zam.baslangic)} zammı`].filter(Boolean) : [];

  const adimlar = [
    { yer: 'adim-1', ad: 'Önceki ayın bordrosu', tamam: !!bordro,
      metin: bordro ? `${donemYaz(bordro.donem)} okundu, net ${tl.format(bordro.net)} TL.` : 'Bordro PDF\'ini seçin. Bir sonraki ayın maaşı hesaplanır.' },
    { yer: 'adim-2', ad: 'Tarama ve izlem sayıları', tamam: hedefVar,
      metin: hedefVar ? `${$('ozet-kriterler').textContent}, KHT ${$('ozet-kht').textContent}.${buAyMi() && !$('btn-hyp').classList.contains('tamam') ? ' Yapılanların güncel hâli için HYP tuşunu kullanın.' : ''}`
        : !bordro ? '' : $('birim').value || !Object.keys(birimler).length ? '"Hedefleri Çek (SİNA)" tuşuna basın.' : 'Önce birimi seçin.' },
    { yer: 'ayrinti-muayene', ad: 'Nüfus, muayene ve izlemler', tamam: okundu,
      metin: okundu ? `${$('ozet-nufus').textContent}; ${$('ozet-muayene').textContent}.`
        : !bordro ? '' : muayeneVar ? 'Nüfus geçen ayki bordrodan. SİNA\'dan okuyabilir ya da böyle bırakabilirsiniz.' : 'Aynı SİNA tuşu bunları da okur. İsterseniz muayene alanlarını elle doldurun.' },
    { yer: 'adim-3', ad: 'Vergi dilimleri ve zam', tamam: !!oran && !!bordro && !tahmin.length, dikkat: !!bordro && tahmin.length > 0,
      metin: !bordro ? '' : tahmin.length ? `Tahmini: ${tahmin.join(', ')}. Resmî değeri biliyorsanız girin.` : 'Bu ayın oranları kesin; işlem gerekmez.' },
    { yer: 'adim-4', ad: 'Sizden istenenler', tamam: hesaplandi, son: true,
      metin: bordro ? 'Sarı alanlar geçen aydan gelir; değişen varsa düzeltin. İzin, rapor, vekâlet ve ek geliri girip Hesapla\'ya basın.' : '' },
  ];
  const sirada = adimlar.find((a) => !a.tamam && !a.dikkat && !(a.yer === 'ayrinti-muayene' && muayeneVar));
  const durumu = (a) => (a.tamam ? 'tamam' : a.dikkat ? 'dikkat' : a === sirada ? 'sirada' : 'bekliyor');

  $('rehber').replaceChildren(
    el('h2', { className: bordro ? 'ay' : '' }, bordro ? `${AY_ISIM[ay]} ${yil}` : 'Maaşınızı hesaplayın', bordro ? el('small', {}, ' maaşı') : ''),
    el('p', {}, sirada?.son ? 'Veriler hazır. Son kontrolden sonra hesaplayabilirsiniz.' : 'Soldaki adımları sırayla tamamlayın; sonuç burada açılır.'),
    el('ol', {}, ...adimlar.map((a) => {
      const tus = el('button', { type: 'button', disabled: !bordro && a.yer !== 'adim-1' }, a.ad), li = el('li', {}, tus, a.metin ? el('p', {}, a.metin) : '');
      tus.addEventListener('click', () => goster(a.yer));
      li.dataset.durum = durumu(a);
      return li;
    })));

  const [bir, iki, uc, dort, bes] = adimlar;
  const sol = { 1: durumu(bir), 2: iki.tamam && uc.tamam ? 'tamam' : [iki, uc].includes(sirada) ? 'sirada' : 'bekliyor', 3: durumu(dort), 4: durumu(bes) };
  for (const [n, x] of Object.entries(sol)) $('adim-' + n).dataset.durum = !bordro && n !== '1' ? 'kilitli' : x;
  $('btn-hedef').classList.toggle('tamam', iki.tamam && uc.tamam);
  $('btn-hyp').hidden = !bordro || !buAyMi(); // HYP yalnız içinde bulunulan ayı gösterir; biten ayların tamamı SİNA'dan gelir
  $('btn-hesapla').disabled = !bordro;
}

/** Eski sonucu kaldırır, rehbere döner. */
function sonucSil() {
  $('sonuc').hidden = $('hesap-hata').hidden = $('eski-not').hidden = true;
  $('rehber').hidden = false;
  $('btn-hesapla').textContent = 'Hesapla';
  kazancYaz();
}
/** Girdi değişti: sonuç durur ama eski olduğu belirtilir. */
function sonucEskit() {
  $('hesap-hata').hidden = true;
  kazancYaz();
  if ($('sonuc').hidden) return;
  $('sonuc').classList.add('eski');
  $('eski-not').hidden = false;
  $('btn-hesapla').textContent = 'Yeniden hesapla';
}

$('adimlar').addEventListener('input', ({ target: g }) => {
  if (g.type === 'file' || g.id === 'birim') return;
  if (g.type === 'checkbox') isaretle(g.closest('label'), 'elle');
  else if (g.matches('input')) isaretle(g, dolu(g.id) && 'elle');
  const alan = g.closest('details')?.id;
  if (alan === 'ayrinti-nufus') kaynak('kaynak-nufus', 'elle düzeltildi', 'elle');
  if (alan === 'ayrinti-kriterler') { kaynak('kaynak-kriterler', 'elle düzeltildi', 'elle'); khtYaz(); }
  if (alan === 'ayrinti-muayene') MUAYENE.every(dolu) ? kaynak('kaynak-muayene', 'elle girildi', 'elle') : kaynak('kaynak-muayene', 'eksik', 'dikkat');
  if (alan === 'ayrinti-izlem') { izlemSina = null; kaynak('kaynak-izlem', 'elle girildi', 'elle'); }
  sonucEskit();
  adimlariYaz();
});

// ── 1. Bordro ─────────────────────────────────────────────────
$('dosya').addEventListener('change', async () => {
  const dosya = $('dosya').files[0];
  if (!dosya) return;
  bordro = donem = oran = sigortaKur = null;
  $('gvi').value = '';
  sonucSil();
  adimlariYaz();
  $('dosya-adi').textContent = dosya.name;
  $('dosya-ipucu').textContent = 'başka bordro için tıklayın veya sürükleyin';
  $('dosya-alani').classList.add('dolu');
  durum('bordro-durum', 'Okunuyor...');
  try {
    // "kisisel" yalnız birim satırını almak için; ad ve T.C. hemen atılır
    const b = await bordroPdfOku(pdfjs, await dosya.arrayBuffer(), { kisisel: true });
    bordroBirimi = birimNo(b.kisisel?.birim);
    delete b.kisisel;
    bordro = b;
    donem = ayEkle(b.donem, 1);
    formuDoldur();
    const { yil, ay } = hedefAy();
    durum('bordro-durum', '', !b.guvenilir);
    $('bordro-durum').append(el('span', {}, el('b', {}, donemYaz(b.donem)), ' bordrosu okundu;'), ' ', el('strong', {}, el('b', {}, `${AY_ISIM[ay]} ${yil}`), ' hesaplanacak.'),
      b.guvenilir ? '' : ' Bordronun iç toplamları tutmadı, alanları kontrol edin.');
    sigortaKurOku(); // beklenmez
    await kayitliVeriyiYukle();
    await oranYaz();
    oranGuncelle(); // beklenmez: form bu arada kullanılabilir
  } catch (e) {
    bordro = donem = null;
    adimlariYaz();
    durum('bordro-durum', 'Bordro okunamadı: ' + e.message, true);
  }
});

function formuDoldur() {
  const { girdi, kaynak: nereden } = sonrakiAyGirdisi(bordro);
  const { yil, ay } = hedefAy();
  $('donem').textContent = `${AY_ISIM[ay]} ${yil}`;
  sonucSil();
  for (const k of TIKLAR) tikle(k, !!girdi[k], 'bordro');
  for (const id of AYLIK_ALANLAR) yaz(id, ''); // önceki hesabın izin, vekâlet, iade gibi girişleri yeni aya taşınmasın

  const g = bordro.hastaGruplari || {};
  const toplam = (k) => (g[k]?.gelen ?? 0) + (g[k]?.gelmeyen ?? 0);
  for (const k of Object.keys(SINA_NUFUS)) {
    if (k !== 'diger') yaz('n-' + k, toplam(k), 'bordro');
  }
  yaz('n-diger', GRUPLAR.filter((k) => /^yas(?!65)/.test(k)).reduce((t, k) => t + toplam(k), 0), 'bordro');
  for (const k of GRUPLAR) yaz('g-' + k, g[k]?.gelmeyen ?? 0, 'bordro');
  kaynak('kaynak-nufus', 'geçen ayki bordrodan', 'bordro');
  gelmeyenKaynak();

  for (const id of MUAYENE) yaz(id, '');
  kaynak('kaynak-muayene', 'eksik', 'dikkat');
  izlemSina = null; // p- alanları yukarıda boşaltıldı
  kaynak('kaynak-izlem', 'okunmadı, %100 sayılır', 'dikkat');
  memnuniyetYaz(null, 'bordro');
  // Her ay yinelenen kalemler geçen aydan gelir
  yaz('engellilikDerecesi', girdi.engellilikDerecesi);
  isaretle($('engellilikDerecesi'), girdi.engellilikDerecesi && 'bordro');
  yaz('besOrani', girdi.besOrani ? +(girdi.besOrani * 100).toFixed(2) : '', 'bordro');
  yaz('digerKesinti', girdi.digerKesinti || '', 'bordro');
  tikle('tekBirimli', girdi.tekBirimli, girdi.tekBirimli && 'bordro');
  for (const [id, k] of [['terfiDerece', 'derece'], ['terfiKademe', 'kademe']]) $(id).placeholder = bordro.kadro?.[k] ? `şimdi ${bordro.kadro[k]}` : 'terfi yoksa boş';
  yaz('birimTipi', girdi.yeniBirim ? 'yeni' : girdi.birimTipi);
  const tipBelli = nereden.birimTipi === 'bordro' || girdi.yeniBirim;
  kaynak('kaynak-birimTipi', tipBelli ? 'bordrodan' : 'bordrodan anlaşılamadı, seçin', tipBelli ? 'bordro' : 'dikkat');
  $('sigortaTuru').value = 'sahis';
  $('dovizli').checked = true;
  sigortaElle = false;
  sigortaYaz();
  durum('sina-durum', '');
}

// ── Özel sigorta ──────────────────────────────────────────────
// Bordroda yalnız indirim yazar. Yatırılan prim ondan bulunur, dövizliyse yeni ayın TCMB kuruyla TL'ye çevrilir.
let sigortaKur = null;    // { onceki, yeni }: iki ayın kurları; alınamadıysa { hata: true }
let sigortaElle = false;  // yatırılan tutarı kullanıcı yazdı
const kurus = (n) => Math.round(n * 100 + 1e-7) / 100;
const gunYaz = (g) => g.split('-').reverse().join('.');
const sigortaPayi = () => SIGORTA_ORANI[$('sigortaTuru').value];

/** Dövizli prim ve bu ayki TL karşılığı; döviz kapalıysa, elle girildiyse ya da kur yoksa null. */
function sigortaDovizli() {
  if (sigortaElle || !$('dovizli').checked || !sigortaKur?.yeni || !(bordro?.ozelSigorta > 0)) return null;
  const p = sigortaDovizi(bordro.ozelSigorta, sigortaKur.onceki, sigortaPayi()), yeni = sigortaKur.yeni[p.kural];
  return { ...p, eski: sigortaKur.onceki[p.kural], yeni, yeniKur: yeni[p.birim], tutar: kurus(p.doviz * yeni[p.birim]) };
}

function sigortaYaz() {
  const d = sigortaDovizli(), var_ = bordro.ozelSigorta > 0;
  if (!sigortaElle) yaz('sigortaTl', d ? d.tutar : var_ ? kurus(bordro.ozelSigorta / sigortaPayi()) : '', d ? 'resmi' : 'bordro');
  $('doviz-sec').hidden = !var_;
  $('sigortaTl').disabled = var_ && $('dovizli').checked; // tutarı kur belirler; elle girmek için tik kaldırılır
  kazancYaz();

  const kur = (n) => n.toLocaleString('tr-TR', { maximumFractionDigits: 4 }), kurSorunu = !!sigortaKur?.hata;
  const metin = !var_ || !$('dovizli').checked ? ''
    : kurSorunu ? 'TCMB kuru alınamadı; geçen ayki tutar yazıldı. Bu ayın tutarını biliyorsanız tiki kaldırıp girin.'
    : !d ? 'TCMB kurları okunuyor...'
    : `Geçen ay ${tl.format(bordro.ozelSigorta / sigortaPayi())} TL = ${d.kesin ? '' : 'yaklaşık '}${kur(d.doviz)} ${d.birim} × ${kur(d.kur)} (${gunYaz(d.eski.tarih)}). ` +
      `Bu ay ${kur(d.doviz)} ${d.birim} × ${kur(d.yeniKur)} (${gunYaz(d.yeni.tarih)}${d.yeni.gun > new Date().toISOString().slice(0, 10) ? `, güncel kur; ${gunYaz(d.yeni.gun)} kuru esas alınacak` : ''}).`;
  durum('sigorta-not', metin, kurSorunu && metin !== '');
}

/** Primin azalttığı gelir vergisi. Yılın önceki gelirine bağlı olduğundan prim varsa ancak Hesapla'dan sonra bellidir. */
function kazancYaz(tutar = Number($('sigortaTl').value) > 0 ? null : 0) {
  $('sigorta-kazanc').value = bordro && tutar !== null ? `${tl.format(tutar)} TL` : '';
}

/**
 * Bordrodaki G.V.İ (gelir vergisi istisnası). Hesapla'dan önce ayın tam istisnası yazar;
 * `hesaplanan`: motorun sonucu, vekâlet ücretinin kullandığı kısım düşülmüştür.
 */
function gviYaz(hesaplanan = motorOlustur({ parametreler: oran.parametreler }).gviStandart(donem)) {
  $('gvi').value = `${tl.format(hesaplanan)} TL`;
}

async function sigortaKurOku() {
  const b = bordro;
  if (!(b.ozelSigorta > 0)) return;
  let k;
  try {
    const [onceki, yeni] = await Promise.all([b.donem, donem].map(sigortaKurlari));
    k = { onceki, yeni };
  } catch { k = { hata: true }; }
  if (bordro !== b) return; // bu arada başka bordro seçildi
  const eski = $('sigortaTl').value;
  sigortaKur = k;
  sigortaYaz();
  if ($('sigortaTl').value !== eski) sonucEskit();
}
$('sigortaTl').addEventListener('input', () => { sigortaElle = true; sigortaYaz(); });
$('dovizli').addEventListener('change', () => {
  sigortaElle = false;
  sigortaYaz();
  if ($('dovizli').checked && sigortaKur?.hata) { sigortaKur = null; sigortaYaz(); sigortaKurOku(); }
});
$('sigortaTuru').addEventListener('change', sigortaYaz);

// ── 2. HYP panelinin hafızası: hedef, yapılan, otizm ──────────
const buAyMi = () => { const { yil, ay } = hedefAy(), s = new Date(); return s.getMonth() === ay && s.getFullYear() === yil; };

async function kayitliVeriyiYukle() {
  const { yil, ay } = hedefAy();
  const ek = `${yil}_${String(ay + 1).padStart(2, '0')}`;
  const hepsi = await chrome.storage.local.get(null);
  if (!donem) return; // bu arada başka bordro seçildi
  const veri = hepsi['sinaVeri_' + ek];

  // Birimler: HYP'nin kurum seçicisi + bu ayın SİNA hedeflerindeki birimler
  const hyp = hepsi.hypBirim ?? {};
  birimler = {};
  for (const liste of [hyp.liste, veri?.birimAdlari, veri?.birimMap])
    for (const [no, ad] of Object.entries(liste ?? {}))
      if (kayit(birimler, no) === undefined) birimler[no] = typeof ad === 'string' ? ad : `${no} nolu birim`;

  const bul = (no) => no && Object.keys(birimler).find((k) => noSade(k) === noSade(no));
  const secili = (birimSecildi && bul($('birim').value)) || bul(hyp.aktif) || bul(bordroBirimi) || '';
  $('birim').replaceChildren(el('option', { value: '' }, 'Birim seçin'),
    ...Object.entries(birimler).map(([no, ad]) => el('option', { value: no }, ad)));
  const degisti = $('birim').dataset.son && $('birim').dataset.son !== secili;
  $('birim').value = $('birim').dataset.son = secili;
  if (degisti) formuDoldur(); // önceki birimin muayene ve nüfusu kalmasın

  sonucSil(); // eski veriyle hesaplanmış sonuç ekranda kalmasın
  kriterleriYaz(veri, hepsi['otizmVeri_' + ek], hepsi);
  adimlariYaz();
}

const saatYaz = (t) => new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const SINA_YAPILAN = new Set(['serviks', 'mamografi', 'kolorektal', 'otizm']); // HYP'de yok, hep SİNA'dan

/** Hesaplanan ayın mevzuatındaki kriterler (Mayıs 2026 öncesinde 12, sonrasında 18). */
function gecerliKriterler() {
  const { secim, kurallar } = PARAMETRELER.tt;
  return new Set(Object.keys(kurallar[(secim.findLast((s) => s.baslangic <= donem) ?? secim[0]).kural].kriterler));
}

function kriterleriYaz(veri, otizm, hepsi) {
  const gecerli = gecerliKriterler(), otizmVar = gecerli.has('otizm');
  for (const k of Object.keys(KRITER_ADI)) $('r-' + k).hidden = !gecerli.has(k);
  for (const k of Object.keys(KRITER_ADI))
    for (const alan of ['gereken', 'yapilan', 'devir']) yaz(`k-${k}-${alan}`, '');
  khtYaz();
  kaynak('kaynak-kriterler', 'eksik', 'dikkat');
  $('btn-hyp').classList.remove('tamam');

  const no = $('birim').value;
  const hedefler = no && kayit(veri?.birimMap, no);
  if (!hedefler) {
    durum('kayit-durum', no ? 'Bu ay ve birim için kayıtlı hedef yok: "Hedefleri Çek (SİNA)" tuşuna basın.'
      : Object.keys(birimler).length ? 'Birim seçin.' : 'Kayıtlı veri yok: "Hedefleri Çek (SİNA)" tuşuna basın.', true);
    return;
  }

  // Yapılan sayısı HYP paneliyle aynı kuralla: bu ay ve HYP'de varsa HYP, yoksa SİNA
  const zaman = kayit(hepsi.hypCacheZaman, no);
  const z = zaman && new Date(zaman), { yil, ay } = hedefAy();
  const guncel = buAyMi() && (!z || (z.getMonth() === ay && z.getFullYear() === yil));
  const hypYapilan = (guncel && kayit(hepsi.hypCache, no)) || {};

  for (const [ad, h] of Object.entries(hedefler)) {
    const k = kriterAdi(ad);
    if (!gecerli.has(k)) continue; // tanınmayan ya da o ay geçerli olmayan hedef
    const hypten = !SINA_YAPILAN.has(k) && hypYapilan[ad];
    yaz(`k-${k}-gereken`, h.aylikGereken || 0, 'sina');
    yaz(`k-${k}-yapilan`, hypten || h.yapilan || 0, hypten ? 'hyp' : 'sina');
    yaz(`k-${k}-devir`, h.devir || 0, 'sina');
  }
  // Birim bazlı otizm; yoksa yalnız tek birimli kayıtta toplam kullanılır
  const o = !otizmVar ? null : kayit(otizm?.birimler, no) ?? (Object.keys(veri.birimMap).length === 1 ? otizm : null);
  if (o) { yaz('k-otizm-gereken', o.hedef, 'sina'); yaz('k-otizm-yapilan', o.yapilan, 'sina'); }
  khtYaz();

  const hypVar = Object.keys(hypYapilan).length > 0, otizmEksik = otizmVar && !o;
  kaynak('kaynak-kriterler', otizmEksik ? 'otizm eksik' : hypVar ? 'SİNA + HYP' : 'SİNA', otizmEksik ? 'dikkat' : 'sina');
  $('btn-hyp').classList.toggle('tamam', hypVar);
  durum('kayit-durum', `Hedefler: SİNA (${veri.kayitZamani ? saatYaz(veri.kayitZamani) : 'kayıtlı'}) · Yapılanlar: ` +
    (hypVar ? `HYP (${zaman ? saatYaz(zaman) : 'tarihi bilinmiyor'}), kanser${otizmVar ? ' ve otizm' : ''} SİNA` : 'SİNA') +
    (otizmEksik ? ' · Otizm verisi yok: hedefleri yeniden çekin ya da elle girin' : ''), otizmEksik);
}

// ── KHT: HYP panelindeki gibi 4 taramadan ─────────────────────
const KHT_KRITERLERI = ['htTarama', 'dmTarama', 'kvrTarama', 'obezTarama'];
// Devreden, yapılan hedefin %10'una ulaşınca eklenir (HYP paneli ve motorla aynı)
const devirli = ({ gereken, yapilan, devir }) => (yapilan >= gereken * 0.1 ? yapilan + devir : yapilan);

function kriterleriOku() {
  const kriterler = {};
  for (const k of donem ? gecerliKriterler() : []) {
    const gereken = oku(`k-${k}-gereken`);
    if (gereken !== undefined) kriterler[k] = { gereken, yapilan: oku(`k-${k}-yapilan`) ?? 0, devir: oku(`k-${k}-devir`) ?? 0 };
  }
  return kriterler;
}

function khtHesapla(kriterler) {
  let gereken = 0, yapilan = 0;
  for (const k of KHT_KRITERLERI) {
    if (!kriterler[k]) continue;
    gereken += kriterler[k].gereken;
    yapilan += Math.min(devirli(kriterler[k]), kriterler[k].gereken); // aşan kalem eksik olanı kapatmaz
  }
  return gereken ? { gereken, yapilan, oran: yapilan / gereken } : null;
}

function khtYaz() {
  let kriterler = {};
  try { kriterler = kriterleriOku(); } catch { /* yarım yazılmış sayı */ }
  const k = khtHesapla(kriterler);
  ozet('ozet-kht', k && `%${Math.round(k.oran * 100)}`, k ? `(${k.yapilan}/${k.gereken})` : '');
  kaynak('kaynak-kht', k ? 'taramalardan' : 'hedefler bekleniyor', k ? 'sina' : 'dikkat');
  $('kht-dokum').replaceChildren(...KHT_KRITERLERI.filter((x) => kriterler[x]).map((x) =>
    el('tr', {}, el('td', {}, KRITER_ADI[x]), el('td', {}, `${Math.min(devirli(kriterler[x]), kriterler[x].gereken)}/${kriterler[x].gereken}`))));
}

$('birimTipi').addEventListener('change', () => kaynak('kaynak-birimTipi', 'elle seçildi', 'elle'));

/** Afet bölgesinde muayene teşviki, afetten önceki son ayın altına inmez (yönetmelik m.25/A). */
function muayeneEnAz() {
  const taban = oku('muayeneTaban') ?? 0;
  if (taban > 100) throw hata('Afetten önceki muayene oranı en çok 100 olabilir.', 'muayeneTaban');
  return taban / 100;
}

// ── Memnuniyet teşviki (muayeneden bağımsız) ──────────────────
// İl veya Türkiye oranının üzerindeki alır. SİNA Türkiye oranını göstermez: geçen ay ilin altında, bu ayki kadar
// ya da daha düşük oranla ödendiyse bu ay da ödenecek sayılır.
let memnuniyetSina = null; // { oran, il, gecenAy: { oran, il } | null }; tik elle değiştiyse null
const memnuniyetGecenAyGibi = ({ oran, gecenAy }) => bordro.memnuniyet > 0 && noSade($('birim').value) === noSade(bordroBirimi) &&
  !!gecenAy && gecenAy.oran < gecenAy.il && oran >= gecenAy.oran;
function memnuniyetYaz(m, tur) {
  memnuniyetSina = m;
  const s = (n) => n.toLocaleString('tr-TR');
  $('memnuniyet-kaynak').textContent = m ? `(SİNA: %${s(m.oran)}, il ortalaması %${s(m.il)})` : '';
  tikle('memnuniyetVar', m ? m.oran >= m.il || memnuniyetGecenAyGibi(m) : $('memnuniyetVar').checked, tur);
}
$('memnuniyetVar').addEventListener('change', () => memnuniyetYaz(null, 'elle')); // elle değişti: artık SİNA verisi değil

$('birim').addEventListener('change', async () => {
  birimSecildi = true;
  await kayitliVeriyiYukle();
});

$('btn-hedef').addEventListener('click', () => {
  const { yil, ay } = hedefAy();
  sinaIstek = { istek: crypto.randomUUID(), donem };
  durum('sina-durum', 'SİNA sekmesinde veriler okunuyor, bir iki dakika sürebilir; eksiksiz biterse bu sekmeye dönülür.');
  chrome.runtime.sendMessage({ type: 'SINA_HEDEF_CEK', ay, yil, maas: { birimNo: $('birim').value || bordroBirimi, istek: sinaIstek.istek } });
});

$('btn-hyp').addEventListener('click', async () => {
  durum('sina-durum', 'HYP sekmesinde işaretlenen Yenile tuşuna basın; bitince bu sekmeye dönülür.');
  const y = await chrome.runtime.sendMessage({ type: 'HYP_GUNCELLE_ISTE', birimNo: $('birim').value });
  if (y?.ok) return;
  durum('sina-durum', y?.neden === 'betik'
    ? 'Açık HYP sekmesi eklentiye yanıt vermiyor. O sekmede F5\'e basıp yeniden deneyin.' : 'HYP sekmesine ulaşılamadı.', true);
});

chrome.storage.onChanged.addListener((degisen, alan) => {
  if (alan !== 'local' || !donem) return;
  const k = Object.keys(degisen);
  if (!k.some((a) => /^(sinaVeri|otizmVeri)_|^hyp(Cache|CacheZaman|Birim)$/.test(a))) return;
  if (k.some((a) => a.startsWith('hypCache'))) durum('sina-durum', 'HYP yapılanları güncellendi.');
  if (k.some((a) => a.startsWith('sinaVeri_'))) durum('sina-durum', sinaIstek && !sinaIstek.bitti ? 'Hedefler okundu; SİNA sekmesinde diğer veriler okunuyor.' : 'SİNA hedefleri güncellendi.');
  kayitliVeriyiYukle();
});

// ── Nüfus, muayene, memnuniyet, aşı ve izlemler ───────────────
// SİNA sekmesi hedeflerden sonra bu ekranları da okuyup sonucu buraya yollar (sina-content.js → maasVerisiOku).
let sinaIstek = null; // { istek, donem, bitti }: yalnız son basışın yanıtı kullanılır (SİNA panelindeki Tekrar Dene de bu isteği yanıtlar)
let izlemSina = null; // okunan sayılar; bir alan elle değişince null

function izlemYaz(izlem, asi) {
  izlemSina = { ...izlem, ...(asi && { asi }) };
  for (const k of PERFORMANS) {
    const o = izlemSina[k];
    if (o) yaz('p-' + k, o.gereken ? +(o.yapilan / o.gereken * 100).toFixed(2) : 100, 'sina'); // hedef yoksa kesinti de yok
  }
  const eksik = PERFORMANS.some((k) => !izlemSina[k]);
  kaynak('kaynak-izlem', eksik ? 'eksik' : 'SİNA', eksik ? 'dikkat' : 'sina');
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type !== 'MAAS_SINA_SONUC' || msg.istek !== sinaIstek?.istek) return;
  sinaIstek.bitti = true;
  if (sinaIstek.donem !== donem) return; // bu arada başka bordro seçildi
  if (msg.hata === 'hedefYok') { durum('sina-durum', 'SİNA\'da bu ay için hedef kaydı yok. Birim adı bilinmediğinden diğer veriler okunamadı; alanları elle doldurabilirsiniz.', true); return; }
  if (msg.hata) { durum('sina-durum', 'Hedefler okundu. Nüfus, muayene ve izlemler için birimi seçip tuşa yeniden basın.', true); return; }
  sinaSonucYaz(msg).catch((e) => durum('sina-durum', e.message, true));
});

async function sinaSonucYaz({ birimNo: no, sonuc: y, hedefYok }) {
  await kayitliVeriyiYukle(); // hedefler yeni kaydedildi: birim listesi ve seçimi güncellensin
  if (noSade($('birim').value) !== noSade(no)) {
    durum('sina-durum', `SİNA ${no} nolu birimi okudu, seçili birim farklı. Tuşa yeniden basın.`, true);
    return;
  }
  const okunamayan = [], kayitYok = hedefYok ? ['hedefler'] : [];
  const alinamadi = (okuma, ad) => (y.kayitYok?.includes(okuma) ? kayitYok : okunamayan).push(ad);
  if (y.nufus) {
    for (const k of Object.keys(SINA_NUFUS)) yaz('n-' + k, y.nufus[k], 'sina');
    kaynak('kaynak-nufus', 'SİNA', 'sina');
  } else alinamadi('nufus', 'nüfus');
  if (y.muayene) {
    for (const k of MUAYENE) yaz(k, y.muayene[k], 'sina');
    kaynak('kaynak-muayene', 'SİNA', 'sina');
  } else alinamadi('muayene', 'muayene');
  if (y.memnuniyet) memnuniyetYaz(y.memnuniyet, 'sina');
  else alinamadi('memnuniyet', 'memnuniyet');
  if (!y.asi) alinamadi('asi', 'aşı');
  for (const k of ['gebe', 'lohusa', 'bebekCocuk']) if (!y.izlem?.[k]) alinamadi('izlem', IZLEM_ADI[k].toLocaleLowerCase('tr'));
  if (y.asi || y.izlem) izlemYaz(y.izlem, y.asi);
  sonucSil();
  adimlariYaz();
  durum('sina-durum', [!okunamayan.length && 'SİNA verileri okundu.',
    okunamayan.length && `Okunamadı: ${okunamayan.join(', ')}. Tuşa yeniden basın ya da elle girin.`,
    kayitYok.length && `SİNA'da kayıt yok: ${kayitYok.join(', ')}. Yayımlanana kadar elle girebilirsiniz.`].filter(Boolean).join(' '),
    okunamayan.length > 0);
}

// ── 3. Vergi dilimleri ve zam ─────────────────────────────────
// Kesin veya resmî değer kilitlidir; bulunamazsa uyarı çıkar ve alanlar elle girişe açılır.
let oran = null; // resmiParametreler sonucu: { parametreler, vergi, zam }
const DURUM_ADI = { kesin: 'kesin', resmi: 'resmî kaynaktan', elle: 'elle girildi', tahmin: 'tahmin' };
const NEDEN = { yayimlanmadi: 'henüz yayımlamadı', okunamadi: 'verisi okunamadı (sayfa düzeni değişmiş olabilir)', ulasilamadi: 'sitesine ulaşılamadı' };
const DILIM_SAYISI = 5;
for (let i = 0; i < DILIM_SAYISI; i++) {
  const son = i === DILIM_SAYISI - 1;
  document.querySelector('#dilimler tbody').append(el('tr', {}, el('td', {}, `${i + 1}. dilim`),
    el('td', {}, son ? 'üstü' : el('input', { type: 'number', min: 0, step: 1, id: 'v-ust-' + i })),
    el('td', {}, el('input', { type: 'number', min: 0, max: 100, step: 0.1, id: 'v-oran-' + i }))));
}
const donemYaz = (d) => `${AY_ISIM[Number(d.slice(5)) - 1]} ${d.slice(0, 4)}`;
const not = (id, metin, uyari) => { $(id).hidden = !metin; $(id).textContent = metin; $(id).className = uyari ? 'uyari' : 'bilgi'; };
const oranTuru = (d) => (d === 'elle' ? 'elle' : d === 'tahmin' ? 'dikkat' : 'resmi');

async function oranYaz() {
  const { veri, elle } = await kayitliOranlar();
  if (!donem) return;
  const eski = oran && JSON.stringify(oran);
  oran = resmiParametreler(donem, { veri, elle, bordro });
  const { vergi, zam } = oran, neden = (ad) => NEDEN[veri.durumlar[ad]?.durum];

  $('vergi-baslik').replaceChildren('Gelir vergisi dilimleri ', el('b', {}, String(vergi.yil)));
  const vergiTuru = oranTuru(vergi.durum), asgariTuru = vergi.asgariTahmini ? 'dikkat' : elle.vergi[vergi.yil]?.asgariBrut ? 'elle' : 'resmi';
  kaynak('kaynak-vergi', vergi.asgariTahmini && vergi.durum !== 'tahmin' ? 'asgari ücret tahmin' : DURUM_ADI[vergi.durum], vergi.tahmini ? 'dikkat' : vergiTuru);
  ozet('ozet-vergi', tam(vergi.dilimler[0][0]), 'TL ilk dilim');
  for (let i = 0; i < DILIM_SAYISI; i++) {
    const [ust, o] = vergi.dilimler[i] ?? [];
    if (i < DILIM_SAYISI - 1) yaz('v-ust-' + i, ust, vergiTuru);
    yaz('v-oran-' + i, o === undefined ? '' : +(o * 100).toFixed(2), vergiTuru);
  }
  yaz('v-asgari', vergi.asgariBrut.at(-1).tutar, asgariTuru);
  const vergiAcik = vergi.durum === 'tahmin' || vergi.durum === 'elle';
  for (const g of document.querySelectorAll('#dilimler input')) g.disabled = !vergiAcik;
  $('v-asgari').disabled = !(vergiAcik && (vergi.asgariTahmini || elle.vergi[vergi.yil]?.asgariBrut));
  $('btn-vergi-sil').hidden = !vergiAcik || !elle.vergi[vergi.yil];
  not('vergi-not', vergi.durum === 'tahmin'
    ? `${vergi.yil} tarifesi yok: GİB ${neden('tarife' + vergi.yil) ?? 'sayfasına bakılıyor'}. Aşağıdaki tahmini dilimler kullanılıyor; tebliğ yayımlandıysa elle girin.`
    : vergi.asgariTahmini ? `${vergi.yil} asgari ücreti ÇSGB sayfasından alınamadı; elle girin.`
    : vergi.durum === 'elle' ? 'Elle girdiğiniz dilimler kullanılıyor; GİB tarifeyi yayımlayınca resmî değerler bunların yerine geçer.' : '', vergi.durum !== 'elle');

  $('zam-baslik').replaceChildren(el('b', {}, donemYaz(zam.baslangic)), ' zammı');
  const zamAcik = zam.durum === 'tahmin' || zam.durum === 'elle';
  kaynak('kaynak-zam', DURUM_ADI[zam.durum], oranTuru(zam.durum));
  ozet('ozet-zam', zam.toplam == null ? '' : `%${tam(zam.toplam)}`);
  for (const k of ['sozlesme', 'enflasyon', 'seyyanen', 'toplam']) {
    yaz('z-' + k, zam[k], oranTuru(zam.durum));
    $('z-' + k).disabled = !zamAcik;
    $('z-' + k).placeholder = zamAcik ? '' : 'kayıtta yok';
  }
  $('btn-zam-sil').hidden = zam.durum !== 'elle';
  const eksik = zam.eksikAylar ?? [];
  not('zam-not', [
    zamAcik && zam.sozlesme == null && zam.toplam == null && 'Bu dönemin toplu sözleşme oranı eklentide yok: elle girin.',
    zamAcik && eksik.length > 0 && `Enflasyona ${eksik.map((a) => donemYaz(a)).join(', ')} dahil değil${neden('tufe') ? ` (TCMB ${neden('tufe')})` : ' (henüz açıklanmadı)'}.`,
    zamAcik && !eksik.length && neden('katsayi') && `Resmî aylık katsayı alınamadı: ÇSGB ${neden('katsayi')}.`,
  ].filter(Boolean).join(' '), true);
  if (eski !== JSON.stringify(oran)) { gviYaz(); sonucEskit(); }
  adimlariYaz();
}

async function oranGuncelle(zorla = false) {
  const istenen = donem, { vergi, zam } = oran;
  const acik = (x) => x.durum === 'tahmin' || x.durum === 'elle';
  $('btn-oran').disabled = true;
  durum('oran-durum', 'Resmî sayfalar okunuyor...');
  try {
    await oranlariIndir({
      zorla, vergiYili: vergi.yil, tarife: acik(vergi), tufe: acik(zam),
      katsayi: acik(zam) && new Date() >= new Date(zam.baslangic + '-01T00:00:00'), // yeni katsayı dönem başlamadan yayımlanmaz
    });
    if (istenen === donem) await oranYaz();
    const { durumlar } = (await kayitliOranlar()).veri;
    const kopuk = [['tarife' + vergi.yil, 'GİB'], ['tufe', 'TCMB'], ['asgari', 'ÇSGB']].filter(([k]) => durumlar[k]?.durum === 'ulasilamadi').map(([, ad]) => ad);
    if (kopuk.length && (acik(vergi) || acik(zam))) durum('oran-durum', `Ulaşılamayan site: ${kopuk.join(', ')}. Yeniden deneyin ya da açık alanları elle girin.`, true);
    else durum('oran-durum', acik(vergi) || acik(zam) ? `Son denetim: ${saatYaz(Date.now())} (GİB, TCMB, ÇSGB)` : 'Bu ayın bütün oranları kesin; indirme gerekmedi.');
  } catch (e) {
    durum('oran-durum', 'Oranlar güncellenemedi: ' + e.message, true);
  } finally {
    $('btn-oran').disabled = false;
  }
}
$('btn-oran').addEventListener('click', () => oranGuncelle(true));

const vergiYaz = async (degisen) => {
  const { elle } = await kayitliOranlar();
  await elleYaz('vergi', oran.vergi.yil, { ...elle.vergi[oran.vergi.yil], ...degisen });
  await oranYaz();
};
const vergiElle = async () => {
  try {
    const dilimler = [];
    for (let i = 0; i < DILIM_SAYISI; i++) dilimler.push([i < DILIM_SAYISI - 1 ? oku('v-ust-' + i) : null, (oku('v-oran-' + i) ?? 0) / 100]);
    if (!dilimlerGecerli(dilimler)) throw new Error('Dilim sınırları ve oranları küçükten büyüğe artmalı; bu haliyle kaydedilmedi.');
    await vergiYaz({ dilimler });
    durum('oran-durum', 'Elle girilen dilimler kaydedildi.');
  } catch (e) { durum('oran-durum', e.message, true); }
};
$('dilimler').addEventListener('change', vergiElle);
$('v-asgari').addEventListener('change', async () => { // dilimler tahmin olarak kalır
  try { await vergiYaz({ asgariBrut: oku('v-asgari') }); } catch (e) { durum('oran-durum', e.message, true); }
});
for (const k of ['sozlesme', 'enflasyon', 'seyyanen', 'toplam']) $('z-' + k).addEventListener('change', async () => {
  try {
    const { elle } = await kayitliOranlar(), d = oran.zam.baslangic, kayitli = { ...elle.zam[d], [k]: oku('z-' + k) };
    if (kayitli[k] === undefined) delete kayitli[k];
    if (k !== 'toplam' && k !== 'seyyanen') delete kayitli.toplam; // toplam yeniden hesaplansın
    await elleYaz('zam', d, Object.keys(kayitli).length ? kayitli : null);
    await oranYaz();
    durum('oran-durum', 'Elle girilen zam kaydedildi.');
  } catch (e) { durum('oran-durum', e.message, true); }
});
$('btn-vergi-sil').addEventListener('click', async () => { await elleYaz('vergi', oran.vergi.yil, null); await oranYaz(); });
$('btn-zam-sil').addEventListener('click', async () => { await elleYaz('zam', oran.zam.baslangic, null); await oranYaz(); });

// ── 4-5. Hesap ve döküm ───────────────────────────────────────
const tl = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DOKUM = [
  ['Gelirler'],
  ['ilkPuanOdemesi', 'İlk 1000 puan'], ['ustPuanOdemesi', '1000 üzeri puan'], ['destekOdemesi', 'Destek ödemesi'],
  ['kht', 'KHT'], ['muayene', 'Muayene'], ['basvuru', 'Başvuru'], ['memnuniyet', 'Memnuniyet'], ['ab', 'AB'], ['ae', 'AE'], ['ppi', 'PPİ'],
  ['perfKesinti', 'Performans kesintisi (−)'], ['izinKesintisi', 'İzin/rapor kesintisi (−)'], ['izinIadesi', 'İzin iadesi'],
  ['hesabaEsasBrut', 'Hesaba esas brüt', true], ['sosyoekonomik', 'Sosyoekonomik ücret'], ['geziciOdenegi', 'Gezici hizmet ödeneği'], ['ilaveOdeme', 'İlave ödeme'], ['ekTabanAylik', 'Ek taban aylık'],
  ['sendikaOdenegi', 'Sendika ödeneği'], ['kurumEmekli', 'Kurum emekli payı'], ['kurumSaglik', 'Kurum sağlık payı'],
  ['kurumIssizlik', 'Kurum işsizlik payı'], ['maasAlacagi', 'Maaş alacağı'], ['giderAlacagi', 'Gider alacağı'], ['terfiFarki', 'Terfi farkı'],
  ['toplamGelir', 'Toplam gelir', true],
  ['Kesintiler'],
  ['gelirVergisi', 'Gelir vergisi'], ['damgaVergisi', 'Damga vergisi'], ['kurumEmekli', 'Kurum emekli payı'], ['kurumSaglik', 'Kurum sağlık payı'],
  ['kisiEmekli', 'Kişi emekli payı'], ['kisiSaglik', 'Kişi sağlık payı'], ['kurumIssizlik', 'Kurum işsizlik payı'], ['kisiIssizlik', 'Kişi işsizlik payı'], ['terfiKesintisi', 'Terfi farkı (iki kat)'],
  ['sendikaKesintisi', 'Sendika aidatı'], ['besKesintisi', 'Zorunlu BES'], ['geziciKesintisi', 'Gezici hizmet araç kesintisi'],
  ['isGoremezlikOdenegi', 'SGK rapor parası'], ['digerKesinti', 'İcra, nafaka, lojman, borç'],
  ['kesintiToplami', 'Kesinti toplamı', true],
  ['Bilgi'],
  ['gvi', 'Gelir vergisi istisnası'], ['ozelSigortaIndirimi', 'Özel sigorta indirimi (matrahtan)'], ['engellilikIndirimi', 'Engellilik indirimi (matrahtan)'], ['vekaletUcreti', 'Vekâlet ücreti (maaştan ayrı yatar)'], ['maasaEsasPuan', 'Maaşa esas puan'],
];

function girdiHazirla() {
  const tip = $('gelmeyenTipi').value;
  const gelmeyen = tip === 'toplam' ? oku('gelmeyenToplam')
    : tip === 'grup' ? Object.fromEntries(GRUPLAR.map((g) => [g, oku('g-' + g) ?? 0])) : undefined;
  if (tip === 'toplam' && gelmeyen === undefined) throw hata('Toplam gelmeyen sayısını girin.', 'gelmeyenToplam');

  const sinaNufus = {};
  for (const k of Object.keys(SINA_NUFUS)) { const v = oku('n-' + k); if (v !== undefined) sinaNufus[k] = v; }

  const ucretli = $('ucretli').value.split(';').map((s) => s.trim()).filter(Boolean)
    .map((s) => Number(s.replace(/\./g, '').replace(',', '.')));
  if (ucretli.some((n) => !Number.isFinite(n))) throw hata('Ücretli işlem geliri sayı olmalı.', 'ucretli');

  const motor = motorOlustur({ parametreler: oran.parametreler });
  const derece = oku('terfiDerece') ?? bordro.kadro?.derece, kademe = oku('terfiKademe') ?? bordro.kadro?.kademe;
  const terfi = dolu('terfiDerece') || dolu('terfiKademe') ? { derece, kademe } : undefined;
  if (terfi && !motor.parametreler.terfi.gosterge[derece]?.[kademe - 1]) throw hata('Terfi için geçerli bir derece ve kademe girin.', 'terfiDerece');
  const sonraki = sonrakiAyGirdisi(bordro, {
    parametreler: motor.parametreler, sinaNufus, gelmeyen, terfi,
    ucretliIslem: ucretli.length ? { net: ucretli } : undefined,
  });

  const kriterler = kriterleriOku();
  if (!Object.keys(kriterler).length) throw hata('Kriterler boş: hedefleri SİNA\'dan çekin ya da elle girin.', 'k-htTarama-gereken');

  const muayeneSayisi = oku('muayeneSayisi'), muayeneGunu = oku('muayeneGunu'), gunlukHedef = oku('gunlukHedef'), enAz = muayeneEnAz();
  if (muayeneSayisi === undefined || muayeneGunu === undefined || gunlukHedef === undefined)
    throw hata('Muayene sayısı, günü ve günlük hedef gerekli.', MUAYENE.find((id) => !dolu(id)));

  const girdi = { ...sonraki.girdi, kriterler, muayeneSayisi, muayeneGunu, gunlukHedef, muayeneEnAz: enAz };
  const tur = $('birimTipi').value;
  Object.assign(girdi, { yeniBirim: tur === 'yeni', birimTipi: tur === 'yeni' ? 'normal' : tur });
  girdi.ozelSigorta = kurus((oku('sigortaTl') ?? 0) * sigortaPayi());
  const kht = khtHesapla(kriterler);
  if (kht) girdi.khtOrani = kht.oran;
  for (const k of TIKLAR) girdi[k] = $(k).checked;
  const performans = Object.fromEntries(PERFORMANS.map((k) => [k, oku('p-' + k)]).filter(([, v]) => v !== undefined));
  if (Object.keys(performans).length) girdi.performans = performans;
  for (const k of ['vekaletGunu', 'vekaletPuani', 'izinGunu', 'raporGunu', 'sahuGunu', 'egitimGunu', 'calismaGunu', 'maasAlacagi', 'giderAlacagi',
    'isGoremezlikOdenegi', 'geziciKm', 'geziciKisi', 'oncekiSigortaIndirimi', 'tekBirimIzinKullanilan']) {
    const v = oku(k);
    if (v !== undefined) girdi[k] = v;
  }
  if (dolu('geziciKm') || dolu('geziciKisi')) girdi.geziciPay = 0; // geçen ayki ödenek yerine girilen km ve kişi
  girdi.engellilikDerecesi = Number($('engellilikDerecesi').value);
  girdi.besOrani = (oku('besOrani') ?? 0) / 100;
  girdi.digerKesinti = oku('digerKesinti') ?? 0;
  girdi.tekBirimli = $('tekBirimli').checked;
  if (girdi.birimTipi === 'entegre') girdi.eksikNobetSaati = oku('eksikNobetSaati') ?? 0;
  girdi.ttEnAz = oku('ttTaban') ?? 0;
  girdi.afet = girdi.ttEnAz > 0 || girdi.muayeneEnAz > 0;

  const varsayimlar = [];
  // Varsayımların nete etkisi: aynı girdi tek değişiklikle yeniden hesaplanır
  const fark = (degisen) => motor.karsilastir(girdi, degisen).netFark;
  const etki = (degisen) => tl.format(Math.abs(fark(degisen)));
  if (tip === 'onceki' && girdi.hastaGruplari) {
    const simdi = Object.values(girdi.hastaGruplari).reduce((t, x) => t + x.gelmeyen, 0);
    const temel = motor.hesapla(girdi).net;
    const [cok, az] = GELMEYEN_PAYI.map((p) => temel + fark({ hastaGruplari: sonrakiAyGirdisi(bordro, { parametreler: motor.parametreler, sinaNufus, gelmeyen: Math.round(girdi.nufus * p) }).girdi.hastaGruplari }));
    if (Math.abs(cok - az) >= 1) varsayimlar.push(`Gelmeyen sayısı geçen ayın oranıyla ${simdi} alındı. Bu sayı bazı aylar topluca değişiyor (geçmişte nüfusun %1'i ile %24'ü arası); buna göre net ${tl.format(Math.min(az, temel))} – ${tl.format(Math.max(cok, temel))} TL arasında olabilir.`);
  }
  if (!sigortaElle && girdi.ozelSigorta > 0) {
    const d = sigortaDovizli();
    varsayimlar.push(`Özel sigortaya ${d ? `geçen ayki gibi ${d.doviz.toLocaleString('tr-TR')} ${d.birim} karşılığı` : 'geçen ayki gibi'} ${tl.format(oku('sigortaTl'))} TL yatırıldığı varsayıldı; poliçe yenilenip prim değiştiyse ${$('dovizli').checked ? 'döviz tikini kaldırıp ' : ''}düzeltin. Bu ay bordroya işlenmezse net ${etki({ ozelSigorta: 0 })} TL azalır; o durumda ${$('dovizli').checked ? 'tiki kaldırıp ' : ''}alanı boşaltın.`);
  }
  const yillikAsgari = oran.vergi.asgariBrut.at(-1).tutar * 12;
  if (!dolu('oncekiSigortaIndirimi') && girdi.ozelSigorta * vergiDonemi(donem).ay > yillikAsgari)
    varsayimlar.push(`Sigorta indirimi yılda asgari ücretin yıllık tutarını (${tl.format(yillikAsgari)} TL) aşamaz. Bu primle sınır aşılmış olabilir; önceki aylarda indirilen toplamı "İstisnai durumlar" bölümüne yazarsanız hesaba katılır.`);
  varsayimlar.push(...izlemUyarilari(girdi, etki), ...birimUyarilari(girdi, etki), ...memnuniyetUyarilari(girdi, etki));
  istisnaUyarilari(girdi, etki).forEach((u) => varsayimlar.push(u));
  if ($('kaynak-nufus').dataset.tur === 'bordro') varsayimlar.push('Nüfus geçen ayki bordrodan; SİNA\'dan doğrulanmadı.');
  if (bordroBirimi && noSade($('birim').value) !== noSade(bordroBirimi))
    varsayimlar.push(`Bordro ${bordroBirimi} nolu birimin, seçili birim ${$('birim').value || 'yok'}; vergi ve SGK bilgileri bordrodan alındı.`);
  if (!kht) varsayimlar.push('KHT geçen ayki gibi alındı.');
  const bordrodan = TIKLAR.map((k) => $(k).closest('label')).filter((l) => l.dataset.kaynak === 'bordro').map((l) => l.textContent.trim());
  if (bordrodan.length) varsayimlar.push(`Geçen ayki bordrodan alınan işaretler: ${bordrodan.join(', ')}.`);
  if (oran.vergi.durum === 'elle') varsayimlar.push(`${oran.vergi.yil} vergi dilimleri elle girildi.`);
  if (oran.zam.durum === 'elle') varsayimlar.push('Zam oranı elle girildi.');
  if (buAyMi()) varsayimlar.push('Ay bitmedi: bugünkü sayılar ay sonu sonucu sayıldı.');
  varsayimlar.push(...kalemUyarilari(girdi, terfi, etki));
  return { motor, girdi, denetim: bordroDogrula(bordro, { motor }), uyarilar: sonraki.uyarilar, varsayimlar, istisnalar: istisnaTablosu(girdi, fark, motor) };
}

const yuzde = (n) => '%' + n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

/** Aşı ve izlemler: kesinti getiren, okunmayan ve maaşa henüz yansımayan kalemler. */
function izlemUyarilari(girdi, etki) {
  if (girdi.afet) return ['Afet kuralı: performans kesintisi yapılmadı.'];
  const p = girdi.performans ?? {}, u = [];
  const dusuk = PERFORMANS.filter((k) => Math.round(p[k] ?? 100) < 99);
  if (dusuk.length) {
    const ad = (k) => `${IZLEM_ADI[k]} ${yuzde(p[k])}${izlemSina?.[k] ? ` (${izlemSina[k].yapilan}/${izlemSina[k].gereken})` : ''}`;
    u.push(`Performans kesintisi: ${dusuk.map(ad).join(', ')}. Kesinti neti ${etki({ performans: {} })} TL azaltıyor.${buAyMi() ? ' Ay sonuna kadar tamamlanırsa kalkar.' : ''} İhbarı yapılan ret ve mücbir sebepler kesilmez ama SİNA'da eksik görünebilir; öyleyse oranı 100 yapın.`);
  }
  const bos = PERFORMANS.filter((k) => p[k] === undefined);
  if (bos.length) u.push(`%100 sayıldı, okunmadı: ${bos.map((k) => IZLEM_ADI[k].toLocaleLowerCase('tr-TR')).join(', ')}.`);
  return u;
}

function birimUyarilari(girdi, etki) {
  const u = [];
  if (girdi.yeniBirim) u.push(`Yeni birim ödemesi hesaplandı. Açılıştan 18 ay sonra ya da 6. ayın sonundan itibaren nüfus 500'ün altındaysa biter${girdi.nufus < 500 ? ` (nüfusunuz ${girdi.nufus})` : ''}; biterse net ${etki({ yeniBirim: false })} TL değişir.`);
  if (girdi.birimTipi === 'entegre') u.push(girdi.eksikNobetSaati ? `Entegre merkezde ${girdi.eksikNobetSaati} saat eksik nöbet sayıldı; her 8 saat 1,65 katsayısını %8 azaltır.` : 'Entegre merkezde nöbetler tam sayıldı (en az 5 nöbet, 96 saat). Eksikse saatini "Birim tipi" bölümüne yazın.');
  if (girdi.muayeneEnAz > 0) u.push(`Muayene teşviki afet kuralıyla en az ${yuzde(girdi.muayeneEnAz * 100)} alındı.`);
  if (girdi.ttEnAz > 0) u.push(`Tarama-takip katsayısı afet kuralıyla en az ${girdi.ttEnAz.toLocaleString('tr-TR', { maximumFractionDigits: 6 })} alındı.`);
  return u;
}

/** Bordrodan taşınan ya da elle girilen seyrek kalemler. */
function kalemUyarilari(girdi, terfi, etki) {
  const u = [], tasinan = (id) => $(id).dataset.kaynak === 'bordro';
  if (oran.araZam) u.push(`${donemYaz(oran.araZam)} bordrosundaki tavan ücret kayıtlı tutardan farklı (ara zam olabilir); bordrodaki tutarlar kullanıldı.`);
  if (terfi) u.push(`Terfi: ${bordro.kadro.derece}/${bordro.kadro.kademe} → ${terfi.derece}/${terfi.kademe}.`);
  if (girdi.digerKesinti > 0 && tasinan('digerKesinti')) u.push(`Geçen ayki icra, nafaka veya lojman kesintisinin (${tl.format(girdi.digerKesinti)} TL) sürdüğü varsayıldı.`);
  if (girdi.engellilikDerecesi && tasinan('engellilikDerecesi')) u.push(`Bordrodaki vergi matrahına göre ${girdi.engellilikDerecesi}. derece engellilik indirimi var sayıldı.`);
  if (girdi.sosyoekonomikGosterge) u.push(`Sosyoekonomik ücret geçen ayki göstergeyle sürdürüldü; neti ${etki({ sosyoekonomikGosterge: 0 })} TL artırıyor.`);
  if (girdi.geziciPay) u.push(`Gezici hizmet ödeneği geçen ayki gibi alındı; neti ${etki({ geziciPay: 0 })} TL artırıyor.`);
  if (girdi.tekBirimli && girdi.izinGunu && !girdi.tekBirimIzinKullanilan) u.push('Tek birimli ASM: bu yıl daha önce izin kullanılmadığı varsayıldı.');
  return u;
}

/** Motorun geçen ayki bordroyu yeniden üretip üretemediği. */
function denetimKutusu({ kalemSayisi, fark, netFark, vekalet }) {
  if (fark.length)
    return el('div', { className: 'uyari' }, `Denetim: geçen ayki bordro aynen üretilemedi; net ${tl.format(Math.abs(netFark))} TL farklı. Tutmayan kalemler: ${fark.slice(0, 5).map((f) => f.ad).join(', ')}. Bu ayın sonucu da benzer oranda sapabilir.`);
  return el('div', { className: 'bilgi' }, `Denetim: motor geçen ayki bordronun ${kalemSayisi} kalemini yeniden hesapladı, hepsi kuruşu kuruşuna aynı.` +
    (vekalet ? ` Vergi istisnasının eksik kısmı, ayrı yatmış yaklaşık ${tl.format(vekalet)} TL vekâlet ücretiyle açıklandı.` : ''));
}

function memnuniyetUyarilari(girdi, etki) {
  const m = memnuniyetSina;
  if (!m || m.oran >= m.il) return [];
  const bas = `Memnuniyet: oranınız ${yuzde(m.oran)}, il ortalaması ${yuzde(m.il)}. `, e = etki({ memnuniyetVar: !girdi.memnuniyetVar });
  return [bas + (girdi.memnuniyetVar
    ? `Geçen ay da ilin altındaydı (${yuzde(m.gecenAy.oran)}) ve bordroda ödendi; bu ay da ödenecek sayıldı. Ödenmezse net ${e} TL azalır.`
    : `Ödenmeyecek sayıldı${bordro.memnuniyet > 0 ? ' (geçen ay ödenmişti)' : ''}. Türkiye oranının üzerindeyseniz yine ödenir; SİNA bu oranı göstermiyor. Ödenirse net ${e} TL artar.`)];
}

/** Önceki bordro ve bu ayın sayıları, girilmemiş bir kaleme işaret ediyorsa sorar. */
function istisnaUyarilari(girdi, etki) {
  const u = [], { yil, ay } = hedefAy(), gun = new Date(yil, ay + 1, 0).getDate();
  const sonGun = buAyMi() ? new Date().getDate() - 1 : gun; // ay sürüyorsa dünü de içeren günler
  const haftaIci = Array.from({ length: sonGun }, (_, i) => new Date(yil, ay, i + 1).getDay()).filter((g) => g % 6).length;
  const izinVar = ['izinGunu', 'raporGunu', 'sahuGunu', 'egitimGunu'].some((k) => girdi[k] > 0) || girdi.calismaGunu < gun;
  if (!izinVar && haftaIci - girdi.muayeneGunu >= 5) // daha küçük fark çoğu ay resmî tatildir
    u.push(`${buAyMi() ? 'Bu ay düne kadar' : 'Ayda'} ${haftaIci} hafta içi gün var, muayene günü ${girdi.muayeneGunu}. Aradaki günler resmî tatil veya görevlendirme değil de izin ya da raporsa girin: her gün neti yaklaşık ${etki({ izinGunu: 1 })} TL azaltır.`);
  if (!girdi.maasAlacagi && bordro.perfKesinti > 0)
    u.push(`Geçen ay ${tl.format(bordro.perfKesinti)} TL performans kesintisi yapılmış. İtirazla iade edilecekse "Maaş alacağı" alanına yazın: net ${etki({ maasAlacagi: bordro.perfKesinti })} TL artar.`);
  if (!girdi.maasAlacagi && bordro.gunler?.sahu > 0)
    u.push('Geçen ay SAHU günü var. Kesintinin bir kısmı sonraki aylarda iade edilebiliyor; tutarı biliyorsanız "Maaş alacağı" alanına yazın.');
  return u;
}

/** Hesaba sıfır veya geçen ayki gibi giren kalemler; değişirse neti ne kadar oynatır. */
function istisnaTablosu(girdi, fark, motor) {
  const { yil, ay } = hedefAy(), gun = new Date(yil, ay + 1, 0).getDate(), s = [];
  const ekle = (ad, hesapta, degisirse, degisen) => s.push([ad, hesapta, degisirse, fark(degisen)]);
  const muayeneOrani = girdi.muayeneEnAz < 1 ? motor.hesapla(girdi).muayeneOrani : 1;
  if (muayeneOrani < 1) ekle('Muayene teşviki', `hedefin ${yuzde(muayeneOrani * 100)} kadarı`, 'hedef tutarsa', { muayeneEnAz: 1 });
  for (const [k, ad] of [['basvuruVar', 'Başvuru'], ['memnuniyetVar', 'Memnuniyet'], ['abVar', 'AB'], ['aeVar', 'AE'], ['ppiVar', 'PPİ']])
    ekle(ad + ' teşviki', girdi[k] ? 'var' : 'yok', girdi[k] ? 'alınmazsa' : 'alınırsa', { [k]: !girdi[k] });
  if (!girdi.izinGunu && !girdi.raporGunu) ekle('İzin veya rapor', '0 gün', 'her gün', { izinGunu: 1 });
  if (girdi.calismaGunu === undefined) ekle('Ödenen çalışma günü', 'tam ay', 'her eksik gün', { calismaGunu: gun - 1 });
  if (PERFORMANS.every((k) => Math.round(girdi.performans?.[k] ?? 100) >= 99)) ekle('Aşı, gebe, lohusa, bebek-çocuk', '%99 ve üzeri', 'biri %97–98 ise', { performans: { asi: 97 } });
  if (!girdi.vekaletGunu) ekle('Başka birime vekâlet', '0 gün', 'her gün (ücreti ayrı yatar)', { vekaletGunu: 1 });
  if (!girdi.maasAlacagi) ekle('Maaş alacağı', 'yok', 'her 1.000 TL', { maasAlacagi: 1000 });
  return s.sort((a, b) => Math.abs(b[3]) - Math.abs(a[3]));
}

// Aralık hakedişi ocakta ödenir: matrah sıfırlanır, net geçen aydan belirgin yüksek çıkar
function vergiYiliNotu(s) {
  if (vergiDonemi(donem).ay !== 1) return [];
  return [el('div', { className: 'bilgi' }, `Bu maaş ocakta ödenir ve vergi matrahı sıfırdan başlar. Gelir vergisi geçen ay ` +
    `${tl.format(bordro.gelirVergisi)} TL idi, bu ay ${tl.format(s.gelirVergisi)} TL. Net artışın büyük kısmı buradan gelir ve yıl içinde dilim yükseldikçe geri azalır.`)];
}

function sonucGoster(s, { uyarilar, varsayimlar, istisnalar, denetim, girdi }) {
  const { kriterler } = girdi; // matraha ve kesintiye giren girdiler dökümde de görünsün
  s = { terfiKesintisi: 2 * (girdi.terfiFarki ?? 0), ...Object.fromEntries(['maasAlacagi', 'giderAlacagi', 'terfiFarki', 'isGoremezlikOdenegi', 'digerKesinti'].map((k) => [k, girdi[k]])), ...s };
  const tablo = el('table');
  for (const [k, ad, toplam] of DOKUM) {
    if (ad === undefined) { tablo.append(el('tr', { className: 'baslik' }, el('th', { colSpan: 2 }, k))); continue; }
    if (!toplam && !s[k]) continue;
    tablo.append(el('tr', { className: toplam ? 'toplam' : '' }, el('td', {}, ad), el('td', {}, para(s[k]))));
  }
  // Oran %100'ü aşsa da katsayı tavanda kalır; tabloda en çok %100 yazılır
  const tt = el('table', {}, el('tr', {}, ...['Kriter', 'Yapılan / hedef', 'Oran', 'Katsayı'].map((b) => el('th', {}, b))));
  for (const [k, d] of Object.entries(s.ttDokum?.dokum ?? {}))
    tt.append(el('tr', {}, el('td', {}, KRITER_ADI[k] ?? k),
      el('td', {}, d.oran == null ? '—' : `${devirli(kriterler[k])}/${kriterler[k].gereken}`),
      el('td', {}, d.oran == null ? 'hedef yok' : '%' + Math.min(100, Math.round(d.oran * 100))), el('td', {}, String(d.katsayi).replace('.', ','))));

  const degisim = el('table', {}, el('tr', {}, el('th', {}, 'Kalem'), el('th', {}, 'Net etkisi (TL)')),
    ...istisnalar.map(([ad, hesapta, kosul, f]) => el('tr', {}, el('td', {}, ad, el('small', {}, `Hesapta: ${hesapta} · ${kosul}`)), el('td', {}, (f > 0 ? '+' : '') + tl.format(f)))));

  const alan = (baslik, ozet, acik, icerik) => el('details', { open: acik }, el('summary', {}, baslik + ' ', el('span', {}, ozet)), icerik);
  const { yil, ay } = hedefAy(), fark = s.net - bordro.net, ttVar = Object.keys(s.ttDokum?.dokum ?? {}).length > 0;
  $('sonuc').replaceChildren(
    el('h2', { className: 'ay' }, `${AY_ISIM[ay]} ${yil}`, el('small', {}, ' tahmini net maaş')),
    el('div', { className: 'net' }, para(s.net), el('small', {}, ' TL')),
    el('p', { className: 'gecen' }, el('b', {}, donemYaz(bordro.donem)), ' bordrosundan ', el('b', {}, tl.format(Math.abs(fark))), ` TL ${fark < 0 ? 'az' : 'fazla'}`),
    el('dl', { className: 'sayilar' }, ...[['Toplam gelir', para(s.toplamGelir)], ['Kesintiler', para(s.kesintiToplami)],
      ['Tarama-takip katsayısı', String(s.tt).replace('.', ',')], ['Nüfus puanı', para(s.nufusPuani)]].map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, b)))),
    ...vergiYiliNotu(s), denetimKutusu(denetim),
    ...[...uyarilar, ...s.uyarilar].map((u) => el('div', { className: 'uyari' }, u.mesaj.replace(/[A-Za-z]+/g, (k) => KRITER_ADI[k] ?? k))),
    alan('Varsayımlar', String(varsayimlar.length), true, el('ul', {}, ...varsayimlar.map((m) => el('li', {}, m)))),
    alan('Döküm', 'gelir ve kesintiler', true, tablo),
    alan('Değişirse neti oynatacak kalemler', '', false, degisim),
    alan('Tarama-takip', '', false, ttVar ? tt : el('p', {}, `Katsayı 1: ${s.ttDokum?.neden ?? 'kriter yok'}. Tarama-takip oranları bu ay neti etkilemez.`)),
  );
  sonucSil();
  $('sonuc').classList.remove('eski');
  $('sonuc').hidden = false;
  $('rehber').hidden = true;
  $('panel-govde').scrollTop = 0;
  if (matchMedia('(max-width: 960px)').matches) $('panel').scrollIntoView();
}

$('btn-hesapla').addEventListener('click', () => {
  try {
    const hazir = girdiHazirla(), { motor, girdi, varsayimlar } = hazir;
    const s = motor.hesapla(girdi);
    if (s.ttDokum?.kural === '2021' && Object.keys(s.ttDokum.dokum).length) varsayimlar.push('Nisan 2026 ve öncesinin tarama-takip kuralı yaklaşık biliniyor; katsayı binde birkaç sapabilir.');
    gviYaz(s.gvi);
    sonucGoster(s, hazir);
    kazancYaz(kurus(motor.hesapla({ ...girdi, ozelSigorta: 0 }).gelirVergisi - s.gelirVergisi));
  } catch (e) {
    sonucSil();
    $('hesap-hata').textContent = 'Hesaplanamadı: ' + e.message;
    $('hesap-hata').hidden = false;
    if (e.alan) goster(e.alan);
  }
  adimlariYaz();
});

adimlariYaz();
