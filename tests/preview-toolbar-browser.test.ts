import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { chromiumExecutable, closeTypographyBrowser, closeTypographyPages, typographyPage } from './fixtures/typography-browser'
import { previewToolbarCSS, previewToolbarMarkup, roomchangPublishingMarkup } from './fixtures/preview-toolbar'

const options = { skip: !chromiumExecutable ? 'Chromium required for preview toolbar layout verification.' : false }
afterEach(closeTypographyPages)
after(closeTypographyBrowser)

test('Roomchang actions stay in place while sandbox and production statuses change', options, async () => {
  for (const width of [1920, 1440, 1280, 768, 390, 320]) {
    const page = await typographyPage(roomchangPublishingMarkup(width > 1024), previewToolbarCSS, width)
    try {
      const states = await page.evaluate<{ actions: number[][]; contained: boolean; aligned: boolean }[]>(`(() => {
        const positions = () => {
          const toolbar = document.querySelector('.doc-controls').getBoundingClientRect();
          const buttons = ['.fixture-save', '.cms-preview-toggle', '.fixture-sandbox', '.fixture-production', '.doc-controls__popup .popup-button']
            .map(selector => document.querySelector(selector).getBoundingClientRect());
          return {
            actions: buttons.map(button => [Math.round(button.x), Math.round(button.y)]),
            contained: buttons.every(button => button.left >= toolbar.left - 1 && button.right <= toolbar.right + 1),
            aligned: buttons.every(button => Math.abs(button.top - buttons[0].top) <= 1),
          };
        };
        const sandbox = document.querySelector('.cms-sandbox-actions [role=status]');
        const production = document.querySelector('.cms-production-actions [role=status]');
        const productionButton = document.querySelector('.fixture-production');
        const productionSplit = productionButton.closest('.btn--withPopup');
        productionSplit.replaceWith(productionButton);
        const spinner = '<span class="cms-publish-spinner" aria-hidden="true"></span>';
        const snapshots = [positions()];
        productionButton.replaceWith(productionSplit);
        productionSplit.prepend(productionButton);
        for (const [sandboxStatus, productionStatus] of [
          [spinner + 'Publishing to sandbox…', 'Earlier version published'],
          ['Published to sandbox', spinner + 'Publishing to production…'],
          ['', 'Unsaved changes'],
          ['', 'Draft saved'],
          ['', 'Published to production'],
        ]) {
          sandbox.innerHTML = sandboxStatus;
          production.innerHTML = productionStatus;
          snapshots.push(positions());
        }
        return snapshots;
      })()`)
      for (const state of states) {
        assert.deepEqual(state.actions, states[0].actions, `${width}px: publishing feedback must keep the action locations fixed`)
        assert.ok(state.contained, `${width}px: publishing controls must fit the viewport`)
        if (width >= 1440) assert.ok(state.aligned, `${width}px: action buttons must share a top edge`)
      }
    } finally { await page.close() }
  }
})

for (const [locale, feedback] of [['English', ''], ['ខ្មែរ', 'Khmer: 1 empty translation field'], ['中文', 'Chinese: 12 empty translation fields']] as const) {
  test(`${locale}: preview pair stays horizontal and controls remain contained at desktop, mobile and zoom-equivalent widths`, options, async t => {
    for (const width of [1920, 1536, 1440, 1280, 1024, 768, 640, 390, 320]) {
      for (const dirty of [false, true]) {
        const page = await typographyPage(previewToolbarMarkup(locale, feedback, dirty, width > 1024), previewToolbarCSS, width)
        const state = await page.evaluate<{
          horizontal: boolean; contained: boolean; separated: boolean; feedbackSeparated: boolean; labelsContained: boolean; publishingAligned: boolean; rowAligned: boolean; value: string; height: number; viewport: number
        }>(`(() => {
          const box = selector => document.querySelector(selector).getBoundingClientRect();
          const toolbar = box('.doc-controls'), first = box('.cms-preview-toggle'), second = box('.cms-preview-new-tab');
          const controls = ['.cms-preview-toggle', '.cms-preview-new-tab', '.fixture-save', '.fixture-publish', '.fixture-publish-menu', '.doc-controls__popup .popup-button'].map(box);
          const feedback = document.querySelector('.cms-translation-state')?.getBoundingClientRect();
          const overlap = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
          return {
            horizontal: Math.abs(first.top - second.top) <= 1 && Math.abs(first.height - second.height) <= 1 && first.right <= second.left + 1,
            contained: controls.every(b => b.left >= toolbar.left - 1 && b.right <= toolbar.right + 1 && b.top >= toolbar.top - 1 && b.bottom <= toolbar.bottom + 1),
            separated: controls.every((a, i) => controls.slice(i + 1).every(b => !overlap(a, b))),
            feedbackSeparated: !feedback || controls.every(b => !overlap(feedback, b)),
            publishingAligned: Math.abs(box('.fixture-save').bottom - box('.fixture-publish').bottom) <= 1,
            rowAligned: controls.every(b => Math.abs(b.top - first.top) <= 1 && Math.abs(b.height - first.height) <= 1),
            labelsContained: [...document.querySelectorAll('.cms-preview-buttons .btn__label')].every(label => {
              const text = label.getBoundingClientRect(), control = label.closest('.btn').getBoundingClientRect();
              return text.left >= control.left && text.right <= control.right && text.top >= control.top && text.bottom <= control.bottom && label.scrollWidth <= label.clientWidth + 1;
            }),
            value: document.querySelector('input').value, height: toolbar.height, viewport: innerWidth,
          };
        })()`)
        t.diagnostic(JSON.stringify({ width, dirty, locale, ...state }))
        assert.equal(state.viewport, width, 'Use the requested CSS viewport, not a resized screenshot')
        assert.equal(state.horizontal, true, `${width}px: the preview buttons must stay side by side`)
        assert.equal(state.contained, true, `${width}px: toolbar controls must not overflow`)
        assert.equal(state.separated, true, `${width}px: toolbar controls must not overlap`)
        assert.equal(state.feedbackSeparated, true, `${width}px: translation status must not overlap controls`)
        assert.equal(state.labelsContained, true, `${width}px: preview labels must fit inside their buttons`)
        assert.equal(state.publishingAligned, true, `${width}px: save and publish buttons must share a baseline`)
        if (width >= 1440) assert.equal(state.rowAligned, true, `${width}px: all action buttons must share a top edge and height`)
        assert.equal(state.value, "Borin's unsaved text")
        await page.close()
      }
    }
  })
}
