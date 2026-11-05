import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_PALETTE, itemColors, contrastRatio, itemColorStyle } from '../dist/colors.js';

test('chosen text clears WCAG AA normal-text contrast across a representative RGB cube', () => {
  for (let red = 0; red <= 255; red += 17) {
    for (let green = 0; green <= 255; green += 17) {
      for (let blue = 0; blue <= 255; blue += 17) {
        const hex = '#' + [red, green, blue].map(value => value.toString(16).padStart(2, '0')).join('');
        const colors = itemColors(hex);
        assert.ok(contrastRatio(colors.background, colors.foreground) >= 4.5, hex);
      }
    }
  }
});

test('palettes and custom colors preserve exact backgrounds with valid generated CSS', () => {
  for (const [, hex] of [...ITEM_PALETTE, ['Black', '#000000'], ['White', '#FFFFFF']]) {
    assert.equal(itemColors(hex).background, hex.toLowerCase());
    assert.match(itemColors(hex).border, /^#[0-9a-f]{6}$/);
    assert.ok(itemColorStyle(hex).includes(`--item-bg:${hex.toLowerCase()}`));
  }
  assert.equal(itemColorStyle(null), '');
  assert.equal(itemColors('#000000').foreground, '#ffffff');
  assert.equal(itemColors('#ffffff').foreground, '#000000');
  assert.throws(() => itemColorStyle('red; background:url(example)'));
});
