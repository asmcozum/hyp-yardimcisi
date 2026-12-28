// ============================================================
// mevzuat.js — Hangi hedef hangi ayda geçerli?
// 01.05.2026'da yürürlüğe giren HYP kılavuzuyla altı kriter eklendi: koroner arter, inme, kronik böbrek,
// KOAH, astım ve otizm. SİNA bunların bir kısmını önceki aylarda da listeler;
// o aylarda ödemeye esas olmadıkları için okunmaz, saklanmaz ve gösterilmez.
// Kullananlar: background.js, sina-content.js. Maaş sayfası aynı sınırı
// motorun kendi kural setinden alır (bordro/parametreler.js → tt.secim).
// ============================================================
globalThis.hypMevzuat = (() => {
  const YENI_BASLANGIC = 2026 * 12 + 4; // Mayıs 2026 (ay 0-bazlı)
  const YENI_KRITER = /KORONER|^[İI]NME|B[ÖO]BREK|KBH|KOAH|ASTIM|OT[İI]ZM/;

  const yeniMi = (ay, yil) => yil * 12 + ay >= YENI_BASLANGIC;
  return {
    otizmVar: yeniMi,
    // { HEDEF ADI: ... } içinden o ay geçerli olmayanları çıkarır
    ayikla: (hedefler, ay, yil) => (yeniMi(ay, yil) ? hedefler
      : Object.fromEntries(Object.entries(hedefler).filter(([ad]) => !YENI_KRITER.test(ad.trim().toUpperCase())))),
  };
})();
