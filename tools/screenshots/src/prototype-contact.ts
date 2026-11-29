// PROTOTYPE, throw away. Lays the captured screens out side by side, one sheet per prefix.
import { readdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [dir] = process.argv.slice(2);
if (!dir) throw new Error('Usage: prototype-contact <dir>');
const files = readdirSync(dir).filter((f) => f.endsWith('.png') && !f.startsWith('sheet-'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 900 } });
for (const group of ['A', 'B', 'C']) {
  for (const [part, chunk] of [files.filter((f) => f.startsWith(`${group}-`))].flatMap((all) =>
    [0, 5, 10].map((start, index) => [index, all.slice(start, start + 5)] as const),
  )) {
    if (chunk.length === 0) continue;
    const html = `<body style="margin:0;display:flex;gap:12px;align-items:flex-start;background:#888;padding:12px">${chunk
      .map((f) => `<figure style="margin:0;width:340px"><figcaption style="font:14px sans-serif;color:#fff">${f}</figcaption><img src="file://${dir}/${f}" style="width:340px"></figure>`)
      .join('')}</body>`;
    writeFileSync(`${dir}/contact.html`, html);
    await page.goto(`file://${dir}/contact.html`);
    await page.screenshot({ path: `${dir}/sheet-${group}${part}.png`, fullPage: true });
  }
}
await browser.close();
