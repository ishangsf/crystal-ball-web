export {};

if (!process.env.CBW_AUTH_MODE?.trim()) process.env.CBW_AUTH_MODE = 'trusted-headers';
await import('./index');
