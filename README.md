# 💰 Gestión de Dinero

App web personal para llevar el control de tus **gastos e ingresos**, con base de datos **gratuita** (Supabase).

## Funciones

- Registrar gastos e ingresos (importe, categoría, fecha, descripción)
- Resumen mensual: ingresos, gastos y balance
- Gastos por categoría con porcentajes
- Buscar y filtrar movimientos; editar y eliminar
- Exportar a CSV (abre en Excel / Google Sheets) y copias de seguridad en JSON
- Funciona en móvil (se puede "Añadir a pantalla de inicio") y modo oscuro automático

## Probarla ya (modo local)

Sin configurar nada, la app guarda los datos **en tu navegador**:

```bash
python3 -m http.server 8000
# abre http://localhost:8000
```

> En modo local los datos solo existen en ese navegador. Usa "Descargar copia (JSON)" de vez en cuando.

## Activar la base de datos gratis en la nube (Supabase)

1. Crea una cuenta gratis en https://supabase.com y un **New project**.
2. En el proyecto: **SQL Editor → New query**, pega el contenido de `supabase/schema.sql` y pulsa **Run**.
3. **Authentication → Users → Add user → Create new user**: crea tu usuario con email y contraseña
   (marca "Auto Confirm User").
4. Recomendado: **Authentication → Sign In / Providers → Email** y desactiva *Allow new users to sign up*,
   para que nadie más pueda registrarse.
5. **Project Settings → API**: copia la *Project URL* y la clave *anon public* en `config.js`:

   ```js
   SUPABASE_URL: "https://xxxx.supabase.co",
   SUPABASE_ANON_KEY: "eyJhbGciOi...",
   ```

6. Abre la app e inicia sesión. Si tenías datos en modo local, expórtalos antes con
   "Descargar copia (JSON)" y luego impórtalos ya en modo nube.

La clave *anon* es pública por diseño: tus datos están protegidos por el login y por la
política de seguridad por filas (RLS) del script SQL — cada usuario solo ve sus movimientos.

> El plan gratuito de Supabase pausa el proyecto tras 7 días sin uso; se reactiva con un clic desde el panel.

## Publicarla en internet (gratis)

Es una web estática (sin compilación), así que sirve cualquiera de estas opciones:

- **Netlify** o **Cloudflare Pages**: conecta este repositorio, sin comando de build, carpeta raíz `/`.
- **GitHub Pages**: Settings → Pages → rama principal (requiere repo público en el plan gratis).

## Estructura

```
index.html            Interfaz
styles.css            Estilos
config.js             Configuración (Supabase, moneda)
js/app.js             Lógica de la app
js/store.js           Base de datos: local o Supabase
supabase/schema.sql   Tabla y seguridad para Supabase
```
