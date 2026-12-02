import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('greets the query', async () => {
  const client = createTestClient(extension)
  assert.equal((await client.search('Dupin'))[0]?.title, 'Hello, Dupin!')
})
