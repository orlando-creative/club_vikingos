# Club Vikingos

Guía paso a paso para configurar, ejecutar y desplegar la aplicación web de la barbería **Club Vikingos**.

El proyecto usa HTML, CSS y JavaScript puro. Los datos, usuarios, reservas y permisos se administran con Supabase.

## 1. Antes de comenzar

Necesitarás:

- Una cuenta gratuita o de pago en **Supabase**.
- Una cuenta en **GitHub**.
- Una cuenta en **Vercel**.
- Node.js instalado para Supabase CLI, generar las claves VAPID o utilizar un servidor local basado en npm.
- Una cuenta de correo o un proveedor SMTP si después deseas activar correos.

No necesitas instalar React, Angular, Vue, Next.js u otro framework.

---

## 2. Crear el proyecto en Supabase

1. Entra en `https://supabase.com/dashboard`.
2. Pulsa **New project**.
3. Selecciona o crea una organización.
4. Escribe un nombre, por ejemplo `club-vikingos`.
5. Define una contraseña segura para la base de datos y guárdala.
6. Selecciona la región más cercana a Bolivia.
7. Espera a que termine la creación del proyecto.

No compartas la contraseña de la base de datos ni la clave `service_role`.

---

## 3. Instalar la estructura de la base de datos

Abre **SQL Editor** en Supabase y ejecuta los seis archivos de la carpeta `database/` en este orden:

1. `database/schema.sql`
2. `database/functions.sql`
3. `database/policies.sql`
4. `database/seed.sql`
5. `database/storage.sql`
6. `database/contact_channels.sql`

### Cómo ejecutarlos

Para cada archivo:

1. Abre el archivo en tu editor.
2. Copia todo su contenido.
3. Pega el contenido en una nueva consulta del SQL Editor.
4. Pulsa **Run**.
5. Confirma que no aparece ningún error.

Los archivos crean:

- Las tablas de clientes, barberos, servicios, reservas y pagos.
- Los tipos de estados.
- Las restricciones de horarios.
- Las funciones RPC de disponibilidad y creación de reservas.
- Las políticas RLS de seguridad.
- Las horas generales iniciales de atención.
- Los buckets públicos para fotos y permisos de lectura pública con carga/eliminación reservada a administradores.

No modifiques el orden. `functions.sql` necesita que `schema.sql` ya haya creado las tablas, `policies.sql` necesita las funciones de permisos, y los últimos dos scripts configuran Storage y los datos de contacto.

---

## 4. Obtener las claves públicas de Supabase

En el panel de Supabase:

1. Abre **Project Settings**.
2. Selecciona **API**.
3. Copia **Project URL**.
4. Copia la clave **Publishable** si está disponible.
5. Si tu proyecto todavía usa la clave anterior, puedes copiar la clave **anon/public**.

La clave utilizada por el navegador debe ser una clave pública. Nunca uses ni pegues la clave `service_role` en archivos JavaScript.

---

## 5. Configurar las credenciales del sitio

Abre `assets/js/config.js` y completa los dos valores:

```js
window.CLUB_CONFIG = {
  webPushPublicKey: "",
  supabaseUrl: "https://TU-PROYECTO.supabase.co",
  supabaseAnonKey: "TU_CLAVE_PUBLICA"
};
```

El archivo `.env.example` sirve como referencia. Este proyecto estático no carga automáticamente las variables del archivo `.env`, por lo que las credenciales públicas deben colocarse realmente en `assets/js/config.js`.
La clave `webPushPublicKey` se completa al activar los avisos push en el paso 16.

Nunca agregues `SUPABASE_SERVICE_ROLE_KEY` a este archivo.

---

## 6. Configurar Supabase Authentication

En Supabase, abre **Authentication > URL Configuration**.

### Para trabajar localmente

Agrega esta URL como redirect:

```text
http://localhost:4173
```

### Para trabajar en Vercel

Agrega la URL definitiva del sitio, por ejemplo:

```text
https://club-vikingos.vercel.app
```

Luego agrega también:

```text
https://club-vikingos.vercel.app/**
```

En **Authentication > Providers**, confirma que **Email** esté habilitado.

Para que los usuarios puedan crear una cuenta y usarla inmediatamente, sin confirmación por correo:

1. Abre **Authentication > Providers**.
2. Selecciona **Email**.
3. Desactiva **Confirm email**.
4. Guarda los cambios.

Después de registrarse, Supabase iniciará la sesión automáticamente y `registro.html` abrirá `mis-reservas.html`.

En esta configuración no es obligatorio configurar un proveedor SMTP para que las cuentas puedan crearse.

Cada nuevo usuario crea automáticamente:

- Un registro en `profiles`.
- Un registro en `clients`.
- El rol `client`.

Esto lo realiza el trigger `on_auth_user_created` creado por `database/functions.sql`.

---

## 7. Crear el primer administrador

Primero crea el usuario desde la página `registro.html` o desde **Authentication > Users** en Supabase.

Después abre **Table Editor** y entra a la tabla `profiles`.

1. Busca el usuario por su correo o UUID.
2. Edita la columna `role`.
3. Cambia el valor a `admin`.
4. Guarda el cambio.

También puedes hacerlo en SQL reemplazando el correo por el usuario real:

```sql
update public.profiles
set role = 'admin', active = true
where id = (
  select id
  from auth.users
  where email = 'administrador@tudominio.com'
);
```

No des rol `admin` a clientes ni usuarios compartidos por accidente.

---

## 8. Crear la cuenta compartida de barberos

El sistema está preparado para una cuenta compartida de barberos.

1. Crea un usuario en `registro.html` o en **Authentication > Users**.
2. Abre la tabla `profiles`.
3. Cambia su `role` a `barber`.
4. Abre la tabla `barbers`.
5. Crea o selecciona el perfil individual del barbero.
6. Si quieres relacionar el usuario con un perfil individual, asigna el UUID del usuario en `profile_id`.

Las cuentas compartidas pueden iniciar sesión en `barbero/index.html`. Cada reserva conserva su propio barbero seleccionado.

---

## 9. Registrar servicios y barberos

Después de iniciar sesión como administrador:

1. Abre `admin/index.html`.
2. Entra a **Servicios**.
3. Pulsa **Nuevo servicio**.
4. Completa:
   - Nombre.
   - Descripción.
   - Precio en bolivianos.
   - Duración en minutos.
   - URL opcional de la fotografía.
   - Estado activo.
5. Guarda el servicio.

Luego entra a **Barberos**:

1. Pulsa **Nuevo barbero**.
2. Completa nombre, especialidad, descripción y teléfono.
3. Puedes usar una URL pública de fotografía.
4. Activa el perfil.

Los servicios y barberos inactivos no aparecen en la reserva pública.

---

## 10. Configurar horarios y cierres

El horario inicial se carga en `database/seed.sql` para lunes a sábado.

Puedes administrarlo desde el SQL Editor o agregando una interfaz más completa usando la tabla `business_hours`.

Ejemplo:

```sql
update public.business_hours
set open_time = '09:00',
    close_time = '20:00',
    interval_minutes = 30,
    active = true
where weekday = 1;
```

Los días siguen el estándar de PostgreSQL:

- `0`: domingo
- `1`: lunes
- `2`: martes
- `3`: miércoles
- `4`: jueves
- `5`: viernes
- `6`: sábado

Para bloquear un cierre excepcional:

```sql
insert into public.business_closures (starts_at, ends_at, reason)
values (
  '2026-12-24 09:00:00-04',
  '2026-12-24 20:00:00-04',
  'Cierre excepcional'
);
```

Para bloquear tiempo de un barbero:

```sql
insert into public.barber_blocks (barber_id, starts_at, ends_at, reason)
values (
  'UUID_DEL_BARBERO',
  '2026-12-10 13:00:00-04',
  '2026-12-10 14:00:00-04',
  'Descanso'
);
```

---

## 11. Ejecutar el sitio en tu computadora

Desde la terminal, dentro de esta carpeta:

```powershell
cd R:\Proyects\Barber_System\club-vikingos
python -m http.server 4173
```

El SDK de Supabase se carga como módulo desde `esm.sh`, por lo que necesitas conexión a Internet mientras usas el sitio.

Después abre:

- Sitio público: `http://localhost:4173/index.html`
- Reservas: `http://localhost:4173/reservas.html`
- Inicio de sesión: `http://localhost:4173/login.html`
- Registro: `http://localhost:4173/registro.html`
- Mis reservas: `http://localhost:4173/mis-reservas.html`
- Panel de barberos: `http://localhost:4173/barbero/index.html`
- Panel administrativo: `http://localhost:4173/admin/index.html`

También puedes usar otro servidor estático como `npx serve .`, pero debes usar el puerto configurado en Supabase.

---

## 12. Probar una reserva real

1. Abre `reservas.html`.
2. Selecciona un servicio activo.
3. Selecciona un barbero activo.
4. En un mismo paso, selecciona una fecha y uno de los horarios disponibles.
6. Completa nombre y teléfono.
7. Elige efectivo o QR.
8. Confirma la reserva.

Al confirmarla se ejecuta la función segura `create_booking` en Supabase.

Comprueba el resultado en el Table Editor:

- Aparece una nueva fila en `bookings`.
- Aparece un detalle en `booking_items`.
- Aparece un pago pendiente en `payments`.
- El código comienza con `CV-`.

Dos reservas simultáneas del mismo barbero tienen protección en PostgreSQL mediante bloqueo transaccional y la restricción de solapamiento.

---

## 13. Probar como invitado

1. Reserva sin iniciar sesión.
2. Guarda el código `CV-...`.
3. Abre `mis-reservas.html`.
4. Escribe el código y el mismo teléfono usado en la reserva.
5. Pulsa **Consultar**.

La consulta se realiza mediante la función segura `lookup_guest_booking`.

---

## 14. Probar los paneles

### Administrador

Inicia sesión con el usuario al que asignaste el rol `admin`.

Deberás poder entrar a:

- Clientes.
- Barberos.
- Servicios.
- Reservas.
- Pagos.
- Reportes.
- Configuración.

### Barbero

Inicia sesión con la cuenta cuyo perfil tenga el rol `barber`.

Deberás poder consultar:

- Citas de hoy.
- Próximas reservas.
- Calendario.
- Clientes.
- Cambiar estados operativos de las reservas.

Si se redirige al inicio, verifica que el usuario tenga el rol correcto en `profiles` y que `active` sea `true`.

---

## 15. Subir fotografías

Después de ejecutar `database/storage.sql`, entra como administrador y usa:

- `admin/servicios.html` para cargar o reemplazar la foto de cada servicio.
- `admin/barberos.html` para cargar o reemplazar la foto de cada barbero.
- `admin/galeria.html` para publicar, ocultar o eliminar fotos de trabajos.

El formulario acepta JPG, PNG y WebP; reduce las imágenes a un máximo de 1440 píxeles y 5 MB antes de subirlas. La página pública carga las fotos de forma diferida, y la galería consulta sus imágenes cuando el visitante se acerca a esa sección.

Los buckets son públicos para que el sitio pueda mostrar las imágenes sin iniciar sesión; solo administradores pueden cargar, cambiar o borrar archivos. No uses estos buckets para fotos privadas ni documentos de clientes.

Para habilitar los canales de contacto y el mapa, ejecuta `database/contact_channels.sql`. El teléfono de WhatsApp y la ubicación compartida quedan precargados; puedes completar las URL de Instagram y TikTok en `admin/configuracion.html`. Los perfiles sociales que no tengan URL no se muestran en la landing.

---

## 16. Activar avisos push del navegador

La aplicación puede enviar avisos push de nuevas reservas, cambios o cancelaciones y recordatorios 24 horas y 2 horas antes. Los avisos llegan aunque el sitio esté cerrado. Cada destinatario debe activar las notificaciones en el navegador que utilizará.

### 16.1 Aplicar la migración

Después de los seis scripts iniciales de `database/`, ejecuta `database/push_notifications.sql` en Supabase SQL Editor. Esta migración:

- Guarda las suscripciones de navegador con políticas RLS.
- Encola avisos al crear o cambiar una reserva.
- Programa recordatorios para reservas nuevas y las reservas futuras que ya existían.
- Devuelve un token privado de una sola reserva para que un invitado vincule su navegador sin iniciar sesión.

### 16.2 Crear claves VAPID

En una terminal, genera un par de claves:

```powershell
npx web-push generate-vapid-keys
```

Añade **solo la clave pública** a `webPushPublicKey` en `assets/js/config.js`. Guarda la clave privada fuera del proyecto; nunca la incluyas en JavaScript, GitHub ni Vercel.

### 16.3 Desplegar las Edge Functions

El **project ref** no es el nombre visible del proyecto (`Barber_system`). Es el identificador de 20 letras minúsculas que aparece en la URL de Supabase. En este proyecto es `fhhesyxhoegeyyznyyud` (el mismo valor que aparece en `supabaseUrl` en `assets/js/config.js`).

Desde la carpeta `club-vikingos`, inicia sesión y enlaza el proyecto una sola vez:

```powershell
npx supabase login
npx supabase link fhhesyxhoegeyyznyyud
```

Después despliega las funciones sin `--project-ref`; la CLI usará el proyecto enlazado:

```powershell
npx supabase functions deploy register-guest-push --no-verify-jwt
npx supabase functions deploy push-dispatch --no-verify-jwt
```

Ambas funciones validan sus propias solicitudes. `register-guest-push` requiere el token privado de la reserva; `push-dispatch` requiere el secreto del cron.

Si quieres desplegar a una **rama** de Supabase en lugar del proyecto principal, primero enlaza el proyecto padre. Luego usa `--remote=nombre-de-la-rama` al desplegar. No uses `Barber_system` como `--project-ref` a menos que sea realmente el nombre de una rama existente.

Guarda los valores en un archivo local `.env.push` (está excluido de Git) con este formato:

```dotenv
VAPID_PUBLIC_KEY=CLAVE_PUBLICA
VAPID_PRIVATE_KEY=CLAVE_PRIVADA
VAPID_SUBJECT=https://clubvikingos.vercel.app/
PUSH_CRON_SECRET=SECRETO_ALEATORIO
```

Carga los secretos y elimina el archivo local cuando termine:

```powershell
npx supabase secrets set --env-file .env.push
Remove-Item .env.push
```

Supabase proporciona `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` dentro de la Edge Function. No los agregues a `assets/js/config.js`.

Genera `PUSH_CRON_SECRET` con un valor aleatorio de al menos 32 bytes. En PowerShell:

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
[Convert]::ToBase64String($bytes)
$rng.Dispose()
```

### 16.4 Programar el envío

En Supabase **Vault**, crea estos secretos:

| Nombre | Valor |
|---|---|
| `push_dispatch_url` | `https://fhhesyxhoegeyyznyyud.supabase.co/functions/v1/push-dispatch` |
| `push_cron_secret` | El mismo valor que `PUSH_CRON_SECRET` |

Después ejecuta `database/push_cron.sql` en SQL Editor. Supabase Cron llamará a `push-dispatch` cada minuto para entregar avisos y recordatorios.

### 16.5 Activar avisos en cada navegador

- El administrador y los barberos: pulsa **Activar avisos** en su panel.
- El cliente invitado: pulsa **Activar avisos para esta reserva** en la confirmación.
- El cliente con cuenta: inicia sesión y activa avisos desde **Mis reservas**.

El navegador pedirá permiso explícitamente. Se requiere HTTPS en producción; `localhost` funciona para pruebas. En iPhone, las notificaciones web push requieren iOS compatible y normalmente añadir el sitio a la pantalla de inicio.

Los invitados reciben avisos solo para la reserva cuyo botón de confirmación usaron. Los barberos reciben avisos si su perfil está vinculado a una cuenta mediante `barbers.profile_id`. Los avisos pueden tardar hasta un minuto por la frecuencia del cron.

---

## 17. Subir el proyecto a GitHub

Desde la carpeta del proyecto:

```powershell
cd R:\Proyects\Barber_System\club-vikingos
git init
git add .
git commit -m "Sistema Club Vikingos"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/TU-REPOSITORIO.git
git push -u origin main
```

Revisa que `.gitignore` excluya `.env` y que no haya claves privadas en el repositorio.

---

## 18. Desplegar en Vercel

1. Entra a `https://vercel.com`.
2. Pulsa **Add New Project**.
3. Importa el repositorio de GitHub.
4. Selecciona el directorio raíz `club-vikingos`.
5. Como framework, selecciona **Other**.
6. Conserva `vercel.json` como configuración.
7. Pulsa **Deploy**.

`assets/js/config.js` está incluido en el código público y puede contener únicamente la URL y la clave pública/anon de Supabase.

Después del despliegue:

1. Copia la URL definitiva de Vercel.
2. Agrega esa URL en **Supabase Authentication > URL Configuration**.
3. Prueba registro, inicio de sesión y reservas desde el sitio publicado.

---

## 19. Lista de comprobación final

- [ ] El proyecto de Supabase fue creado.
- [ ] Los seis archivos SQL fueron ejecutados en orden.
- [ ] `assets/js/config.js` contiene la URL y clave pública.
- [ ] El registro crea perfil y cliente.
- [ ] El primer administrador tiene el rol `admin`.
- [ ] La cuenta compartida tiene el rol `barber`.
- [ ] Hay al menos un servicio activo.
- [ ] Hay al menos un barbero activo.
- [ ] Los horarios están configurados.
- [ ] Una reserva real aparece en `bookings`, `booking_items` y `payments`.
- [ ] Dos reservas no pueden ocupar simultáneamente el mismo horario del barbero.
- [ ] Las páginas responden correctamente en móvil.
- [ ] El proyecto está subido a GitHub.
- [ ] El proyecto está desplegado en Vercel.
- [ ] Las URLs permitidas están configuradas en Supabase.

Nunca uses datos reales de clientes para pruebas si no cuentas con autorización. Para pruebas iniciales, utiliza usuarios, teléfonos y reservas ficticios.
