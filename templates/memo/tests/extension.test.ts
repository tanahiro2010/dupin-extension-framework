import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestClient } from '@dupin/framework/testing'
import extension from '../src/extension.ts'

test('create, find, view and delete a memo', async () => {
  const client = createTestClient(extension)
  assert.equal((await client.search('')).length, 1)

  const form = await client.view({ name: 'new_memo' } as never)
  assert.partialDeepStrictEqual(form, { type: 'form', submit: 'new_memo_submit' })
  assert.deepEqual(await client.run('new_memo_submit', { title: 'Tea', body: 'Green tea\nsecond line' }), { type: 'pop', toast: 'Saved' })
  assert.equal(((await client.run('new_memo_submit', { title: '', body: '' })) as { type: string }).type, 'fieldErrors')

  const rows = await client.search('green')
  assert.deepEqual(rows.map((r) => r.title), ['New memo', 'Tea'])
  const [open, del] = rows[1]!.actions!
  const id = (open as unknown as { push: { state: { id: string } } }).push.state.id
  const view = (await client.view({ name: 'show' } as never, { id })) as { type: string; title: string }
  assert.deepEqual([view.type, view.title], ['detail', 'Tea'])
  assert.equal((del as { confirm?: string }).confirm, 'Delete this memo?')
  assert.deepEqual(await client.run('remove', { id }), { type: 'refresh', toast: 'Deleted' })
  assert.equal((await client.search('green')).length, 1)
})
