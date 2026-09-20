// Limpa SÓ public/holo (assets com hash antigos) e public/holo.html. Nunca toca no resto de public/.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../../public/', import.meta.url));
rmSync(`${pub}holo`, { recursive: true, force: true });
rmSync(`${pub}holo.html`, { force: true });
console.log('[holo] limpo: public/holo + public/holo.html');
