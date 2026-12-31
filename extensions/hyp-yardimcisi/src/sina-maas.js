// ============================================================
// sina-maas.js — Hedef ve otizm dışındaki SINA okumaları
// Nüfus, muayene, memnuniyet, aşı ve izlem ekranları görünmez çerçevelerde,
// filtreli adresle açılır; tıklama yapılmaz. Satır birim adına göre seçilir,
// yıl/ay istenen ayla uyuşmuyorsa veri kullanılmaz.
// Tablo, SINA'nın kendi yanıtından okunur (sina-interceptor.js): hücrelerin çizilmesi beklenmez,
// satırların tamamı gelmeden sonuç kabul edilmez. Yanıt tanınmazsa ekrandaki tablo okunur.
// sina-content.js hedeflerden sonra çağırır: her çekimde yalnız nüfus, maaş sayfası istediyse hepsi okunur.
// Birimin toplam nüfusu saklanır (TT sınırı için); öbürleri yalnız isteyen eklenti sayfasına döner.
// ============================================================
(() => {
  const KOK = 'https://sina.saglik.gov.tr/showcases/';
  const NUFUS_EKRAN   = KOK + 'SC-B117FI5B13U89H8/SCI-9F3955BA652VNGD';
  const MUAYENE_EKRAN = KOK + 'SC-2DF3A82DF98O48J/SCI-I6CADQFQ66C142A';
  const MEMNUNIYET_EKRAN = KOK + 'SC-2DF3A82DF98O48J/SCI-VCQ97DDE181J1HA';
  const IZLEM_EKRAN = KOK + 'SC-B117FI5B13U89H8/SCI-3D4FD7N9E3E87D7';
  const ASI_EKRAN   = KOK + 'SC-B117FI5B13U89H8/SCI-ASNSCFRAW84QYKF';
  // Memnuniyet ekranının süzgecindeki yazım. Hedef ekranı "AGUSTOS", "SUBAT" yazar; burada öyle yazılırsa kayıt bulunmaz.
  const AYLAR = ['OCAK','ŞUBAT','MART','NİSAN','MAYIS','HAZİRAN','TEMMUZ','AĞUSTOS','EYLÜL','EKİM','KASIM','ARALIK'];
  const NUFUS_SUTUN = ['gebe','lohusa','gun0_28','gun29_365','ay13_59','hukumlu','yas65','diger'];

  const sade = (s) => String(s ?? '').trim().toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C')
    .replace(/\s+/g, ' ');
  const sayi = (s) => {
    if (typeof s === 'number') return s;
    const t = String(s ?? '').trim().replace(/\./g, '').replace(',', '.');
    return t && !isNaN(t) ? Number(t) : null;
  };
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  // Ekrandaki tablo, sunucudan gelenle aynı biçimde: { basliklar, satirlar }
  const ekranTablosu = (doc) => ({
    basliklar: [...doc.querySelectorAll('table th')].map((th) => th.innerText.trim().replace(/\s+/g, ' ')),
    satirlar: [...doc.querySelectorAll('table tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.trim())).filter((c) => c.length > 5),
  });

  const cozulmus = (adres) => { try { return decodeURIComponent(adres); } catch { return adres; } };

  const VERI_YOK = {}; // ekran açıldı ama o ay (ya da o ayda bu birim) için kayıt yok
  let cerceveNo = 0;

  // Çerçevede sayfayı açar, tablosunu `coz` ile okur. Okunamazsa null, kayıt yoksa VERI_YOK döner.
  // `suzgec`: sorguda bulunması gereken değerler. Biri düşerse SINA başka ayı ya da bütün birimleri gösterir; o veri kullanılmaz.
  async function cerceveOku(url, suzgec, coz, { en = 1600, boy = 900, sure = 45000 } = {}) {
    const f = document.createElement('iframe'), takildi = asmTakilmaIzle(f);
    f.name = `asm-${++cerceveNo}`; // yalnız bu adla açılan çerçevede yanıtlar okunur
    // Gizlenirse SINA bileşeni yüklemeyebilir; saydam ve arkada durur.
    // Tablo hücreleri yalnız ekranda kalan kısım için yüklenir: çerçeve pencereye sığacak kadar küçültülür.
    const olcek = Math.min(1, innerWidth / en, innerHeight / boy);
    f.style.cssText = `position:fixed;left:0;top:0;width:${en}px;height:${boy}px;transform:scale(${olcek});transform-origin:0 0;opacity:0;pointer-events:none;z-index:-1`;
    f.tabIndex = -1;
    f.src = url;
    document.body.appendChild(f);
    try {
      const son = Date.now() + sure;
      let onceki = null, bos = 0, ekranZamani = Date.now() + 1500;
      while (Date.now() < son && !takildi()) { // null dönünce ekran bir kez daha açılır
        await bekle(150);
        const t = asmSinaTablo.get(f.name);
        if (t && suzgec.every((x) => t.suzgec.includes(x)) && t.satirlar.length >= t.toplam) {
          if (!t.toplam) return VERI_YOK;
          const s = coz(t);
          if (s) return s;
        }
        // Yedek: ekrandaki tablo. Hücreler parça parça dolduğu için art arda iki aynı okuma aranır.
        if (Date.now() < ekranZamani) continue;
        ekranZamani = Date.now() + 1500;
        const doc = f.contentDocument, adres = doc ? cozulmus(cozulmus(doc.location.href)) : '';
        const ekran = doc && ekranTablosu(doc);
        const s = ekran?.satirlar.length && suzgec.every((x) => adres.includes(x)) ? coz(ekran) : null;
        // Boşluk, tablo geç yüklenmiş olabileceği için art arda 5 kez görülünce kabul edilir
        const yok = s === VERI_YOK || (!s && ekran && !ekran.satirlar.length && /uygun veri yok/i.test(doc.body?.innerText ?? ''));
        bos = yok ? bos + 1 : 0;
        if (bos >= 5) return VERI_YOK;
        const metin = s && !yok ? JSON.stringify(s) : null;
        if (metin && metin === onceki) return s;
        onceki = metin;
      }
      return null;
    } catch (e) {
      console.warn('[SINA] Maaş okuması başarısız', e);
      return null;
    } finally {
      asmSinaTablo.delete(f.name);
      f.remove();
    }
  }

  // Birim süzgeci olmayan tabloda birimin satırı. O ayın satırları gelmiş ama birim yoksa VERI_YOK.
  function birimSatiri(t, buAy, buBirim) {
    const ayinki = t.satirlar.filter(buAy);
    return ayinki.find(buBirim) ?? (ayinki.length ? VERI_YOK : null);
  }

  const adreste = (x) => encodeURIComponent(encodeURIComponent(x));
  // Sunucunun null gönderdiği sayı kayıt olmadığını gösterir: 0. Ekrandaki boş hücre ise henüz yüklenmemiştir: null.
  const adet = (x) => (x === null ? 0 : sayi(x));

  function nufusOku(ay, yil, birimAd) {
    const donem = asmOrtak.ayAnahtari(ay, yil);
    const url = `${NUFUS_EKRAN}?filters=312187=${adreste(birimAd)}%26312207=${donem}`;
    return cerceveOku(url, [birimAd, donem], (t) => {
      if (t.satirlar.length !== 1) return null;
      const degerler = t.satirlar[0].slice(-NUFUS_SUTUN.length).map(adet);
      if (degerler.includes(null) || !degerler.some(Boolean)) return null;
      return Object.fromEntries(NUFUS_SUTUN.map((k, i) => [k, degerler[i]]));
    });
  }

  /** SINA'nın "n ay önce" süzgeci: ayın başı ve sonu. */
  function aySuzgeci(ay, yil) {
    const simdi = new Date();
    const move = (yil * 12 + ay) - (simdi.getFullYear() * 12 + simdi.getMonth());
    return ['snap_beginning', 'snap_ending'].map((behavior) => JSON.stringify({ anchor: 'now', unit: 'month', move, behavior }));
  }
  const suzgecAdresi = (widget, degerler) => degerler.map((d) => `${widget}=${adreste(d)}`).join('%26');

  function muayeneOku(ay, yil, birimAd) {
    const aylar = aySuzgeci(ay, yil);
    return cerceveOku(`${MUAYENE_EKRAN}?filters=${suzgecAdresi('dbmfl-e9268smzb38n201', aylar)}`, aylar, (t) => {
      // Sütunlar: Yıl, Ay, İl, Kod, Birim Adı, Unvan, …, son 8 sütun sayılar
      const c = birimSatiri(t, (r) => Number(r[0]) === yil && Number(r[1]) === ay + 1,
        (r) => sade(r[4]) === sade(birimAd) && sade(r[5]) === sade('Aile Hekimi'));
      if (!c || c === VERI_YOK) return c;
      const [gunlukHedef, , muayeneSayisi, muayeneGunu] = c.slice(-8).map(sayi);
      if (muayeneSayisi === null || muayeneGunu === null) return null;
      return { gunlukHedef, muayeneSayisi, muayeneGunu };
    });
  }

  // İstenen ay ile geçen ay tek ekranda okunur; geçen ay, o ayın bordrosuyla karşılaştırılır
  function memnuniyetOku(ay, yil, birimAd) {
    const gecenAy = (ay + 11) % 12, gecenYil = ay ? yil : yil - 1;
    const yillar = [...new Set([yil, gecenYil])].map(String), aylar = [AYLAR[ay], AYLAR[gecenAy]];
    const url = `${MEMNUNIYET_EKRAN}?filters=${suzgecAdresi('300699', yillar)}%26${suzgecAdresi('300707', aylar)}`;
    return cerceveOku(url, [...yillar, ...aylar], (t) => {
      const basliklar = t.basliklar.map(sade);
      const oranNo = basliklar.indexOf('MEMNUNIYET ORANI'), ilNo = basliklar.indexOf('MEMNUNIYET IL ORTALAMASI');
      if (oranNo < 0 || ilNo < 0) return null;
      const oku = (a, y) => {
        const c = birimSatiri(t, (r) => Number(r[0]) === y && sade(r[1]) === sade(AYLAR[a]), (r) => sade(r[4]) === sade(birimAd));
        if (!c || c === VERI_YOK) return VERI_YOK;
        const [oran, il] = [sayi(c[oranNo]), sayi(c[ilNo])].map((x) => x === null ? null : Math.round(x * 100) / 100);
        return oran === null || il === null ? null : { oran, il };
      };
      const bu = oku(ay, yil), gecen = oku(gecenAy, gecenYil);
      return !bu || bu === VERI_YOK ? bu : { ...bu, gecenAy: gecen === VERI_YOK ? null : gecen };
    });
  }

  // Aşı ve izlem ekranları birim süzgeciyle açılır: en üstteki satır yalnız o birimin toplamıdır.
  // Dönen: { 'Gebe İzlem': { gereken, yapilan }, … }
  function basariOku(ekran, ay, yil, birimAd) {
    const aylar = aySuzgeci(ay, yil);
    const url = `${ekran}?filters=303039=${adreste(birimAd)}%26${suzgecAdresi('303067', aylar)}`;
    return cerceveOku(url, [birimAd, ...aylar], (t) => {
      const satir = t.satirlar[0] ?? [];
      const basliklar = satir.length === t.basliklar.length ? t.basliklar
        : t.basliklar.filter((b) => /(Gereken|Yapılan|Oranı|Sayısı)( \d+)?$/.test(b)); // sondaki rakam: sıralama işareti
      const c = satir.slice(-basliklar.length);
      if (!c.length || c.length < basliklar.length || c.every((x) => x === null)) return null;
      const s = {};
      for (let i = 0; i < basliklar.length; i++) {
        const [, ad, tur] = basliklar[i].match(/^(.+) (Gereken|Yapılan)/) ?? [];
        if (!ad) continue;
        const deger = adet(c[i]);
        if (deger === null) return null; // hücre henüz yüklenmedi
        (s[ad] ??= {})[tur === 'Gereken' ? 'gereken' : 'yapilan'] = deger;
      }
      return Object.keys(s).length ? s : null;
    }, { en: 7000, boy: 3000 });
  }

  const topla = (liste) => ({ gereken: liste.reduce((t, x) => t + x.gereken, 0), yapilan: liste.reduce((t, x) => t + x.yapilan, 0) });

  async function izlemOku(ay, yil, birimAd, tekrar = true) {
    const s = await basariOku(IZLEM_EKRAN, ay, yil, birimAd);
    if (!s || s === VERI_YOK) return s;
    const [gebe, lohusa, bebek, cocuk] = ['Gebe İzlem', 'Lohusa İzlem', 'Bebek İzlem', 'Çocuk İzlem'].map((k) => s[k] ?? null);
    const v = { gebe, lohusa, bebekCocuk: bebek && cocuk ? topla([bebek, cocuk]) : null }; // yönetmelikte bebek-çocuk tek kalem
    const okunan = Object.values(v).some(Boolean) ? v : null; // eksik izlem null kalır, okunanlar kullanılır
    return tekrar && Object.values(v).includes(null) ? await izlemOku(ay, yil, birimAd, false) ?? okunan : okunan;
  }

  async function asiOku(ay, yil, birimAd) {
    const s = await basariOku(ASI_EKRAN, ay, yil, birimAd);
    if (!s || s === VERI_YOK) return s;
    // Ekran, bordroda sayılmayan aşıları da gösterir. Bordrolardaki aşı tablosuyla karşılaştırılarak bulundu:
    // Hepatit B Nisan 2025'ten beri yok, Td ve DaBT-İPA Ekim 2025'te eklendi.
    if (yil * 12 + ay >= 2025 * 12 + 3) delete s.HEB;
    if (yil * 12 + ay < 2025 * 12 + 9) { delete s.TD; delete s['DAPT-IPA']; }
    return topla(Object.values(s));
  }

  const n = (x) => x.toLocaleString('tr-TR');
  const oranYaz = (o) => o && (o.gereken ? `%${n(Math.floor(o.yapilan / o.gereken * 1000) / 10)} (${n(o.yapilan)}/${n(o.gereken)})` : 'hedef yok');
  const OKUMALAR = { nufus: nufusOku, muayene: muayeneOku, memnuniyet: memnuniyetOku, asi: asiOku, izlem: izlemOku };
  /** Panelde sırayla dolan satırlar. `okuma`: verinin geldiği ekran, `yaz`: okunan değerin özeti (o kalem eksikse boş). */
  const kisi = (v) => Object.values(v).reduce((t, x) => t + x, 0);
  const SATIRLAR = [
    { okuma: 'nufus', ikon: '👥', ad: 'Nüfus', yaz: (v) => `${n(kisi(v))} kişi` },
    { okuma: 'muayene', ikon: '🩺', ad: 'Muayene', yaz: (v) => `${n(v.muayeneSayisi)} / ${n(v.muayeneGunu)} gün` },
    { okuma: 'memnuniyet', ikon: '😊', ad: 'Memnuniyet', yaz: (v) => `%${n(v.oran)} (il %${n(v.il)})` },
    { okuma: 'asi', ikon: '💉', ad: 'Aşı', yaz: oranYaz },
    { okuma: 'izlem', ikon: '🤰', ad: 'Gebe izlem', yaz: (v) => oranYaz(v.gebe) },
    { okuma: 'izlem', ikon: '🤱', ad: 'Lohusa izlem', yaz: (v) => oranYaz(v.lohusa) },
    { okuma: 'izlem', ikon: '👶', ad: 'Bebek-çocuk izlem', yaz: (v) => oranYaz(v.bebekCocuk) },
  ];

  /** İstenen ekranları birlikte okur (`okumalar` verilmezse hepsi); okunamayan bir kez daha denenir. `okundu(okuma, değer | null, kayitYok)` her ekran
   *  bitince çağrılır. SINA'da kaydı olmayanlar sonuçta `kayitYok` listesindedir. */
  async function oku(ay, yil, birimAd, okundu, okumalar = Object.keys(OKUMALAR)) {
    const sonuc = { kayitYok: [] };
    await Promise.all(okumalar.map(async (k) => {
      const is = OKUMALAR[k];
      const v = await is(ay, yil, birimAd) ?? await is(ay, yil, birimAd);
      sonuc[k] = v === VERI_YOK ? null : v;
      if (v === VERI_YOK) sonuc.kayitYok.push(k);
      okundu(k, sonuc[k], v === VERI_YOK);
    }));
    return sonuc;
  }

  globalThis.asmSinaMaas = { SATIRLAR, oku, kisi };
})();
