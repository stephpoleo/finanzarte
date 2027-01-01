# Invitaciones por correo electrónico (plan futuro)

Hoy la invitación se comparte por WhatsApp o con el menú de compartir del teléfono.
La función anterior de correo se quitó porque nadie la usaba.

## Si se retoma

1. Dominio propio, verificado en un servicio de correo (por ejemplo, Resend).
2. La función que envía debe:
   - exigir sesión y comprobarla en el servidor;
   - recibir solo el id de una invitación y leer el correo, el hogar y el nombre desde la base;
   - escapar todo texto escrito por personas antes de ponerlo en el HTML;
   - limitar cuántos correos manda cada cuenta al día.
3. La llave del servicio vive solo en las variables del servidor, nunca en el repositorio.
