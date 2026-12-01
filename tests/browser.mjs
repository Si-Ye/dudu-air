import { chromium } from 'playwright-core';

export function launchBrowser() {
  const executable = process.env.CHROME_PATH;
  return chromium.launch({
    ...(executable ? { executablePath: executable } : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
}
