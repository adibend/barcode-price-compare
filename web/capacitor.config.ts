import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Same id as the earlier Price Check app, so the new app installs over it.
  appId: 'com.adibend.barcodeprice',
  appName: 'סל חכם',
  webDir: 'dist',
};

export default config;
