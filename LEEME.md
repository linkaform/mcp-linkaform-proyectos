# MCP Linkaform Proyectos

Servicio de solo lectura. Entrega a Claude los avances del formulario **Descripcion de Proyecto** (64047) de Linkaform. No guarda datos, no escribe en Linkaform y no entrega los campos de costos.

## 1. Subirlo a GitHub
1. En GitHub crea un repositorio nuevo **privado**: `mcp-linkaform-proyectos`.
2. Elige **uploading an existing file** y arrastra todo lo que viene en este zip, con la carpeta `api`.
3. Guarda con **Commit changes**.

## 2. Publicarlo en Vercel
1. **Add New > Project** e importa ese repositorio. No cambies nada de la configuración.
2. Antes de publicar, abre **Environment Variables** y agrega estas cuatro:

| Nombre | Qué va |
|---|---|
| `LKF_USERNAME` | Tu usuario de Linkaform |
| `LKF_API_KEY` | Tu API key. Está en Linkaform, en Usuarios, dentro de tu usuario |
| `CLAVE_EQUIPO` | Una clave que tú inventes, de 16 caracteres o más. Es la que pide al conectar |
| `SECRETO` | Un texto al azar de 32 caracteres o más. Nadie lo tiene que recordar |

3. Dale **Deploy** y abre la dirección que te da. Debe decir `"listo": true`.

Si dice "Falta configurar", agrega la variable que falta y vuelve a publicar en **Deployments > Redeploy**.

## 3. Conectarlo a Claude
1. En Claude abre la sección de conectores y elige **agregar conector personalizado**. En un plan Team o Enterprise lo agrega un Owner.
2. Nombre, escrito igual: `Linkaform Proyectos`
3. Dirección: la de Vercel terminada en `/mcp`, por ejemplo `https://mcp-linkaform-proyectos.vercel.app/mcp`
4. Conéctalo y escribe la `CLAVE_EQUIPO`.

## Si algo falla
- **"Linkaform no aceptó el usuario o la API key"**: revisa esas dos variables y vuelve a publicar.
- **"Cambió el formulario"**: alguien renombró uno de los campos que el servicio busca por nombre.
- **Para quitarle el acceso a todos**: cambia `CLAVE_EQUIPO` o `SECRETO` y vuelve a publicar.

## Datos técnicos
Node 20 o más, sin dependencias. Entrada en `api/index.js`. Usa `POST /api/infosync/user_admin/login/` con `username` y `api_key`, y después solo lee `get_form` y `form_answer`. El acceso a Claude es OAuth con PKCE. Para usarlo en un servidor propio con otro proxy, define `URL_PUBLICA` con la dirección https.
