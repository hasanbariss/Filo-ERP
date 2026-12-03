-- cari_fatura_kalemleri
-- Cari faturalarına kalem kalem döküm (ürün/hizmet, adet, birim fiyat, KDV oranı).
-- Yalnızca boş bırakılabilen yeni bir sütun ekler; mevcut veriler değişmez.
-- Fatura toplamı eskisi gibi toplam_tutar sütununda tutulur
-- (alış faturası artı, satış faturası eksi tutar).
alter table public.cari_faturalar
    add column if not exists kalemler jsonb;

notify pgrst, 'reload schema';
