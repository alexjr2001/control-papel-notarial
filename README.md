# NotariaFlow

Aplicación web progresiva para registrar lotes de papel notarial y controlar escrituras EP, NC y TV. Al registrar una escritura, se ingresan las caras requeridas y se muestran sus fojas inicial y final antes de reservar. Supabase es el almacenamiento de la aplicación; no hay una copia alternativa en el navegador.

## Desarrollo local

```sh
npm install
npm run dev
```

La aplicación requiere un proyecto Supabase y las variables de entorno indicadas abajo. Si no están configuradas, las operaciones de datos muestran un error de configuración en vez de guardar localmente.

## Supabase y Vercel

1. Crea un proyecto de Supabase.
2. Ejecuta [`supabase/schema.sql`](./supabase/schema.sql) en el SQL Editor del proyecto.
3. Copia `.env.example` a `.env.local` y define `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con los datos del proyecto.
4. Ejecuta `npm run build` para validar, y publica el proyecto en Vercel. Añade las mismas variables como Environment Variables en Vercel.

Si el proyecto ya tenía aplicada una versión anterior del esquema, ejecuta [`supabase/add_observations.sql`](./supabase/add_observations.sql) en SQL Editor para agregar la columna y las funciones de guardado de observaciones.

Cuando ambas variables están definidas, Supabase se usa como almacenamiento compartido. El registro del documento y la asignación de caras se hacen en una función PostgreSQL transaccional: bloquea el lote mientras reserva cada cara y guarda la asignación. Así, dos solicitudes simultáneas no pueden recibir la misma cara. Las caras se consumen alternando **cara** y **vuelta**; una escritura de cinco caras usa cara/vuelta de la primera hoja, cara/vuelta de la segunda y cara de la tercera. La siguiente escritura continúa en la vuelta de esa tercera hoja, dentro del inventario de su tipo.

Las escrituras admiten observaciones opcionales al registrarlas o al actualizar su seguimiento; se muestran al abrir el detalle.

Cada lote pertenece a EP, NC o TV. Los números oficiales del Colegio se toman de su rango y el correlativo privado de ese mismo lote se conserva con ceros iniciales. Para evitar errores, los rangos de Colegio no pueden repetirse y los rangos privados de un mismo tipo no deben cruzarse.

### Cargar datos ficticios para probar

En un proyecto Supabase recién creado, abre **SQL Editor**, pega y ejecuta [`supabase/demo_seed.sql`](./supabase/demo_seed.sql). Añade tres lotes y un documento de ejemplo por tipo, con las fojas asignadas. El script no inserta ejemplos si ya hay lotes o documentos. Actualiza la aplicación para verlos. Los registros son ficticios.

Para borrar todos los datos de la aplicación, ejecuta [`supabase/demo_cleanup.sql`](./supabase/demo_cleanup.sql) en SQL Editor. Vacía por completo las tablas de asignaciones, escrituras y lotes; no lo ejecutes si quieres conservar algún registro.

## Aviso de privacidad

Esta versión no incluye autenticación. La configuración de políticas de `schema.sql` permite acceso público anónimo para poder demostrar el flujo entre dispositivos. **No almacenes datos personales, notariales o de clientes reales en esta configuración.** Antes de producción, añade autenticación y políticas Row Level Security restringidas a usuarios autorizados, y cambia la función de asignación para exigir una sesión autenticada.
