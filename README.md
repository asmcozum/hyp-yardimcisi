# HYP Yardımcısı — ASM Çözüm

HYP ve SINA için aile hekimliği yardımcı tarayıcı eklentisi (Chrome, Edge, Opera, Firefox).

## Neler yapar?

- **SINA paneli:** Seçilen ayın pozitif performans ve otizm tarama hedeflerini, birimin o ayki nüfusunu okur.
  İsterseniz her gün belirlediğiniz saatte de çeker.
- **HYP hedef paneli:** Hedef, yapılan, kalan ve devreden sayılarını HYP ekranında gösterir.
- **Davet paneli:** Muayeneye davet listesinde sayfanın kendi tuşlarını tek bir yerde,
  ergonomik bir düzende toplar. Her tuşa siz basarsınız.
- **Hızlı panel:** Açık olan tarama/izlem sayfasının adını gösterir.

## Neler yapmaz?

- HYP üzerinde bot, otomatik tıklama, form doldurma veya önceden belirlenmiş işlem
  **yapmaz.**
- Veri güvenliğini tehlikeye atacak veya hukuki sorumluluk doğuracak bir işlem
  barındırmayı amaçlamaz.
- Sayısal veriler dahil hiçbir veriyi üçüncü taraf kişi ve kurumlarla **paylaşmaz.**

## Verileriniz

- Eklenti **yalnızca sayısal verileri** saklar; bunlar kendi tarayıcınızda
  (`chrome.storage.local`) **şifrelenmeden** tutulur.
- Hasta bilgisi kaydedilmez. Davet paneli hasta adını yalnızca ekranda gösterir.
- Kayıtlı verileri Ayarlar sayfasından silebilirsiniz.

## Kurulum

1. Son sürümü [Releases](../../releases/latest) sayfasından
   indirip bir klasöre çıkarın (ya da depoyu indirin ve `extensions/hyp-yardimcisi` klasörünü kullanın).
2. Tarayıcının eklenti sayfasını açın, **Geliştirici modu**nu etkinleştirin:
   Chrome `chrome://extensions`, Edge `edge://extensions`, Opera `opera://extensions`.
3. **Paketlenmemiş öğe yükle** ile klasörü seçin.

Firefox (140 ve üzeri) imzasız eklentiyi yalnız geçici yükler, tarayıcı kapanınca silinir:
`about:debugging#/runtime/this-firefox` sayfasında **Geçici Eklenti Yükle** ile `manifest.json` dosyasını seçin.

Derleme adımı yoktur; dosyalar olduğu gibi çalışır.

## Klasör yapısı

| Dosya | Görevi |
|---|---|
| `extensions/hyp-yardimcisi/manifest.json` | Eklenti tanımı |
| `extensions/hyp-yardimcisi/src/background.js` | Mesajlar, sayısal verileri saklama ve hedef hesabı |
| `extensions/hyp-yardimcisi/src/sina-*.js` | SINA paneli ve veri okuma |
| `extensions/hyp-yardimcisi/src/hyp-*.js` | HYP hedef, davet ve hızlı panelleri |
| `extensions/hyp-yardimcisi/src/popup.*`, `settings.*` | Açılır pencere ve ayarlar |

## Sorumluluk

Resmî bir Sağlık Bakanlığı ürünü değildir. Bakanlık denetimlerinde oluşabilecek hukuki
sonuçlar dahil **tüm risk kullanan hekime aittir.**

## Lisans

[GNU General Public License v3.0](LICENSE). Kodu kullanabilir, değiştirebilir ve dağıtabilirsiniz;
dağıttığınız sürümün kaynak kodunu da aynı lisansla açmanız gerekir. Yazılım hiçbir garanti
olmadan sunulur.
