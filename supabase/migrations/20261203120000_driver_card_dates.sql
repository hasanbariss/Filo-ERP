-- Şoför kartı: sigorta başlangıç tarihi ve işten ayrılış tarihi.
-- Yalnızca boş (NULL) sütun ekler; mevcut veri silinmez veya değişmez.
alter table public.soforler add column if not exists sigorta_baslangic_tarihi date;
alter table public.soforler add column if not exists ayrilis_tarihi date;

comment on column public.soforler.sigorta_baslangic_tarihi is 'Şoförün sigortasının başladığı gün';
comment on column public.soforler.ayrilis_tarihi is 'İşten ayrılış tarihi; doluysa şoför "Ayrıldı" sayılır, geçmiş kayıtları korunur';

-- PostgREST şema önbelleğini yenile (yeni sütunlar hemen kullanılabilsin)
notify pgrst, 'reload schema';
