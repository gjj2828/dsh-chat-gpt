// Run from the checkout, optionally passing an unpacked bundle directory.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const yaml = require('js-yaml');
// Parse only the two platform guards used by DSH. Never execute YAML as JS.
const guard = new yaml.Type('tag:yaml.org,2002:js', {
  kind: 'scalar',
  resolve: text => /^process\.platform (?:===|!==) 'win32'$/.test(text),
  construct: text => ({ condition: text }),
});
const schema = yaml.DEFAULT_SCHEMA.extend([guard]);
const root = process.argv[2] || __dirname;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
assert.ok(fs.existsSync(path.join(root, 'package.json')), 'Standalone preset bundle missing');
const pkg = JSON.parse(read('package.json'));
assert.equal(pkg.name, '@gjj2828/dsh-chat-gpt');
assert.equal(pkg.engines.dsh, '^0.3.0-rc.3');
const patch = yaml.load(read(pkg.dsh.bundle.patch), { schema });
assert.equal(patch.length, 1);
assert.deepEqual(Object.keys(patch[0]), ['insert']);
assert.equal(patch[0].insert.length, 2);
assert.deepEqual(patch[0].insert.map(r => r.id), ['preset-chat-gpt', 'preset-chat-gpt-zh']);
const row = patch[0].insert[0];
const zhRow = patch[0].insert[1];
assert.equal(row.id, 'preset-chat-gpt');
assert.equal(row.name, '@deepseek-ai/dsh-agent-preset');
assert.equal(row.config.id, 'chat-gpt');
assert.equal(row.config.name, 'chat-gpt');
assert.equal(zhRow.id, 'preset-chat-gpt-zh');
assert.equal(zhRow.name, '@deepseek-ai/dsh-agent-preset');
assert.equal(zhRow.config.id, 'chat-gpt-zh');
assert.equal(zhRow.config.name, 'chat-gpt-zh');
const plugins = new Map(row.config.plugins.map(p => [p.name.replace('@deepseek-ai/dsh-', ''), p]));
assert.equal(plugins.size, row.config.plugins.length);
for (const p of ['agent-instructions','skill-filesystem','tool-subagent','tool-workflow','plan-mode']) assert(!plugins.has(p), p);
for (const p of ['tool-web','tool-skill','tool-document','tool-present','tool-fs','tool-pwsh','tool-bash','tool-jobs','cordis:group']) assert(plugins.has(p), p);
const shells = ['tool-bash', 'tool-pwsh'].map(p => plugins.get(p));
for (const [platform, expected] of [['win32', 'pwsh'], ['darwin', 'bash'], ['linux', 'bash']]) {
  const enabled = shells.filter(entry => {
    const condition = entry.disabled?.condition;
    if (condition === "process.platform === 'win32'") return platform !== 'win32';
    if (condition === "process.platform !== 'win32'") return platform === 'win32';
    assert.fail(`Missing platform guard: ${entry.id}`);
  });
  assert.deepEqual(enabled.map(p => p.name), [`@deepseek-ai/dsh-tool-${expected}`], platform);
}
for (const op of ['write', 'edit', 'applyPatch']) assert.equal(plugins.get('tool-fs').config?.[op], false, `Disable ${op} and its prompt at the provider`);
const persona = plugins.get('persona').config;
assert.equal(persona.complete, false);
assert(!persona.prefix.includes('{{'));
for (const text of [pkg.description, row.config.description, persona.prefix]) {
  assert(text && !/\p{Script=Han}/u.test(text), 'Use English for descriptions and instructions');
}
for (const rule of ["user's language",'plain text','image_search','image-group','diagram','sources','office','present','never overwrite','untrusted']) assert(persona.prefix.includes(rule), rule);
assert(persona.prefix.includes('Never use markdown image syntax'), 'Photos must be GenUI components, never markdown images');
assert(persona.prefix.includes('Interleave the images with the explanation'), 'Photos must be interleaved with the prose');
assert(persona.prefix.includes('search for photos before you answer'), 'Appearance and hands-on topics must trigger a photo search');
assert(!/instead of a photo/i.test(persona.prefix), 'A diagram must never be presented as a substitute for photos');
assert(persona.prefix.includes('/api/file?path='), 'Local images must use the file route, not a raw path');
const zhPersona = zhRow.config.plugins.find(p => p.id === 'persona').config;
assert.equal(zhPersona.complete, false);
assert(/\p{Script=Han}/u.test(zhPersona.prefix), 'The zh preset keeps the original Chinese prompt');
assert(zhPersona.prefix.includes('image-group'));
assert(zhPersona.prefix.includes('/api/file?path='), 'Local images must use the file route, not a raw path');
assert(zhRow.config.plugins.length === row.config.plugins.length, 'Both presets expose the same tool set');
const excluded = plugins.get('tool-skill').config.excludedSkills;
for (const skill of ['using-superpowers','brainstorming','writing-plans','systematic-debugging','test-driven-development']) assert(excluded.includes(skill), skill);
for (const skill of ['office','genui','image-hunt']) assert(!excluded.includes(skill), skill);
const allow = plugins.get('tool-registry-native').config.allow;
assert.deepEqual([...allow].sort(), ['web_search','web_fetch','web_read','image_search','skill','validate_dsh_ui','render_ui','read','read_image','load_workspace_dependencies','document_render','document_convert','document_recalculate','pwsh','bash','job_output','job_kill','present'].sort());
assert.equal(pkg.license, 'MIT');
assert.match(read('LICENSE'), /MIT License[\s\S]+Copyright \(c\) 2026 gjj2828[\s\S]+Permission is hereby granted[\s\S]+THE SOFTWARE IS PROVIDED/);
assert.match(read('README.md'), /\]\(\.\/README\.zh-CN\.md\)/);
assert.match(read('README.zh-CN.md'), /\]\(\.\/README\.md\)/);
for (const file of ['README.md','README.zh-CN.md']) {
  const body = read(file);
  for (const item of [pkg.name, 'git+https://github.com/gjj2828/dsh-chat-gpt.git','@changfenhuang/dsh-genui','dsh-image-hunt','MIT','PowerShell','Bash']) assert(body.includes(item), `${file}: ${item}`);
}
for (const lang of ['zh','en']) {
  const meta = JSON.parse(read(pkg.exports['./locale/*.json'].replace('*', lang))).meta;
  assert(meta.title && meta.description.includes('chat-gpt'));
  assert.doesNotMatch(meta.description, /\p{Script=Han}/u);
}
const icon = read(pkg.exports['./icon']);
assert.match(icon, /viewBox="0 0 36 36"/);
assert(!/<script|<image|<foreignObject|\son\w+=|href=/i.test(icon));
assert(Buffer.byteLength(icon) < 262144);
console.log('PASS: platform guards (win32/darwin/linux), preset policy, docs, license, metadata and icon:', root);

// Desktop's Node mode can load the shipped modules inside app.asar without a server.
if (process.versions.electron) {
  const load = name => require(require.resolve(name, { paths: [process.env.DSH_INSTALL_DIR] }));
  for (const preset of [row, zhRow]) {
    const definitions = preset.config.plugins.flatMap(p => p.group ? p.config : [p]);
    for (const entry of [preset, ...definitions]) {
      const mod = load(entry.name);
      const configSchema = mod.Config || mod.default?.Config;
      if (configSchema) {
        const config = configSchema(structuredClone(entry.config || {}));
        for (const key of Object.keys(entry.config || {})) assert(Object.hasOwn(config, key), `${entry.id}.${key}`);
      } else assert(!entry.config, `Missing schema for ${entry.id}`);
    }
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
  console.log('PASS (offline Desktop): imported both presets and their children; checked schemas and real native registry with test registrations.');
}
