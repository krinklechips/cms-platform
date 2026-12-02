import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { adminHeaderCSS, adminHeaderMarkup } from './fixtures/admin-header'
import { chromiumExecutable, closeTypographyBrowser, closeTypographyPages, typographyPage } from './fixtures/typography-browser'

afterEach(closeTypographyPages)
after(closeTypographyBrowser)

test('tenant sidebar active stripe clears the first label glyph without shifting native link alignment', {
  skip: chromiumExecutable ? false : 'Chromium required for sidebar geometry', timeout: 30000,
}, async t => {
  for (const width of [390, 768, 1280]) for (const dark of [false, true]) {
    const page = await typographyPage(await adminHeaderMarkup('English', true, dark), adminHeaderCSS, width, true)
    for (const label of ['Logo Strip', 'បន្ទះឡូហ្គោ', '品牌标志']) {
      const geometry = await page.evaluate<{
        label: string; stripeWidth: number; textInset: number; gap: number; inactiveInset: number; textRight: number; rowRight: number; input: string
      }>(`(() => {
        const link = document.querySelector('.cms-nav-link--active');
        link.textContent = ${JSON.stringify(label)};
        const first = () => { const range = document.createRange(); range.setStart(link.firstChild, 0); range.setEnd(link.firstChild, 1); return range.getBoundingClientRect(); };
        const row = link.getBoundingClientRect(), glyph = first(), style = getComputedStyle(link);
        const stripeWidth = Math.abs(Number.parseFloat(style.boxShadow.match(/(-?[\\d.]+)px/)[1]));
        link.classList.remove('cms-nav-link--active');
        const inactiveInset = first().left - link.getBoundingClientRect().left;
        link.classList.add('cms-nav-link--active');
        return { label: link.textContent, stripeWidth, textInset: glyph.left - row.left, gap: glyph.left - row.left - stripeWidth,
          inactiveInset, textRight: glyph.right, rowRight: row.right, input: document.querySelector('input').value };
      })()`)
      t.diagnostic(JSON.stringify({ width, dark, ...geometry }))
      assert.equal(geometry.stripeWidth, 3, 'Keep the existing active-band appearance')
      assert.ok(geometry.gap >= 7, `${label}: active stripe overlaps the first glyph (clearance ${geometry.gap}px)`)
      assert.equal(geometry.textInset, geometry.inactiveInset, 'Activating a native link must not shift its label')
      assert.ok(geometry.textRight < geometry.rowRight)
      assert.equal(geometry.input, "Borin's unsaved text", 'Sidebar styling must not change editor fields')
    }
    await page.close()
  }
})
