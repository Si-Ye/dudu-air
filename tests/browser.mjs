import { chromium } from 'playwright-core';

export async function launchBrowser() {
  const executable = process.env.CHROME_PATH;
  const browser = await chromium.launch({
    ...(executable ? { executablePath: executable } : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
    headless: true,
    args: ['--enable-unsafe-swiftshader', ...(process.env.DUDU_TEST_NO_FORWARD_PROXY === '1' ? ['--no-proxy-server'] : [])],
  });
  if (process.env.DUDU_RETURNING_PILOT === '1') {
    // Existing V12 scenarios start after onboarding; the V13 profile suite covers first use.
    const prepare = async context => context.addInitScript(() => {
      try {
        if (!localStorage.getItem('dudu-air-pilot'))
          localStorage.setItem('dudu-air-pilot',JSON.stringify({schemaVersion:1,onboarded:true}));
      } catch {}
    });
    const newContext=browser.newContext.bind(browser), newPage=browser.newPage.bind(browser);
    browser.newContext=async options=>{const context=await newContext(options);await prepare(context);return context;};
    browser.newPage=async options=>{const page=await newPage(options);await prepare(page.context());return page;};
  }
  return browser;
}
