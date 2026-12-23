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
