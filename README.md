# Kompabar

GitHub deposu: `https://github.com/mtahiryilmazz/Kompabar` (`https://github.com/mtahiryilmazz/Kompabar.git`)

## Kurulum ve Başka Cihazlarda Güncelleme
1. ZIP dosyasını bir klasöre çıkartın (`kompabar` klasörü).
2. Chrome adres çubuğuna `chrome://extensions` yazın, **Geliştirici modu**nu açın ve **Paketlenmemiş öğe yükle** ile `kompabar` klasörünü seçin.
3. Yeni sürüm çıktığında **Ayarlar > GitHub Güncelleme** bölümünden **Kontrol Et** ve **Paketi İndir** ile güncel ZIP'i alıp aynı klasöre çıkartarak `chrome://extensions` ekranından **Yenile** butonuna basın.

## GitHub'a Push ve Otomatik Release
```bash
git init
git checkout -b main
git add .
git commit -m "Release Kompabar v0.8.7"
git remote add origin https://github.com/mtahiryilmazz/Kompabar.git
git push -u origin main
```
