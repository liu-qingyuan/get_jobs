import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

if (process.argv.includes('--static')) {
  const readExport = page => readFile(new URL(`../out/${page}.html`, import.meta.url), 'utf8')
  const boss = await readExport('boss')
  const tabs = [...boss.matchAll(/<button\b([^>]*\brole="tab"[^>]*)>([^<]+)<\/button>/g)]
  assert.deepEqual(tabs.map(([, , label]) => label), ['平台配置', '投递分析', '岗位审核', '执行审计'])
  assert.deepEqual(tabs.map(([, attributes]) => /\baria-selected="true"/.test(attributes)), [true, false, false, false])
  const analysis = await readExport('boss/analysis')
  assert.match(analysis, /<h1\b[^>]*>Boss 投递分析<\/h1>/)
  console.log('platform-workspace static export: Boss tabs, default configuration and legacy analysis route passed')
} else {
  const { BOSS_WORKSPACE, DEFAULT_PLATFORM_SECTION, PLATFORM_SECTION_LABELS } = await import('../lib/platform-workspace.ts')
  assert.equal(BOSS_WORKSPACE.href, '/boss')
  assert.equal(BOSS_WORKSPACE.channel, 'BOSS')
  assert.equal(BOSS_WORKSPACE.sections[0], DEFAULT_PLATFORM_SECTION)
  assert.deepEqual(BOSS_WORKSPACE.sections.map(section => PLATFORM_SECTION_LABELS[section]), [
    '平台配置', '投递分析', '岗位审核', '执行审计',
  ])
  console.log('platform-workspace model: Boss route, fixed channel and ordered sections passed')
}
