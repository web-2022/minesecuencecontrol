# MineSequence Control Academy

Academia en español de planificación y control de operaciones mineras. Incluye un visor de yacimientos, un catálogo, un reporte MineControl AI con datos simulados, un aula y un panel de administración.

## Ejecutar en local

Se requiere Node.js 24 o posterior. Desde la carpeta del proyecto:

```sh
npm start
```

Abre http://localhost:3000. El catálogo y la lección de muestra están disponibles desde la portada.

## Administrar la academia

Crea la primera cuenta de administrador con una contraseña de al menos 12 caracteres. En Bash:

```sh
read -rsp 'Contraseña del administrador: ' academy_password
printf '\n'
printf '%s\n' "$academy_password" | node server.mjs crear-admin admin@example.com
unset academy_password
```

Ingresa en `/admin` con el correo que elegiste. El panel permite editar y publicar cursos, subir MP4, adjuntar PDF o Excel y habilitar alumnos por curso. Para YouTube, Vimeo o MP4 alojados, usa enlaces HTTPS.

## Datos y despliegue

SQLite y los archivos cargados se conservan en `data/` de forma predeterminada. Usa `KGV_DATA_DIR` para elegir un directorio persistente y hacer copias de seguridad. Los datos de ejecución quedan fuera de Git.

En un servidor detrás de HTTPS, configura `KGV_HTTPS=1` y `KGV_ORIGIN` con el origen público, por ejemplo `https://academia.example`. Configura `PORT` si el proveedor asigna otro puerto. El aula, las cuentas y las cargas requieren un servidor Node.js con almacenamiento persistente.

```sh
npm run check
```
