'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { version } = require('../package.json');

function nodeWithDependencies(ImapFlow, transferMailbox) {
  const module = { exports: {} };
  const dependencies = {
    imapflow: { ImapFlow },
    'n8n-workflow': { NodeOperationError: class extends Error {
      constructor(node, message) { super(message); }
    } },
    '../lib/transfer': { transferMailbox },
    '../lib/connection': require('../lib/connection'),
    '../package.json': { version },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../nodes/MailBridge.node.js'), 'utf8'), {
    module, require(name) {
      assert.ok(Object.hasOwn(dependencies, name), 'Unexpected dependency: ' + name);
      return dependencies[name];
    },
  });
  return new module.exports.MailBridge();
}

function context() {
  return {
    async getCredentials(type) {
      return type === 'imap'
        ? { host: 'imap.example.invalid', port: 993, secure: true, username: 'source', password: 'source-test-password' }
        : { mailAddress: 'target@example.invalid', password: 'target-test-password' };
    },
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, index, fallback) => fallback,
    getNode: () => ({ name: 'Mail Bridge' }),
  };
}

test('source and destination identify the application and retain credentials and TLS', async () => {
  const clients = [];
  class Client {
    constructor(options) { this.options = options; clients.push(this); }
    async connect() {
      // Reproduce a provider rejecting the generic underlying library identity.
      assert.equal(this.options.clientInfo.name, 'n8n-mail-bridge');
      assert.equal(this.options.clientInfo.version, version);
      this.authenticated = true;
    }
    async mailboxOpen(mailbox) { this.mailbox = mailbox; }
    async logout() { this.authenticated = false; this.closed = true; }
  }
  const node = nodeWithDependencies(Client, async ({ source, getTarget }) => {
    assert.equal(source, clients[0]);
    const target = await getTarget();
    assert.equal(target.mailbox, 'INBOX');
    return { success: true, transferred: 1 };
  });
  const output = await node.execute.call(context());
  assert.equal(output[0][0].json.transferred, 1);
  assert.equal(clients.length, 2);
  for (const client of clients) {
    assert.equal(client.options.secure, true);
    assert.equal(client.options.port, 993);
    assert.equal(client.closed, true);
  }
  assert.equal(clients[0].options.auth.user, 'source');
  assert.equal(clients[0].options.auth.pass, 'source-test-password');
  assert.equal(clients[1].options.auth.user, 'target@example.invalid');
  assert.equal(clients[1].options.auth.pass, 'target-test-password');
});

test('an authentication rejection retains the server explanation and performs no transfer', async () => {
  let attempts = 0;
  class Client {
    async connect() {
      attempts++;
      throw Object.assign(new Error('Command failed'), { responseText: 'authentication failed' });
    }
    close() {}
  }
  const node = nodeWithDependencies(Client, () => assert.fail('Transfer after rejected authentication'));
  await assert.rejects(node.execute.call(context()), /authentication failed/);
  assert.equal(attempts, 1);
});
