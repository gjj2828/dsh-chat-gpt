// Run in Desktop's workspace, optionally passing the installed package directory.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const yamlPaths = [__dirname, ...(process.env.DSH_PROFILE_DIR ? [process.env.DSH_PROFILE_DIR] : [])];
const yaml = require(require.resolve('js-yaml', { paths: yamlPaths }));
const root = process.argv[2] || __dirname;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
assert.ok(fs.existsSync(path.join(root, 'package.json')), 'Standalone preset bundle missing');
const pkg = JSON.parse(read('package.json'));
assert.equal(pkg.name, '@gjj2828/dsh-chat-gpt');
assert.equal(pkg.engines.dsh, '^0.3.0-rc.3');
const patch = yaml.load(read(pkg.dsh.bundle.patch));
assert.equal(patch.length, 1);
assert.deepEqual(Object.keys(patch[0]), ['insert']);
assert.equal(patch[0].insert.length, 1);
const row = patch[0].insert[0];
assert.equal(row.id, 'preset-chat-gpt');
assert.equal(row.name, '@deepseek-ai/dsh-agent-preset');
assert.equal(row.config.id, 'chat-gpt');
assert.equal(row.config.name, 'chat-gpt');
const plugins = new Map(row.config.plugins.map(p => [p.name.replace('@deepseek-ai/dsh-', ''), p]));
assert.equal(plugins.size, row.config.plugins.length);
for (const p of ['agent-instructions','skill-filesystem','tool-subagent','tool-workflow','plan-mode']) assert(!plugins.has(p), p);
for (const p of ['tool-web','tool-skill','tool-document','tool-present','tool-fs','tool-pwsh','tool-jobs','cordis:group']) assert(plugins.has(p), p);
for (const op of ['write', 'edit', 'applyPatch']) assert.equal(plugins.get('tool-fs').config?.[op], false, `Disable ${op} and its prompt at the provider`);
const persona = plugins.get('persona').config;
assert.equal(persona.complete, false);
assert(!persona.prefix.includes('{{'));
for (const rule of ['简体中文','直接回答','纯文字','image_search','image-group','实拍','示意图','来源','office','present','不覆盖','不可信']) assert(persona.prefix.includes(rule), rule);
const excluded = plugins.get('tool-skill').config.excludedSkills;
for (const skill of ['using-superpowers','brainstorming','writing-plans','systematic-debugging','test-driven-development']) assert(excluded.includes(skill), skill);
for (const skill of ['office','genui','image-hunt']) assert(!excluded.includes(skill), skill);
const allow = plugins.get('tool-registry-native').config.allow;
assert.deepEqual([...allow].sort(), ['web_search','web_fetch','web_read','image_search','skill','validate_dsh_ui','render_ui','read','read_image','load_workspace_dependencies','document_render','document_convert','document_recalculate','pwsh','job_output','job_kill','present'].sort());
for (const lang of ['zh','en']) {
  const meta = JSON.parse(read(pkg.exports['./locale/*.json'].replace('*', lang))).meta;
  assert(meta.title && meta.description.includes('chat-gpt'));
}
const icon = read(pkg.exports['./icon']);
assert.match(icon, /viewBox="0 0 36 36"/);
assert(!/<script|<image|<foreignObject|\son\w+=|href=/i.test(icon));
assert(Buffer.byteLength(icon) < 262144);
console.log('PASS (static): single preset, skill exclusions, persona rules, 17 allowed tool names, read-only FS plugin, locales and icon:', root);

// Desktop's Node mode can load the shipped modules inside app.asar without a server.
if (process.versions.electron) {
  const load = name => require(require.resolve(name, { paths: [process.env.DSH_INSTALL_DIR] }));
  const definitions = row.config.plugins.flatMap(p => p.group ? p.config : [p]);
  for (const entry of [row, ...definitions]) {
    const mod = load(entry.name);
    const schema = mod.Config || mod.default?.Config;
    if (schema) {
      const config = schema(structuredClone(entry.config || {}));
      for (const key of Object.keys(entry.config || {})) assert(Object.hasOwn(config, key), `${entry.id}.${key}`);
    } else assert(!entry.config, `Missing schema for ${entry.id}`);
  }
  const native = plugins.get('tool-registry-native');
  let registry;
  load(native.name).apply({tools: {setRoot(value) { registry = value; }}}, native.config);
  const blocked = ['write','subagent','image_hunt','apply_patch','edit','plugin_manager','workflow'];
  const output = { schema: { type: 'string' }, render: value => [{type: 'text', text: value}] };
  for (const name of [...allow,...blocked]) registry.register({ name, output });
  assert.deepEqual(registry.getAll().map(t => t.name).sort(), [...allow].sort());
  for (const name of blocked) assert.equal(registry.get(name), undefined);
  for (const name of allow) assert.equal(registry.get(name).name, name);
  console.log('PASS (offline Desktop): imported preset and', definitions.length, 'children; checked schemas and real native registry with test registrations.');
}
