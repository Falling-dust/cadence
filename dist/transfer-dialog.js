import { localDate } from './dates.js';
import { t } from './i18n.js';
import { WORKSPACE_MODULES, exportData, getStorageStatus, importData, inspectImport } from './store.js';

function moduleLabels() {
  return {
    priority: [t('Priority map', '优先级地图'), t('Business, Matters and map placements', '事务、生活事项和地图位置')],
    strings: [t('Mood & strings', '心情与弦频'), t('Matters, frequency levels and score positions', '生活事项、频率等级和乐谱位置')],
    focus: [t('Focus timer', '专注计时'), t('Timer, sessions, projects and plans', '计时器、专注记录、项目和计划')],
    checklist: [t('Checklist', '行动清单'), t('Daily and one-time activities and checkmarks', '每日活动、一次性活动和完成状态')],
    life: [t('Life progress', '人生进度'), t('Timeline settings and year memories', '时间线设置和年度回忆')],
  };
}

function selectionCount(count) {
  return t('{n} of {total} selected', '已选 {n}/{total} 个', {n:count, total:WORKSPACE_MODULES.length});
}

// The two boards share records. Explain the effect before both download and import.
function sharedBoardNotice(modules) {
  const priority = modules.includes('priority'), strings = modules.includes('strings');
  if (priority === strings) return '';
  const shared = t(
    'Importing replaces the Matter collection, mood, frequency levels and saved colors on both boards. Matters missing from this file are removed from both boards with their placements.',
    '导入会替换两个面板共用的生活事项、心情、频率等级和已存颜色。文件中没有的生活事项及其位置将从两个面板移除。');
  const positions = priority
    ? t('Matching Matters keep their score positions. New Matters start at the midpoint.', '同一生活事项保留原有的乐谱位置，新增生活事项从乐谱中点开始。')
    : t('Business items stay in the collection. Matching Matters keep their map positions. New Matters start off the map.', '现有事务会保留。同一生活事项保留原有的地图位置，新增生活事项会进入收藏，可稍后放入地图。');
  return shared + ' ' + positions;
}

export function transferSettings(icon) {
  const labels = moduleLabels();
  return `<section class="settings-section transfer-settings" aria-labelledby="transfer-title">
    <h3 id="transfer-title">${t('Export and import', '导出与导入')}</h3>
    <p>${t('Download a JSON file to share your saved content or move it to another browser.', '下载 JSON 文件，即可分享已保存的内容或迁移至其他浏览器。')}</p>
    <details id="transfer-options"><summary><span>${t('Modules to export', '选择导出模块')}</span>
      <span id="transfer-selection-count" aria-live="polite" aria-atomic="true">${selectionCount(WORKSPACE_MODULES.length)}</span>${icon('chevron')}</summary>
      <fieldset class="transfer-modules" aria-label="${t('Modules to export', '要导出的模块')}">
        <label class="transfer-select-all"><input type="checkbox" id="transfer-all" checked><span>${t('Select all modules', '全选模块')}</span></label>
        ${WORKSPACE_MODULES.map(key => `<label class="transfer-choice"><input type="checkbox" data-transfer-module="${key}" checked><span><strong>${labels[key][0]}</strong><small>${labels[key][1]}</small></span></label>`).join('')}
      </fieldset>
    </details>
    <p class="transfer-shared-note" id="transfer-shared-note" hidden></p>
    <div class="settings-buttons"><button type="button" class="button secondary" id="export-data">${icon('download')} ${t('Export backup', '导出备份')}</button>
      <button type="button" class="button secondary" id="import-data">${icon('upload')} ${t('Import backup', '导入备份')}</button></div>
    <input type="file" id="backup-file" accept=".json,application/json" hidden>
    <p class="transfer-error" id="transfer-error" role="alert"></p>
  </section>`;
}

function importProblem(error) {
  const english = error instanceof Error ? error.message : '';
  if (/size|(?:large|smaller|larger) than|exceeds .*limit|full\. Export/i.test(english)) {
    return t('This backup exceeds the supported size. Try exporting fewer modules.', '备份超出支持的大小，请尝试减少导出的模块。');
  }
  if (/version|unsupported format|format .*supported/i.test(english)) {
    return t('This backup version is not supported. Choose a supported Cadence backup.', '尚不支持此备份版本，请选择受支持的 Cadence 备份。');
  }
  return t('This file is not a valid Cadence backup. Check that it is a workspace JSON export.', '该文件不是有效的 Cadence 备份。请选择从工作空间导出的 JSON 文件。');
}

function confirmImport(fileName, text, preview, {modal, openDialog, dialogHeading, escape, icon, toast}) {
  const labels = moduleLabels(), shared = sharedBoardNotice(preview.modules);
  const heading = preview.full ? t('Replace this workspace?', '替换当前工作空间？') : t('Import these modules?', '导入这些模块？');
  const effect = preview.full
    ? t('Importing replaces all five modules in this browser with the contents of this file.', '导入后，此浏览器中五个模块的已存内容将全部替换为文件中的内容。')
    : t('Importing replaces the saved contents of the modules listed below.', '导入后，下列模块的已存内容将替换为文件中的内容。');
  openDialog(`${dialogHeading(t('Import backup', '导入备份'), heading)}
    <p class="transfer-filename"><bdi>${escape(fileName)}</bdi></p>
    <p class="dialog-description">${effect}</p>
    <ul class="transfer-included" aria-label="${t('Modules in this file', '此文件包含的模块')}">${preview.modules.map(key => `<li>${labels[key][0]}</li>`).join('')}</ul>
    ${shared ? `<p class="transfer-shared-note">${shared}</p>` : ''}
    <p class="transfer-error" id="transfer-import-error" role="alert"></p>
    <div class="dialog-actions"><button class="button secondary" type="button" data-close autofocus>${t('Cancel', '取消')}</button>
      <button class="button primary" type="button" id="confirm-action">${icon('upload')} ${t('Import backup', '导入备份')}</button></div>`);
  modal.querySelector('#confirm-action').addEventListener('click', () => {
    try {
      importData(text);
    } catch (error) {
      modal.querySelector('#transfer-import-error').textContent = importProblem(error);
      return;
    }
    modal.close();
    toast(getStorageStatus().ok
      ? t('Backup imported.', '备份已导入。')
      : t('Imported for this visit. This browser could not save the workspace.', '已为本次访问导入，但此浏览器未能保存工作空间。'));
  });
}

export function bindTransfer(ui) {
  const {modal, download, toast} = ui;
  const section = modal.querySelector('.transfer-settings');
  const all = section.querySelector('#transfer-all'), choices = Array.from(section.querySelectorAll('[data-transfer-module]'));
  const exportButton = section.querySelector('#export-data'), fileInput = section.querySelector('#backup-file');
  const error = section.querySelector('#transfer-error');
  const selected = () => choices.filter(input => input.checked).map(input => input.dataset.transferModule);

  section.querySelector('.transfer-modules').addEventListener('change', e => {
    if (e.target === all) choices.forEach(input => { input.checked = all.checked; });
    const modules = selected();
    all.checked = modules.length === choices.length;
    all.indeterminate = modules.length > 0 && !all.checked;
    exportButton.disabled = !modules.length;
    section.querySelector('#transfer-selection-count').textContent = selectionCount(modules.length);
    const shared = section.querySelector('#transfer-shared-note');
    shared.textContent = sharedBoardNotice(modules);
    shared.hidden = !shared.textContent;
    error.textContent = '';
  });
  exportButton.addEventListener('click', () => {
    const modules = selected();
    if (!modules.length) return;
    try {
      const name = modules.length === choices.length ? 'backup' : modules.join('-');
      download(`cadence-${name}-${localDate()}.json`, exportData(modules), 'application/json');
      error.textContent = '';
      toast(t('Backup exported.', '备份已导出。'));
    } catch {
      error.textContent = t('Couldn’t export this backup. Try again or select fewer modules.', '无法导出此备份，请重试或减少所选模块。');
    }
  });
  section.querySelector('#import-data').addEventListener('click', () => fileInput.click());
  let latestRead = 0;
  fileInput.addEventListener('change', async () => {
    const read = ++latestRead, file = fileInput.files[0];
    fileInput.value = '';
    error.textContent = '';
    if (!file) return;
    if (file.size > 5_000_000) {
      error.textContent = t('Choose a backup smaller than 5 MB.', '请选择小于 5 MB 的备份文件。');
      return;
    }
    const stillOpen = () => read === latestRead && modal.open && fileInput.isConnected;
    try {
      const text = await file.text();
      if (stillOpen()) confirmImport(file.name, text, inspectImport(text), ui);
    } catch (problem) {
      if (stillOpen()) error.textContent = importProblem(problem);
    }
  });
}
