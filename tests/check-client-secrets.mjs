import {loadEnv} from 'vite'
import {readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const environment=loadEnv('development',process.cwd(),'')
const names=['SUPABASE_SERVICE_ROLE_KEY','OPENROUTER_API_KEY','VAPID_PRIVATE_KEY','ICS_CRON_SECRET']
const secrets=names.map(name=>environment[name]).filter(Boolean)
assert.ok(environment.SUPABASE_SERVICE_ROLE_KEY,'Configure the server secret before running this private check.')
const files=readdirSync('dist/assets').filter(name=>/\.(js|css)$/.test(name))
assert.ok(files.length>0,'Build the client before running this check.')
for(const file of files){
  const text=readFileSync(join('dist/assets',file),'utf8')
  assert.ok(!secrets.some(secret=>text.includes(secret)),'A server secret was included in a client asset.')
}
console.log(`Checked ${files.length} client assets: no configured server secrets are exposed.`)
