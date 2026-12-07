begin;

alter table public.notarial_documents
  add column if not exists observations text not null default '';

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

grant execute on function public.register_notarial_document_with_observations(
  public.notarial_document_type, text, text, text, text, text, text, text, integer
) to anon;
grant execute on function public.update_notarial_document_with_observations(
  uuid, public.notarial_document_type, text, text, text, text, text, text, text, integer
) to anon;
grant execute on function public.complete_notarial_document_with_observations(
  uuid, text, public.notarial_document_status, text, text, integer
) to anon;

commit;
