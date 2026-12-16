import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.khata.ledger',
  appName: 'Khata',
  webDir: 'dist-android',
  android: { allowMixedContent: false },
  plugins: { SystemBars: { insetsHandling: 'native' } }
};

export default config;
