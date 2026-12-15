import { request } from 'node:https'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import console from 'node:console'
import { Buffer } from 'node:buffer'
import { setTimeout, clearTimeout } from 'node:timers'

// Diagnostic for the test environment only. No sales, document issuance or production endpoint.
const destination = 'https://sifen-test.set.gov.py/de/ws/consultas/consulta-ruc.wsdl'
const codes = {
  '0500': 'El RUC no figura en el ambiente de prueba.',
  '0501': 'El certificado no tiene permiso para esta consulta.',
  '0502': 'Se encontró el RUC en el ambiente de prueba.'
}

export function buildInquiry(ruc, sequence) {
  if (!/^[0-9]{5,8}$/.test(ruc) || !/^[1-9][0-9]{0,14}$/.test(sequence)) {
    throw Error('Revisá el RUC sin dígito verificador y el número secuencial.')
  }
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Header/><soap:Body>' +
    '<rEnviConsRUC xmlns="http://ekuatia.set.gov.py/sifen/xsd"><dId>' + sequence +
    '</dId><dRUCCons>' + ruc + '</dRUCCons></rEnviConsRUC></soap:Body></soap:Envelope>'
}

// Only display a known status. Do not deserialize or store the identity in the reply.
export function readStatus(xml) {
  const invalid = () => { throw Error('Respuesta de prueba no reconocida.') }
  if (xml.length > 65536 || /<!|<(?:[\w.-]+:)?Fault\b/i.test(xml)) invalid()
  const root = xml.match(/<((?:[\w.-]+:)?rResEnviConsRUC)\b[^>]*>([\s\S]*?)<\/\1>/)
  if (!root || !xml.includes('http://ekuatia.set.gov.py/sifen/xsd')) invalid()
  const results = [...root[2].matchAll(/<((?:[\w.-]+:)?dCodRes)>\s*(\d{4})\s*<\/\1>/g)]
  if (results.length !== 1) invalid()
  const code = results[0][2]
  return { code, message: codes[code] || 'Consultá el código de respuesta de SIFEN.' }
}

export async function checkConnection(env) {
  if (!env.SIFEN_TEST_PFX || !env.SIFEN_TEST_PASSWORD || !env.SIFEN_TEST_RUC || !env.SIFEN_TEST_ID) {
    throw Error('Prueba desactivada. Faltan el certificado, su clave, el RUC o el número de consulta.')
  }
  const body = buildInquiry(env.SIFEN_TEST_RUC, env.SIFEN_TEST_ID)
  const pfx = await readFile(env.SIFEN_TEST_PFX).catch(() => {
    throw Error('No se pudo abrir el certificado de prueba.')
  })
  try {
    const response = await new Promise((resolve, reject) => {
      const req = request(destination, {
        method: 'POST', agent: false, minVersion: 'TLSv1.2', rejectUnauthorized: true,
        pfx, passphrase: env.SIFEN_TEST_PASSWORD,
        headers: {'Content-Type': 'application/soap+xml; charset=utf-8', 'Content-Length': Buffer.byteLength(body)}
      }, res => {
        const chunks = []
        let size = 0
        res.on('error', reject)
        res.on('aborted', () => reject(Error()))
        if (res.statusCode !== 200) { res.destroy(); reject(Error()); return }
        res.on('data', chunk => {
          size += chunk.length
          if (size > 65536) { res.destroy(); reject(Error()); return }
          chunks.push(chunk)
        })
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      })
      const timeout = setTimeout(() => req.destroy(Error()), 15000)
      req.on('close', () => clearTimeout(timeout))
      req.on('error', reject)
      req.end(body)
    }).catch(() => { throw Error('Falló la consulta al SIFEN de prueba. Revisá la conexión y el certificado.') })
    return readStatus(response)
  } finally {
    pfx.fill(0)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const status = await checkConnection(process.env)
    console.log('SIFEN · Pruebas ·', status.code, status.message)
    if (status.code !== '0502') process.exitCode = 1
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
