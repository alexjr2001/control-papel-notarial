-- Optional sample data for a fresh, empty Supabase project.
-- Safe to run once: it does not change or add data when either table is non-empty.
do $$
declare
  v_ep_id uuid;
  v_nc_id uuid;
  v_tv_id uuid;
begin
  if exists (select 1 from public.paper_batches)
     or exists (select 1 from public.notarial_documents)
     or exists (select 1 from public.notarial_number_counters) then
    raise notice 'La base ya contiene datos. No se agregaron ejemplos.';
    return;
  end if;

  insert into public.paper_batches (
    series,
    college_start,
    college_end,
    private_start,
    private_end,
    private_width,
    document_type,
    detail,
    responsible,
    received_on
  ) values
    ('B-DEMO-EP', 6151301, 6151350, 17801, 17850, 6, 'EP', 'EP', 'EQUIPO DEMO', '2026-12-01'),
    ('B-DEMO-NC', 6151351, 6151400, 31001, 31050, 6, 'NC', 'NC', 'EQUIPO DEMO', '2026-12-01'),
    ('B-DEMO-TV', 6151401, 6151450, 2401, 2450, 6, 'TV', 'TV', 'EQUIPO DEMO', '2026-12-01');

  insert into public.notarial_number_counters (
    id,
    last_document_number,
    last_minute_number
  ) values (1, 0, 0);

  v_ep_id := public.register_ep_document_with_numbering(
    true,
    null,
    'Compraventa',
    'María Ejemplo y Juan Ejemplo',
    '',
    'ABOGADO DEMO',
    '900 000 001',
    5,
    'ENVIADO'
  );
  perform public.complete_notarial_document(
    v_ep_id, 'SOL-DEMO-001', 'En trámite', 'IRPE-DEMO-001', 5
  );

  v_nc_id := public.register_notarial_document(
    'NC', '0001', null, 'Sucesión intestada',
    'Rosa Ejemplo', 'ABOGADO DEMO', '900 000 002', 3
  );
  perform public.complete_notarial_document(
    v_nc_id, 'SOL-DEMO-002', 'Pendiente', 'IRPE-DEMO-002', 3
  );

  v_tv_id := public.register_notarial_document(
    'TV', '0001', null, 'Transferencia vehicular',
    'Luis Ejemplo', 'ABOGADO DEMO', '900 000 003', 2
  );
  perform public.complete_notarial_document(
    v_tv_id, 'SOL-DEMO-003', 'Finalizada', 'IRPE-DEMO-003', 2
  );
end;
$$;
