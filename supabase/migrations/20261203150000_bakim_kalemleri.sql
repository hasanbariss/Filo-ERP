-- bakim_kalemleri
-- Bakım / parça kayıtlarında kalem dökümü (tür, açıklama, adet, birim fiyat, KDV).
-- Yalnızca boş bırakılabilen yeni bir sütun ekler; mevcut veriye dokunmaz.
-- Sütun yokken uygulama kaydı yine yapar, döküm açıklamaya yazılır.
alter table public.arac_bakimlari
    add column if not exists kalemler jsonb;

notify pgrst, 'reload schema';
