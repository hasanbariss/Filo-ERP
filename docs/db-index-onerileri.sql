-- Baris.Flow — Veritabanı index ÖNERİLERİ (UYGULANMADI)
--
-- Bu dosya migration değildir; otomatik çalışmaz. Kodda en sık kullanılan
-- filtre/sıralama kolonlarına göre hazırlandı. Veri silmez, tablo yapısını
-- değiştirmez; sadece okuma hızını artırır.
--
-- Uygulamadan önce:
--   1. Supabase > Database > Indexes ekranında aynı kolonda index zaten var mı bakın
--      (birincil anahtar "id" kolonları zaten indexlidir).
--   2. Supabase > Advisors > Performance Advisor önerileriyle karşılaştırın.
--   3. Uygun görülenleri SQL Editor'de tek tek çalıştırın.
-- Hepsi IF NOT EXISTS ile yazıldı; tekrar çalıştırmak zarar vermez.

-- Tarih aralığıyla çekilen hareket tabloları
create index if not exists idx_yakit_takip_tarih             on public.yakit_takip (tarih);
create index if not exists idx_yakit_takip_arac_tarih        on public.yakit_takip (arac_id, tarih);
create index if not exists idx_musteri_servis_puantaj_tarih  on public.musteri_servis_puantaj (tarih);
create index if not exists idx_musteri_servis_puantaj_musteri_tarih on public.musteri_servis_puantaj (musteri_id, tarih);
create index if not exists idx_sofor_finans_tarih            on public.sofor_finans (tarih);
create index if not exists idx_sofor_maas_bordro_donem       on public.sofor_maas_bordro (donem);
create index if not exists idx_taseron_hakedis_sefer_tarihi  on public.taseron_hakedis (sefer_tarihi);
create index if not exists idx_arac_bakimlari_islem_tarihi   on public.arac_bakimlari (islem_tarihi);
create index if not exists idx_sofor_puantaj_tarih           on public.sofor_puantaj (tarih);

-- Yabancı anahtar kolonları (PostgreSQL bunları kendiliğinden indexlemez)
create index if not exists idx_arac_bakimlari_arac_id        on public.arac_bakimlari (arac_id);
create index if not exists idx_arac_policeler_arac_id        on public.arac_policeler (arac_id);
create index if not exists idx_arac_policeler_cari_id        on public.arac_policeler (cari_id);
create index if not exists idx_arac_policeler_bitis_tarihi   on public.arac_policeler (bitis_tarihi);
create index if not exists idx_musteri_arac_tanimlari_musteri_id on public.musteri_arac_tanimlari (musteri_id);
create index if not exists idx_musteri_arac_tanimlari_arac_id    on public.musteri_arac_tanimlari (arac_id);
create index if not exists idx_cari_faturalar_cari_id       on public.cari_faturalar (cari_id);
create index if not exists idx_cari_odemeler_cari_id        on public.cari_odemeler (cari_id);
create index if not exists idx_araclar_sofor_id             on public.araclar (sofor_id);
