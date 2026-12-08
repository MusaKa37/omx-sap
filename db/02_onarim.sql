-- ============================================================================
-- OMX ERP · ŞEMA ONARIMI (mevcut kurulumları güncelle)
--
-- `create table if not exists` yeni sütun eklemez; bu bölüm daha önce kurulmuş
-- veritabanlarını güncel şemaya taşır. Yeni kurulumda hiçbir şey yapmaz.
-- Her çalıştırmada güvenle tekrarlanabilir.
-- ============================================================================

-- ── Sonradan eklenen sütunlar ───────────────────────────────────────────────
alter table project_documents add column if not exists dosya_adi  text;
alter table project_documents add column if not exists dosya_tipi text;

-- Malzeme kartlarinda tekrar kayit korumasi; mevcut verileri degistirmez.
create unique index if not exists materials_malzeme_kodu_normalized_uidx
  on public.materials (upper(btrim(malzeme_kodu)));
create unique index if not exists materials_uretici_parca_no_normalized_uidx
  on public.materials (upper(btrim(uretici_parca_no)))
  where nullif(btrim(uretici_parca_no), '') is not null;

-- ── Kalite formu kopyalarını temizle, ardından benzersizlik kısıtını ekle ───
-- (Betiğin eski sürümü tekrar çalıştırıldığında form kopyalıyordu.)
delete from quality_checklists q
 where exists (select 1 from quality_checklists q2
                where q2.ad = q.ad and q2.tip is not distinct from q.tip and q2.id < q.id);

do $$ begin
  alter table quality_checklists add constraint quality_checklists_ad_tip_key unique (ad, tip);
exception when duplicate_table or duplicate_object then null; end $$;


-- ── PUANTAJ MODÜLÜ KALDIRILDI (veri dahil) ──────────────────────────────────
-- Eski kurulumlarda puantaj tablosu, tetikleyicisi, onay fonksiyonu, yetki
-- satırları ve puantajdan doğan proje işçilik maliyetleri temizlenir.
-- Yeni kurulumda bu nesneler hiç oluşmadığı için hiçbir şey yapmaz.
do $$ begin
  if to_regclass('public.timesheets') is not null then
    execute 'drop trigger if exists trg_timesheet_cost on timesheets';
  end if;
end $$;
drop function if exists apply_timesheet_cost() cascade;
drop function if exists puantaj_onayla(bigint, text) cascade;
delete from project_costs where kaynak_tablo = 'timesheets';
drop table if exists timesheets cascade;
delete from role_permissions where modul = 'puantaj';
alter table app_users drop column if exists saatlik_maliyet;
alter table app_users drop column if exists maliyet_cur;
update roles set aciklama = 'Proje, BOM, doküman'            where kod = 'muhendis' and aciklama like '%puantaj%';
update roles set aciklama = 'İş emri, servis raporu'         where kod = 'saha'     and aciklama like '%puantaj%';
update roles set aciklama = 'Müşteri takip, teklif, sipariş' where kod = 'satis'    and aciklama = 'Teklif, müşteri, sipariş';


-- NOT: Bu bölüm ŞEMA ile GÜVENLİK/TOHUM arasında çalışır. Tohum verisi burada
-- eklenen kısıtlara güvendiği için sıra önemlidir; başa veya sona alınmamalıdır.
