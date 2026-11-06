import test from 'node:test';
import assert from 'node:assert/strict';
import { getLanguage, getLocale, setLanguage, t, moodLabel } from '../dist/i18n.js';

test('language preference persists independently of workspace data, with safe fallback', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map([['cadence.v1', 'unchanged workspace']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  try {
    assert.equal(getLanguage(), 'en');
    assert.equal(setLanguage('zh-CN'), true);
    assert.equal(getLocale(), 'zh-CN');
    assert.equal(values.get('cadence.language'), 'zh-CN');
    assert.equal(values.get('cadence.v1'), 'unchanged workspace');
    assert.equal(t('{count} items: {title}', '{count} 个事项：{title}', { count: 2, title: 'Keep English 原文' }), '2 个事项：Keep English 原文');
    assert.equal(moodLabel('Focused'), '专注');
    assert.equal(moodLabel('My own mood 自定义'), 'My own mood 自定义');
    assert.equal(t('English fallback'), 'English fallback');
    assert.equal(setLanguage('unsupported'), false);
    assert.equal(getLanguage(), 'zh-CN');
    const reloaded = await import('../dist/i18n.js?reload=zh');
    assert.equal(reloaded.getLanguage(), 'zh-CN');
    values.set('cadence.language', 'unsupported');
    assert.equal((await import('../dist/i18n.js?reload=invalid')).getLanguage(), 'en');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage denied'); } });
    assert.equal(setLanguage('en'), false);
    assert.equal(t('Back in English', '已切换到英文'), 'Back in English');
    assert.equal((await import('../dist/i18n.js?reload=blocked')).getLanguage(), 'en');
  } finally {
    setLanguage('en');
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});
