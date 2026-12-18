-- Single initial baseline for a NEW, EMPTY Supabase project.
-- Consolidates the current schema changes in their original order.
-- Do not execute this SQL on an existing project; it would recreate objects.
-- Existing manually configured projects must mark this version as applied.
-- Includes the fixed notarial-act catalog, but no operational data.

-- >>> BEGIN 20261211162300_initial_schema.sql
create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create type public.notarial_document_type as enum ('EP', 'NC', 'TV');
create type public.notarial_document_status as enum (
  'Pendiente',
  'En trámite',
  'Observada',
  'Finalizada',
  'Anulada'
);
create type public.paper_face_side as enum ('Cara', 'Vuelta');

create table public.paper_batches (
  id uuid primary key default gen_random_uuid(),
  series text not null default '',
  college_start bigint not null check (college_start > 0),
  college_end bigint not null check (college_end >= college_start),
  private_start bigint not null check (private_start >= 0),
  private_end bigint not null check (private_end >= private_start),
  private_width integer not null check (private_width between 1 and 20),
  document_type public.notarial_document_type not null,
  detail text not null default '',
  responsible text not null,
  received_on date not null,
  allocated_faces integer not null default 0 check (allocated_faces >= 0),
  created_at timestamptz not null default now(),
  constraint paper_batches_range_lengths_match check (
    college_end - college_start = private_end - private_start
  ),
  constraint paper_batches_allocation_within_range check (
    allocated_faces <= (college_end - college_start + 1) * 2
  ),
  constraint paper_batches_college_ranges_do_not_overlap
    exclude using gist (int8range(college_start, college_end, '[]') with &&),
  constraint paper_batches_private_ranges_do_not_overlap
    exclude using gist (
      document_type with =,
      int8range(private_start, private_end, '[]') with &&
    )
);

create table public.notarial_documents (
  id uuid primary key default gen_random_uuid(),
  document_type public.notarial_document_type not null,
  document_number text not null,
  minute_number text,
  act text not null,
  buyer text not null,
  observations text not null default '',
  responsible text not null,
  phone text not null,
  request_number text,
  status public.notarial_document_status not null default 'Pendiente',
  irpe_ticket text,
  requested_faces integer check (requested_faces between 1 and 2000),
  created_at timestamptz not null default now(),
  assigned_at timestamptz,
  unique (document_type, document_number)
);

create table public.paper_face_allocations (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.notarial_documents(id) on delete restrict,
  batch_id uuid not null references public.paper_batches(id) on delete restrict,
  face_order integer not null check (face_order > 0),
  face_index integer not null check (face_index >= 0),
  college_number bigint not null,
  private_number bigint not null,
  private_width integer not null,
  side public.paper_face_side not null,
  created_at timestamptz not null default now(),
  unique (document_id, face_order),
  unique (batch_id, face_index),
  unique (college_number, side)
);

create index paper_batches_type_received_idx
  on public.paper_batches (document_type, received_on, created_at);
create index notarial_documents_created_idx
  on public.notarial_documents (created_at desc);
create index paper_face_allocations_document_idx
  on public.paper_face_allocations (document_id, face_order);

create or replace function public.complete_notarial_document(
  p_document_id uuid,
  p_request_number text,
  p_status public.notarial_document_status,
  p_irpe_ticket text,
  p_requested_faces integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_document public.notarial_documents%rowtype;
  v_batch public.paper_batches%rowtype;
  v_allocated integer;
  v_face_order integer;
  v_face_index integer;
  v_college_number bigint;
  v_private_number bigint;
  v_side public.paper_face_side;
begin
  if p_requested_faces is null or p_requested_faces < 1 or p_requested_faces > 2000 then
    raise exception 'La cantidad de caras debe estar entre 1 y 2000.';
  end if;

  select *
    into v_document
    from public.notarial_documents
   where id = p_document_id
   for update;

  if not found then
    raise exception 'No se encontró la escritura.';
  end if;

  select count(*)
    into v_allocated
    from public.paper_face_allocations
   where document_id = p_document_id;

  if v_allocated > 0 then
    if v_allocated <> p_requested_faces then
      raise exception 'La cantidad de caras no se puede cambiar después de asignar papel.';
    end if;

    update public.notarial_documents
       set request_number = nullif(trim(p_request_number), ''),
           status = p_status,
           irpe_ticket = nullif(trim(p_irpe_ticket), '')
     where id = p_document_id;
    return;
  end if;

  update public.notarial_documents
     set request_number = nullif(trim(p_request_number), ''),
         status = p_status,
         irpe_ticket = nullif(trim(p_irpe_ticket), ''),
         requested_faces = p_requested_faces,
         assigned_at = now()
   where id = p_document_id;

  for v_face_order in 1..p_requested_faces loop
    select *
      into v_batch
      from public.paper_batches
     where document_type = v_document.document_type
       and allocated_faces < (college_end - college_start + 1) * 2
     order by received_on, created_at, id
     limit 1
     for update;

    if not found then
      raise exception 'No hay papel disponible para el tipo %.', v_document.document_type;
    end if;

    v_face_index := v_batch.allocated_faces;
    v_college_number := v_batch.college_start + (v_face_index / 2);
    v_private_number := v_batch.private_start + (v_face_index / 2);
    v_side := case when mod(v_face_index, 2) = 0 then 'Cara' else 'Vuelta' end;

    update public.paper_batches
       set allocated_faces = allocated_faces + 1
     where id = v_batch.id;

    insert into public.paper_face_allocations (
      document_id,
      batch_id,
      face_order,
      face_index,
      college_number,
      private_number,
      private_width,
      side
    ) values (
      p_document_id,
      v_batch.id,
      v_face_order,
      v_face_index,
      v_college_number,
      v_private_number,
      v_batch.private_width,
      v_side
    );
  end loop;
end;
$$;

create or replace function public.register_notarial_document(
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_document_id uuid;
begin
  insert into public.notarial_documents (
    document_type,
    document_number,
    minute_number,
    act,
    buyer,
    responsible,
    phone
  ) values (
    p_document_type,
    trim(p_document_number),
    nullif(trim(p_minute_number), ''),
    trim(p_act),
    trim(p_buyer),
    trim(p_responsible),
    trim(p_phone)
  )
  returning id into v_document_id;

  perform public.complete_notarial_document(
    v_document_id,
    null,
    'Pendiente',
    null,
    p_requested_faces
  );
  return v_document_id;
end;
$$;

create or replace function public.update_notarial_document(
  p_document_id uuid,
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.notarial_documents
     set document_type = p_document_type,
         document_number = trim(p_document_number),
         minute_number = nullif(trim(p_minute_number), ''),
         act = trim(p_act),
         buyer = trim(p_buyer),
         responsible = trim(p_responsible),
         phone = trim(p_phone)
   where id = p_document_id;

  if not found then
    raise exception 'No se encontró la escritura.';
  end if;

  perform public.complete_notarial_document(
    p_document_id,
    null,
    'Pendiente',
    null,
    p_requested_faces
  );
end;
$$;

create or replace function public.register_notarial_document_with_observations(
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_document_id uuid;
begin
  v_document_id := public.register_notarial_document(
    p_document_type,
    p_document_number,
    p_minute_number,
    p_act,
    p_buyer,
    p_responsible,
    p_phone,
    p_requested_faces
  );

  update public.notarial_documents
     set observations = coalesce(nullif(trim(p_observations), ''), '')
   where id = v_document_id;

  return v_document_id;
end;
$$;

create or replace function public.update_notarial_document_with_observations(
  p_document_id uuid,
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.update_notarial_document(
    p_document_id,
    p_document_type,
    p_document_number,
    p_minute_number,
    p_act,
    p_buyer,
    p_responsible,
    p_phone,
    p_requested_faces
  );

  update public.notarial_documents
     set observations = coalesce(nullif(trim(p_observations), ''), '')
   where id = p_document_id;
end;
$$;

create or replace function public.complete_notarial_document_with_observations(
  p_document_id uuid,
  p_request_number text,
  p_status public.notarial_document_status,
  p_irpe_ticket text,
  p_observations text,
  p_requested_faces integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.complete_notarial_document(
    p_document_id,
    p_request_number,
    p_status,
    p_irpe_ticket,
    p_requested_faces
  );

  update public.notarial_documents
     set observations = coalesce(nullif(trim(p_observations), ''), '')
   where id = p_document_id;
end;
$$;

alter table public.paper_batches enable row level security;
alter table public.notarial_documents enable row level security;
alter table public.paper_face_allocations enable row level security;

-- Public demo policies only. Replace these with authenticated policies before storing real data.
create policy "Public demo can read paper batches"
  on public.paper_batches for select to anon using (true);
create policy "Public demo can add paper batches"
  on public.paper_batches for insert to anon with check (true);
create policy "Public demo can manage documents"
  on public.notarial_documents for select to anon using (true);
create policy "Public demo can add documents"
  on public.notarial_documents for insert to anon with check (true);
create policy "Public demo can update documents"
  on public.notarial_documents for update to anon using (true) with check (true);
create policy "Public demo can read allocations"
  on public.paper_face_allocations for select to anon using (true);

grant usage on type
  public.notarial_document_type,
  public.notarial_document_status,
  public.paper_face_side
  to anon;
grant select, insert on public.paper_batches to anon;
grant select, insert, update on public.notarial_documents to anon;
grant select on public.paper_face_allocations to anon;
grant execute on function public.complete_notarial_document(
  uuid, text, public.notarial_document_status, text, integer
) to anon;
grant execute on function public.register_notarial_document(
  public.notarial_document_type, text, text, text, text, text, text, integer
) to anon;
grant execute on function public.update_notarial_document(
  uuid, public.notarial_document_type, text, text, text, text, text, text, integer
) to anon;
grant execute on function public.register_notarial_document_with_observations(
  public.notarial_document_type, text, text, text, text, text, text, text, integer
) to anon;
grant execute on function public.update_notarial_document_with_observations(
  uuid, public.notarial_document_type, text, text, text, text, text, text, text, integer
) to anon;
grant execute on function public.complete_notarial_document_with_observations(
  uuid, text, public.notarial_document_status, text, text, integer
) to anon;
-- <<< END 20261211162300_initial_schema.sql

-- >>> BEGIN 20261217082200_auth_historical_records.sql
create table public.historical_records (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('documents', 'paper')),
  source_file text not null,
  source_sheet text not null,
  source_row integer not null check (source_row > 0),
  column_headers jsonb not null,
  raw_data jsonb not null,
  created_at timestamptz not null default now(),
  constraint historical_records_source_row_unique
    unique (section, source_file, source_sheet, source_row)
);

create index historical_records_lookup_idx
  on public.historical_records (section, source_sheet, source_row);

alter table public.paper_batches enable row level security;
alter table public.notarial_documents enable row level security;
alter table public.paper_face_allocations enable row level security;
alter table public.historical_records enable row level security;

drop policy if exists "Public demo can read paper batches" on public.paper_batches;
drop policy if exists "Public demo can add paper batches" on public.paper_batches;
drop policy if exists "Public demo can manage documents" on public.notarial_documents;
drop policy if exists "Public demo can add documents" on public.notarial_documents;
drop policy if exists "Public demo can update documents" on public.notarial_documents;
drop policy if exists "Public demo can read allocations" on public.paper_face_allocations;

create policy "Authenticated users can read paper batches"
  on public.paper_batches for select to authenticated using (true);
create policy "Authenticated users can add paper batches"
  on public.paper_batches for insert to authenticated with check (true);
create policy "Authenticated users can read documents"
  on public.notarial_documents for select to authenticated using (true);
create policy "Authenticated users can read allocations"
  on public.paper_face_allocations for select to authenticated using (true);
create policy "Authenticated users can manage historical records"
  on public.historical_records for all to authenticated
  using (true) with check (true);

revoke all on table
  public.paper_batches,
  public.notarial_documents,
  public.paper_face_allocations,
  public.historical_records
  from PUBLIC, anon;

grant select, insert on public.paper_batches to authenticated;
grant select on public.notarial_documents to authenticated;
grant select on public.paper_face_allocations to authenticated;
grant select, insert, update on public.historical_records to authenticated;

revoke all on type
  public.notarial_document_type,
  public.notarial_document_status,
  public.paper_face_side
  from PUBLIC, anon;
grant usage on type
  public.notarial_document_type,
  public.notarial_document_status,
  public.paper_face_side
  to authenticated;

revoke execute on function public.complete_notarial_document(
  uuid, text, public.notarial_document_status, text, integer
) from PUBLIC, anon;
revoke execute on function public.register_notarial_document(
  public.notarial_document_type, text, text, text, text, text, text, integer
) from PUBLIC, anon;
revoke execute on function public.update_notarial_document(
  uuid, public.notarial_document_type, text, text, text, text, text, text, integer
) from PUBLIC, anon;
revoke execute on function public.register_notarial_document_with_observations(
  public.notarial_document_type, text, text, text, text, text, text, text, integer
) from PUBLIC, anon;
revoke execute on function public.update_notarial_document_with_observations(
  uuid, public.notarial_document_type, text, text, text, text, text, text, text, integer
) from PUBLIC, anon;
revoke execute on function public.complete_notarial_document_with_observations(
  uuid, text, public.notarial_document_status, text, text, integer
) from PUBLIC, anon;

grant execute on function public.complete_notarial_document(
  uuid, text, public.notarial_document_status, text, integer
) to authenticated;
grant execute on function public.register_notarial_document(
  public.notarial_document_type, text, text, text, text, text, text, integer
) to authenticated;
grant execute on function public.update_notarial_document(
  uuid, public.notarial_document_type, text, text, text, text, text, text, integer
) to authenticated;
grant execute on function public.register_notarial_document_with_observations(
  public.notarial_document_type, text, text, text, text, text, text, text, integer
) to authenticated;
grant execute on function public.update_notarial_document_with_observations(
  uuid, public.notarial_document_type, text, text, text, text, text, text, text, integer
) to authenticated;
grant execute on function public.complete_notarial_document_with_observations(
  uuid, text, public.notarial_document_status, text, text, integer
) to authenticated;
-- <<< END 20261217082200_auth_historical_records.sql

-- >>> BEGIN 20261217090000_ep_atomic_numbering.sql
create table public.notarial_number_counters (
  id smallint primary key default 1 check (id = 1),
  last_document_number bigint not null check (last_document_number >= 0),
  last_minute_number bigint not null check (last_minute_number >= 0),
  updated_at timestamptz not null default now()
);

alter table public.notarial_number_counters enable row level security;
revoke all on table public.notarial_number_counters from PUBLIC, anon, authenticated;

create or replace function public.register_notarial_document(
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_document_id uuid;
begin
  if p_document_type = 'EP' then
    raise exception 'Las escrituras públicas deben registrarse con numeración automática.';
  end if;

  insert into public.notarial_documents (
    document_type,
    document_number,
    minute_number,
    act,
    buyer,
    responsible,
    phone
  ) values (
    p_document_type,
    trim(p_document_number),
    nullif(trim(p_minute_number), ''),
    trim(p_act),
    trim(p_buyer),
    trim(p_responsible),
    trim(p_phone)
  )
  returning id into v_document_id;

  perform public.complete_notarial_document(
    v_document_id,
    null,
    'Pendiente',
    null,
    p_requested_faces
  );
  return v_document_id;
end;
$$;

create or replace function public.update_notarial_document(
  p_document_id uuid,
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.notarial_documents%rowtype;
begin
  select *
    into v_existing
    from public.notarial_documents
   where id = p_document_id
   for update;

  if not found then
    raise exception 'No se encontró la escritura.';
  end if;

  if p_document_type = 'EP' or v_existing.document_type = 'EP' then
    if p_document_type <> v_existing.document_type
       or coalesce(trim(p_document_number), '') <> v_existing.document_number
       or coalesce(nullif(trim(p_minute_number), ''), '')
          <> coalesce(v_existing.minute_number, '') then
      raise exception 'La numeración de EP es automática y no se puede modificar.';
    end if;
  end if;

  update public.notarial_documents
     set document_type = p_document_type,
         document_number = trim(p_document_number),
         minute_number = nullif(trim(p_minute_number), ''),
         act = trim(p_act),
         buyer = trim(p_buyer),
         responsible = trim(p_responsible),
         phone = trim(p_phone)
   where id = p_document_id;

  perform public.complete_notarial_document(
    p_document_id,
    null,
    'Pendiente',
    null,
    p_requested_faces
  );
end;
$$;

create or replace function public.register_ep_document_with_numbering(
  p_has_minute boolean,
  p_act text,
  p_buyer text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_counters public.notarial_number_counters%rowtype;
  v_document_id uuid;
  v_document_number bigint;
  v_minute_number bigint;
begin
  if p_has_minute is null then
    raise exception 'Indica si la escritura tiene minuta.';
  end if;
  if p_requested_faces is null or p_requested_faces < 1 or p_requested_faces > 2000 then
    raise exception 'La cantidad de caras debe estar entre 1 y 2000.';
  end if;
  if nullif(trim(p_act), '') is null
     or nullif(trim(p_buyer), '') is null
     or nullif(trim(p_responsible), '') is null
     or nullif(trim(p_phone), '') is null then
    raise exception 'Completa los datos obligatorios de la escritura.';
  end if;

  select *
    into v_counters
    from public.notarial_number_counters
   where id = 1
   for update;

  if not found then
    raise exception 'Configura los últimos números de EP y minuta antes de registrar escrituras.';
  end if;

  v_document_number := v_counters.last_document_number + 1;
  if p_has_minute then
    v_minute_number := v_counters.last_minute_number + 1;
  end if;

  update public.notarial_number_counters
     set last_document_number = v_document_number,
         last_minute_number = case
           when p_has_minute then v_minute_number
           else last_minute_number
         end,
         updated_at = now()
   where id = 1;

  insert into public.notarial_documents (
    document_type,
    document_number,
    minute_number,
    act,
    buyer,
    observations,
    responsible,
    phone
  ) values (
    'EP',
    v_document_number::text,
    case when p_has_minute then v_minute_number::text else null end,
    trim(p_act),
    trim(p_buyer),
    coalesce(nullif(trim(p_observations), ''), ''),
    trim(p_responsible),
    trim(p_phone)
  )
  returning id into v_document_id;

  perform public.complete_notarial_document(
    v_document_id,
    null,
    'Pendiente',
    null,
    p_requested_faces
  );

  return v_document_id;
end;
$$;

revoke execute on function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, integer
) from PUBLIC, anon;
grant execute on function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, integer
) to authenticated;
-- <<< END 20261217090000_ep_atomic_numbering.sql

-- >>> BEGIN 20261218091500_notarial_registration_statuses.sql
alter type public.notarial_document_status add value if not exists 'ENVIADO';
alter type public.notarial_document_status add value if not exists 'INSCRITO';
alter type public.notarial_document_status add value if not exists 'OBSERVADO';
alter type public.notarial_document_status add value if not exists 'LIQUIDADO';
alter type public.notarial_document_status add value if not exists 'TACHADO';

drop function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, integer
);

create function public.register_ep_document_with_numbering(
  p_has_minute boolean,
  p_act text,
  p_buyer text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer,
  p_status public.notarial_document_status
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_counters public.notarial_number_counters%rowtype;
  v_document_id uuid;
  v_document_number bigint;
  v_minute_number bigint;
begin
  if p_has_minute is null then
    raise exception 'Indica si la escritura tiene minuta.';
  end if;
  if p_requested_faces is null or p_requested_faces < 1 or p_requested_faces > 2000 then
    raise exception 'La cantidad de caras debe estar entre 1 y 2000.';
  end if;
  if nullif(trim(p_act), '') is null
     or nullif(trim(p_buyer), '') is null
     or nullif(trim(p_responsible), '') is null
     or nullif(trim(p_phone), '') is null
     or p_status is null then
    raise exception 'Completa los datos obligatorios de la escritura.';
  end if;
  if p_status::text not in ('ENVIADO', 'INSCRITO', 'OBSERVADO', 'LIQUIDADO', 'TACHADO') then
    raise exception 'El estado seleccionado no es válido.';
  end if;

  select *
    into v_counters
    from public.notarial_number_counters
   where id = 1
   for update;

  if not found then
    raise exception 'Configura los últimos números de EP y minuta antes de registrar escrituras.';
  end if;

  v_document_number := v_counters.last_document_number + 1;
  if p_has_minute then
    v_minute_number := v_counters.last_minute_number + 1;
  end if;

  update public.notarial_number_counters
     set last_document_number = v_document_number,
         last_minute_number = case
           when p_has_minute then v_minute_number
           else last_minute_number
         end,
         updated_at = now()
   where id = 1;

  insert into public.notarial_documents (
    document_type,
    document_number,
    minute_number,
    act,
    buyer,
    observations,
    responsible,
    phone
  ) values (
    'EP',
    v_document_number::text,
    case when p_has_minute then v_minute_number::text else null end,
    trim(p_act),
    trim(p_buyer),
    coalesce(nullif(trim(p_observations), ''), ''),
    trim(p_responsible),
    trim(p_phone)
  )
  returning id into v_document_id;

  perform public.complete_notarial_document(
    v_document_id,
    null,
    p_status,
    null,
    p_requested_faces
  );

  return v_document_id;
end;
$$;

create or replace function public.register_notarial_document_with_status(
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_buyer text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer,
  p_status public.notarial_document_status
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_document_id uuid;
begin
  if p_document_type = 'EP' then
    raise exception 'Las escrituras públicas deben registrarse con numeración automática.';
  end if;
  if p_status is null then
    raise exception 'Selecciona el estado del documento.';
  end if;
  if p_status::text not in ('ENVIADO', 'INSCRITO', 'OBSERVADO', 'LIQUIDADO', 'TACHADO') then
    raise exception 'El estado seleccionado no es válido.';
  end if;

  v_document_id := public.register_notarial_document_with_observations(
    p_document_type,
    p_document_number,
    p_minute_number,
    p_act,
    p_buyer,
    p_observations,
    p_responsible,
    p_phone,
    p_requested_faces
  );

  perform public.complete_notarial_document(
    v_document_id,
    null,
    p_status,
    null,
    p_requested_faces
  );

  return v_document_id;
end;
$$;

revoke execute on function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, integer, public.notarial_document_status
) from PUBLIC, anon;
grant execute on function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, integer, public.notarial_document_status
) to authenticated;

revoke execute on function public.register_notarial_document_with_status(
  public.notarial_document_type, text, text, text, text, text, text, text, integer,
  public.notarial_document_status
) from PUBLIC, anon;
grant execute on function public.register_notarial_document_with_status(
  public.notarial_document_type, text, text, text, text, text, text, text, integer,
  public.notarial_document_status
) to authenticated;
-- <<< END 20261218091500_notarial_registration_statuses.sql

-- >>> BEGIN 20261218093000_notarial_act_catalog.sql
create table public.notarial_acts (
  code text primary key,
  name text not null unique,
  active boolean not null default true
);

alter table public.notarial_acts enable row level security;
create policy "Authenticated users can read notarial acts"
  on public.notarial_acts for select to authenticated using (true);
revoke all on table public.notarial_acts from PUBLIC, anon, authenticated;
grant select on public.notarial_acts to authenticated;

insert into public.notarial_acts (code, name) values
  ('ACT-001', 'ACLARACIÓN DE ESCRITURA PÚBLICA'),
  ('ACT-002', 'ACTA DE RECTIFICACIÓN PROTOCOLAR'),
  ('ACT-003', 'ADENDA A ESCRITURA PÚBLICA'),
  ('ACT-004', 'ADJUDICACIÓN DE INMUEBLE'),
  ('ACT-005', 'AMPLIACIÓN DE ANTICRESIS'),
  ('ACT-006', 'AMPLIACIÓN DE HIPOTECA'),
  ('ACT-007', 'AMPLIACIÓN DE MUTUO ANTICRÉTICO'),
  ('ACT-008', 'AMPLIACIÓN DE MUTUO CON GARANTÍA HIPOTECARIA'),
  ('ACT-009', 'AMPLIACIÓN DE USUFRUCTO'),
  ('ACT-010', 'ANTICIPO DE LEGÍTIMA'),
  ('ACT-011', 'AUMENTO DE CAPITAL'),
  ('ACT-012', 'AUTORIZACIÓN DE USO DE TERRENO SUPERFICIAL'),
  ('ACT-013', 'BLOQUEO REGISTRAL'),
  ('ACT-014', 'CANCELACIÓN DE CLÁUSULA RESOLUTORIA'),
  ('ACT-015', 'CANCELACIÓN DE MUTUO Y LEVANTAMIENTO DE HIPOTECA'),
  ('ACT-016', 'CANCELACIÓN DE PRECIO Y LEVANTAMIENTO DE HIPOTECA LEGAL'),
  ('ACT-017', 'CANCELACIÓN Y LEVANTAMIENTO DE CARGA'),
  ('ACT-018', 'CESIÓN DE DERECHOS'),
  ('ACT-019', 'CESIÓN DE POSICIÓN CONTRACTUAL'),
  ('ACT-020', 'CESIÓN DE USO'),
  ('ACT-021', 'CESE DE UNIÓN DE HECHO'),
  ('ACT-022', 'COMPRA DE BIEN FUTURO'),
  ('ACT-023', 'COMPRAVENTA DE ACCIONES Y DERECHOS DE INMUEBLE'),
  ('ACT-024', 'COMPRAVENTA DE ACCIONES Y DERECHOS SOBRE BIEN MUEBLE'),
  ('ACT-025', 'COMPRAVENTA DE BIEN INMUEBLE'),
  ('ACT-026', 'COMPRAVENTA DE BIEN MUEBLE'),
  ('ACT-027', 'COMPRAVENTA CON HIPOTECA'),
  ('ACT-028', 'COMPROMISO DE COMPRAVENTA'),
  ('ACT-029', 'COMPROMISO DE CONTRATAR'),
  ('ACT-030', 'CONDONACIÓN DE DEUDA Y LEVANTAMIENTO DE CARGA'),
  ('ACT-031', 'CONTRATO DE ANTICRESIS'),
  ('ACT-032', 'CONSTITUCIÓN DE ASOCIACIÓN'),
  ('ACT-033', 'CONSTITUCIÓN DE COMITÉ'),
  ('ACT-034', 'CONSTITUCIÓN DE CONSORCIO'),
  ('ACT-035', 'CONSTITUCIÓN DE DERECHO DE SERVIDUMBRE'),
  ('ACT-036', 'CONSTITUCIÓN DE EMPRESA'),
  ('ACT-037', 'CONSTITUCIÓN DE FUNDACIÓN'),
  ('ACT-038', 'CONSTITUCIÓN DE GARANTÍA HIPOTECARIA'),
  ('ACT-039', 'CONSTITUCIÓN DE GARANTÍA MOBILIARIA'),
  ('ACT-040', 'CONTRATO DE ARRENDAMIENTO'),
  ('ACT-041', 'CONTRATO DE ASOCIACIÓN EN PARTICIPACIÓN'),
  ('ACT-042', 'CONTRATO DE CESIÓN MINERA'),
  ('ACT-043', 'CONTRATO DE EXPLOTACIÓN MINERA'),
  ('ACT-044', 'CONTRATO DE LOCACIÓN DE SERVICIOS'),
  ('ACT-045', 'CONTRATO DE OBLIGACIONES DE HACER Y NO HACER'),
  ('ACT-046', 'DACIÓN EN PAGO'),
  ('ACT-047', 'DELEGACIÓN DE FACULTADES Y PODER'),
  ('ACT-048', 'DESIGNACIÓN DE APOYO Y SALVAGUARDIAS'),
  ('ACT-049', 'DETERMINACIÓN DE ÁREA, LINDEROS Y MEDIDAS PERIMÉTRICAS'),
  ('ACT-050', 'DISOLUCIÓN Y LIQUIDACIÓN DE EMPRESA'),
  ('ACT-051', 'DIVISIÓN Y PARTICIÓN DE BIENES INMUEBLES'),
  ('ACT-052', 'DONACIÓN'),
  ('ACT-053', 'ELECCIÓN DE RÉGIMEN PATRIMONIAL'),
  ('ACT-054', 'INMOVILIZACIÓN TEMPORAL DE BIEN INMUEBLE'),
  ('ACT-055', 'MANDATO CON REPRESENTACIÓN'),
  ('ACT-056', 'MANDATO SIN REPRESENTACIÓN'),
  ('ACT-057', 'MODIFICACIÓN DE ESTATUTO'),
  ('ACT-058', 'NOMBRAMIENTO Y REMOCIÓN DE PERSONA JURÍDICA'),
  ('ACT-059', 'OTORGAMIENTO DE PODER'),
  ('ACT-060', 'PERMUTA'),
  ('ACT-061', 'RATIFICACIÓN DE ESCRITURA PÚBLICA'),
  ('ACT-062', 'RECONOCIMIENTO DE DEUDA'),
  ('ACT-063', 'RECONOCIMIENTO DE DERECHO DE PROPIEDAD'),
  ('ACT-064', 'RECONOCIMIENTO DE PATERNIDAD'),
  ('ACT-065', 'RECTIFICACIÓN DE CALIDAD DE BIEN'),
  ('ACT-066', 'RECTIFICACIÓN DE ESTADO CIVIL'),
  ('ACT-067', 'RENUNCIA DE DERECHO DE USUFRUCTO'),
  ('ACT-068', 'RENUNCIA DE HERENCIA'),
  ('ACT-069', 'RENUNCIA UNILATERAL DE ÁREA DE TERRENO RÚSTICO'),
  ('ACT-070', 'RESOLUCIÓN DE CONTRATO'),
  ('ACT-071', 'REVOCATORIA DE DESIGNACIÓN DE APOYO Y SALVAGUARDIAS'),
  ('ACT-072', 'REVOCATORIA DE PODER'),
  ('ACT-073', 'SEPARACIÓN DE PATRIMONIO'),
  ('ACT-074', 'SUSTITUCIÓN DE RÉGIMEN PATRIMONIAL'),
  ('ACT-075', 'TRANSACCIÓN EXTRAJUDICIAL'),
  ('ACT-076', 'TRANSFERENCIA DE ACCIONES'),
  ('ACT-077', 'TRANSFERENCIA DE CONCESIÓN MINERA'),
  ('ACT-078', 'TRANSFERENCIA DE DERECHOS DE POSESIÓN'),
  ('ACT-079', 'TRANSFERENCIA DE DERECHOS DE TITULAR'),
  ('ACT-080', 'TRANSFERENCIA DE PARTICIPACIONES'),
  ('ACT-081', 'TRANSFORMACIÓN DE EIRL A SAC');

alter table public.notarial_documents
  add column act_code text references public.notarial_acts(code);

drop function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, integer, public.notarial_document_status
);

create function public.register_ep_document_with_numbering(
  p_has_minute boolean,
  p_act_code text,
  p_act text,
  p_buyer text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer,
  p_status public.notarial_document_status
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_counters public.notarial_number_counters%rowtype;
  v_document_id uuid;
  v_document_number bigint;
  v_minute_number bigint;
  v_act_code text := nullif(trim(p_act_code), '');
  v_act text := trim(p_act);
begin
  if p_has_minute is null then
    raise exception 'Indica si la escritura tiene minuta.';
  end if;
  if p_requested_faces is null or p_requested_faces < 1 or p_requested_faces > 2000 then
    raise exception 'La cantidad de caras debe estar entre 1 y 2000.';
  end if;
  if p_status is null
     or p_status::text not in ('ENVIADO', 'INSCRITO', 'OBSERVADO', 'LIQUIDADO', 'TACHADO') then
    raise exception 'El estado seleccionado no es válido.';
  end if;
  if v_act_code is not null then
    select name
      into v_act
      from public.notarial_acts
     where code = v_act_code
       and active;
    if not found then
      raise exception 'El código de acto seleccionado no existe o está inactivo.';
    end if;
  end if;
  if nullif(v_act, '') is null
     or nullif(trim(p_buyer), '') is null
     or nullif(trim(p_responsible), '') is null
     or nullif(trim(p_phone), '') is null then
    raise exception 'Completa los datos obligatorios de la escritura.';
  end if;

  select *
    into v_counters
    from public.notarial_number_counters
   where id = 1
   for update;
  if not found then
    raise exception 'Configura los últimos números de EP y minuta antes de registrar escrituras.';
  end if;

  v_document_number := v_counters.last_document_number + 1;
  if p_has_minute then
    v_minute_number := v_counters.last_minute_number + 1;
  end if;

  update public.notarial_number_counters
     set last_document_number = v_document_number,
         last_minute_number = case
           when p_has_minute then v_minute_number
           else last_minute_number
         end,
         updated_at = now()
   where id = 1;

  insert into public.notarial_documents (
    document_type,
    document_number,
    minute_number,
    act,
    act_code,
    buyer,
    observations,
    responsible,
    phone
  ) values (
    'EP',
    v_document_number::text,
    case when p_has_minute then v_minute_number::text else null end,
    v_act,
    v_act_code,
    trim(p_buyer),
    coalesce(nullif(trim(p_observations), ''), ''),
    trim(p_responsible),
    trim(p_phone)
  )
  returning id into v_document_id;

  perform public.complete_notarial_document(
    v_document_id,
    null,
    p_status,
    null,
    p_requested_faces
  );
  return v_document_id;
end;
$$;

create or replace function public.update_notarial_document_with_act_code(
  p_document_id uuid,
  p_document_type public.notarial_document_type,
  p_document_number text,
  p_minute_number text,
  p_act text,
  p_act_code text,
  p_observations text,
  p_responsible text,
  p_phone text,
  p_requested_faces integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_act_code text := nullif(trim(p_act_code), '');
  v_act text := trim(p_act);
  v_existing_status public.notarial_document_status;
begin
  select status
    into v_existing_status
    from public.notarial_documents
   where id = p_document_id
   for update;
  if not found then
    raise exception 'No se encontró la escritura.';
  end if;

  if v_act_code is not null then
    select name
      into v_act
      from public.notarial_acts
     where code = v_act_code
       and active;
    if not found then
      raise exception 'El código de acto seleccionado no existe o está inactivo.';
    end if;
  end if;
  if nullif(v_act, '') is null then
    raise exception 'Ingresa o selecciona un acto.';
  end if;

  perform public.update_notarial_document_with_observations(
    p_document_id,
    p_document_type,
    p_document_number,
    p_minute_number,
    v_act,
    p_observations,
    p_responsible,
    p_phone,
    p_requested_faces
  );

  update public.notarial_documents
     set act_code = v_act_code,
         status = v_existing_status
   where id = p_document_id;
end;
$$;

revoke execute on function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, text, integer, public.notarial_document_status
) from PUBLIC, anon;
grant execute on function public.register_ep_document_with_numbering(
  boolean, text, text, text, text, text, text, integer, public.notarial_document_status
) to authenticated;

revoke execute on function public.update_notarial_document_with_act_code(
  uuid, public.notarial_document_type, text, text, text, text, text, text, text, integer
) from PUBLIC, anon;
grant execute on function public.update_notarial_document_with_act_code(
  uuid, public.notarial_document_type, text, text, text, text, text, text, text, integer
) to authenticated;
-- <<< END 20261218093000_notarial_act_catalog.sql

-- >>> BEGIN 20261218110000_realtime_allocation_updates.sql
do $$
begin
  if not exists (
    select 1
      from pg_publication
     where pubname = 'supabase_realtime'
  ) then
    raise exception 'No existe la publicación supabase_realtime requerida para actualizar reservas en tiempo real.';
  end if;

  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'notarial_documents'
  ) then
    execute 'alter publication supabase_realtime add table public.notarial_documents';
  end if;

  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'paper_batches'
  ) then
    execute 'alter publication supabase_realtime add table public.paper_batches';
  end if;
end;
$$;
-- <<< END 20261218110000_realtime_allocation_updates.sql

-- >>> BEGIN 20261218112600_replace_historical_import.sql
create or replace function public.replace_historical_records(
  p_section text,
  p_records jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  imported_count integer;
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.'
      using errcode = '42501';
  end if;

  if p_section is null or p_section not in ('documents', 'paper') then
    raise exception 'Sección de historial no válida.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(p_records) is distinct from 'array' then
    raise exception 'Las filas del historial deben enviarse como una lista.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_records) = 0 then
    raise exception 'No se puede reemplazar el historial con una lista vacía.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_records) as incoming(
      source_file text,
      source_sheet text,
      source_row integer,
      column_headers jsonb,
      raw_data jsonb
    )
    where incoming.source_file is null
      or btrim(incoming.source_file) = ''
      or incoming.source_sheet is null
      or btrim(incoming.source_sheet) = ''
      or incoming.source_row is null
      or incoming.source_row <= 0
      or jsonb_typeof(incoming.column_headers) is distinct from 'array'
      or jsonb_typeof(incoming.raw_data) is distinct from 'array'
  ) then
    raise exception 'El archivo contiene filas históricas no válidas.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('historical_records:' || p_section, 0)
  );

  delete from public.historical_records
  where section = p_section;

  insert into public.historical_records (
    section,
    source_file,
    source_sheet,
    source_row,
    column_headers,
    raw_data
  )
  select
    p_section,
    incoming.source_file,
    incoming.source_sheet,
    incoming.source_row,
    incoming.column_headers,
    incoming.raw_data
  from jsonb_to_recordset(p_records) as incoming(
    source_file text,
    source_sheet text,
    source_row integer,
    column_headers jsonb,
    raw_data jsonb
  );

  get diagnostics imported_count = row_count;
  return imported_count;
end;
$function$;

revoke all on function public.replace_historical_records(text, jsonb)
  from public, anon;
grant execute on function public.replace_historical_records(text, jsonb)
  to authenticated;
-- <<< END 20261218112600_replace_historical_import.sql
