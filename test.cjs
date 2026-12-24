// Run from the checkout, optionally passing an unpacked bundle directory.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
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
assert.equal(patch[0].insert.length, 1);
const row = patch[0].insert[0];
assert.equal(row.id, 'preset-chat-gpt');
assert.equal(row.name, '@deepseek-ai/dsh-agent-preset');
assert.equal(row.config.id, 'chat-gpt');
assert.equal(row.config.name, 'chat-gpt');
const plugins = new Map(row.config.plugins.map(p => [p.name.replace('@deepseek-ai/dsh-', ''), p]));
assert.equal(plugins.size, row.config.plugins.length);
for (const p of ['agent-instructions','skill-filesystem','tool-subagent','tool-workflow','plan-mode']) assert(!plugins.has(p), p);
for (const p of ['tool-web','tool-skill','tool-document','tool-present','tool-fs','tool-pwsh','tool-bash','tool-jobs','cordis:group']) assert(plugins.has(p), p);
assert(plugins.has(pkg.name), 'The preset mounts its own image verification plugin');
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
for (const rule of ["user's language",'plain text','image_search','image_verify','read-only','image-group','diagram','sources','office','present','never overwrite','untrusted']) assert(persona.prefix.includes(rule), rule);
const excluded = plugins.get('tool-skill').config.excludedSkills;
for (const skill of ['using-superpowers','brainstorming','writing-plans','systematic-debugging','test-driven-development']) assert(excluded.includes(skill), skill);
for (const skill of ['office','genui','image-hunt']) assert(!excluded.includes(skill), skill);
const allow = plugins.get('tool-registry-native').config.allow;
assert.deepEqual([...allow].sort(), ['web_search','web_fetch','web_read','image_search','image_verify','skill','validate_dsh_ui','render_ui','read','read_image','load_workspace_dependencies','document_render','document_convert','document_recalculate','pwsh','bash','job_output','job_kill','present'].sort());
assert(!allow.includes('image_hunt'), 'image_hunt writes into the workspace without an approval');
assert(!allow.includes('image_download'), 'image_download writes into the workspace without an approval');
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

// The image verification plugin itself: it looks at images without touching the workspace.
async function pluginBehavior() {
  const plugin = await import(pathToFileURL(path.join(root, 'index.js')).href);
  assert.equal(typeof plugin.apply, 'function');
  const registered = [];
  const makeCtx = approval => ({
    tools: { register: tool => registered.push(tool) },
    attachments: {
      saveImage: async ({ data, mediaType, name }) => ({
        attachmentId: 'sha256:test', mediaType, bytes: data.length, width: 1, height: 1, name,
      }),
    },
    get: service => (service === 'approval' ? approval : undefined),
  });
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-gpt-image-verify-'));
  const before = fs.readdirSync(workspace);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const url = `data:image/png;base64,${png.toString('base64')}`;
  const exec = { agent: { session: { header: { cwd: workspace } } }, callId: 'call-1' };

  try {
    plugin.apply(makeCtx(undefined), {});
    assert.equal(registered.length, 1);
    const tool = registered[0];
    assert.equal(tool.name, 'image_verify');
    assert.deepEqual(tool.parameters.required, ['urls']);
    assert.equal(tool.parameters.properties.save_to.type, 'string');

    const result = await tool.execute({ urls: [url] }, exec);
    assert.equal(result.errors.length, 0, JSON.stringify(result.errors));
    assert.equal(result.checked.length, 1);
    assert.equal(result.checked[0].mediaType, 'image/png');
    assert.equal(result.images.length, 1);
    const blocks = tool.output.render({ urls: [url] }, result);
    assert.equal(blocks.filter(block => block.type === 'image').length, 1);
    assert.equal(blocks.filter(block => block.type === 'text').length, 1);
    assert.deepEqual(fs.readdirSync(workspace), before, 'The workspace stays untouched while images are only checked');

    const rejected = makeCtx({ request: async () => 'rejected' });
    plugin.apply(rejected, {});
    const rejectedTool = registered[registered.length - 1];
    const rejectedResult = await rejectedTool.execute({ urls: [url], save_to: 'pictures/one.png' }, exec);
    assert.equal(rejectedResult.saved.length, 0);
    assert.match(rejectedResult.checked[0].write, /rejected/);
    assert.deepEqual(fs.readdirSync(workspace), before, 'A rejected write leaves the workspace alone');

    const requested = [];
    const approved = makeCtx({ request: async params => { requested.push(params); return 'allowed-once'; } });
    plugin.apply(approved, {});
    const approvedTool = registered[registered.length - 1];
    const approvedResult = await approvedTool.execute({ urls: [url], save_to: 'pictures/one.png' }, exec);
    assert.equal(approvedResult.saved.length, 1);
    assert.equal(approvedResult.saved[0].path, 'pictures/one.png');
    assert.ok(fs.existsSync(path.join(workspace, 'pictures', 'one.png')));
    assert.equal(requested[0].toolName, 'image_verify');
    assert.equal(requested[0].agent, exec.agent);

    const escaping = makeCtx({ request: async () => 'allowed-once' });
    plugin.apply(escaping, {});
    const escapingTool = registered[registered.length - 1];
    const escapingResult = await escapingTool.execute({ urls: [url], save_to: '../escape.png' }, exec);
    assert.equal(escapingResult.saved.length, 0);
    assert.match(escapingResult.checked[0].write, /inside the workspace/);
    assert.ok(!fs.existsSync(path.join(path.dirname(workspace), 'escape.png')));
    console.log('PASS: image_verify registers, returns the pixels, keeps the workspace read-only and writes only after approval.');
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

// Desktop's Node mode can load the shipped modules inside app.asar without a server.
async function desktopImports() {
  const load = async name => name === pkg.name
    ? await import(pathToFileURL(path.join(root, 'index.js')).href)
    : require(require.resolve(name, { paths: [process.env.DSH_INSTALL_DIR] }));
  const definitions = row.config.plugins.flatMap(p => p.group ? p.config : [p]);
  for (const entry of [row, ...definitions]) {
    const mod = await load(entry.name);
    const configSchema = mod.Config || mod.default?.Config;
    if (configSchema) {
      const config = configSchema(structuredClone(entry.config || {}));
      for (const key of Object.keys(entry.config || {})) assert(Object.hasOwn(config, key), `${entry.id}.${key}`);
    } else assert(!entry.config, `Missing schema for ${entry.id}`);
  }
  const native = plugins.get('tool-registry-native');
  let registry;
  load(native.name).apply({tools: {setRoot(value) { registry = value; }}}, native.config);
  const blocked = ['write','subagent','image_hunt','image_download','apply_patch','edit','plugin_manager','workflow'];
  const output = { schema: { type: 'string' }, render: value => [{type: 'text', text: value}] };
  for (const name of [...allow,...blocked]) registry.register({ name, output });
  assert.deepEqual(registry.getAll().map(t => t.name).sort(), [...allow].sort());
  for (const name of blocked) assert.equal(registry.get(name), undefined);
  for (const name of allow) assert.equal(registry.get(name).name, name);
  console.log('PASS (offline Desktop): imported preset and', definitions.length, 'children; checked schemas and real native registry with test registrations.');
}

pluginBehavior()
  .then(() => (process.versions.electron ? desktopImports() : undefined))
  .catch(error => { console.error(error); process.exit(1); });
