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
