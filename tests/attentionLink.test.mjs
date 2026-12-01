import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAttentionTarget } from '../src/lib/attentionLink.js';

test('parseAttentionTarget hanya menerima "semua" atau UUID santri', () => {
  assert.equal(parseAttentionTarget('?perhatian=semua'), 'semua');
  assert.equal(parseAttentionTarget('?perhatian=D1000000-0000-4000-8000-000000000105'), 'd1000000-0000-4000-8000-000000000105');
  assert.equal(parseAttentionTarget('?perhatian=<script>'), null);
  assert.equal(parseAttentionTarget('?tab=asisten'), null);
  assert.equal(parseAttentionTarget(''), null);
});
