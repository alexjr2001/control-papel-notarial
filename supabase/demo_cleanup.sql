-- Borra todos los registros de la aplicación, no solo los datos de ejemplo.
truncate table
  public.paper_face_allocations,
  public.notarial_documents,
  public.paper_batches,
  public.historical_records,
  public.notarial_number_counters;
