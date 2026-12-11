# NotariaFlow

Aplicación web progresiva para registrar lotes de papel notarial y controlar escrituras EP, NC y TV. Al registrar una escritura, se ingresan las caras requeridas y se muestran sus fojas inicial y final antes de reservar. Supabase es el almacenamiento de la aplicación; no hay una copia alternativa en el navegador.

## Desarrollo local

```sh
npm install
npm run dev
```

La aplicación requiere un proyecto Supabase y las variables de entorno indicadas abajo. Si no están configuradas, las operaciones de datos muestran un error de configuración en vez de guardar localmente.

## Supabase y Vercel

El esquema de la base de datos se mantiene mediante migraciones versionadas en [`supabase/migrations/`](./supabase/migrations/). No ejecutes una migración manualmente en producción y luego la vuelvas a aplicar con la CLI.

Para un proyecto Supabase nuevo:

1. Crea el proyecto e instala/configura la [Supabase CLI](https://supabase.com/docs/guides/cli).
2. Inicializa la configuración local con `supabase init` si aún no existe `supabase/config.toml`.
3. Vincula el proyecto con `supabase link --project-ref <project-ref>`.
4. Ejecuta `supabase db push` para aplicar las migraciones.
5. Copia `.env.example` a `.env.local` y define `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
6. Ejecuta `npm run build` para validar y publica en Vercel. Añade las mismas variables como Environment Variables en Vercel.

La migración inicial representa el esquema actual. Si tu proyecto existente se creó ejecutando `schema.sql` y luego `add_observations.sql` desde SQL Editor, no vuelvas a ejecutar esa migración sobre la base con datos. Después de vincular el proyecto con la CLI, registra la migración como ya aplicada y verifica que no queden migraciones pendientes:

```sh
supabase migration repair --status applied 20261211162300
supabase db push
```

`migration repair` solo sincroniza el historial de migraciones; no modifica tablas ni datos. Úsalo únicamente si confirmaste que el esquema remoto ya corresponde a la migración inicial. En adelante, crea cada cambio con `supabase migration new <descripcion>` y aplica los cambios con `supabase db push`.

Cuando ambas variables están definidas, Supabase se usa como almacenamiento compartido. El registro del documento y la asignación de caras se hacen en una función PostgreSQL transaccional: bloquea el lote mientras reserva cada cara y guarda la asignación. Así, dos solicitudes simultáneas no pueden recibir la misma cara. Las caras se consumen alternando **cara** y **vuelta**; una escritura de cinco caras usa cara/vuelta de la primera hoja, cara/vuelta de la segunda y cara de la tercera. La siguiente escritura continúa en la vuelta de esa tercera hoja, dentro del inventario de su tipo.

Las escrituras admiten observaciones opcionales al registrarlas o al actualizar su seguimiento; se muestran al abrir el detalle.

Cada lote pertenece a EP, NC o TV. Los números oficiales del Colegio se toman de su rango y el correlativo privado de ese mismo lote se conserva con ceros iniciales. Para evitar errores, los rangos de Colegio no pueden repetirse y los rangos privados de un mismo tipo no deben cruzarse.

### Cargar datos ficticios para probar

En un proyecto Supabase recién creado, abre **SQL Editor**, pega y ejecuta [`supabase/demo_seed.sql`](./supabase/demo_seed.sql). Añade tres lotes y un documento de ejemplo por tipo, con las fojas asignadas. El script no inserta ejemplos si ya hay lotes o documentos. Actualiza la aplicación para verlos. Los registros son ficticios.

Para borrar todos los datos de la aplicación, ejecuta [`supabase/demo_cleanup.sql`](./supabase/demo_cleanup.sql) en SQL Editor. Vacía por completo las tablas de asignaciones, escrituras y lotes; no lo ejecutes si quieres conservar algún registro.

## Aviso de privacidad

Esta versión no incluye autenticación. La migración inicial configura políticas que permiten acceso público anónimo para demostrar el flujo entre dispositivos. **No almacenes datos personales, notariales o de clientes reales en esta configuración.** Antes de producción, añade autenticación y políticas Row Level Security restringidas a usuarios autorizados, y cambia la función de asignación para exigir una sesión autenticada.
