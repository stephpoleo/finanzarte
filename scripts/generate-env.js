const fs = require('fs');
const path = require('path');

const supabaseUrl = process.env.SUPABASE_URL || '/sb-api';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';
// Sin esta variable la app no mide nada.
const posthogKey = process.env.POSTHOG_KEY || '';

const envContent = `export const environment = {
  production: true,
  devMode: false,
  supabase: {
    url: '${supabaseUrl}',
    anonKey: '${supabaseAnonKey}',
  },
  posthogKey: '${posthogKey}',
};
`;

// El aviso de privacidad no puede publicarse con datos por completar.
const aviso = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', 'data', 'privacy-notice.ts'), 'utf8');
if (process.env.VERCEL_ENV === 'production' && aviso.includes('[PENDIENTE')) {
  console.error('Faltan datos del aviso de privacidad en src/app/data/privacy-notice.ts. No se publica.');
  process.exit(1);
}

const envDir = path.join(__dirname, '..', 'src', 'environments');

// Generate both files so the build works regardless of fileReplacements
fs.writeFileSync(path.join(envDir, 'environment.ts'), envContent);
fs.writeFileSync(path.join(envDir, 'environment.prod.ts'), envContent);

console.log('Environment files generated for production build');
