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
