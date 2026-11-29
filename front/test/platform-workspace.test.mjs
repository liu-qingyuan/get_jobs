import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

if (process.argv.includes('--static')) {
  const readExport = page => readFile(new URL(`../out/${page}.html`, import.meta.url), 'utf8')
  for (const route of ['boss', 'jobsdb']) {
    const exported = await readExport(route)
    const tabs = [...exported.matchAll(/<button\b([^>]*\brole="tab"[^>]*)>([^<]+)<\/button>/g)]
    assert.deepEqual(tabs.map(([, , label]) => label), ['平台配置', '投递分析', '岗位审核', '执行审计'], route)
    assert.deepEqual(tabs.map(([, attributes]) => /\baria-selected="true"/.test(attributes)), [true, false, false, false], route)
    if (route === 'jobsdb') assert.match(exported, /打开 JobsDB 登录/)
  }
  const analysis = await readExport('boss/analysis')
  assert.match(analysis, /<h1\b[^>]*>Boss 投递分析<\/h1>/)
  console.log('platform-workspace static export: Boss and JobsDB tabs, default configuration and legacy Boss analysis route passed')
} else {
  const { BOSS_WORKSPACE, JOBSDB_WORKSPACE, DEFAULT_PLATFORM_SECTION, PLATFORM_SECTION_LABELS } = await import('../lib/platform-workspace.ts')
  assert.equal(BOSS_WORKSPACE.href, '/boss')
  assert.equal(BOSS_WORKSPACE.channel, 'BOSS')
  assert.equal(BOSS_WORKSPACE.sections[0], DEFAULT_PLATFORM_SECTION)
  assert.deepEqual(BOSS_WORKSPACE.sections.map(section => PLATFORM_SECTION_LABELS[section]), [
    '平台配置', '投递分析', '岗位审核', '执行审计',
  ])
  assert.deepEqual(JOBSDB_WORKSPACE, { href: '/jobsdb', channel: 'JOBSDB', sections: BOSS_WORKSPACE.sections })
  console.log('platform-workspace model: Boss and JobsDB routes, fixed channels and ordered sections passed')
}
