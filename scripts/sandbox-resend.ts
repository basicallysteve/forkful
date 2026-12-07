#!/usr/bin/env bun
/**
 * Provisions (or tears down) a FetchSandbox Resend twin for local development (#600).
 *
 *   bun sandbox:resend             # provision; writes RESEND_BASE_URL, RESEND_SANDBOX_API_KEY and
 *                                  # FETCHSANDBOX_SANDBOX_ID into .env.local
 *   bun sandbox:resend --teardown  # delete the sandbox in FETCHSANDBOX_SANDBOX_ID, clear those lines
 *
 * Needs FETCHSANDBOX_API_KEY in .env.local. Twin keys are minted per sandbox, so a fixed
 * RESEND_SANDBOX_API_KEY does not work. Prints only the sandbox id, never a key.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { absoluteBaseUrl, assertSandboxScriptAllowed, clearEnvVars, readEnvVar, setEnvVars } from './sandboxEnv'

const ENV_FILE = '.env.local'
const API = 'https://fetchsandbox.com/api/sandboxes'
const KEYS = ['RESEND_BASE_URL', 'RESEND_SANDBOX_API_KEY', 'FETCHSANDBOX_SANDBOX_ID']

assertSandboxScriptAllowed(process.env, existsSync(ENV_FILE))
const content = readFileSync(ENV_FILE, 'utf-8')
const token = readEnvVar(content, 'FETCHSANDBOX_API_KEY')
if (!token) throw new Error(`FETCHSANDBOX_API_KEY is not set in ${ENV_FILE}.`)
const auth = { Authorization: `Bearer ${token}` }

if (process.argv.includes('--teardown')) {
  const id = readEnvVar(content, 'FETCHSANDBOX_SANDBOX_ID')
  if (!id) throw new Error(`FETCHSANDBOX_SANDBOX_ID is not set in ${ENV_FILE}; nothing to tear down.`)
  const res = await fetch(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth })
  if (!res.ok && res.status !== 404) throw new Error(`Teardown failed (HTTP ${res.status}).`)
  writeFileSync(ENV_FILE, clearEnvVars(content, KEYS))
  console.log(`tore down sandbox ${id}`)
} else {
  if (readEnvVar(content, 'FETCHSANDBOX_SANDBOX_ID')) throw new Error('A sandbox is already recorded in .env.local. Run `bun sandbox:resend --teardown` first.')
  const res = await fetch(API, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ spec_id: 'resend' }),
  })
  if (!res.ok) throw new Error(`Provisioning failed (HTTP ${res.status}).`)
  const body = (await res.json()) as { id?: string; base_url?: string; credentials?: Array<{ api_key?: string }> }
  const apiKey = body.credentials?.[0]?.api_key
  if (!body.id || !body.base_url || !apiKey) throw new Error('Provisioning response was missing id, base_url or an api key.')
  writeFileSync(ENV_FILE, setEnvVars(content, {
    RESEND_BASE_URL: absoluteBaseUrl(body.base_url),
    RESEND_SANDBOX_API_KEY: apiKey,
    FETCHSANDBOX_SANDBOX_ID: body.id,
  }))
  console.log(`provisioned sandbox ${body.id}`)
}
