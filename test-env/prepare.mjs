import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const output = join(root, 'test-env', 'generated', 'supabase');
const kaname = join(root, '.tmp-runtime', 'kaname-latest', 'supabase');
const meter = join(root, 'supabase');
if (!existsSync(join(kaname, 'migrations'))) throw new Error('KANAME の worktree が見つかりません');
rmSync(output, { recursive: true, force: true });
mkdirSync(join(output, 'migrations'), { recursive: true });
cpSync(join(kaname, 'functions'), join(output, 'functions'), { recursive: true });
const config = readFileSync(join(kaname, 'config.toml'), 'utf8');
writeFileSync(join(output, 'config.toml'), 'project_id = "kaname-verification"\n' + config);
const selected = new Map();
for (const source of [kaname, meter]) {
  for (const name of readdirSync(join(source, 'migrations')).filter((name) => name.endsWith('.sql'))) {
    const version = name.split('_')[0];
    const path = join(source, 'migrations', name);
    const sql = readFileSync(path, 'utf8');
    const placeholder = /remote_history_placeholder/i.test(sql) || /^(\s*--[^\n]*\n)*\s*$/.test(sql);
    const old = selected.get(version);
    if (!old || (old.placeholder && !placeholder)) selected.set(version, { name, sql, placeholder });
    else if (old.name !== name && !old.placeholder && !placeholder) {
      let extra = Number(version) + 1;
      while (selected.has(String(extra))) extra++;
      selected.set(String(extra), { name: `${extra}_${name.slice(version.length + 1)}`, sql, placeholder });
    }
  }
}
for (const { name, sql } of selected.values()) writeFileSync(join(output, 'migrations', name), sql);
writeFileSync(join(output, 'seed.sql'), `-- Local-only synthetic employee for the test login.\ninsert into public.employee_master (employee_name, department_id, email)\nselect '検証担当', (select department_id from public.department_master where department_name = '総務経理部' limit 1), 'tester@local.test'\nwhere not exists (select 1 from public.employee_master where email = 'tester@local.test');\n`);
console.log(`Prepared ${selected.size} local migrations at ${output}`);
