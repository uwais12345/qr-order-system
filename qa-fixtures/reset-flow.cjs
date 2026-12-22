const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PrismaClient } = require('@prisma/client');
const argon2 = require('argon2');
const { randomBytes } = require('node:crypto');
const oldPassword = randomBytes(24).toString('base64url') + '!';
const newPassword = randomBytes(24).toString('base64url') + '!';
const dbUrl = new URL(process.env.DATABASE_URL);
if (dbUrl.hostname !== '127.0.0.1' || dbUrl.pathname !== '/buffetqr_startup_test') throw Error('Local test database required');
const db = new PrismaClient();
const email = 'qa-reset@example.com';
const base = 'http://127.0.0.1:' + process.env.PORT + '/api/v1/auth';
async function post(path, data) {
  const res = await fetch(base + path, {method:'POST', headers:{'content-type':'application/json','x-forwarded-proto':'https'}, body:JSON.stringify(data)});
  return {status:res.status, body:await res.json()};
}
(async () => {
  if (!await db.user.findUnique({where:{email}})) {
    await db.user.create({data:{email,displayName:'QA Reset',passwordHash:await argon2.hash(oldPassword)}});
  }
  const requested = await post('/password-reset/request',{email});
  assert.equal(requested.status, 200);
  const message = JSON.parse(fs.readFileSync('/tmp/qa-reset-message.json','utf8'));
  assert.equal(message.to[0],email);
  const code = message.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(code);
  const invalid = await post('/password-reset/confirm',{email,code:code==='000000'?'111111':'000000',newPassword});
  assert.equal(invalid.status,400);
  const confirmed = await post('/password-reset/confirm',{email,code,newPassword});
  assert.equal(confirmed.status,200);
  const replay = await post('/password-reset/confirm',{email,code,newPassword});
  assert.equal(replay.status,400);
  const user = await db.user.findUnique({where:{email}});
  assert.ok(await argon2.verify(user.passwordHash,newPassword));
  assert.equal(await argon2.verify(user.passwordHash,oldPassword),false);
  console.log('Local mocked Resend reset passed: request, dispatch, invalid OTP rejection, reset, replay rejection, password verification');
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.$disconnect());
