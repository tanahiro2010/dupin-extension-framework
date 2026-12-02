import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('runs a command, and helps while the input is unfinished', async () => {
  const client = createTestClient(extension)
  assert.equal((await client.search('shout hi there -t 2'))[0]?.title, 'HI THERE HI THERE')
  assert.equal((await client.search('shout'))[0]?.title, 'shout <text>')
  assert.deepEqual((await client.search('sh')).map((r) => r.title), ['shout'])
})
