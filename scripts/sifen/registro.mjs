import { DatabaseSync } from 'node:sqlite'
import { randomInt } from 'node:crypto'
import { envelope, outcome } from './soap.mjs'

export function openJournal(file) {
  const db=new DatabaseSync(file,{timeout:5000})
  db.exec('PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;')
  db.exec(
    'CREATE TABLE IF NOT EXISTS jobs('+
    'id INTEGER PRIMARY KEY, scope TEXT NOT NULL, ref TEXT NOT NULL, serial INTEGER NOT NULL,'+
    'security INTEGER NOT NULL UNIQUE, cdc TEXT NOT NULL UNIQUE, state TEXT NOT NULL,'+
    'xml TEXT NOT NULL, qr TEXT NOT NULL, batch TEXT, next INTEGER NOT NULL DEFAULT 0,'+
    'UNIQUE(scope,serial), UNIQUE(scope,ref));'+
    'CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY AUTOINCREMENT,'+
    'job INTEGER NOT NULL REFERENCES jobs(id), operation TEXT NOT NULL, started INTEGER NOT NULL,'+
    'result TEXT, finished INTEGER);')
  return db
}
function atomic(db,fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result=fn()
    db.exec('COMMIT')
    return result
  } catch(e) {db.exec('ROLLBACK');throw e}
}
export function prepare(db,scope,ref,first,build) {
  if(!/^[a-zA-Z0-9_-]{1,60}$/.test(ref)||!Number.isInteger(first)||first<1||first>9999999) throw Error('Revisá la referencia y el primer número de TEST.')
  return atomic(db,()=>{
    const existing=db.prepare('SELECT * FROM jobs WHERE scope=? AND ref=?').get(scope,ref)
    if(existing) return existing
    const previous=db.prepare('SELECT max(serial) AS last FROM jobs WHERE scope=?').get(scope).last
    const serial=previous==null?first:previous+1
    if(serial>9999999) throw Error('Numeración de prueba agotada.')
    let security
    do {security=randomInt(1,1000000000)}
    while(security===serial||db.prepare('SELECT 1 FROM jobs WHERE security=?').get(security))
    const {cdc,xml,qr}=build({serial,security})
    return db.prepare("INSERT INTO jobs(scope,ref,serial,security,cdc,state,xml,qr) VALUES(?,?,?,?,?,'ready',?,?) RETURNING *")
      .get(scope,ref,serial,security,cdc,xml,qr)
  })
}

const delay=10*60*1000

// Commit the initial state before I/O. After a crash only consultation is allowed.
export async function processTest(db,jobId,action,transport,now=Date.now()) {
  const {attempt,job,body}=atomic(db,()=>{
    const job=db.prepare('SELECT * FROM jobs WHERE id=?').get(jobId)
    if(!job||now<job.next) throw Error('Esperá diez minutos desde la última solicitud antes de consultar.')
    const allowed=job.state==='ready'?'submit':
      ['pending','check','sending','querying'].includes(job.state)?(job.batch?'poll':'lookup'):null
    if(!allowed||action!==allowed) throw Error('Operación bloqueada para evitar un duplicado.')
    const attempt=db.prepare('INSERT INTO attempts(job,operation,started) VALUES(?,?,?)').run(jobId,action,now).lastInsertRowid
    const body=envelope(action,String(attempt),action==='submit'?job.xml:action==='poll'?job.batch:job.cdc)
    db.prepare('UPDATE jobs SET state=?, next=? WHERE id=?').run(action==='submit'?'sending':'querying',now+delay,jobId)
    return {attempt,job,body}
  })
  let result
  try {result=outcome(action,await transport(action,body),job.cdc)}
  catch {result={status:'check',code:'unknown'}}
  atomic(db,()=>{
    db.prepare('UPDATE attempts SET result=?,finished=? WHERE id=?').run(JSON.stringify(result),Date.now(),attempt)
    db.prepare('UPDATE jobs SET state=?,batch=coalesce(?,batch) WHERE id=? AND ?=(SELECT max(id) FROM attempts WHERE job=?)')
      .run(result.status,result.batch??null,jobId,attempt,jobId)
  })
  return result
}
