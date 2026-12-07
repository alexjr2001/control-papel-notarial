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
