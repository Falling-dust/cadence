import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM_PALETTE, itemColors, contrastRatio, itemColorStyle, appearancePalette, itemAppearanceStyle, blendColor } from '../dist/colors.js';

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

test('translucent card text adapts to the visible fill without fading or losing chosen color', () => {
  for (const color of ['#000000', '#ffffff', '#325e4b', '#ff0000', '#1424bd']) {
    for (const opacity of [0, 0.25, 0.5, 0.75, 1]) {
      const palette = appearancePalette({ color, opacity });
      assert.equal(palette.background, color, 'Saved hue is independent of transparency');
      assert.equal(palette.fillOpacity, opacity);
      assert.ok(contrastRatio(blendColor(color, '#fffefa', opacity), palette.foreground) >= 4.5);
      const css = itemAppearanceStyle({ color, opacity, mapScale: 1.5 });
      assert.match(css, /--card-scale:1\.5;/);
      assert.ok(!/(?:^|;)opacity:/.test(css), 'The whole card must not fade');
    }
  }
  assert.equal(appearancePalette({ color: '#000000', opacity: 0 }).foreground, '#000000');
  assert.equal(appearancePalette({ color: '#000000', opacity: 1 }).foreground, '#ffffff');
  assert.equal(appearancePalette({ color: null, kind: 'matter' }).fillOpacity, 1);
  assert.equal(appearancePalette({ color: '#000000', opacity: 0.4 }, 'library', 0, true).background, '#eeefe9', 'Placed collection copies remain dim');
});
