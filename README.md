# NotariaFlow

Aplicación web progresiva para registrar lotes de papel notarial y controlar escrituras EP, NC y TV. Al registrar una escritura, se ingresan las caras requeridas y se muestran sus fojas inicial y final antes de reservar. Supabase es el almacenamiento de la aplicación; no hay una copia alternativa en el navegador.

## Desarrollo local

```sh
npm install
npm run dev
```

La aplicación requiere un proyecto Supabase y las variables de entorno indicadas abajo. Si no están configuradas, las operaciones de datos muestran un error de configuración en vez de guardar localmente.

## Supabase y Vercel

El esquema actual se mantiene con una migración base única en [`supabase/migrations/`](./supabase/migrations/). No ejecutes ese archivo manualmente en una base existente: crea todos los objetos desde cero.

Para un proyecto Supabase nuevo:

1. Crea el proyecto e instala/configura la [Supabase CLI](https://supabase.com/docs/guides/cli).
2. Inicializa la configuración local con `supabase init` si aún no existe `supabase/config.toml`.
3. Vincula el proyecto con `supabase link --project-ref <project-ref>`.
4. Ejecuta `supabase db push` para aplicar las migraciones.
5. Copia `.env.example` a `.env.local` y define `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
6. En Supabase, habilita el proveedor de correo, desactiva el registro público y crea/invita solo las cuentas autorizadas desde **Authentication → Users**. La aplicación no tiene registro público.
7. Ejecuta `npm run build` para validar y publica en Vercel. Añade las mismas variables como Environment Variables en Vercel.

Este repositorio está en desarrollo inicial y consolida el esquema actual en `20261218115300_initial_schema.sql`. Para una base nueva, `supabase db push` la crea desde cero. Para la base de desarrollo que ya configuraste ejecutando los SQL anteriores desde SQL Editor, **no ejecutes el contenido de la migración**. Después de vincular el proyecto, revisa `supabase migration list`. Si el proyecto remoto no tiene versiones registradas, registra el baseline como ya aplicado:

```sh
supabase migration repair --status applied 20261218115300
supabase db push
```

`migration repair` solo registra la versión como aplicada; no modifica tablas ni datos. Hazlo únicamente después de confirmar que la base ya contiene todo el esquema del baseline. Si `migration list` muestra versiones antiguas registradas en remoto, no ejecutes `db push` todavía: hay que reconciliar ese registro antes. En adelante, agrega nuevos cambios con `supabase migration new <descripcion>` y aplica solo esas migraciones nuevas con `supabase db push`.

La aplicación requiere iniciar sesión con una cuenta creada en Supabase. Las migraciones restringen las tablas y funciones a usuarios autenticados; no se debe compartir la clave `service_role` ni incluirla en el frontend. Cuando ambas variables están definidas, Supabase se usa como almacenamiento compartido. El registro del documento y la asignación de caras se hacen en una función PostgreSQL transaccional: bloquea el lote mientras reserva cada cara y guarda la asignación. Así, dos solicitudes simultáneas no pueden recibir la misma cara. Las caras se consumen alternando **cara** y **vuelta**; una escritura de cinco caras usa cara/vuelta de la primera hoja, cara/vuelta de la segunda y cara de la tercera. La siguiente escritura continúa en la vuelta de esa tercera hoja, dentro del inventario de su tipo.

Las EP reciben su número correlativo únicamente al confirmar el registro. La base bloquea el contador durante la transacción, por lo que dos usuarios simultáneos obtienen números distintos; el número de minuta solo avanza si se indicó que la escritura tiene minuta. Si se cierra o cancela el formulario antes de confirmar, no se consume ningún número. Una EP ya registrada conserva su número aunque después se marque como anulada.

Al registrar un documento se debe elegir su estado: **ENVIADO**, **INSCRITO**, **OBSERVADO**, **LIQUIDADO** o **TACHADO**. Los registros existentes conservan sus estados anteriores hasta que se actualicen.

Para las EP, el campo **Acto** permite buscar por nombre o código entre los 81 actos del catálogo. Al elegir uno se asignan y guardan automáticamente su código y denominación; también se puede escribir un acto personalizado.

Las fojas mostradas antes de confirmar son una vista previa, no una reserva. La reserva definitiva se hace al registrar la escritura; la app muestra un comprobante con el número EP/minuta y todas las caras y vueltas asignadas. Las vistas abiertas de otros usuarios se actualizan en tiempo real cuando cambia la asignación.

Antes del primer registro real de EP, configura una sola vez los últimos números ya utilizados en producción en **SQL Editor**. Por ejemplo, si el último número EP usado es 5960 y el último de minuta es 4920, ejecuta:

```sql
insert into public.notarial_number_counters (
  id, last_document_number, last_minute_number
) values (1, 5960, 4920);
```

El primer registro nuevo recibirá EP 5961 y, si tiene minuta, minuta 4921. Sustituye esos valores por los últimos números reales antes de iniciar la operación; no vuelvas a ejecutar el `insert` después de que ya se hayan registrado EP, porque eso podría retroceder los contadores. Sin esta configuración, el sistema rechazará el alta de EP.

Las escrituras admiten observaciones opcionales al registrarlas o al actualizar su seguimiento; se muestran al abrir el detalle.

Cada lote pertenece a EP, NC o TV. Los números oficiales del Colegio se toman de su rango y el correlativo privado de ese mismo lote se conserva con ceros iniciales. Para evitar errores, los rangos de Colegio no pueden repetirse y los rangos privados de un mismo tipo no deben cruzarse.

### Importar el historial de Excel

En **Escrituras** y **Papel notarial**, usa **Importar Excel** en la tabla de historial para cargar el archivo correspondiente. Se omiten filas vacías, encabezados repetidos y títulos de sección. La tabla muestra los datos del Excel sin las referencias internas de hoja y fila; las fechas se muestran sin la hora. En el historial de papel se muestran los campos de la tabla principal (serie, desde, hasta, numeración, detalle, responsable y fecha); las columnas auxiliares no se muestran. El historial queda separado de las tablas operativas: no modifica los indicadores, no participa en el inventario y no asigna caras a escrituras antiguas. La búsqueda incluye los valores originales de cada fila.

Cada importación reemplaza las filas históricas existentes de esa sección por las del archivo nuevo; la otra sección no se modifica. El reemplazo es transaccional: si falla la importación, se conserva el historial anterior. La función necesaria forma parte del baseline único.

Usa **Exportar Excel** para descargar una hoja completa con las filas del historial primero y, debajo, todos los registros actuales del sistema. La exportación no depende de la búsqueda ni de la página visible; conserva las columnas originales del Excel y añade los campos operativos que no existían en el archivo.

### Cargar datos ficticios para probar

En un proyecto Supabase recién creado, abre **SQL Editor**, pega y ejecuta [`supabase/demo_seed.sql`](./supabase/demo_seed.sql). Añade tres lotes y un documento de ejemplo por tipo, con las fojas asignadas, y configura contadores de demostración. El script no inserta ejemplos si ya hay lotes, documentos o contadores configurados. Actualiza la aplicación para verlos. Los registros son ficticios.

Para borrar todos los datos de la aplicación, ejecuta [`supabase/demo_cleanup.sql`](./supabase/demo_cleanup.sql) en SQL Editor. Vacía por completo las tablas de asignaciones, escrituras, lotes, historial importado y contadores; no lo ejecutes si quieres conservar algún registro.

## Aviso de privacidad

El baseline configura las tablas y funciones para usuarios autenticados. Antes de cargar información, confirma que se aplicó correctamente, crea cuentas autorizadas en Supabase y comparte solo la URL y la clave pública `anon`/publishable con el frontend; nunca publiques la clave `service_role`.
