-- ============================================================================
-- OMX ERP · TEK SEFERLİK KURULUM
--
-- Supabase → SQL Editor → New query → bu dosyanın TAMAMINI yapıştır → Run.
-- Hem sıfırdan kurar hem mevcut kurulumu günceller; tekrar çalıştırılabilir.
--
-- Bölümler ve SIRALARI önemlidir:
--   1 ŞEMA     tabloları, trigger'ları, görünümleri oluşturur
--   2 ONARIM   eski kurulumlara eksik sütun/kısıtları ekler  ← tohumdan ÖNCE
--   3 GÜVENLİK RLS politikaları ve rol yetki matrisi
--   4 TOHUM    roller, kategoriler, depolar, kalite formları
--   5 DEPO     omx-files kovası ve dosya erişim politikaları
--   6 SADE     yapılacaklar, teknik bilgiler, 6 aylık mali tablo (07_argis.sql)
--   7 BAĞLANTI teknik bilgi ↔ müşteri bağlantıları (08_bilgi_baglanti.sql)
--   8 KASA     kasa defteri; giderler muhasebeye otomatik işlenir (09_kasa.sql)
-- ============================================================================


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 1/5 · ŞEMA
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- OMX ERP  ·  Supabase / PostgreSQL Şeması
-- Proje bazlı ERP: Mühendislik & Revizyon · Taahhüt & Saha Montaj ·
--                  Bakım & Servis · PLC / HMI Otomasyon
-- Dosya 1/3 : Şema (tablolar, enum'lar, indeksler, trigger'lar)
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "pg_trgm";

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. ENUM TİPLERİ
-- ─────────────────────────────────────────────────────────────────────────────
do $$ begin
  create type para_birimi   as enum ('TRY','USD','EUR','GBP');
  create type firma_tipi    as enum ('musteri','tedarikci','taseron','her_ikisi');
  create type proje_tipi    as enum ('muhendislik','revizyon','taahhut_montaj','bakim_servis','plc_hmi','diger');
  create type proje_durum   as enum ('teklif','onay_bekliyor','devam','beklemede','tamamlandi','iptal','garanti');
  create type malzeme_tipi  as enum ('hammadde','yari_mamul','ticari_mal','sarf','hizmet','ekipman');
  create type depo_tipi     as enum ('merkez','saha','arac','karantina');
  create type hareket_tipi  as enum ('giris','cikis','transfer','sayim','sarf','iade','fire');
  create type talep_durum   as enum ('taslak','onay_bekliyor','onaylandi','reddedildi','siparise_donustu','kapandi');
  create type siparis_durum as enum ('taslak','gonderildi','onaylandi','kismi_teslim','teslim_alindi','iptal');
  create type bom_durum     as enum ('taslak','onayli','pasif');
  create type teklif_durum  as enum ('hazirlaniyor','gonderildi','revize','kazanildi','kaybedildi','iptal');
  create type islem_tipi    as enum ('fatura','odeme','tahsilat','masraf','avans');
  create type islem_yonu    as enum ('alis','satis');
  create type maliyet_kaynak as enum ('malzeme','iscilik','taseron','seyahat','ekipman','nakliye','genel_gider','diger');
  create type faaliyet_tipi as enum ('tasarim','plc_yazilim','hmi_scada','elektrik_proje','panel_imalat','saha_montaj','devreye_alma','servis','egitim','dokumantasyon','seyahat','ofis');
  create type is_emri_tipi  as enum ('ariza','periyodik_bakim','revizyon','devreye_alma','garanti','kesif');
  create type is_emri_durum as enum ('acik','planlandi','devam','tamamlandi','iptal','musteri_bekliyor');
  create type onay_durum    as enum ('bekliyor','onaylandi','reddedildi');
exception when duplicate_object then null; end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. KULLANICI · ROL · YETKİ
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists roles (
  id           serial primary key,
  kod          text unique not null,          -- admin, yonetici, muhendis, satinalma, depo, saha, muhasebe, satis
  ad           text not null,
  aciklama     text,
  created_at   timestamptz default now()
);

create table if not exists app_users (
  id           uuid primary key,              -- auth.users.id ile aynı
  email        text unique not null,
  ad_soyad     text,
  role_id      int references roles(id),
  departman    text,
  telefon      text,
  aktif        boolean default true,
  created_at   timestamptz default now()
);

create table if not exists role_permissions (
  id           serial primary key,
  role_id      int references roles(id) on delete cascade,
  modul        text not null,                 -- proje, malzeme, bom, satinalma, depo, maliyet, muhasebe...
  goruntule    boolean default false,
  ekle         boolean default false,
  duzenle      boolean default false,
  sil          boolean default false,
  onayla       boolean default false,
  unique (role_id, modul)
);

-- Her kritik değişikliğin izi (kim, ne, ne zaman, eski → yeni)
create table if not exists audit_logs (
  id           bigserial primary key,
  tablo        text not null,
  kayit_id     text,
  islem        text not null,                 -- insert / update / delete / login / export
  user_email   text,
  user_id      uuid,
  eski_deger   jsonb,
  yeni_deger   jsonb,
  aciklama     text,
  created_at   timestamptz default now()
);
create index if not exists idx_audit_created on audit_logs (created_at desc);
create index if not exists idx_audit_tablo   on audit_logs (tablo, kayit_id);

-- Genel onay mekanizması (talep, sipariş, BOM revizyonu, hakediş...)
create table if not exists approvals (
  id           bigserial primary key,
  kayit_tipi   text not null,                 -- purchase_request, purchase_order, bom, progress_billing
  kayit_id     bigint not null,
  seviye       int default 1,
  onaylayan_id uuid references app_users(id),
  durum        onay_durum default 'bekliyor',
  not_metni    text,
  karar_tarihi timestamptz,
  created_at   timestamptz default now()
);
create index if not exists idx_approvals_kayit on approvals (kayit_tipi, kayit_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. FİRMA & DEPARTMAN (ana veri)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists departments (
  id           serial primary key,
  kod          text unique not null,
  ad           text not null,
  yonetici_id  uuid references app_users(id)
);

create table if not exists companies (
  id           bigserial primary key,
  kod          text unique,                   -- CAR-0001
  unvan        text not null,
  kisa_ad      text,
  tip          firma_tipi not null default 'musteri',
  vergi_dairesi text,
  vergi_no     text,
  adres        text,
  il           text,
  ulke         text default 'Türkiye',
  telefon      text,
  email        text,
  web          text,
  ilgili_kisi  text,
  varsayilan_cur para_birimi default 'TRY',
  vade_gun     int default 0,
  risk_limiti  numeric(14,2),
  notlar       text,
  aktif        boolean default true,
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);
create index if not exists idx_companies_unvan on companies using gin (unvan gin_trgm_ops);
create index if not exists idx_companies_tip   on companies (tip);

create table if not exists contacts (
  id           bigserial primary key,
  company_id   bigint references companies(id) on delete cascade,
  ad_soyad     text not null,
  gorev        text,
  telefon      text,
  email        text,
  notlar       text
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. MALZEME ANA VERİSİ
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists material_categories (
  id           serial primary key,
  kod          text unique not null,
  ad           text not null,
  ust_id       int references material_categories(id)
);

create table if not exists materials (
  id           bigserial primary key,
  malzeme_kodu text unique not null,
  malzeme_adi  text not null,
  aciklama     text,
  tip          malzeme_tipi default 'ticari_mal',
  category_id  int references material_categories(id),
  alt_kategori text,
  marka        text,
  uretici      text,
  uretici_parca_no text,
  birim        text default 'Adet',
  kdv          numeric(5,2) default 20,
  min_stok     numeric(14,3) default 0,
  max_stok     numeric(14,3) default 0,
  kritik_stok  numeric(14,3) default 0,
  seri_takipli boolean default false,
  lot_takipli  boolean default false,
  raf_kodu     text,
  -- Otomasyon tarafı: PLC/HMI/sürücü kartlarında işe yarayan teknik alanlar
  teknik_ozellikler jsonb default '{}'::jsonb,
  gorseller    jsonb default '[]'::jsonb,
  dokumanlar   jsonb default '[]'::jsonb,       -- datasheet, CE, kılavuz
  alternatifler jsonb default '[]'::jsonb,      -- [{material_id, not}]
  aktif        boolean default true,
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);
create index if not exists idx_materials_kod  on materials using gin (malzeme_kodu gin_trgm_ops);
create index if not exists idx_materials_ad   on materials using gin (malzeme_adi  gin_trgm_ops);
create index if not exists idx_materials_cat  on materials (category_id);

-- Harf/bosluk farkiyla ayni parcanin tekrar acilmasini da engelle.
create unique index if not exists materials_malzeme_kodu_normalized_uidx
  on public.materials (upper(btrim(malzeme_kodu)));
create unique index if not exists materials_uretici_parca_no_normalized_uidx
  on public.materials (upper(btrim(uretici_parca_no)))
  where nullif(btrim(uretici_parca_no), '') is not null;

-- Malzeme ⇄ Tedarikçi fiyat ilişkisi (n:n, çok fiyatlı)
create table if not exists material_suppliers (
  id           bigserial primary key,
  material_id  bigint references materials(id) on delete cascade,
  company_id   bigint references companies(id) on delete cascade,
  tedarikci_kodu text,
  fiyat        numeric(14,4),
  cur          para_birimi default 'EUR',
  temin_suresi_gun int,
  min_siparis  numeric(14,3),
  gecerlilik   date,
  tercih_sirasi int default 1,
  notlar       text,
  updated_at   timestamptz default now()
);
create index if not exists idx_matsup_mat on material_suppliers (material_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. PROJE  (sistemin merkezi)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists projects (
  id           bigserial primary key,
  proje_kodu   text unique not null,          -- OMX-2026-014
  proje_adi    text not null,
  musteri_id   bigint references companies(id),
  tip          proje_tipi not null default 'muhendislik',
  durum        proje_durum not null default 'teklif',
  sorumlu_id   uuid references app_users(id),
  department_id int references departments(id),
  -- Saha/tesis bilgisi (taahhüt ve servis işlerinde şart)
  saha_adi     text,
  saha_adres   text,
  -- Takvim
  baslangic    date,
  termin       date,
  bitis        date,
  -- Sözleşme & bütçe
  sozlesme_no  text,
  sozlesme_bedeli numeric(16,2) default 0,
  cur          para_birimi default 'TRY',
  sozlesme_kur numeric(14,6),                 -- sözleşme anındaki kur (kar/zarar sabitlenir)
  butce_malzeme  numeric(16,2) default 0,
  butce_iscilik  numeric(16,2) default 0,
  butce_taseron  numeric(16,2) default 0,
  butce_diger    numeric(16,2) default 0,
  -- İlerleme
  ilerleme_yuzde numeric(5,2) default 0,
  aciklama     text,
  etiketler    text[],
  created_by   uuid references app_users(id),
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);
create index if not exists idx_projects_musteri on projects (musteri_id);
create index if not exists idx_projects_durum   on projects (durum);
create index if not exists idx_projects_kod     on projects using gin (proje_kodu gin_trgm_ops);

-- İş kırılım yapısı (WBS): faz / görev
create table if not exists project_tasks (
  id           bigserial primary key,
  project_id   bigint references projects(id) on delete cascade,
  parent_id    bigint references project_tasks(id) on delete cascade,
  sira         int default 0,
  ad           text not null,
  faaliyet     faaliyet_tipi,
  sorumlu_id   uuid references app_users(id),
  plan_baslangic date,
  plan_bitis   date,
  plan_saat    numeric(10,2) default 0,
  gercek_saat  numeric(10,2) default 0,
  ilerleme_yuzde numeric(5,2) default 0,
  durum        text default 'planlandi',
  notlar       text,
  created_at   timestamptz default now()
);
create index if not exists idx_ptasks_proj on project_tasks (project_id);

-- Proje dokümanları — revizyon takipli.
-- Otomasyon işinde kritik: hangi sahada hangi PLC/HMI/EPLAN versiyonu yüklü?
create table if not exists project_documents (
  id           bigserial primary key,
  project_id   bigint references projects(id) on delete cascade,
  tip          text not null,                 -- sozlesme, teknik_resim, eplan, plc_program, hmi_program, test_raporu, devreye_alma, fotograf
  ad           text not null,
  revizyon     text default 'Rev.0',
  versiyon     text,                          -- PLC/HMI yazılım sürümü: v2.3.1
  dosya_url    text,
  dosya_adi    text,                          -- kullanıcının yüklediği orijinal dosya adı
  dosya_tipi   text,                          -- MIME tipi (application/pdf, ...)
  dosya_boyut  bigint,
  sahada_yuklu boolean default false,         -- bu versiyon sahada aktif mi
  yukleme_tarihi date,
  yukleyen_id  uuid references app_users(id),
  notlar       text,
  created_at   timestamptz default now()
);
create index if not exists idx_pdocs_proj on project_documents (project_id, tip);

-- Proje günlüğü: tarihli bilgi notları.
-- Tek bir "açıklama" alanı ekip için yetersiz kalıyor; kim ne zaman ne yazdı
-- görünsün diye ayrı tablo.
create table if not exists project_notes (
  id           bigserial primary key,
  project_id   bigint references projects(id) on delete cascade,
  tarih        date not null default current_date,
  tip          text default 'not',            -- not / karar / risk / musteri / saha / degisiklik
  baslik       text,
  icerik       text not null,
  onemli       boolean default false,         -- panoda ve üstte öne çıkar
  yazan_id     uuid references app_users(id),
  created_at   timestamptz default now()
);
create index if not exists idx_pnotes_proj on project_notes (project_id, tarih desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. TEKLİF  (proje bazlı işte her şey teklifle başlar)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists quotes (
  id           bigserial primary key,
  teklif_no    text unique not null,
  musteri_id   bigint references companies(id),
  project_id   bigint references projects(id), -- kazanılınca bağlanır
  tarih        date default current_date,
  gecerlilik   date,
  durum        teklif_durum default 'hazirlaniyor',
  revizyon     int default 0,
  cur          para_birimi default 'EUR',
  kur          numeric(14,6),
  ara_toplam   numeric(16,2) default 0,
  iskonto      numeric(16,2) default 0,
  kdv_tutar    numeric(16,2) default 0,
  genel_toplam numeric(16,2) default 0,
  tahmini_maliyet numeric(16,2) default 0,     -- teklif aşamasında kâr marjı görünsün
  teslim_suresi text,
  odeme_sarti  text,
  notlar       text,
  hazirlayan_id uuid references app_users(id),
  kayip_nedeni text,
  created_at   timestamptz default now()
);

create table if not exists quote_lines (
  id           bigserial primary key,
  quote_id     bigint references quotes(id) on delete cascade,
  sira         int default 0,
  material_id  bigint references materials(id),
  aciklama     text not null,
  miktar       numeric(14,3) default 1,
  birim        text default 'Adet',
  birim_fiyat  numeric(14,4) default 0,
  birim_maliyet numeric(14,4) default 0,
  iskonto_yuzde numeric(5,2) default 0,
  kdv_yuzde    numeric(5,2) default 20,
  toplam       numeric(16,2) default 0
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. ÜRÜN AĞACI / BOM  (çok seviyeli, revizyonlu)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists boms (
  id           bigserial primary key,
  kod          text,                           -- BOM-PANO-001
  ad           text not null,
  material_id  bigint references materials(id), -- ürün bazlı BOM
  project_id   bigint references projects(id),  -- projeye özel BOM
  revizyon     text default 'Rev.A',
  durum        bom_durum default 'taslak',
  gecerli_baslangic date,
  gecerli_bitis     date,
  onaylayan_id uuid references app_users(id),
  onay_tarihi  timestamptz,
  aciklama     text,
  created_by   uuid references app_users(id),
  created_at   timestamptz default now()
);
create index if not exists idx_boms_proj on boms (project_id);
create index if not exists idx_boms_mat  on boms (material_id);

create table if not exists bom_lines (
  id           bigserial primary key,
  bom_id       bigint references boms(id) on delete cascade,
  parent_line_id bigint references bom_lines(id) on delete cascade,  -- çok seviyeli ağaç
  seviye       int default 1,
  sira         int default 0,
  material_id  bigint references materials(id),
  -- Malzeme kartı olmayan serbest kalem de girilebilsin
  serbest_aciklama text,
  miktar       numeric(14,4) default 1,
  birim        text default 'Adet',
  fire_yuzde   numeric(5,2) default 0,
  alternatif_material_id bigint references materials(id),
  -- Otomasyon: pano etiket / klemens / adres bilgisi
  etiket       text,
  notlar       text
);
create index if not exists idx_bomlines_bom on bom_lines (bom_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. SATIN ALMA
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists purchase_requests (
  id           bigserial primary key,
  talep_no     text unique not null,          -- TLP-2026-0087
  project_id   bigint references projects(id),
  bom_id       bigint references boms(id),    -- BOM'dan otomatik talep üretimi
  talep_eden_id uuid references app_users(id),
  tarih        date default current_date,
  ihtiyac_tarihi date,
  aciliyet     text default 'normal',         -- normal / acil / kritik
  durum        talep_durum default 'taslak',
  aciklama     text,
  created_at   timestamptz default now()
);
create index if not exists idx_preq_proj on purchase_requests (project_id, durum);

create table if not exists purchase_request_lines (
  id           bigserial primary key,
  request_id   bigint references purchase_requests(id) on delete cascade,
  material_id  bigint references materials(id),
  serbest_aciklama text,
  miktar       numeric(14,3) not null default 1,
  birim        text default 'Adet',
  stok_miktar  numeric(14,3) default 0,       -- talep anındaki stok (eksik hesabı)
  eksik_miktar numeric(14,3) default 0,
  ihtiyac_tarihi date,
  durum        talep_durum default 'taslak',
  notlar       text
);

create table if not exists purchase_orders (
  id           bigserial primary key,
  siparis_no   text unique not null,          -- SPR-2026-0142
  tedarikci_id bigint references companies(id),
  project_id   bigint references projects(id),
  request_id   bigint references purchase_requests(id),
  tarih        date default current_date,
  termin       date,
  durum        siparis_durum default 'taslak',
  cur          para_birimi default 'EUR',
  kur          numeric(14,6),                 -- sipariş anındaki TCMB satış kuru — sonradan değişmez
  ara_toplam   numeric(16,2) default 0,
  kdv_tutar    numeric(16,2) default 0,
  genel_toplam numeric(16,2) default 0,
  nakliye_bedeli numeric(14,2) default 0,
  gumruk_bedeli  numeric(14,2) default 0,
  odeme_sarti  text,
  teslim_yeri  text,
  notlar       text,
  created_by   uuid references app_users(id),
  created_at   timestamptz default now()
);
create index if not exists idx_po_ted  on purchase_orders (tedarikci_id);
create index if not exists idx_po_proj on purchase_orders (project_id, durum);

create table if not exists purchase_order_lines (
  id           bigserial primary key,
  order_id     bigint references purchase_orders(id) on delete cascade,
  sira         int default 0,
  material_id  bigint references materials(id),
  serbest_aciklama text,
  miktar       numeric(14,3) not null default 1,
  birim        text default 'Adet',
  birim_fiyat  numeric(14,4) default 0,
  kdv_yuzde    numeric(5,2) default 20,
  toplam       numeric(16,2) default 0,
  teslim_alinan numeric(14,3) default 0,
  termin       date,
  notlar       text
);
create index if not exists idx_poline_ord on purchase_order_lines (order_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. DEPO & STOK
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists warehouses (
  id           serial primary key,
  kod          text unique not null,
  ad           text not null,
  tip          depo_tipi default 'merkez',
  project_id   bigint references projects(id),  -- saha deposu bir projeye bağlı olabilir
  adres        text,
  sorumlu_id   uuid references app_users(id),
  aktif        boolean default true
);

-- Depo bazlı bakiye (material × warehouse benzersiz)
create table if not exists stock_balances (
  id           bigserial primary key,
  material_id  bigint not null references materials(id) on delete cascade,
  warehouse_id int    not null references warehouses(id) on delete cascade,
  raf          text,
  miktar       numeric(14,3) default 0,
  rezerve      numeric(14,3) default 0,        -- projeye ayrılmış ama çıkışı yapılmamış
  ortalama_maliyet numeric(14,4) default 0,
  maliyet_cur  para_birimi default 'TRY',
  son_hareket  timestamptz,
  unique (material_id, warehouse_id)
);
create index if not exists idx_stbal_mat on stock_balances (material_id);

create table if not exists stock_moves (
  id           bigserial primary key,
  material_id  bigint not null references materials(id),
  warehouse_id int    not null references warehouses(id),
  hedef_warehouse_id int references warehouses(id),  -- transferde
  project_id   bigint references projects(id),       -- çıkış hangi projeye
  tip          hareket_tipi not null,
  miktar       numeric(14,3) not null,
  yeni_bakiye  numeric(14,3),
  birim_maliyet numeric(14,4),
  cur          para_birimi default 'TRY',
  kur          numeric(14,6),
  lot_no       text,
  seri_no      text,
  belge_tipi   text,                            -- goods_receipt / service_order / manual
  belge_id     bigint,
  aciklama     text,
  user_email   text,
  user_id      uuid,
  created_at   timestamptz default now()
);
alter table stock_moves drop constraint if exists chk_transfer_hedef;
alter table stock_moves add constraint chk_transfer_hedef
  check (tip <> 'transfer' or hedef_warehouse_id is not null);

create index if not exists idx_stmove_mat  on stock_moves (material_id, created_at desc);
create index if not exists idx_stmove_proj on stock_moves (project_id);

-- Mal kabul (sipariş → depo girişi)
create table if not exists goods_receipts (
  id           bigserial primary key,
  kabul_no     text unique not null,
  order_id     bigint references purchase_orders(id),
  warehouse_id int references warehouses(id),
  tarih        date default current_date,
  irsaliye_no  text,
  fatura_no    text,
  teslim_alan_id uuid references app_users(id),
  kalite_kontrol boolean default false,
  notlar       text,
  created_at   timestamptz default now()
);

create table if not exists goods_receipt_lines (
  id           bigserial primary key,
  receipt_id   bigint references goods_receipts(id) on delete cascade,
  order_line_id bigint references purchase_order_lines(id),
  material_id  bigint references materials(id),
  miktar       numeric(14,3) not null,
  kabul_edilen numeric(14,3),
  red_edilen   numeric(14,3) default 0,
  lot_no       text,
  seri_no      text,
  raf          text,
  notlar       text
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. MÜŞTERİ TAKİP (potansiyel müşteri / aday) — Obsidian benzeri not yapısı
--    Her aday bir "not sayfası"dır: Markdown gövde, [[Ad]] ile diğer adaylara
--    bağlantı, #etiket. Sonuç olumlu olunca lead_cariye_aktar() ile Cari'ye
--    (companies) kart açılır; olumsuz aday silinmez, potansiyel olarak kalır.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists leads (
  id            bigserial primary key,
  ad            text not null,                 -- firma/kişi adı; [[Ad]] bağlantısının hedefi
  yetkili       text,
  telefon       text,
  email         text,
  il            text,
  sektor        text,
  kaynak        text,                          -- referans, fuar, web, soğuk arama…
  istekler      text,                          -- müşterinin talepleri
  icerik        text not null default '',      -- Markdown not gövdesi
  gorusuldu     boolean not null default false,
  son_gorusme   date,
  sonraki_adim  text,
  sonraki_tarih date,
  sonuc         text not null default 'potansiyel'
                check (sonuc in ('potansiyel','olumlu','olumsuz')),
  sonuc_notu    text,                          -- olumsuz nedeni vb.
  company_id    bigint references companies(id) on delete set null,
  sorumlu_id    uuid references app_users(id),
  created_by    uuid references app_users(id),
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);
-- [[Ad]] bağlantısı tek bir adaya çözülmeli: ad, büyük/küçük harf duyarsız benzersiz
create unique index if not exists ux_leads_ad on leads (lower(ad));
create index if not exists idx_leads_sonuc on leads (sonuc);

-- Görüşme / not günlüğü (her görüşme ayrı kayıt; zaman çizelgesi)
create table if not exists lead_notes (
  id          bigserial primary key,
  lead_id     bigint not null references leads(id) on delete cascade,
  tarih       date not null default current_date,
  tip         text not null default 'not'
              check (tip in ('telefon','toplanti','ziyaret','eposta','not')),
  icerik      text not null,
  yazan_id    uuid references app_users(id),
  created_at  timestamptz default now()
);
create index if not exists idx_lead_notes on lead_notes (lead_id, tarih desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 10. EKİPMAN PARKI (installed base) & SERVİS
--     Müşteri sahasındaki ekipman kartı: hangi PLC, hangi yazılım sürümü,
--     garanti ne zaman bitiyor, periyodik bakımı ne zaman.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists equipment (
  id           bigserial primary key,
  kod          text unique,
  ad           text not null,
  musteri_id   bigint references companies(id),
  project_id   bigint references projects(id), -- devreye alan proje
  saha_adi     text,
  konum        text,
  marka        text,
  model        text,
  seri_no      text,
  uretim_yili  int,
  -- Otomasyon kimliği
  plc_marka    text,
  plc_model    text,
  hmi_marka    text,
  hmi_model    text,
  yazilim_versiyon text,
  yazilim_tarih date,
  devreye_alma_tarihi date,
  garanti_bitis date,
  bakim_periyot_ay int,
  son_bakim    date,
  sonraki_bakim date,
  durum        text default 'aktif',
  teknik_ozellikler jsonb default '{}'::jsonb,
  notlar       text,
  created_at   timestamptz default now()
);
create index if not exists idx_equip_musteri on equipment (musteri_id);
create index if not exists idx_equip_bakim   on equipment (sonraki_bakim);

create table if not exists service_orders (
  id           bigserial primary key,
  is_emri_no   text unique not null,          -- SRV-2026-0231
  tip          is_emri_tipi default 'ariza',
  durum        is_emri_durum default 'acik',
  musteri_id   bigint references companies(id),
  equipment_id bigint references equipment(id),
  project_id   bigint references projects(id),
  talep_tarihi timestamptz default now(),
  planlanan_tarih date,
  baslangic    timestamptz,
  bitis        timestamptz,
  teknisyen_id uuid references app_users(id),
  ekip         text[],
  ariza_tanimi text,
  tespit       text,
  yapilan_islem text,
  sonuc        text,
  garanti_kapsaminda boolean default false,
  faturalanacak boolean default true,
  musteri_onay_ad text,
  musteri_imza_url text,
  fotograflar  jsonb default '[]'::jsonb,
  toplam_saat  numeric(10,2) default 0,
  created_at   timestamptz default now()
);
create index if not exists idx_srv_musteri on service_orders (musteri_id, durum);
create index if not exists idx_srv_equip   on service_orders (equipment_id);

create table if not exists service_order_parts (
  id           bigserial primary key,
  service_order_id bigint references service_orders(id) on delete cascade,
  material_id  bigint references materials(id),
  serbest_aciklama text,
  miktar       numeric(14,3) default 1,
  birim_fiyat  numeric(14,4) default 0,
  cur          para_birimi default 'TRY',
  warehouse_id int references warehouses(id),
  stok_dusuldu boolean default false
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 11. KALİTE  (FAT / SAT / devreye alma check-list'leri)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists quality_checklists (
  id           bigserial primary key,
  ad           text not null,
  tip          text default 'FAT',            -- FAT / SAT / periyodik / imalat
  proje_tipi   proje_tipi,
  maddeler     jsonb default '[]'::jsonb,     -- [{sira, madde, kriter}]
  aktif        boolean default true,
  -- Kurulum betiği tekrar çalıştırıldığında form kopyalanmasın
  unique (ad, tip)
);

create table if not exists quality_records (
  id           bigserial primary key,
  checklist_id bigint references quality_checklists(id),
  project_id   bigint references projects(id),
  service_order_id bigint references service_orders(id),
  equipment_id bigint references equipment(id),
  tarih        date default current_date,
  kontrol_eden_id uuid references app_users(id),
  sonuclar     jsonb default '[]'::jsonb,     -- [{madde, sonuc: uygun|uygun_degil|na, not}]
  genel_sonuc  text,
  uygunsuzluk_sayisi int default 0,
  rapor_url    text,
  notlar       text,
  created_at   timestamptz default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 12. FİNANS · MUHASEBE · HAKEDİŞ
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists exchange_rates (
  tarih        date not null,
  cur          para_birimi not null,
  alis         numeric(14,6),
  satis        numeric(14,6) not null,
  kaynak       text default 'TCMB',
  primary key (tarih, cur)
);

create table if not exists transactions (
  id           bigserial primary key,
  company_id   bigint references companies(id),
  project_id   bigint references projects(id),
  tip          islem_tipi not null default 'fatura',
  yon          islem_yonu not null default 'satis',
  tarih        date not null default current_date,
  vade         date,
  belge_no     text,
  fatura_no    text,
  aciklama     text,
  tutar        numeric(16,2) not null default 0,
  cur          para_birimi default 'TRY',
  kur          numeric(14,6),                 -- işlem anındaki kur — sabitlenir
  tutar_try    numeric(16,2),                 -- kur × tutar, rapor için donmuş değer
  masraf       numeric(16,2) default 0,
  kar          numeric(16,2) default 0,
  kdv_yuzde    numeric(5,2) default 20,
  belge_url    text,                          -- fatura PDF
  odendi       boolean default false,
  notlar       text,
  created_by   uuid references app_users(id),
  created_at   timestamptz default now()
);
create index if not exists idx_tx_company on transactions (company_id, tarih desc);
create index if not exists idx_tx_proj    on transactions (project_id);
create index if not exists idx_tx_tarih   on transactions (tarih desc);

-- Hakediş / ilerleme faturası — taahhüt işlerinin olmazsa olmazı
create table if not exists progress_billings (
  id           bigserial primary key,
  hakedis_no   text unique not null,
  project_id   bigint references projects(id) on delete cascade,
  sira_no      int default 1,
  donem_bas    date,
  donem_bit    date,
  ilerleme_yuzde numeric(5,2) default 0,
  onceki_yuzde numeric(5,2) default 0,
  hakedis_tutar numeric(16,2) default 0,
  cur          para_birimi default 'TRY',
  kesinti      numeric(16,2) default 0,       -- teminat/stopaj kesintisi
  net_tutar    numeric(16,2) default 0,
  durum        text default 'taslak',         -- taslak / onaya_sunuldu / onaylandi / faturalandi
  transaction_id bigint references transactions(id),
  onaylayan_id uuid references app_users(id),
  notlar       text,
  created_at   timestamptz default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 13. PROJE MALİYET DEFTERİ
--     Tüm modüller buraya yazar; proje kârı tek yerden okunur.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists project_costs (
  id           bigserial primary key,
  project_id   bigint references projects(id) on delete cascade,
  tarih        date not null default current_date,
  kaynak       maliyet_kaynak not null,
  -- Hangi kayıttan geldi (izlenebilirlik)
  kaynak_tablo text,                          -- stock_moves / purchase_orders / transactions / service_orders / manuel
  kaynak_id    bigint,
  aciklama     text,
  miktar       numeric(14,3),
  birim_fiyat  numeric(14,4),
  tutar        numeric(16,2) not null default 0,
  cur          para_birimi default 'TRY',
  kur          numeric(14,6),
  tutar_try    numeric(16,2) not null default 0,
  butce_kalemi text,
  notlar       text,
  created_at   timestamptz default now()
);
create index if not exists idx_pcost_proj   on project_costs (project_id, tarih);
create index if not exists idx_pcost_kaynak on project_costs (kaynak_tablo, kaynak_id);

-- ═════════════════════════════════════════════════════════════════════════════
-- 14. YARDIMCI FONKSİYONLAR & TRIGGER'LAR
-- ═════════════════════════════════════════════════════════════════════════════

-- 14.1 Belge numarası üretici:  next_doc_no('SPR') → 'SPR-2026-0001'
create table if not exists doc_counters (
  prefix       text not null,
  yil          int  not null,
  sayac        int  not null default 0,
  primary key (prefix, yil)
);

create or replace function next_doc_no(p_prefix text)
returns text language plpgsql as $$
declare v_yil int := extract(year from current_date)::int; v_no int;
begin
  insert into doc_counters (prefix, yil, sayac) values (p_prefix, v_yil, 1)
    on conflict (prefix, yil) do update set sayac = doc_counters.sayac + 1
    returning sayac into v_no;
  return p_prefix || '-' || v_yil || '-' || lpad(v_no::text, 4, '0');
end $$;

-- 14.2 updated_at otomatik
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$ declare t text;
begin
  foreach t in array array['companies','materials','projects','material_suppliers','leads'] loop
    execute format('drop trigger if exists trg_touch_%1$s on %1$I', t);
    execute format('create trigger trg_touch_%1$s before update on %1$I
                    for each row execute function touch_updated_at()', t);
  end loop;
end $$;

-- 14.3 Kur çevrimi: belirli tarihteki TCMB satış kuruyla TL karşılığı
create or replace function tl_karsiligi(p_tutar numeric, p_cur para_birimi, p_tarih date)
returns numeric language plpgsql stable as $$
declare v_kur numeric;
begin
  if p_cur = 'TRY' then return p_tutar; end if;
  select satis into v_kur from exchange_rates
   where cur = p_cur and tarih <= p_tarih order by tarih desc limit 1;
  return round(p_tutar * coalesce(v_kur, 1), 2);
end $$;

-- 14.4 Stok hareketi → bakiye güncelle (tek doğruluk kaynağı hareket tablosudur)
create or replace function apply_stock_move() returns trigger language plpgsql as $$
declare v_delta numeric;
begin
  v_delta := case new.tip
    when 'giris'  then  new.miktar
    when 'iade'   then  new.miktar
    when 'cikis'  then -new.miktar
    when 'sarf'   then -new.miktar
    when 'fire'   then -new.miktar
    when 'sayim'  then  0
    when 'transfer' then -new.miktar
    else 0 end;

  insert into stock_balances (material_id, warehouse_id, miktar, son_hareket)
  values (new.material_id, new.warehouse_id,
          case when new.tip = 'sayim' then new.miktar else v_delta end, now())
  on conflict (material_id, warehouse_id)
  do update set miktar = case when new.tip = 'sayim' then new.miktar
                              else stock_balances.miktar + v_delta end,
                son_hareket = now();

  if new.tip = 'transfer' and new.hedef_warehouse_id is not null then
    insert into stock_balances (material_id, warehouse_id, miktar, son_hareket)
    values (new.material_id, new.hedef_warehouse_id, new.miktar, now())
    on conflict (material_id, warehouse_id)
    do update set miktar = stock_balances.miktar + new.miktar, son_hareket = now();
  end if;

  -- Projeye çıkan malzeme doğrudan proje maliyetine yazılır
  if new.project_id is not null and new.tip in ('cikis','sarf') then
    insert into project_costs (project_id, tarih, kaynak, kaynak_tablo, kaynak_id,
                               aciklama, miktar, birim_fiyat, tutar, cur, kur, tutar_try)
    values (new.project_id, current_date, 'malzeme', 'stock_moves', new.id,
            coalesce(new.aciklama, 'Depo çıkışı'), new.miktar,
            coalesce(new.birim_maliyet,0), coalesce(new.birim_maliyet,0) * new.miktar,
            coalesce(new.cur,'TRY'), new.kur,
            tl_karsiligi(coalesce(new.birim_maliyet,0) * new.miktar, coalesce(new.cur,'TRY'), current_date));
  end if;
  return new;
end $$;

drop trigger if exists trg_stock_move on stock_moves;
create trigger trg_stock_move after insert on stock_moves
  for each row execute function apply_stock_move();

-- 14.5 Müşteri takip: görüşme kaydı → aday "görüşüldü" ve son görüşme tarihi
--      'not' tipi kişisel nottur, görüşme sayılmaz. security definer: not
--      ekleme yetkisi (crm.ekle) olan, aday kartını düzenleme yetkisi olmasa da
--      görüşme durumunu güncelleyebilsin.
create or replace function lead_note_gorusme() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tip <> 'not' then
    update leads
       set gorusuldu   = true,
           son_gorusme = greatest(coalesce(son_gorusme, new.tarih), new.tarih)
     where id = new.lead_id;
  end if;
  return new;
end $$;

drop trigger if exists trg_lead_note_gorusme on lead_notes;
create trigger trg_lead_note_gorusme after insert on lead_notes
  for each row execute function lead_note_gorusme();

-- 14.6 Olumlu aday → Cari kartı (tek işlem, atomik)
--      Aynı unvanlı cari zaten varsa yenisi açılmaz, mevcut karta bağlanır
--      (tedarikçi/taşeron ise "her_ikisi"ne çevrilir). Yetki: crm.duzenle + cari.ekle.
create or replace function lead_cariye_aktar(p_lead_id bigint, p_kod text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  l    leads;
  v_id bigint;
begin
  if not (has_perm('crm','duzenle') and has_perm('cari','ekle')) then
    raise exception 'Bu işlem için yetkiniz yok.' using errcode = '42501';
  end if;

  select * into l from leads where id = p_lead_id for update;
  if not found then
    raise exception 'Aday kaydı bulunamadı (id=%).', p_lead_id;
  end if;
  if l.company_id is not null then
    raise exception 'Bu aday zaten cariye aktarılmış.';
  end if;

  select id into v_id from companies where lower(unvan) = lower(l.ad) limit 1;
  if v_id is null then
    insert into companies (kod, unvan, tip, il, telefon, email, ilgili_kisi, notlar)
    values (coalesce(nullif(trim(p_kod), ''), next_doc_no('CAR')), l.ad, 'musteri',
            l.il, l.telefon, l.email, l.yetkili,
            'Müşteri takipten aktarıldı.' ||
            coalesce(E'\nİstekler: ' || nullif(trim(l.istekler), ''), ''))
    returning id into v_id;
  else
    update companies
       set tip   = case when tip in ('tedarikci','taseron') then 'her_ikisi'::firma_tipi else tip end,
           aktif = true
     where id = v_id;
  end if;

  update leads set company_id = v_id, sonuc = 'olumlu' where id = p_lead_id;
  return v_id;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 15. RAPOR GÖRÜNÜMLERİ
-- ═════════════════════════════════════════════════════════════════════════════

-- Proje kâr/zarar özeti: bütçe · gerçekleşen maliyet · faturalanan gelir
create or replace view v_project_summary
with (security_invoker = on) as
select
  p.id, p.proje_kodu, p.proje_adi, p.tip, p.durum, p.termin, p.ilerleme_yuzde,
  c.unvan as musteri,
  p.sozlesme_bedeli, p.cur,
  tl_karsiligi(p.sozlesme_bedeli, p.cur, coalesce(p.baslangic, current_date)) as sozlesme_try,
  (p.butce_malzeme + p.butce_iscilik + p.butce_taseron + p.butce_diger)      as butce_toplam,
  coalesce(mc.malzeme,0)  as maliyet_malzeme,
  coalesce(mc.iscilik,0)  as maliyet_iscilik,
  coalesce(mc.taseron,0)  as maliyet_taseron,
  coalesce(mc.diger,0)    as maliyet_diger,
  coalesce(mc.toplam,0)   as maliyet_toplam,
  coalesce(gl.gelir,0)    as faturalanan_gelir,
  coalesce(gl.gelir,0) - coalesce(mc.toplam,0) as net_kar,
  case when coalesce(gl.gelir,0) > 0
       then round((coalesce(gl.gelir,0) - coalesce(mc.toplam,0)) / gl.gelir * 100, 2)
       else null end as kar_marji_yuzde
from projects p
left join companies c on c.id = p.musteri_id
left join (
  select project_id,
         sum(tutar_try) filter (where kaynak = 'malzeme') as malzeme,
         sum(tutar_try) filter (where kaynak = 'iscilik') as iscilik,
         sum(tutar_try) filter (where kaynak = 'taseron') as taseron,
         sum(tutar_try) filter (where kaynak not in ('malzeme','iscilik','taseron')) as diger,
         sum(tutar_try) as toplam
  from project_costs group by project_id
) mc on mc.project_id = p.id
left join (
  select project_id, sum(coalesce(tutar_try, tutar)) as gelir
  from transactions where tip = 'fatura' and yon = 'satis' group by project_id
) gl on gl.project_id = p.id;

-- Cari bakiye (alacak / borç, para birimi kırılımlı)
create or replace view v_company_balance
with (security_invoker = on) as
select c.id, c.kod, c.unvan, c.tip, t.cur,
  sum(case when t.yon='satis' and t.tip='fatura' then t.tutar
           when t.yon='alis'  and t.tip in ('odeme','tahsilat') then t.tutar else 0 end) as alacak,
  sum(case when t.yon='alis'  and t.tip='fatura' then t.tutar
           when t.yon='satis' and t.tip in ('odeme','tahsilat') then t.tutar else 0 end) as borc,
  sum(case when t.yon='satis' and t.tip='fatura' then t.tutar
           when t.yon='alis'  and t.tip in ('odeme','tahsilat') then t.tutar
           when t.yon='alis'  and t.tip='fatura' then -t.tutar
           when t.yon='satis' and t.tip in ('odeme','tahsilat') then -t.tutar else 0 end) as net
from companies c
left join transactions t on t.company_id = c.id
group by c.id, c.kod, c.unvan, c.tip, t.cur;

-- Kritik stok
create or replace view v_critical_stock
with (security_invoker = on) as
select m.id, m.malzeme_kodu, m.malzeme_adi, m.birim, m.kritik_stok, m.min_stok,
       coalesce(sum(sb.miktar),0) as toplam_stok,
       coalesce(sum(sb.rezerve),0) as rezerve
from materials m
left join stock_balances sb on sb.material_id = m.id
where m.aktif and m.kritik_stok > 0
group by m.id
having coalesce(sum(sb.miktar),0) <= m.kritik_stok;

-- Açık satın alma siparişleri
create or replace view v_open_purchase_orders
with (security_invoker = on) as
select po.id, po.siparis_no, po.tarih, po.termin, po.durum,
       c.unvan as tedarikci, p.proje_kodu, po.genel_toplam, po.cur,
       (po.termin < current_date) as gecikmis
from purchase_orders po
left join companies c on c.id = po.tedarikci_id
left join projects  p on p.id = po.project_id
where po.durum in ('gonderildi','onaylandi','kismi_teslim');

-- Yaklaşan periyodik bakımlar (servis modülü için hatırlatıcı)
create or replace view v_upcoming_maintenance
with (security_invoker = on) as
select e.id, e.kod, e.ad, e.marka, e.model, e.seri_no,
       c.unvan as musteri, e.saha_adi, e.sonraki_bakim, e.garanti_bitis,
       (e.sonraki_bakim - current_date) as kalan_gun
from equipment e
left join companies c on c.id = e.musteri_id
where e.durum = 'aktif' and e.sonraki_bakim is not null
  and e.sonraki_bakim <= current_date + interval '60 days';


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 2/5 · ONARIM
-- ══════════════════════════════════════════════════════════════════════════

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


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 3/5 · GÜVENLİK (RLS)
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- OMX ERP · Dosya 2/3 : Güvenlik (RLS) ve rol bazlı yetki
-- ESATLAS'ta yetki yalnızca arayüzde (e-posta karşılaştırması) idi; burada
-- gerçek sınır veritabanında. Arayüz sadece görünümü sadeleştirir.
-- ============================================================================

-- Oturumdaki kullanıcının rol kodunu döner
create or replace function current_role_kod() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(r.kod, 'misafir')
  from app_users u left join roles r on r.id = u.role_id
  where u.id = auth.uid() and u.aktif
$$;

-- Modül bazlı yetki kontrolü
create or replace function has_perm(p_modul text, p_islem text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select case p_islem
              when 'goruntule' then rp.goruntule
              when 'ekle'      then rp.ekle
              when 'duzenle'   then rp.duzenle
              when 'sil'       then rp.sil
              when 'onayla'    then rp.onayla
              else false end
     from app_users u
     join role_permissions rp on rp.role_id = u.role_id
     where u.id = auth.uid() and u.aktif and rp.modul = p_modul),
    false)
  or current_role_kod() = 'admin'
$$;

-- Tüm tablolarda RLS aç ve modül eşlemesine göre politika üret
do $$
declare
  rec record;
  modul_map jsonb := jsonb_build_object(
    'companies','cari',              'contacts','cari',
    'materials','malzeme',           'material_categories','malzeme',
    'material_suppliers','malzeme',
    'projects','proje',              'project_tasks','proje',
    'project_documents','dokuman',   'project_costs','maliyet',
    'project_notes','proje',
    'quotes','satis',                'quote_lines','satis',
    'boms','bom',                    'bom_lines','bom',
    'purchase_requests','satinalma', 'purchase_request_lines','satinalma',
    'purchase_orders','satinalma',   'purchase_order_lines','satinalma',
    'warehouses','depo',             'stock_balances','depo',
    'stock_moves','depo',            'goods_receipts','depo',
    'goods_receipt_lines','depo',
    'leads','crm',                   'lead_notes','crm',
    'equipment','servis',            'service_orders','servis',
    'service_order_parts','servis',
    'quality_checklists','kalite',   'quality_records','kalite',
    'transactions','muhasebe',       'progress_billings','muhasebe',
    'exchange_rates','muhasebe',
    'approvals','proje',             'departments','sistem',
    'app_users','sistem',            'roles','sistem',
    'role_permissions','sistem',     'audit_logs','sistem',
    'doc_counters','sistem'
  );
  m text;
begin
  for rec in select key as tbl from jsonb_each_text(modul_map) loop
    m := modul_map ->> rec.tbl;
    execute format('alter table %I enable row level security', rec.tbl);

    execute format('drop policy if exists p_sel_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_sel_%1$s on %1$I for select
                      to authenticated using (has_perm(%2$L,'goruntule'))$f$, rec.tbl, m);

    execute format('drop policy if exists p_ins_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_ins_%1$s on %1$I for insert
                      to authenticated with check (has_perm(%2$L,'ekle'))$f$, rec.tbl, m);

    execute format('drop policy if exists p_upd_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_upd_%1$s on %1$I for update
                      to authenticated using (has_perm(%2$L,'duzenle'))
                      with check (has_perm(%2$L,'duzenle'))$f$, rec.tbl, m);

    execute format('drop policy if exists p_del_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_del_%1$s on %1$I for delete
                      to authenticated using (has_perm(%2$L,'sil'))$f$, rec.tbl, m);
  end loop;
end $$;

-- Herkes kendi kullanıcı kaydını okuyabilsin (rol/ad soyad arayüzde lazım)
drop policy if exists p_self_read on app_users;
create policy p_self_read on app_users for select to authenticated using (id = auth.uid());

-- ── Herkes KENDİ rolünü ve o rolün izin satırlarını okuyabilsin ──────────────
-- roles/role_permissions 'sistem' modülüne bağlı olduğundan admin/yönetici
-- dışındaki roller yetki matrisini hiç okuyamıyor, uygulama onlara tamamen
-- kilitleniyordu. Bu iki politika yalnızca kullanıcının kendi rol satırlarını açar.
create or replace function current_role_id() returns bigint
language sql stable security definer set search_path = public as $$
  select role_id from app_users where id = auth.uid() and aktif
$$;

drop policy if exists p_self_role on roles;
create policy p_self_role on roles for select to authenticated
  using (id = current_role_id());

drop policy if exists p_self_perms on role_permissions;
create policy p_self_perms on role_permissions for select to authenticated
  using (role_id = current_role_id());

-- ── Müşteri takip RPC'si: yalnızca giriş yapmış kullanıcı çağırabilir;
--    yetki kontrolü fonksiyonun içinde (crm.duzenle + cari.ekle).
revoke all on function lead_cariye_aktar(bigint, text) from public;
grant execute on function lead_cariye_aktar(bigint, text) to authenticated;

-- Yeni auth kullanıcısı → app_users kaydı (varsayılan rol: en düşük yetki)
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.app_users (id, email, ad_soyad, role_id)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'ad_soyad',
                   initcap(replace(split_part(new.email,'@',1), '.', ' '))),
          (select id from roles where kod = 'saha' limit 1))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 4/5 · BAŞLANGIÇ VERİSİ
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- OMX ERP · Dosya 3/3 : Başlangıç verisi (roller, yetkiler, kategoriler, depolar)
-- ============================================================================

-- ── ROLLER ───────────────────────────────────────────────────────────────────
insert into roles (kod, ad, aciklama) values
  ('admin',     'Sistem Yöneticisi', 'Tam yetki'),
  ('yonetici',  'Yönetici',          'Tüm modülleri görür, onay verir'),
  ('muhendis',  'Mühendis',          'Proje, BOM, doküman'),
  ('satinalma', 'Satın Alma',        'Talep, sipariş, tedarikçi, fiyat'),
  ('depo',      'Depo Sorumlusu',    'Stok, mal kabul, sevkiyat'),
  ('saha',      'Saha / Teknisyen',  'İş emri, servis raporu'),
  ('muhasebe',  'Muhasebe',          'Cari, fatura, ödeme, hakediş'),
  ('satis',     'Satış',             'Müşteri takip, teklif, sipariş')
on conflict (kod) do nothing;

-- ── ROL YETKİLERİ ────────────────────────────────────────────────────────────
-- (goruntule, ekle, duzenle, sil, onayla)
insert into role_permissions (role_id, modul, goruntule, ekle, duzenle, sil, onayla)
select r.id, x.modul, x.g, x.e, x.d, x.s, x.o
from (values
  -- YÖNETİCİ: her şeyi görür ve onaylar, silme sınırlı
  ('yonetici','proje',true,true,true,true,true),   ('yonetici','cari',true,true,true,true,true),
  ('yonetici','malzeme',true,true,true,true,true), ('yonetici','bom',true,true,true,true,true),
  ('yonetici','satinalma',true,true,true,true,true),('yonetici','depo',true,true,true,true,true),
  ('yonetici','maliyet',true,true,true,true,true), ('yonetici','muhasebe',true,true,true,true,true),
  ('yonetici','crm',true,true,true,true,true),     ('yonetici','servis',true,true,true,true,true),
  ('yonetici','kalite',true,true,true,true,true),  ('yonetici','dokuman',true,true,true,true,true),
  ('yonetici','satis',true,true,true,true,true),   ('yonetici','sistem',true,false,false,false,false),
  -- MÜHENDİS
  ('muhendis','proje',true,true,true,false,false), ('muhendis','cari',true,false,false,false,false),
  ('muhendis','malzeme',true,true,true,false,false),('muhendis','bom',true,true,true,true,false),
  ('muhendis','satinalma',true,true,false,false,false),('muhendis','depo',true,false,false,false,false),
  ('muhendis','maliyet',true,false,false,false,false),('muhendis','crm',true,true,true,false,false),
  ('muhendis','dokuman',true,true,true,false,false),('muhendis','kalite',true,true,true,false,false),
  ('muhendis','servis',true,true,true,false,false),
  -- SATIN ALMA
  ('satinalma','satinalma',true,true,true,true,false),('satinalma','cari',true,true,true,false,false),
  ('satinalma','malzeme',true,true,true,false,false),('satinalma','proje',true,false,false,false,false),
  ('satinalma','depo',true,false,false,false,false),('satinalma','bom',true,false,false,false,false),
  ('satinalma','maliyet',true,false,false,false,false),
  -- DEPO
  ('depo','depo',true,true,true,false,false),      ('depo','malzeme',true,false,false,false,false),
  ('depo','satinalma',true,false,true,false,false),('depo','proje',true,false,false,false,false),
  -- SAHA / TEKNİSYEN
  ('saha','servis',true,true,true,false,false),
  ('saha','proje',true,false,false,false,false),   ('saha','malzeme',true,false,false,false,false),
  ('saha','depo',true,false,false,false,false),    ('saha','kalite',true,true,false,false,false),
  ('saha','dokuman',true,false,false,false,false),
  -- MUHASEBE
  ('muhasebe','muhasebe',true,true,true,true,false),('muhasebe','cari',true,true,true,false,false),
  ('muhasebe','maliyet',true,false,false,false,false),('muhasebe','proje',true,false,false,false,false),
  ('muhasebe','satinalma',true,false,false,false,false),('muhasebe','crm',true,false,false,false,false),
  -- SATIŞ
  ('satis','satis',true,true,true,true,false),     ('satis','cari',true,true,true,false,false),
  ('satis','proje',true,true,true,false,false),    ('satis','malzeme',true,false,false,false,false),
  ('satis','muhasebe',true,false,false,false,false),('satis','crm',true,true,true,true,true)
) as x(rol,modul,g,e,d,s,o)
join roles r on r.kod = x.rol
on conflict (role_id, modul) do nothing;

-- ── MALZEME KATEGORİLERİ (otomasyon / elektrik / mekanik) ────────────────────
insert into material_categories (kod, ad) values
  ('OTM','Otomasyon'),      ('ELK','Elektrik'),      ('MEK','Mekanik'),
  ('PNO','Pnömatik'),       ('HID','Hidrolik'),      ('KBL','Kablo ve Kanal'),
  ('PAN','Pano Malzemesi'), ('SAR','Sarf Malzeme'),  ('YZL','Yazılım / Lisans'),
  ('HZM','Hizmet / Taşeron'),('EKP','Ekipman')
on conflict (kod) do nothing;

insert into material_categories (kod, ad, ust_id)
select v.kod, v.ad, p.id from (values
  ('OTM-PLC','PLC ve I/O Modülü','OTM'),      ('OTM-HMI','HMI / Operatör Paneli','OTM'),
  ('OTM-SRV','Servo / Sürücü','OTM'),         ('OTM-SNS','Sensör','OTM'),
  ('OTM-NET','Endüstriyel Haberleşme','OTM'), ('OTM-SAF','Güvenlik (Safety)','OTM'),
  ('ELK-SLT','Şalt Malzemesi','ELK'),         ('ELK-TRF','Trafo / Güç Kaynağı','ELK'),
  ('ELK-MTR','Motor','ELK'),                  ('ELK-AYD','Aydınlatma','ELK'),
  ('PAN-KAB','Pano Kabini','PAN'),            ('PAN-KLM','Klemens ve Bara','PAN'),
  ('PAN-KLM2','Pano İçi Aksesuar','PAN'),
  ('KBL-ENJ','Enerji Kablosu','KBL'),         ('KBL-SNY','Sinyal / Data Kablosu','KBL'),
  ('MEK-KNS','Konstrüksiyon','MEK'),          ('MEK-BGL','Bağlantı Elemanı','MEK')
) as v(kod, ad, ust)
join material_categories p on p.kod = v.ust
on conflict (kod) do nothing;

-- ── DEPOLAR ──────────────────────────────────────────────────────────────────
insert into warehouses (kod, ad, tip) values
  ('MRK','Merkez Depo','merkez'),
  ('PAN','Pano Atölyesi','merkez'),
  ('KAR','Karantina / Red','karantina')
on conflict (kod) do nothing;

-- ── DEPARTMANLAR ─────────────────────────────────────────────────────────────
insert into departments (kod, ad) values
  ('MUH','Mühendislik'), ('OTO','Otomasyon'), ('SAH','Saha Operasyonları'),
  ('SAT','Satın Alma'),  ('TIC','Ticaret / Satış'), ('FIN','Finans & Muhasebe')
on conflict (kod) do nothing;

-- ── KALİTE CHECK-LİST ŞABLONLARI ─────────────────────────────────────────────
-- Kısıta bağlı kalmayan ekleme: 'on conflict' hedefi, tablo eski bir kurulumdan
-- geliyorsa (unique kısıt henüz yokken) hata veriyordu. 'where not exists' her
-- şemada çalışır.
insert into quality_checklists (ad, tip, maddeler)
select v.ad, v.tip, v.maddeler
  from (values
 ('Pano İmalat Kontrol', 'imalat', '[
   {"sira":1,"madde":"Kabin ölçüleri ve montaj plakası projeye uygun","kriter":"görsel"},
   {"sira":2,"madde":"Klemens etiketleme projeye uygun","kriter":"görsel"},
   {"sira":3,"madde":"Kablo kesitleri ve renk kodu doğru","kriter":"görsel"},
   {"sira":4,"madde":"Topraklama süreklilik testi","kriter":"< 0,1 Ω"},
   {"sira":5,"madde":"İzolasyon direnci ölçümü","kriter":"> 1 MΩ"},
   {"sira":6,"madde":"Sigorta / termik ayar değerleri","kriter":"proje değeri"},
   {"sira":7,"madde":"Etiket ve uyarı levhaları takılı","kriter":"görsel"}
 ]'::jsonb),
 ('FAT - Fabrika Kabul Testi', 'FAT', '[
   {"sira":1,"madde":"PLC programı yüklü ve doğru sürüm","kriter":"sürüm no"},
   {"sira":2,"madde":"HMI ekranları eksiksiz","kriter":"görsel"},
   {"sira":3,"madde":"Tüm dijital girişler simüle edilip doğrulandı","kriter":"I/O listesi"},
   {"sira":4,"madde":"Tüm analog girişler kalibre edildi","kriter":"±%1"},
   {"sira":5,"madde":"Alarm listesi test edildi","kriter":"tam liste"},
   {"sira":6,"madde":"Acil stop devresi ve safety röle testi","kriter":"fonksiyonel"},
   {"sira":7,"madde":"Haberleşme (Profinet/Modbus) testi","kriter":"hatasız"}
 ]'::jsonb),
 ('SAT - Saha Kabul Testi', 'SAT', '[
   {"sira":1,"madde":"Saha montajı proje ve şartnameye uygun","kriter":"görsel"},
   {"sira":2,"madde":"Enerji verme öncesi kontroller tamam","kriter":"check-list"},
   {"sira":3,"madde":"Motor yön kontrolleri","kriter":"fonksiyonel"},
   {"sira":4,"madde":"Otomatik çevrim testi","kriter":"fonksiyonel"},
   {"sira":5,"madde":"Emniyet fonksiyonları saha testi","kriter":"fonksiyonel"},
   {"sira":6,"madde":"Operatör eğitimi verildi","kriter":"imzalı tutanak"},
   {"sira":7,"madde":"Yedekleme (PLC/HMI) müşteriye teslim","kriter":"teslim tutanağı"}
 ]'::jsonb),
 ('Periyodik Bakım', 'periyodik', '[
   {"sira":1,"madde":"Pano içi temizlik ve toz alma","kriter":"görsel"},
   {"sira":2,"madde":"Klemens sıkma kontrolü","kriter":"tork"},
   {"sira":3,"madde":"Fan ve filtre kontrolü","kriter":"görsel"},
   {"sira":4,"madde":"Yedekleme alındı (PLC/HMI)","kriter":"dosya"},
   {"sira":5,"madde":"Alarm geçmişi incelendi","kriter":"rapor"},
   {"sira":6,"madde":"UPS / akü durumu","kriter":"ölçüm"}
 ]'::jsonb)
  ) as v(ad, tip, maddeler)
 where not exists (
   select 1 from quality_checklists q
    where q.ad = v.ad and q.tip is not distinct from v.tip
 );


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 5/5 · DOSYA DEPOSU
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- OMX ERP · DOSYA DEPOSU (Supabase Storage)
-- Proje dosyaları (pdf, zip, xlsx, dwg, görsel…) 'omx-files' kovasında tutulur.
-- Kova ve erişim politikaları burada kurulur; panelden elle açmaya gerek yok.
-- ============================================================================
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage şeması yok (yerel test) — kova adımı atlandı';
    return;
  end if;

  insert into storage.buckets (id, name, public)
  values ('omx-files', 'omx-files', true)
  on conflict (id) do update set public = true;

  -- Politikalar: oturum açmış kullanıcı yükler/siler, dosyalar herkese okunur
  -- (public kova; bağlantıyı bilen erişir — hassas belge için kovayı private
  --  yapıp imzalı bağlantıya geçilmelidir).
  drop policy if exists omx_files_okuma     on storage.objects;
  drop policy if exists omx_files_yukleme   on storage.objects;
  drop policy if exists omx_files_guncelle  on storage.objects;
  drop policy if exists omx_files_silme     on storage.objects;

  create policy omx_files_okuma on storage.objects
    for select using (bucket_id = 'omx-files');

  create policy omx_files_yukleme on storage.objects
    for insert to authenticated with check (bucket_id = 'omx-files');

  create policy omx_files_guncelle on storage.objects
    for update to authenticated using (bucket_id = 'omx-files');

  create policy omx_files_silme on storage.objects
    for delete to authenticated using (bucket_id = 'omx-files');
end $$;


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 6/6 · SADE SİSTEM (görevler, teknik bilgiler, 6 aylık mali tablo)
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- OMX · ARGIS sade sistem (2026-12)
--
-- Küçük firma için 9 sayfalık yapı: Panel · Müşteriler & Potansiyel · Projeler
-- · Cari · Malzeme · Muhasebe · 6 Aylık Mali Tablo · Yapılacaklar · Teknik Bilgiler
--
-- Bu dosya MEVCUT kuruluma eklenir; tekrar çalıştırılabilir. Kaldırılan
-- sayfaların (Teklif, Servis, Satın Alma, Depo, BOM, Ekipman) tabloları
-- SİLİNMEZ — veri kaybı olmasın diye yerinde kalır, arayüzde görünmez.
-- ============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. PROJE TİPLERİ — ARGIS iş kolları
-- ─────────────────────────────────────────────────────────────────────────────
alter type proje_tipi add value if not exists 'elektronik_tasarim';
alter type proje_tipi add value if not exists 'pcb_kablaj';
alter type proje_tipi add value if not exists 'pano';
alter type proje_tipi add value if not exists 'yazilim';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. MÜŞTERİ & POTANSİYEL — satış hunisi alanları
-- ─────────────────────────────────────────────────────────────────────────────
alter table leads add column if not exists asama text not null default 'yeni';
alter table leads add column if not exists tahmini_deger numeric(16,2);
alter table leads add column if not exists cur para_birimi default 'TRY';
do $$ begin
  alter table leads add constraint leads_asama_chk
    check (asama in ('yeni','gorusuldu','teklif','pazarlik'));
exception when duplicate_object then null; end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. MALZEME — elektronik parça alanları + basit stok
--    Depo modülü kaldırıldı; stok kart üzerinde tek sayı olarak tutulur.
-- ─────────────────────────────────────────────────────────────────────────────
alter table materials add column if not exists kilif text;               -- 0603, SOIC-8, QFN-32…
alter table materials add column if not exists datasheet_url text;
alter table materials add column if not exists yasam_dongusu text not null default 'aktif';
alter table materials add column if not exists stok_miktar numeric(14,3) not null default 0;
do $$ begin
  alter table materials add constraint materials_yasam_chk
    check (yasam_dongusu in ('aktif','nrnd','eol','obsolete'));
exception when duplicate_object then null; end $$;

-- Elektronik komponent kategorileri (mevcut otomasyon kategorileri yerinde kalır)
insert into material_categories (kod, ad) values
  ('KMP','Elektronik Komponent'), ('PCB','PCB / Baskı Devre')
on conflict (kod) do nothing;
insert into material_categories (kod, ad, ust_id)
select v.kod, v.ad, p.id from (values
  ('KMP-PAS','Pasif (direnç, kondansatör, bobin)','KMP'), ('KMP-MCU','Mikrodenetleyici / işlemci','KMP'),
  ('KMP-IC','Entegre devre','KMP'),                       ('KMP-GUC','Güç (regülatör, DC-DC, MOSFET)','KMP'),
  ('KMP-DIY','Diyot / transistör','KMP'),                 ('KMP-KON','Konnektör','KMP'),
  ('KMP-HAB','Haberleşme / RF modül','KMP'),              ('KMP-SNS','Sensör','KMP'),
  ('KMP-OPT','LED / ekran / optik','KMP'),                ('KMP-ELM','Elektromekanik (röle, buton, sigorta)','KMP'),
  ('PCB-BOS','Boş PCB','PCB'),                            ('PCB-STN','Stencil','PCB')
) as v(kod, ad, ust)
join material_categories p on p.kod = v.ust
on conflict (kod) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. YAPILACAKLAR — tarihli, tekrarlanabilir görevler
--    Müşteri, potansiyel, cari veya projeye bağlanabilir.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists gorevler (
  id           bigserial primary key,
  baslik       text not null,
  aciklama     text,
  son_tarih    date,
  oncelik      text not null default 'normal' check (oncelik in ('dusuk','normal','yuksek')),
  kategori     text not null default 'genel'
               check (kategori in ('genel','musteri','proje','yasal','mali','teknik')),
  durum        text not null default 'acik' check (durum in ('acik','tamamlandi')),
  tamamlanma   timestamptz,
  tekrar       text not null default 'yok'
               check (tekrar in ('yok','haftalik','aylik','uc_aylik','yillik')),
  hatirlat_gun int not null default 0,          -- son tarihten kaç gün önce "yaklaşıyor" sayılsın
  lead_id      bigint references leads(id) on delete set null,
  company_id   bigint references companies(id) on delete set null,
  project_id   bigint references projects(id) on delete set null,
  sorumlu_id   uuid references app_users(id),
  created_by   uuid references app_users(id) default auth.uid(),
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);
create index if not exists idx_gorev_durum  on gorevler (durum, son_tarih);
create index if not exists idx_gorev_proje  on gorevler (project_id);
create index if not exists idx_gorev_lead   on gorevler (lead_id);

-- Tekrarlayan görev tamamlanınca bir sonraki tekrar kendiliğinden açılır.
-- Trigger'da yapılır: arayüz yarıda kalsa da zincir kopmaz.
create or replace function gorev_tekrarla() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_sonraki date;
begin
  if new.durum = 'tamamlandi' and old.durum is distinct from 'tamamlandi' then
    new.tamamlanma := now();
    if new.tekrar <> 'yok' and new.son_tarih is not null then
      v_sonraki := case new.tekrar
        when 'haftalik' then new.son_tarih + 7
        when 'aylik'    then (new.son_tarih + interval '1 month')::date
        when 'uc_aylik' then (new.son_tarih + interval '3 months')::date
        when 'yillik'   then (new.son_tarih + interval '1 year')::date
      end;
      -- Ay sonuna kurulu görev (SGK/Bağ-Kur gibi) ay sonunda kalsın: 31 Oca → 28 Şub → 31 Mar
      if new.tekrar <> 'haftalik'
         and new.son_tarih = (date_trunc('month', new.son_tarih) + interval '1 month - 1 day')::date then
        v_sonraki := (date_trunc('month', v_sonraki) + interval '1 month - 1 day')::date;
      end if;
      insert into gorevler (baslik, aciklama, son_tarih, oncelik, kategori, tekrar, hatirlat_gun,
                            lead_id, company_id, project_id, sorumlu_id, created_by)
      values (new.baslik, new.aciklama, v_sonraki, new.oncelik, new.kategori, new.tekrar,
              new.hatirlat_gun, new.lead_id, new.company_id, new.project_id, new.sorumlu_id,
              new.created_by);
    end if;
  elsif new.durum = 'acik' and old.durum = 'tamamlandi' then
    new.tamamlanma := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_gorev_tekrarla on gorevler;
create trigger trg_gorev_tekrarla before update on gorevler
  for each row execute function gorev_tekrarla();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. TEKNİK BİLGİLER — Markdown bilgi bankası
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists bilgi_makaleleri (
  id           bigserial primary key,
  baslik       text not null,
  kategori     text not null default 'genel',
  icerik       text not null default '',          -- Markdown
  etiketler    text[] not null default '{}',
  project_id   bigint references projects(id) on delete set null,
  material_id  bigint references materials(id) on delete set null,
  dosyalar     jsonb not null default '[]'::jsonb, -- [{ad, url, boyut}]
  sabit        boolean not null default false,     -- listede üstte
  gozden_gecirme date,                             -- son kontrol tarihi
  created_by   uuid references app_users(id) default auth.uid(),
  updated_by   uuid references app_users(id),
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);
create index if not exists idx_bilgi_kat on bilgi_makaleleri (kategori);
create index if not exists idx_bilgi_baslik on bilgi_makaleleri using gin (baslik gin_trgm_ops);

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. 6 AYLIK MALİ TABLO — nakit akışı planı (muhasebeden ayrı, plan amaçlı)
--    Satır: aylık baz tutar (KDV hariç), geçerli ay aralığı.
--    Hücre: belirli bir ay için elle girilen farklı tutar (satırı ezer).
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists nakit_ayarlar (
  id              int primary key default 1 check (id = 1),
  donem_baslangic date not null default date_trunc('month', current_date)::date,
  asgari_ucret    numeric(14,2) not null default 33030,   -- brüt, 2026
  sgk_isveren     numeric(6,4)  not null default 0.1975,
  issizlik        numeric(6,4)  not null default 0.02,
  sgk_tavan_kat   numeric(6,2)  not null default 9,
  asgari_destek   numeric(14,2) not null default 0,
  bagkur_oran     numeric(6,4)  not null default 0.3075,
  bagkur_kisi     int           not null default 0,
  kdv_orani       numeric(6,4)  not null default 0.20,
  kurumlar_vergisi numeric(6,4) not null default 0.25,
  kira_stopaj     numeric(6,4)  not null default 0.20,
  aylik_artis     numeric(6,4)  not null default 0,
  baslangic_nakdi numeric(16,2) not null default 0,
  beklenmeyen_pay numeric(6,4)  not null default 0.10,
  updated_at      timestamptz default now()
);
insert into nakit_ayarlar (id) values (1) on conflict (id) do nothing;

create table if not exists nakit_satirlari (
  id           bigserial primary key,
  bolum        text not null check (bolum in ('gelir','personel','isletme','tek_seferlik')),
  ad           text not null,
  aylik_tutar  numeric(16,2) not null default 0,   -- işletme: aylık baz; personel: brüt maaş
  kisi         int not null default 1,             -- yalnız personel
  kdv          boolean not null default false,     -- KDV'ye tabi mi (oran ayarlardan)
  stopajli     boolean not null default false,     -- kira: girilen net, brüte çevrilir
  artis        boolean not null default true,      -- aylık fiyat artışı uygulansın mı
  bas_ay       int not null default 1 check (bas_ay between 1 and 6),
  bit_ay       int not null default 6 check (bit_ay between 1 and 6),
  dahil        boolean not null default true,      -- senaryo: hesaba katılsın mı
  sira         int not null default 0,
  notlar       text,
  created_at   timestamptz default now()
);
create index if not exists idx_nakit_satir on nakit_satirlari (bolum, sira, id);

create table if not exists nakit_hucreleri (
  satir_id     bigint not null references nakit_satirlari(id) on delete cascade,
  ay           int not null check (ay between 1 and 6),
  tutar        numeric(16,2) not null,
  primary key (satir_id, ay)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. GÜVENLİK — yeni tablolar mevcut modül yetkisine bağlanır
--    gorev → 'gorev', bilgi → 'bilgi', nakit → 'muhasebe'
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  rec record;
  modul_map jsonb := jsonb_build_object(
    'gorevler','gorev', 'bilgi_makaleleri','bilgi',
    'nakit_ayarlar','muhasebe', 'nakit_satirlari','muhasebe', 'nakit_hucreleri','muhasebe');
  m text;
begin
  for rec in select key as tbl from jsonb_each_text(modul_map) loop
    m := modul_map ->> rec.tbl;
    execute format('alter table %I enable row level security', rec.tbl);
    execute format('drop policy if exists p_sel_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_sel_%1$s on %1$I for select to authenticated
                      using (has_perm(%2$L,'goruntule'))$f$, rec.tbl, m);
    execute format('drop policy if exists p_ins_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_ins_%1$s on %1$I for insert to authenticated
                      with check (has_perm(%2$L,'ekle'))$f$, rec.tbl, m);
    execute format('drop policy if exists p_upd_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_upd_%1$s on %1$I for update to authenticated
                      using (has_perm(%2$L,'duzenle')) with check (has_perm(%2$L,'duzenle'))$f$, rec.tbl, m);
    execute format('drop policy if exists p_del_%1$s on %1$I', rec.tbl);
    execute format($f$create policy p_del_%1$s on %1$I for delete to authenticated
                      using (has_perm(%2$L,'sil'))$f$, rec.tbl, m);
  end loop;
end $$;

-- Yeni modüller: yapılacaklar ve teknik bilgi her role açık (küçük ekip)
insert into role_permissions (role_id, modul, goruntule, ekle, duzenle, sil, onayla)
select r.id, x.modul, true, true, true, r.kod in ('yonetici'), false
from roles r cross join (values ('gorev'), ('bilgi')) as x(modul)
where r.kod <> 'admin'
on conflict (role_id, modul) do nothing;

grant select, insert, update, delete on gorevler, bilgi_makaleleri,
  nakit_ayarlar, nakit_satirlari, nakit_hucreleri to authenticated;
grant usage, select on sequence gorevler_id_seq, bilgi_makaleleri_id_seq,
  nakit_satirlari_id_seq to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. ÖZET
-- ─────────────────────────────────────────────────────────────────────────────
select
  (select count(*) from gorevler)          as gorev,
  (select count(*) from bilgi_makaleleri)  as bilgi_makalesi,
  (select count(*) from nakit_satirlari)   as nakit_satiri;


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 7/7 · TEKNİK BİLGİ ↔ MÜŞTERİ BAĞLANTISI
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- 08 · Teknik bilgi ↔ müşteri bağlantısı
--
-- Bir teknik bilgi (ör. "Harness test prosedürü") birden çok müşteriye /
-- potansiyel müşteriye bağlanır. Satışçı görüşme ekranında firmayı seçince
-- bağlı bilgileri önünde görür.
--
-- Bağlantı ya bir potansiyele (leads) ya da doğrudan Cari'deki müşteriye
-- (companies) yapılır; ikisinden biri dolu olmalı.
-- Tekrar çalıştırılabilir (idempotent).
-- ============================================================================

create table if not exists bilgi_baglantilari (
  id          bigserial primary key,
  makale_id   bigint not null references bilgi_makaleleri(id) on delete cascade,
  lead_id     bigint references leads(id) on delete cascade,
  company_id  bigint references companies(id) on delete cascade,
  notu        text,                                  -- "neden önemli": satışçıya kısa ipucu
  created_by  uuid references app_users(id) default auth.uid(),
  created_at  timestamptz default now(),
  constraint bilgi_baglanti_hedef check (lead_id is not null or company_id is not null)
);
create unique index if not exists ux_bilgi_bag_lead on bilgi_baglantilari (makale_id, lead_id) where lead_id is not null;
create unique index if not exists ux_bilgi_bag_comp on bilgi_baglantilari (makale_id, company_id) where company_id is not null;
create index if not exists idx_bilgi_bag_lead on bilgi_baglantilari (lead_id);
create index if not exists idx_bilgi_bag_comp on bilgi_baglantilari (company_id);

-- Güvenlik: müşteri takibini VEYA teknik bilgiyi görebilen görür;
-- müşteri takibini ya da teknik bilgiyi düzenleyebilen bağlar / koparır.
alter table bilgi_baglantilari enable row level security;
drop policy if exists p_sel_bilgi_bag on bilgi_baglantilari;
create policy p_sel_bilgi_bag on bilgi_baglantilari for select to authenticated
  using (has_perm('crm','goruntule') or has_perm('bilgi','goruntule'));
drop policy if exists p_ins_bilgi_bag on bilgi_baglantilari;
create policy p_ins_bilgi_bag on bilgi_baglantilari for insert to authenticated
  with check (has_perm('crm','duzenle') or has_perm('bilgi','duzenle'));
drop policy if exists p_upd_bilgi_bag on bilgi_baglantilari;
create policy p_upd_bilgi_bag on bilgi_baglantilari for update to authenticated
  using (has_perm('crm','duzenle') or has_perm('bilgi','duzenle'))
  with check (has_perm('crm','duzenle') or has_perm('bilgi','duzenle'));
drop policy if exists p_del_bilgi_bag on bilgi_baglantilari;
create policy p_del_bilgi_bag on bilgi_baglantilari for delete to authenticated
  using (has_perm('crm','duzenle') or has_perm('bilgi','duzenle'));

grant select, insert, update, delete on bilgi_baglantilari to authenticated;
grant usage, select on sequence bilgi_baglantilari_id_seq to authenticated;

select (select count(*) from bilgi_baglantilari) as bilgi_baglantisi;


-- ══════════════════════════════════════════════════════════════════════════
-- BÖLÜM 8/8 · KASA
-- ══════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- 09 · Kasa (nakit kasa defteri)
--
-- Kasaya para girişi (ortak koyması, nakit tahsilat, açılış bakiyesi…) ve
-- açıklamalı gider çıkışı. Bakiye = girişler − çıkışlar.
--
-- Muhasebe ile ilişki (çift sayım olmasın, aynı kayıt iki kez yazılmasın):
--   • Kasa GİDERİ "muhasebeye işle" açıkken (varsayılan) trigger aynı anda
--     transactions'a tip='masraf', kaynak='kasa' bir kayıt açar, değişince
--     günceller, silinince siler. Mali Tablo gerçekleşen gideri buradan sayar.
--     Bu kayıtlar Muhasebe'de "Kasa" rozetiyle görünür, yalnız Kasa'dan
--     düzenlenir. Aynı gideri Muhasebe'ye ayrıca yazmaya gerek yok.
--   • Kasa GİRİŞİ muhasebeye yazılmaz: ortak parası gelir değildir, nakit
--     tahsilatın geliri zaten satış faturasıyla sayılır.
--
-- Yetki: Muhasebe modülü (goruntule/ekle/duzenle/sil).
-- Tekrar çalıştırılabilir (idempotent).
-- ============================================================================

alter table transactions add column if not exists kaynak text;   -- null = elle, 'kasa' = Kasa sayfasından

create table if not exists kasa_hareketleri (
  id             bigserial primary key,
  tarih          date not null default current_date,
  yon            text not null check (yon in ('giris','cikis')),
  tutar          numeric(16,2) not null check (tutar > 0),
  aciklama       text not null,
  kategori       text,
  project_id     bigint references projects(id) on delete set null,
  company_id     bigint references companies(id) on delete set null,
  belge_url      text,                     -- fiş / fatura fotoğrafı
  muhasebeye     boolean not null default true,  -- yalnız çıkışta anlamlı
  transaction_id bigint,                   -- trigger'ın açtığı muhasebe kaydı (FK yok: trigger yönetir)
  created_by     uuid references app_users(id) default auth.uid(),
  created_at     timestamptz default now()
);
create index if not exists idx_kasa_tarih on kasa_hareketleri (tarih desc, id desc);

-- Muhasebe kaydını kasa hareketiyle eşitle
create or replace function kasa_muhasebe_esitle() returns trigger
language plpgsql as $$
declare
  v_aciklama text;
  v_var      boolean;
begin
  if tg_op = 'DELETE' then
    if old.transaction_id is not null then
      delete from transactions where id = old.transaction_id and kaynak = 'kasa';
    end if;
    return old;
  end if;

  if new.yon = 'cikis' and new.muhasebeye then
    v_aciklama := 'Kasa · ' || coalesce(nullif(new.kategori, '') || ': ', '') || new.aciklama;
    v_var := new.transaction_id is not null
             and exists (select 1 from transactions where id = new.transaction_id);
    if v_var then
      update transactions set
        tarih = new.tarih, aciklama = v_aciklama, tutar = new.tutar, tutar_try = new.tutar,
        project_id = new.project_id, company_id = new.company_id, belge_url = new.belge_url
      where id = new.transaction_id;
    else
      insert into transactions (tip, yon, tarih, aciklama, tutar, cur, tutar_try, kdv_yuzde,
                                project_id, company_id, belge_url, odendi, kaynak, created_by)
      values ('masraf', 'alis', new.tarih, v_aciklama, new.tutar, 'TRY', new.tutar, 0,
              new.project_id, new.company_id, new.belge_url, true, 'kasa',
              (select id from app_users where id = new.created_by))
      returning id into new.transaction_id;
    end if;
  elsif new.transaction_id is not null then
    -- giriş'e çevrildi ya da "muhasebeye işle" kapatıldı → muhasebe kaydı kalkar
    delete from transactions where id = new.transaction_id and kaynak = 'kasa';
    new.transaction_id := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_kasa_esitle on kasa_hareketleri;
create trigger trg_kasa_esitle before insert or update on kasa_hareketleri
  for each row execute function kasa_muhasebe_esitle();
drop trigger if exists trg_kasa_sil on kasa_hareketleri;
create trigger trg_kasa_sil after delete on kasa_hareketleri
  for each row execute function kasa_muhasebe_esitle();

-- Güvenlik: Muhasebe yetkisi
alter table kasa_hareketleri enable row level security;
drop policy if exists p_sel_kasa on kasa_hareketleri;
create policy p_sel_kasa on kasa_hareketleri for select to authenticated
  using (has_perm('muhasebe','goruntule'));
drop policy if exists p_ins_kasa on kasa_hareketleri;
create policy p_ins_kasa on kasa_hareketleri for insert to authenticated
  with check (has_perm('muhasebe','ekle'));
drop policy if exists p_upd_kasa on kasa_hareketleri;
create policy p_upd_kasa on kasa_hareketleri for update to authenticated
  using (has_perm('muhasebe','duzenle')) with check (has_perm('muhasebe','duzenle'));
drop policy if exists p_del_kasa on kasa_hareketleri;
create policy p_del_kasa on kasa_hareketleri for delete to authenticated
  using (has_perm('muhasebe','sil'));

grant select, insert, update, delete on kasa_hareketleri to authenticated;
grant usage, select on sequence kasa_hareketleri_id_seq to authenticated;

select (select count(*) from kasa_hareketleri) as kasa_hareketi,
       (select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0)
          from kasa_hareketleri) as kasa_bakiyesi;


-- ============================================================================
-- YETKİLER — PostgREST'in (REST API) tabloları görebilmesi için.
-- Satır bazlı erişimi yine RLS politikaları belirler; bu yalnızca tablo düzeyi.
-- ============================================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables    in schema public to authenticated;
grant usage, select                on all sequences in schema public to authenticated;
grant execute                      on all functions in schema public to authenticated;

alter default privileges in schema public
  grant select, insert, update, delete on tables    to authenticated;
alter default privileges in schema public
  grant usage, select                  on sequences to authenticated;

-- ============================================================================
-- KURULUM ÖZETİ
-- ============================================================================
select
  (select count(*) from information_schema.tables
    where table_schema='public' and table_type='BASE TABLE')          as tablo,
  (select count(*) from information_schema.views
    where table_schema='public')                                      as gorunum,
  (select count(*) from roles)                                        as rol,
  (select count(*) from role_permissions)                             as yetki_kaydi,
  (select count(*) from material_categories)                          as malzeme_kategorisi,
  (select count(*) from warehouses)                                   as depo,
  (select count(*) from quality_checklists)                           as kalite_formu;
