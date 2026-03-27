import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.novita.app',
  appName: 'Novita',
  webDir: 'dist',
  server: {
    cleartext: true
  }
};

export default config;
