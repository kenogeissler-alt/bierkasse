-- Bierkasse: Datenbankschema für Supabase (im SQL-Editor ausführen)

create table mitglieder (
  id bigint generated always as identity primary key,
  name text not null,
  biername text,
  email text unique,
  gruppe text not null check (gruppe in ('Bursch','Fuchs','Philister','Gast')),
  aktiv boolean not null default true
);

create table preise (
  id bigint generated always as identity primary key,
  gueltig_ab date not null unique,
  bier numeric(6,2) not null,     -- Bier, auch alkoholfrei
  andere numeric(6,2) not null    -- andere Getränke
);
insert into preise (gueltig_ab, bier, andere) values ('2025-04-25', 1.10, 0.60);

create table buchungen (
  id bigint generated always as identity primary key,
  mitglied_id bigint not null references mitglieder(id) on delete cascade,
  datum date not null default current_date,
  typ text not null check (typ in ('striche','einzahlung','zinsen','uebertrag','druck','sonstiges')),
  bier int not null default 0,
  andere int not null default 0,
  betrag numeric(10,2) not null,  -- positiv = Guthaben, negativ = Schulden
  text text,
  erstellt_von uuid default auth.uid(),
  erstellt_am timestamptz not null default now()
);
create index on buchungen (mitglied_id, datum);

-- Couleurbesuche und Kneipen/Events, getrennt abgerechnet
create table abrechnungen (
  id bigint generated always as identity primary key,
  art text not null check (art in ('couleur','event')),
  datum date not null,
  name text not null,             -- Verbindung bzw. Veranstaltung
  bier int not null default 0,
  andere int not null default 0,
  faesser numeric(10,2),          -- Fasskosten (Events)
  betrag numeric(10,2) not null,  -- negativ = offener Betrag
  rechnung_am date,
  ueberwiesen numeric(10,2),
  ueberwiesen_am date,
  anmerkung text,
  erstellt_von uuid default auth.uid()
);

-- Rollen: admin = Bierkassier, kassier = darf buchen, mitglied = sieht nur eigenes Konto
create table rollen (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  rolle text not null default 'mitglied' check (rolle in ('admin','kassier','mitglied'))
);

create or replace function meine_rolle() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select rolle from rollen where user_id = auth.uid()), 'keine')
$$;
create or replace function darf_buchen() returns boolean language sql stable as $$
  select meine_rolle() in ('admin','kassier')
$$;
create or replace function mein_mitglied() returns bigint language sql stable security definer set search_path = public as $$
  select m.id from mitglieder m join rollen r on lower(r.email) = lower(m.email) where r.user_id = auth.uid()
$$;

-- Neuer Login: Rolle 'mitglied' anlegen, wenn die E-Mail in der Mitgliederliste steht
create or replace function neuer_login() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from mitglieder where lower(email) = lower(new.email)) then
    insert into rollen (user_id, email) values (new.id, new.email) on conflict do nothing;
  end if;
  return new;
end $$;
create trigger auf_neuen_login after insert on auth.users for each row execute function neuer_login();

create view salden with (security_invoker = true) as
  select m.*, coalesce(sum(b.betrag), 0)::numeric(10,2) as saldo, max(b.datum) as letzte_buchung
  from mitglieder m left join buchungen b on b.mitglied_id = m.id
  group by m.id;

alter table mitglieder enable row level security;
alter table preise enable row level security;
alter table buchungen enable row level security;
alter table abrechnungen enable row level security;
alter table rollen enable row level security;

create policy lesen on mitglieder for select using (darf_buchen() or id = mein_mitglied());
create policy schreiben on mitglieder for all using (darf_buchen()) with check (darf_buchen());
create policy lesen on buchungen for select using (darf_buchen() or mitglied_id = mein_mitglied());
create policy schreiben on buchungen for all using (darf_buchen()) with check (darf_buchen());
create policy lesen on abrechnungen for select using (darf_buchen());
create policy schreiben on abrechnungen for all using (darf_buchen()) with check (darf_buchen());
create policy lesen on preise for select using (auth.uid() is not null);
create policy schreiben on preise for all using (meine_rolle() = 'admin') with check (meine_rolle() = 'admin');
create policy lesen on rollen for select using (user_id = auth.uid() or meine_rolle() = 'admin');
create policy schreiben on rollen for all using (meine_rolle() = 'admin') with check (meine_rolle() = 'admin');

-- Bankverbindung für Mahnungen; nur für angemeldete Nutzer lesbar
create table einstellungen (schluessel text primary key, wert text not null);
alter table einstellungen enable row level security;
create policy lesen on einstellungen for select using (auth.uid() is not null);
create policy schreiben on einstellungen for all using (meine_rolle() = 'admin') with check (meine_rolle() = 'admin');
-- Nach dem Anlegen im SQL-Editor mit echten Werten füllen:
-- insert into einstellungen values ('kontoinhaber','...'),('iban','...'),('bic','...'),('bank','...');
revoke execute on function neuer_login() from anon, authenticated, public;
revoke execute on function meine_rolle(), mein_mitglied(), darf_buchen() from anon, public;
grant execute on function meine_rolle(), mein_mitglied(), darf_buchen() to authenticated;

-- Persönliche Konto-Links (Ansicht ohne Anmeldung)
alter table mitglieder add column zugangscode text unique not null default replace(gen_random_uuid()::text, '-', '');
create or replace function konto_per_code(code text) returns json
language sql stable security definer set search_path = public as $$
  select case when m.id is null then null else json_build_object(
    'name', m.name, 'biername', m.biername, 'gruppe', m.gruppe,
    'saldo', coalesce((select sum(betrag) from buchungen where mitglied_id = m.id), 0),
    'buchungen', coalesce((select json_agg(json_build_object('datum', datum, 'typ', typ, 'bier', bier, 'andere', andere, 'betrag', betrag, 'text', text) order by datum, id)
                  from buchungen where mitglied_id = m.id), '[]'::json),
    'bank', (select json_object_agg(schluessel, wert) from einstellungen)
  ) end
  from (select * from mitglieder where zugangscode = code and length(code) >= 32) m
$$;
revoke execute on function konto_per_code(text) from public;
grant execute on function konto_per_code(text) to anon, authenticated;
create or replace function neuer_zugangscode(mid bigint) returns text
language plpgsql security definer set search_path = public as $$
declare c text := replace(gen_random_uuid()::text, '-', '');
begin
  if not darf_buchen() then raise exception 'nicht erlaubt'; end if;
  update mitglieder set zugangscode = c where id = mid;
  return c;
end $$;
revoke execute on function neuer_zugangscode(bigint) from public, anon;
grant execute on function neuer_zugangscode(bigint) to authenticated;

-- Überweisungen melden (über Konto-Link) und durch Kassier bestätigen
create table meldungen (
  id bigint generated always as identity primary key,
  mitglied_id bigint not null references mitglieder(id) on delete cascade,
  datum date not null,
  betrag numeric(10,2) not null check (betrag > 0 and betrag <= 2000),
  text text,
  status text not null default 'offen' check (status in ('offen','bestaetigt','abgelehnt')),
  erstellt_am timestamptz not null default now(),
  bearbeitet_von uuid
);
alter table meldungen enable row level security;
create policy lesen on meldungen for select using (darf_buchen());
create policy schreiben on meldungen for all using (darf_buchen()) with check (darf_buchen());
create or replace function melde_ueberweisung(code text, datum date, betrag numeric, notiz text) returns void
language plpgsql security definer set search_path = public as $$
declare mid bigint;
begin
  select id into mid from mitglieder where zugangscode = code and length(code) >= 32;
  if mid is null then raise exception 'Ungültiger Link'; end if;
  if (select count(*) from meldungen where mitglied_id = mid and status = 'offen') >= 5 then
    raise exception 'Es gibt schon 5 offene Meldungen. Bitte warte, bis der Bierkassier sie bestätigt.';
  end if;
  insert into meldungen (mitglied_id, datum, betrag, text) values (mid, datum, round(betrag, 2), left(notiz, 200));
end $$;
revoke execute on function melde_ueberweisung(text, date, numeric, text) from public;
grant execute on function melde_ueberweisung(text, date, numeric, text) to anon, authenticated;
create or replace function bestaetige_meldung(mid bigint) returns void
language plpgsql security definer set search_path = public as $$
declare m meldungen;
begin
  if not darf_buchen() then raise exception 'nicht erlaubt'; end if;
  select * into m from meldungen where id = mid and status = 'offen' for update;
  if m.id is null then raise exception 'Meldung nicht offen'; end if;
  insert into buchungen (mitglied_id, datum, typ, betrag, text) values (m.mitglied_id, m.datum, 'einzahlung', m.betrag, coalesce('Überweisung ' || nullif(m.text, ''), 'Überweisung'));
  update meldungen set status = 'bestaetigt', bearbeitet_von = auth.uid() where id = mid;
end $$;
revoke execute on function bestaetige_meldung(bigint) from public, anon;
grant execute on function bestaetige_meldung(bigint) to authenticated;
-- konto_per_code mit Meldungen (ersetzt die Version oben)
create or replace function konto_per_code(code text) returns json
language sql stable security definer set search_path = public as $$
  select case when m.id is null then null else json_build_object(
    'name', m.name, 'biername', m.biername, 'gruppe', m.gruppe,
    'saldo', coalesce((select sum(betrag) from buchungen where mitglied_id = m.id), 0),
    'buchungen', coalesce((select json_agg(json_build_object('datum', datum, 'typ', typ, 'bier', bier, 'andere', andere, 'betrag', betrag, 'text', text) order by datum, id)
                  from buchungen where mitglied_id = m.id), '[]'::json),
    'meldungen', coalesce((select json_agg(json_build_object('datum', datum, 'betrag', betrag, 'status', status) order by erstellt_am desc)
                  from meldungen where mitglied_id = m.id and erstellt_am > now() - interval '60 days'), '[]'::json),
    'bank', (select json_object_agg(schluessel, wert) from einstellungen)
  ) end
  from (select * from mitglieder where zugangscode = code and length(code) >= 32) m
$$;

-- Rechnungen für Veranstaltungen / Couleurbesuche
alter table abrechnungen add column fass_anzahl int, add column fass_preis numeric(10,2), add column fass_text text, add column rechnung_nr int;
create sequence if not exists rechnung_nr_seq start 1;
create or replace function rechnungsnummer(aid bigint) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not darf_buchen() then raise exception 'nicht erlaubt'; end if;
  select rechnung_nr into n from abrechnungen where id = aid;
  if n is null then
    n := nextval('rechnung_nr_seq');
    update abrechnungen set rechnung_nr = n where id = aid;
  end if;
  return n;
end $$;
revoke execute on function rechnungsnummer(bigint) from public, anon;
grant execute on function rechnungsnummer(bigint) to authenticated;
-- Einstellungen: rechnung_empfaenger (Komma-Liste), unterschrift

-- Automatische Monatszinsen: am 25. jedes Monats um 05:00 UTC auf alle negativen Salden aktiver Mitglieder
create extension if not exists pg_cron;
insert into einstellungen (schluessel, wert) values ('zins_prozent', '20') on conflict (schluessel) do nothing;
create or replace function public.buche_monatszinsen() returns integer
language plpgsql security definer set search_path = public as $$
declare
  pct numeric := coalesce((select wert::numeric from einstellungen where schluessel = 'zins_prozent'), 20);
  n integer;
begin
  insert into buchungen (mitglied_id, datum, typ, betrag, text)
  select s.id, current_date, 'zinsen', round(s.saldo * pct / 100, 2), 'ZINSEN ' || pct || ' % (automatisch)'
  from salden s
  where s.aktiv and s.saldo < 0 and round(s.saldo * pct / 100, 2) < 0
    and not exists (select 1 from buchungen b where b.mitglied_id = s.id and b.typ = 'zinsen'
                    and b.text like '%(automatisch)' and date_trunc('month', b.datum) = date_trunc('month', current_date));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.buche_monatszinsen() from public, anon, authenticated;
select cron.schedule('monatszinsen', '0 5 25 * *', 'select public.buche_monatszinsen()');

-- Konto-Link-Aufrufe zählen (konto_per_code wurde dafür auf plpgsql/volatile umgestellt, siehe Supabase-Migration konto_link_aufrufe)
alter table mitglieder add column if not exists link_zuerst timestamptz, add column if not exists link_zuletzt timestamptz, add column if not exists link_aufrufe integer not null default 0;
