import webPush from 'web-push';

const keys = webPush.generateVAPIDKeys();

console.warn('# Adicione as linhas abaixo no arquivo .env para habilitar Web Push (PWA):');
console.warn('VAPID_SUBJECT="mailto:ti@aepotenza.com.br"');
console.warn(`VAPID_PUBLIC_KEY="${keys.publicKey}"`);
console.warn(`VAPID_PRIVATE_KEY="${keys.privateKey}"`);
